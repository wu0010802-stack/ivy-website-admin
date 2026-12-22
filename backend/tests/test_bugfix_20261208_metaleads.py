"""2026-12-08 bug 審查：Meta 廣告名單（2026-11-26）的通知窗與保存天數。

- 「超過 24 小時的不通知」看的是名單在 Meta 的建立時間：同步停超過一天（權杖到期、Meta 故障）再恢復，
  補進來的名單全部直接記成已通知，群組收不到卡片；而收件匣沒有其他地方會提醒有新名單。
  「剛開功能時拉到的舊名單不洗群組」改成只在這校第一次同步成功時判斷。
- 每輪都從 cursor 往前重疊 10 分鐘重讀，一定會讀到這校最新的那筆：保存天數（30–365）比 Meta 的 90 天短時，
  定期工作刪掉的最新一筆下一輪又被寫回成「新名單」，帶著完整個資。
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import update

from app.meta_leads.models import MetaLead, MetaLeadSync
from app.meta_leads.sync import notify_new_leads, purge_expired
from app.notifications.line import LineMessagingClient
from tests.test_meta_leads import FakeLine, _bind_group, _lead, _leads, _settings, _sync, meta  # noqa: F401


async def _notify(app, db_session) -> FakeLine:
    fake = FakeLine()
    async with LineMessagingClient("LINE-TOKEN", transport=httpx.MockTransport(fake.handler)) as line:
        await notify_new_leads(db_session, app.state.settings, line_client=line)
    return fake


async def test_leads_imported_after_an_outage_are_still_announced(app, meta, db_session):
    await _bind_group(db_session)
    await _sync(app, meta, campus_keys=["yihua"])
    assert len((await _notify(app, db_session)).pushes) == 1

    # 之後同步停了三天（上次成功、cursor 都停在三天前），這段時間進來兩筆。
    now = datetime.now(timezone.utc)
    three_days_ago = now - timedelta(days=3)
    await db_session.execute(
        update(MetaLeadSync).where(MetaLeadSync.campus_key == "yihua")
        .values(cursor_at=three_days_ago, last_success_at=three_days_ago)
    )
    await db_session.commit()
    meta.leads = [_lead("9100000000000002", now - timedelta(hours=30)), _lead("9100000000000001", now - timedelta(days=2))]
    assert (await _sync(app, meta, campus_keys=["yihua"]))[0].count == 2

    pushes = (await _notify(app, db_session)).pushes
    assert len(pushes) == 1
    (message,) = pushes[0]["messages"]
    assert message["altText"] == "[Meta 廣告] 義華校有 2 筆新名單"


async def test_first_sync_still_does_not_announce_old_leads(app, meta, db_session):
    await _bind_group(db_session)
    now = datetime.now(timezone.utc)
    # 第一次開功能：往前 7 天拉到的舊名單不洗群組，只報最近一天內的兩筆。
    meta.leads = [*meta.leads, _lead("9000000000000000", now - timedelta(days=2))]
    assert (await _sync(app, meta, campus_keys=["yihua"]))[0].count == 3
    pushes = (await _notify(app, db_session)).pushes
    assert len(pushes) == 1
    assert pushes[0]["messages"][0]["altText"] == "[Meta 廣告] 義華校有 2 筆新名單"
    assert all(lead.notified_at is not None for lead in await _leads(db_session))


async def test_push_that_keeps_failing_stops_after_a_day(app, db_session):
    await _bind_group(db_session)
    long_ago = datetime.now(timezone.utc) - timedelta(hours=25)
    db_session.add(MetaLead(
        campus_key="yihua", lead_id="8100", form_id="333", created_at=long_ago, fetched_at=long_ago,
    ))
    await db_session.commit()
    assert (await _notify(app, db_session)).pushes == []
    assert all(lead.notified_at is not None for lead in await _leads(db_session))


async def test_purged_newest_lead_is_not_written_back(app, meta, db_session):
    app.state.settings = _settings(app.state.settings, meta_leads_retention_days=30)
    now = datetime.now(timezone.utc)
    old = now - timedelta(days=40)
    # 這校最新的一筆是 40 天前的（廣告停了）；Meta 還留著（90 天），重疊重讀一定讀得到它。
    meta.leads = [_lead("9200000000000001", old)]
    db_session.add(MetaLeadSync(campus_key="yihua", page_id="1111111111", cursor_at=old, last_success_at=old))
    await db_session.commit()

    assert (await _sync(app, meta, campus_keys=["yihua"]))[0].count == 0
    assert await _leads(db_session) == []
    # 保存天數內的照常寫入。
    meta.leads = [_lead("9200000000000002", now - timedelta(days=29))]
    assert (await _sync(app, meta, campus_keys=["yihua"]))[0].count == 1
    assert await purge_expired(db_session, app.state.settings) == 0

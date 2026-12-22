"""2026-12-08 bug 審查：Meta 廣告花費（2026-11-29）中斷後的缺口。

成功抓過一次之後，每次只重抓最近 35 天。用戶權杖 60 天到期，晚超過 35 天才換：
上次成功到「今天往前 35 天」之間的日子永遠不會再抓，上次成功前幾天停在當時還沒補齊的數字；
廣告成效的 Meta 花費與每案成本偏低，畫面也看不出少了哪幾天。
"""
from __future__ import annotations

from datetime import datetime, time, timedelta

from sqlalchemy import update

from app.common.timezones import OPERATING_TZ
from app.meta_ads.models import MetaAdAccount
from app.meta_ads.sync import FIRST_WINDOW_DAYS, REFRESH_WINDOW_DAYS
from tests.test_meta_ads import ACCOUNT, LEADS_CAMPAIGN, _days, _insight, _sync, ads  # noqa: F401


def _at_local(day) -> datetime:
    return datetime.combine(day, time(9, 0), tzinfo=OPERATING_TZ)


async def test_sync_after_an_outage_backfills_from_the_last_success(app, ads, db_session):
    await _sync(app, ads)
    # 權杖到期 50 天後才換：上次成功停在 50 天前。
    last_success = ads.today - timedelta(days=50)
    await db_session.execute(
        update(MetaAdAccount).where(MetaAdAccount.account_id == ACCOUNT).values(last_success_at=_at_local(last_success))
    )
    await db_session.commit()
    ads.requests.clear()
    gap_day = ads.today - timedelta(days=45)
    ads.insights = [*ads.insights, _insight(LEADS_CAMPAIGN, "1219假日參觀日_名單_即時表單", gap_day, "300", leads=2)]

    await _sync(app, ads)
    since = last_success - timedelta(days=REFRESH_WINDOW_DAYS)
    assert ads.insight_windows()[0][0] == since.isoformat()
    assert ads.insight_windows()[-1][1] == ads.today.isoformat()
    assert (await _days(db_session))[(LEADS_CAMPAIGN, gap_day)].spend == 300


async def test_backfill_never_goes_further_back_than_the_first_sync(app, ads, db_session):
    await _sync(app, ads)
    await db_session.execute(
        update(MetaAdAccount).where(MetaAdAccount.account_id == ACCOUNT)
        .values(last_success_at=_at_local(ads.today - timedelta(days=800)))
    )
    await db_session.commit()
    ads.requests.clear()
    await _sync(app, ads)
    assert ads.insight_windows()[0][0] == (ads.today - timedelta(days=FIRST_WINDOW_DAYS)).isoformat()


async def test_normal_hourly_sync_keeps_the_35_day_window(app, ads, db_session):
    await _sync(app, ads)
    ads.requests.clear()
    await _sync(app, ads)
    assert ads.insight_windows() == [((ads.today - timedelta(days=REFRESH_WINDOW_DAYS)).isoformat(), ads.today.isoformat())]

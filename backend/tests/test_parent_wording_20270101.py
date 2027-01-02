"""家長信、LINE 卡片與通知型訊息依「能不能線上改場次」與「改了什麼」寫；園方信寫原時段與取消方（2027-01-01 稽核）。"""

from __future__ import annotations

import asyncio
import json
import uuid
from datetime import date, datetime, time, timezone

import pytest
from sqlalchemy import select, update

from app.booking.models import OutboxMessage, VisitRequest
from app.booking.outbox import PARENT_VISIT_CHANGED, enqueue_parent_email
from app.notifications import line_flex, line_pnp
from app.notifications.parent_email import ParentEmail, build_parent_email, parent_notice
from app.workers.lease_service import claim_next
from tests.conftest import book_slot, create_slot, open_manage, set_booking_mode
from tests.test_parent_email import _parent_mails, _run
from tests.test_visit_closure import _close, _enable_smtp

pytestmark = pytest.mark.usefixtures("booking_consent")
API = "/api/website/v1"
ORIGIN = "https://www.ivy.example"
LINK = f"{ORIGIN}/visit/manage#token=abc"
REBOOK = f"{ORIGIN}/visit/renwu"
CALL = "請來電 07-375-7081"


def _mail(kind: str, **changes) -> ParentEmail:
    base = dict(
        kind=kind,
        campus_name="仁武校",
        salutation="陳小姐",
        slot_date=date(2027, 1, 8),
        start_time=time(10, 0),
        end_time=time(11, 0),
        party_size=2,
        campus_address=None,
        campus_phone="07-375-7081",
        manage_url=None if kind == "parent_visit_cancelled" else LINK,
        change_deadline=datetime(2027, 1, 7, 2, 0, tzinfo=timezone.utc),
        cancel_reason="staff" if kind == "parent_visit_cancelled" else None,
        rebook_url=REBOOK if kind == "parent_visit_cancelled" else None,
        day_word="明天" if kind == "parent_visit_reminder" else None,
    )
    base.update(changes)
    return ParentEmail(**base)


def _texts(mail: ParentEmail) -> tuple[str, str]:
    """(Email 全文, LINE 卡片全部文字)。"""
    subject, body = build_parent_email(mail)
    return f"{subject}\n{body}", json.dumps(line_flex.parent_card(parent_notice(mail)), ensure_ascii=False)


# 叫家長自己上網改時間的各種寫法；不能線上改場次的學校一句都不能出現。
ONLINE_RESCHEDULE = ("要改時間、修改資料或取消", "連結改約", "下方按鈕改約", "要改期或取消", "請改約時間", "改約或取消", "修改或取消預約")

KINDS = {
    "parent_visit_booked": "要改時間、修改資料或取消，請開啟這個連結",
    "parent_visit_changed": "要改時間、修改資料或取消，請開啟這個連結",
    "parent_visit_day_closed": "請開啟這個連結改約其他時間，或取消這次預約",
    "parent_visit_reminder": "要改期或取消，請在 01/07（四）10:00 前使用這個連結",
    "parent_visit_cancelled": f"想再預約參觀，請到：{REBOOK}",
}


@pytest.mark.parametrize("kind", KINDS)
def test_self_booking_campus_keeps_the_online_wording(kind):
    email, card = _texts(_mail(kind, can_reschedule=True))
    assert KINDS[kind] in email
    assert (REBOOK if kind == "parent_visit_cancelled" else LINK) in card


@pytest.mark.parametrize("kind", KINDS)
def test_other_campus_asks_parents_to_call_for_a_new_time(kind):
    email, card = _texts(_mail(kind, can_reschedule=False))
    for text in (email, card):
        assert not [words for words in ONLINE_RESCHEDULE if words in text]
    if kind == "parent_visit_cancelled":
        assert "想再預約參觀，歡迎來電洽詢。" in email and REBOOK not in email + card
        return
    # 改時間請來電；資料與取消仍用連結。
    assert CALL in email and CALL in card
    assert "取消" in email and LINK in email and LINK in card


@pytest.mark.parametrize("kind", ["parent_visit_booked", "parent_visit_changed"])
def test_other_campus_closed_day_mail_asks_to_call(kind):
    email, _ = _texts(_mail(kind, can_reschedule=False, day_closed=True))
    assert "參觀日停課，請來電改約" in email
    assert f"要改約其他時間，{CALL}。要取消這次預約，請開啟這個連結：\n{LINK}" in email


@pytest.mark.parametrize("kind", ["parent_visit_booked", "parent_visit_changed", "parent_visit_reminder", "parent_visit_cancelled"])
@pytest.mark.parametrize("open_", [True, False])
def test_notification_message_follows_the_same_rule(kind, open_):
    body = line_pnp.template_body(_mail(kind, can_reschedule=open_))
    text = json.dumps(body, ensure_ascii=False)
    if kind == "parent_visit_cancelled":
        assert (REBOOK in text) is open_
    elif open_:
        assert "前可按「查看詳情」改期或取消" in text and LINK in text
    else:
        assert "改期" not in text and f"要改時間，{CALL}" in text and "修改資料或取消" in text and LINK in text


def test_revoked_link_mail_does_not_point_to_the_old_link():
    email, _ = _texts(_mail("parent_visit_changed", manage_url=None))
    assert f"要改時間或取消，{CALL}。" in email
    assert "完成頁" not in email


def test_changed_mail_says_what_changed():
    moved, moved_card = _texts(_mail(
        "parent_visit_changed", previous_date=date(2027, 1, 6), previous_start=time(14, 0), previous_end=time(15, 0)
    ))
    assert "參觀時間已改：01/08（五）上午場 10:00" in moved
    assert "原本：01/06（三）下午場 14:00（14:00–15:00）\n改為：01/08（五）上午場 10:00（10:00–11:00）" in moved
    assert "日期與場次" not in moved and "原本" in moved_card and "改為" in moved_card

    details, _ = _texts(_mail("parent_visit_changed", details_changed=True))
    assert "參觀預約資料已更新" in details and "資料已更新，參觀時間不變。" in details

    link, _ = _texts(_mail("parent_visit_changed", new_link=True))
    assert "這是新的修改連結，先前的已失效。參觀時間不變。" in link

    legacy, _ = _texts(_mail("parent_visit_changed"))
    assert "參觀預約已變更" in legacy and "您的參觀預約已更新，以下是最新內容。" in legacy and "不變" not in legacy


def test_notification_message_says_what_changed():
    def detail(**changes) -> str:
        return line_pnp.template_body(_mail("parent_visit_changed", **changes))["items"][0]["content"]

    assert "原本是 01/06（三）下午場 14:00" in detail(previous_date=date(2027, 1, 6), previous_start=time(14, 0))
    assert "資料已更新，參觀時間不變" in detail(details_changed=True)
    assert "不變" not in detail() and "原本" not in detail()


@pytest.mark.parametrize(("reason", "words"), [
    ("parent", "已依您的要求取消這次參觀預約。"), ("staff", "園方已取消這次參觀預約"), (None, "這次參觀預約已取消。"),
])
def test_cancel_mail_says_whose_request_it_was(reason, words):
    assert words in _texts(_mail("parent_visit_cancelled", cancel_reason=reason))[0]


# --- 真資料庫：組信時讀到的預約方式與排信時記的變更 ---------------------------------------------


@pytest.mark.parametrize("mode", ["phone", "paused"])
async def test_mail_reads_the_booking_mode_at_send_time(
    app, admin_client, public_client, db_session, recording_mail_adapter, mode
):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client)
    changed = await set_booking_mode(admin_client, mode=mode, phone="07-375-7081", message="目前暫停線上預約")
    assert changed.status_code == 200, changed.text

    await _run(db_session, recording_mail_adapter, app)
    assert (await _close(admin_client, booked["slot_date"])).status_code == 200
    await _run(db_session, recording_mail_adapter, app)
    cancelled = await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/cancel", json={})
    assert cancelled.status_code == 200, cancelled.text
    await _run(db_session, recording_mail_adapter, app)

    confirmed, closed, cancel = _parent_mails(recording_mail_adapter)
    assert "要改時間，請來電" in confirmed["body"] and "要修改資料或取消，請開啟這個連結" in confirmed["body"]
    assert "請來電改約" in closed["subject"] and "要取消這次預約，請開啟這個連結" in closed["body"]
    for mail in (confirmed, closed):
        assert booked["manage_path"] in mail["body"]
    assert "/visit/yihua" not in cancel["body"] and "歡迎來電洽詢" in cancel["body"]


async def _queued_change(db_session) -> list[dict]:
    return list(
        await db_session.scalars(select(OutboxMessage.payload).where(OutboxMessage.kind == "parent_visit_changed"))
    )


async def _reschedule(client, receipt: str, slot_id: str) -> None:
    response = await client.post(f"{API}/admin/visit-requests/{receipt}/reschedule", json={"new_slot_id": slot_id})
    assert response.status_code == 200, response.text


async def _rename_child(public_client, name: str = "小樹") -> None:
    current = (await public_client.get(f"{API}/public/visit-manage/me")).json()
    response = await public_client.patch(
        f"{API}/public/visit-manage/me",
        json={"visit_request_id": current["id"], "expected_version": current["version"], "child_name": name},
    )
    assert response.status_code == 200, response.text


async def test_reschedule_mails_show_the_first_and_the_last_time(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    booked = await book_slot(admin_client, public_client)
    second = await create_slot(admin_client, days_ahead=5, start_time="13:00:00", end_time="14:00:00")
    third = await create_slot(admin_client, days_ahead=6, start_time="14:30:00", end_time="15:30:00")
    await _run(db_session, recording_mail_adapter, app)
    recording_mail_adapter.sent.clear()

    await _reschedule(admin_client, booked["receipt_id"], second)
    await _reschedule(admin_client, booked["receipt_id"], third)
    assert len(await _queued_change(db_session)) == 1
    await _run(db_session, recording_mail_adapter, app)

    (mail,) = _parent_mails(recording_mail_adapter)
    assert "參觀時間已改" in mail["subject"]
    original, now_at = (next(line for line in mail["body"].split("\n") if line.startswith(head)) for head in ("原本", "改為"))
    assert "10:00" in original and "14:30" in now_at and "13:00" not in mail["body"]
    staff = [m["body"] for m in recording_mail_adapter.sent if "參觀預約已改期" in m["subject"]]
    assert any("原時段：" in body and "10:00–11:00" in body and "改為：" in body for body in staff)


async def test_moving_back_before_the_mail_goes_out_is_not_a_reschedule(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    booked = await book_slot(admin_client, public_client)
    second = await create_slot(admin_client, days_ahead=5)
    await _run(db_session, recording_mail_adapter, app)
    recording_mail_adapter.sent.clear()
    await _reschedule(admin_client, booked["receipt_id"], second)
    await _reschedule(admin_client, booked["receipt_id"], booked["slot_id"])
    await _run(db_session, recording_mail_adapter, app)

    (mail,) = _parent_mails(recording_mail_adapter)
    assert "原本" not in mail["body"] and "參觀預約已變更" in mail["subject"]


async def test_details_only_mail_says_the_time_is_unchanged(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    booked = await book_slot(admin_client, public_client)
    await _run(db_session, recording_mail_adapter, app)
    recording_mail_adapter.sent.clear()
    await open_manage(public_client, booked["manage_path"])
    await _rename_child(public_client)
    await _run(db_session, recording_mail_adapter, app)
    (mail,) = _parent_mails(recording_mail_adapter)
    assert "參觀預約資料已更新" in mail["subject"] and "參觀時間不變" in mail["body"]
    assert "小樹" not in mail["body"]

    # 改資料的信還沒寄，園方又改期：那一封不能再說時間不變。
    recording_mail_adapter.sent.clear()
    await _rename_child(public_client, "小森")
    await _reschedule(admin_client, booked["receipt_id"], await create_slot(admin_client, days_ahead=6, start_time="14:30:00", end_time="15:30:00"))
    await _run(db_session, recording_mail_adapter, app)
    mails = _parent_mails(recording_mail_adapter)
    assert len(mails) == 2 and not any("不變" in mail["body"] for mail in mails)


async def test_regenerated_link_mail_says_the_old_one_is_dead(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client)
    await _run(db_session, recording_mail_adapter, app)
    recording_mail_adapter.sent.clear()
    created = await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/access-link")
    await _run(db_session, recording_mail_adapter, app)
    (mail,) = _parent_mails(recording_mail_adapter)
    assert "這是新的修改連結，先前的已失效" in mail["body"]
    assert created.json()["manage_url_fragment"] in mail["body"] and booked["manage_path"] not in mail["body"]


async def test_queued_mails_from_before_this_change_still_go_out(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    booked = await book_slot(admin_client, public_client)
    await _run(db_session, recording_mail_adapter, app)
    recording_mail_adapter.sent.clear()
    await _reschedule(admin_client, booked["receipt_id"], await create_slot(admin_client, days_ahead=5))
    old = {"campus_key": "yihua", "receipt_id": booked["receipt_id"]}
    await db_session.execute(
        update(OutboxMessage)
        .where(OutboxMessage.kind.in_(("parent_visit_changed", "visit_request_rescheduled")))
        .values(payload=old)
    )
    await db_session.commit()
    # 併進舊格式的那一封：不知道它原本改了什麼，不能寫成時間不變。
    await db_session.execute(update(OutboxMessage).where(OutboxMessage.kind == "parent_visit_changed").values(payload={**old, "by_parent": True}))
    await db_session.commit()
    await open_manage(public_client, booked["manage_path"])
    await _rename_child(public_client)
    result = await _run(db_session, recording_mail_adapter, app)

    assert not result.get("failed") and not result.get("retried")
    (mail,) = _parent_mails(recording_mail_adapter)
    assert "參觀預約已變更" in mail["subject"] and "不變" not in mail["body"]
    staff = [m["body"] for m in recording_mail_adapter.sent if "參觀預約已改期" in m["subject"]]
    assert staff and all("參觀時段：" in body and "原時段" not in body for body in staff)


async def test_broken_previous_slot_does_not_block_the_mail(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    booked = await book_slot(admin_client, public_client)
    await _run(db_session, recording_mail_adapter, app)
    recording_mail_adapter.sent.clear()
    await _reschedule(admin_client, booked["receipt_id"], await create_slot(admin_client, days_ahead=5))
    await db_session.execute(update(OutboxMessage).where(OutboxMessage.kind == "parent_visit_changed").values(
        payload={"campus_key": "yihua", "receipt_id": booked["receipt_id"], "previous_slot": {"id": str(uuid.uuid4()), "slot_date": None}}
    ))
    await db_session.commit()
    await _run(db_session, recording_mail_adapter, app)
    assert len(_parent_mails(recording_mail_adapter)) == 1


async def test_merging_a_change_does_not_race_the_sender(app, admin_client, public_client, db_session, recording_mail_adapter):
    """併入排隊中的變更信時，背景寄送不會拿走舊內容；已被拿走的那封不改，這次另排一封。"""
    booked = await book_slot(admin_client, public_client)
    await _run(db_session, recording_mail_adapter, app)
    await _reschedule(admin_client, booked["receipt_id"], await create_slot(admin_client, days_ahead=5))
    visit_id = uuid.UUID(booked["receipt_id"])

    async with app.state.session_factory() as sender, app.state.session_factory() as editor:
        await enqueue_parent_email(
            editor, await editor.get(VisitRequest, visit_id), PARENT_VISIT_CHANGED, change={"details": True}
        )
        claimed = []
        while (message := await claim_next(sender, "w")) is not None:
            claimed.append(message.kind)
        assert claimed and PARENT_VISIT_CHANGED not in claimed
        await sender.rollback()
        await editor.commit()

    async with app.state.session_factory() as sender, app.state.session_factory() as editor:
        while (message := await claim_next(sender, "w")) is not None and message.kind != PARENT_VISIT_CHANGED:
            pass
        assert message is not None and message.payload["details"] is True and "previous_slot" in message.payload
        visit = await editor.get(VisitRequest, visit_id)
        merging = asyncio.create_task(enqueue_parent_email(editor, visit, PARENT_VISIT_CHANGED, change={"new_link": True}))
        await asyncio.sleep(0.3)
        assert not merging.done()
        await sender.commit()
        await asyncio.wait_for(merging, 5)
        await editor.commit()

    first, second = sorted(await _queued_change(db_session), key=lambda payload: "new_link" in payload)
    assert "new_link" not in first and "previous_slot" in first
    assert second["new_link"] is True and "previous_slot" not in second


async def test_staff_cancel_mail_says_who_cancelled(app, admin_client, public_client, db_session, recording_mail_adapter):
    first = await book_slot(admin_client, public_client)
    second = await book_slot(admin_client, public_client, days_ahead=4, phone="0922333444", idempotency_key="second")
    await open_manage(public_client, first["manage_path"])
    await public_client.post(f"{API}/public/visit-manage/cancel", json={"visit_request_id": first["receipt_id"]})
    await admin_client.post(f"{API}/admin/visit-requests/{second['receipt_id']}/cancel", json={})
    await _run(db_session, recording_mail_adapter, app)

    def staff(receipt: str) -> str:
        return next(m["body"] for m in recording_mail_adapter.sent if receipt in m["body"] and "參觀預約已取消" in m["subject"])

    assert "取消方：家長取消" in staff(first["receipt_id"])
    assert "取消方：園方取消" in staff(second["receipt_id"])


def test_staff_reschedule_card_shows_the_previous_time():
    card = line_flex.staff_card(
        "參觀預約已改期", "義華校", when="1/8（五）10:00", previous_when="1/6（三）14:00", parent_name=None,
        receipt_id=None, url=None, kind="visit_request_rescheduled",
    )
    text = json.dumps(card, ensure_ascii=False)
    assert "原時段" in text and "1/6（三）14:00" in text and "改為" in text

"""停班停課（2026-10-14 規格 §3）：一天停課（可多校）、寄停課通知、停課日不受線上修改期限限制。"""
from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.booking.models import OutboxMessage, VisitException, VisitRequestEvent, VisitSlot
from app.common.timezones import today_local
from app.operations.models import AuditLogEntry
from app.workers.runner import process_outbox_batch
from tests.conftest import book_slot, create_slot, legacy_request, open_manage

pytestmark = pytest.mark.usefixtures("booking_consent")
API = "/api/website/v1"
ORIGIN = "https://www.ivy.example"


def _enable_smtp(app) -> None:
    app.state.settings.smtp_host = "smtp.example.invalid"
    app.state.settings.smtp_from = "noreply@ivy.example"


async def _close(client, day, campus_keys=("yihua",), *, dry_run=False, notify=True, reason="颱風停班停課"):
    return await client.post(
        f"{API}/admin/visit-closures",
        json={
            "closure_date": day if isinstance(day, str) else day.isoformat(),
            "campus_keys": list(campus_keys),
            "reason": reason,
            "notify_parents": notify,
            "dry_run": dry_run,
        },
    )


async def _day_closed_messages(db_session):
    return (
        await db_session.execute(select(OutboxMessage).where(OutboxMessage.kind == "parent_visit_day_closed"))
    ).scalars().all()


async def _run_outbox(db_session, app, adapter):
    return await process_outbox_batch(
        db_session, adapter, limit=50, admin_origin=ORIGIN, access_secret=app.state.settings.session_secret
    )


@pytest.mark.asyncio
async def test_dry_run_counts_without_writing(app, admin_client, public_client, db_session):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)

    response = await _close(admin_client, booked["slot_date"], dry_run=True)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["dry_run"] is True and body["parent_email_enabled"] is True
    assert body["campuses"] == [
        {
            "campus_key": "yihua",
            "already_closed": False,
            "closed_slots": 1,
            "confirmed_requests": 1,
            "with_email": 1,
            "notified": 1,
            "already_notified": 0,
            "no_email": 0,
            "with_line": 0,
        }
    ]
    assert (await db_session.scalar(select(VisitException.id))) is None
    assert await _day_closed_messages(db_session) == []
    slot = await db_session.get(VisitSlot, booked["slot_id"])
    assert slot.closed is False


@pytest.mark.asyncio
async def test_closure_closes_the_day_and_queues_one_notice_per_booking(app, admin_client, public_client, db_session):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)

    first = await _close(admin_client, booked["slot_date"])
    again = await _close(admin_client, booked["slot_date"], reason="颱風停班停課（延長）")

    assert first.status_code == 200, first.text
    assert first.json()["campuses"][0] | {"campus_key": "yihua"} == {
        "campus_key": "yihua",
        "already_closed": False,
        "closed_slots": 1,
        "confirmed_requests": 1,
        "with_email": 1,
        "notified": 1,
        "already_notified": 0,
        "no_email": 0,
        "with_line": 0,
    }
    second = again.json()["campuses"][0]
    assert second["already_closed"] is True
    assert second["closed_slots"] == 0
    assert second["notified"] == 0 and second["already_notified"] == 1

    db_session.expire_all()
    exception = (await db_session.execute(select(VisitException))).scalar_one()
    assert exception.reason == "颱風停班停課（延長）"
    slot = await db_session.get(VisitSlot, booked["slot_id"])
    assert slot.closed is True and slot.closed_source == "exception"
    messages = await _day_closed_messages(db_session)
    assert len(messages) == 1
    assert messages[0].payload == {
        "campus_key": "yihua",
        "receipt_id": booked["receipt_id"],
        "closure_date": booked["slot_date"],
        # 還沒寄出，換成後來改的原因（2026-12-24）；不多排一封。
        "reason": "颱風停班停課（延長）",
    }
    events = (
        await db_session.execute(select(VisitRequestEvent).where(VisitRequestEvent.event_type == "closure_notice"))
    ).scalars().all()
    assert len(events) == 1 and events[0].reason == "颱風停班停課"
    audits = (
        await db_session.execute(select(AuditLogEntry).where(AuditLogEntry.action == "visit_closure.create"))
    ).scalars().all()
    assert len(audits) == 2
    assert audits[0].metadata_json["notified"] + audits[1].metadata_json["notified"] == 1
    # 案件仍是已確認，列在待人工處理。
    detail = await admin_client.get(f"{API}/admin/visit-requests/{booked['receipt_id']}")
    assert detail.json()["status"] == "confirmed"
    attention = await admin_client.get(f"{API}/admin/visit-requests?needs_attention=true")
    assert booked["receipt_id"] in {row["id"] for row in attention.json()}


@pytest.mark.asyncio
async def test_case_detail_tells_whether_the_visit_day_is_closed(admin_client, public_client):
    """案件明細多回 day_closed（2026-12-22）：接待回電話時才知道那天休假。列表不帶，免得逐筆多查。"""
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    path = f"{API}/admin/visit-requests/{booked['receipt_id']}"
    assert (await admin_client.get(path)).json()["day_closed"] is False

    assert (await _close(admin_client, booked["slot_date"], notify=False)).status_code == 200

    assert (await admin_client.get(path)).json()["day_closed"] is True
    rows = (await admin_client.get(f"{API}/admin/visit-requests")).json()
    assert [row["id"] for row in rows] == [booked["receipt_id"]]
    assert "day_closed" not in rows[0]


@pytest.mark.asyncio
async def test_without_smtp_nothing_is_queued(app, admin_client, public_client, db_session):
    booked = await book_slot(admin_client, public_client, days_ahead=3)

    response = await _close(admin_client, booked["slot_date"])

    body = response.json()
    assert body["parent_email_enabled"] is False
    assert body["campuses"][0]["with_email"] == 1
    assert body["campuses"][0]["notified"] == 0
    assert await _day_closed_messages(db_session) == []


@pytest.mark.asyncio
async def test_bookings_without_email_are_left_for_phone_calls(app, admin_client, db_session):
    _enable_smtp(app)
    slot_id = await create_slot(admin_client, days_ahead=4)
    await legacy_request(db_session, status="confirmed", slot_id=slot_id, email=None)
    day = (today_local() + timedelta(days=4)).isoformat()

    response = await _close(admin_client, day)

    assert response.json()["campuses"][0]["no_email"] == 1
    assert response.json()["campuses"][0]["notified"] == 0


@pytest.mark.asyncio
async def test_several_campuses_at_once_and_scope(admin_client, minghua_client, db_session):
    day = today_local() + timedelta(days=2)
    both = await _close(admin_client, day, ("yihua", "minghua"))
    assert both.status_code == 200, both.text
    assert [c["campus_key"] for c in both.json()["campuses"]] == ["minghua", "yihua"]
    db_session.expire_all()
    assert {e.campus_key for e in (await db_session.execute(select(VisitException))).scalars()} == {"yihua", "minghua"}

    assert (await _close(minghua_client, day, ("yihua",))).status_code == 404
    assert (await _close(minghua_client, day, ("minghua",), dry_run=True)).status_code == 200


@pytest.mark.asyncio
async def test_closure_date_and_reason_are_validated(admin_client):
    yesterday = await _close(admin_client, today_local() - timedelta(days=1))
    assert yesterday.status_code == 422
    assert yesterday.json()["detail"]["code"] == "INVALID_CLOSURE_DATE"
    too_far = await _close(admin_client, today_local() + timedelta(days=61))
    assert too_far.json()["detail"]["code"] == "INVALID_CLOSURE_DATE"
    assert (await _close(admin_client, today_local(), reason="  ")).status_code == 422
    assert (await _close(admin_client, today_local(), ("yihua", "yihua"))).status_code == 422


@pytest.mark.asyncio
async def test_notice_mail_has_reason_and_link_and_the_parent_can_move_past_the_deadline(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    other_slot = await create_slot(admin_client, days_ahead=6, start_time="14:00:00", end_time="15:00:00")
    # 參觀在三天後；改成參觀前 14 天截止，線上本來已經不能改。
    config = (await admin_client.get(f"{API}/admin/booking-config/yihua")).json()
    patched = await admin_client.patch(
        f"{API}/admin/booking-config/yihua",
        json={"expected_version": config["version"], "mode": "slots", "parent_change_deadline_hours": 336},
    )
    assert patched.status_code == 200, patched.text
    before = await open_manage(public_client, booked["manage_path"])
    assert before["can_reschedule"] is False and before["day_closed"] is False
    await _close(admin_client, booked["slot_date"])
    await _run_outbox(db_session, app, recording_mail_adapter)

    # 預約成功信還排著就停課：只寄停課通知，不再多一封改寫成停課內容的預約成功信（2026-10-20 稽核）。
    assert len([m for m in recording_mail_adapter.sent if m["to"] == "parent@example.com"]) == 1
    mails = [m for m in recording_mail_adapter.sent if m["to"] == "parent@example.com" and "停課" in m["subject"]]
    assert len(mails) == 1
    assert mails[0]["subject"].startswith("【常春藤義華】參觀日停課，請改約時間：")
    body = mails[0]["body"]
    assert "因颱風停班停課，常春藤義華校這天停課" in body
    assert "前可以線上修改" not in body
    link = next(line for line in body.splitlines() if "#token=" in line)
    assert link.startswith(f"{ORIGIN}/visit/manage#token=")

    me = await open_manage(public_client, link.removeprefix(ORIGIN))
    assert me["day_closed"] is True
    assert me["change_deadline"] is None
    assert me["can_reschedule"] is True and me["can_cancel"] is True
    moved = await public_client.post(
        f"{API}/public/visit-manage/reschedule", json={"slot_id": other_slot, "visit_request_id": booked["receipt_id"]}
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["day_closed"] is False
    # 改到新場次後，原本的期限規則照常適用（新場次也在 14 天內）。
    assert moved.json()["can_reschedule"] is False
    attention = await admin_client.get(f"{API}/admin/visit-requests?needs_attention=true")
    assert booked["receipt_id"] not in {row["id"] for row in attention.json()}


@pytest.mark.asyncio
async def test_parent_can_cancel_a_closed_day_past_the_deadline(app, admin_client, public_client, db_session):
    booked = await book_slot(admin_client, public_client, days_ahead=2)
    config = (await admin_client.get(f"{API}/admin/booking-config/yihua")).json()
    await admin_client.patch(
        f"{API}/admin/booking-config/yihua",
        json={"expected_version": config["version"], "mode": "slots", "parent_change_deadline_hours": 336},
    )
    await open_manage(public_client, booked["manage_path"])
    blocked = await public_client.post(f"{API}/public/visit-manage/cancel", json={"visit_request_id": booked["receipt_id"]})
    assert blocked.json()["detail"]["code"] == "CHANGE_DEADLINE_PASSED"

    # 月曆上一般的「整天休假」也算停課日。
    holiday = await admin_client.post(
        f"{API}/admin/visit-schedule/yihua/exceptions", json={"exception_date": booked["slot_date"], "reason": "教師研習"}
    )
    assert holiday.status_code == 201

    cancelled = await public_client.post(f"{API}/public/visit-manage/cancel", json={"visit_request_id": booked["receipt_id"]})
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "cancelled"


@pytest.mark.asyncio
async def test_notice_is_skipped_when_the_parent_already_moved(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    other_slot = await create_slot(admin_client, days_ahead=6, start_time="14:00:00", end_time="15:00:00")
    await _close(admin_client, booked["slot_date"])
    await open_manage(public_client, booked["manage_path"])
    moved = await public_client.post(
        f"{API}/public/visit-manage/reschedule", json={"slot_id": other_slot, "visit_request_id": booked["receipt_id"]}
    )
    assert moved.status_code == 200, moved.text

    await _run_outbox(db_session, app, recording_mail_adapter)

    assert not [m for m in recording_mail_adapter.sent if "停課" in m["subject"]]
    db_session.expire_all()
    (message,) = await _day_closed_messages(db_session)
    assert message.status == "skipped"


async def _reopen(client, db_session, day) -> None:
    """取消停課：刪掉那天的休假。"""
    exception_id = await db_session.scalar(select(VisitException.id))
    removed = await client.delete(f"{API}/admin/visit-schedule/yihua/exceptions/{exception_id}")
    assert removed.status_code == 200, removed.text
    db_session.expire_all()


@pytest.mark.asyncio
async def test_closing_again_after_the_notice_was_skipped_notifies_the_parent(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    """2026-12-22：停課→通知還沒寄就取消停課（那封信略過）→同一天再停課。原本去重鍵還占著，家長收不到信，
    停課視窗卻寫「之前寄過」。"""
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    await _close(admin_client, booked["slot_date"])
    await _reopen(admin_client, db_session, booked["slot_date"])
    await _run_outbox(db_session, app, recording_mail_adapter)
    db_session.expire_all()
    (skipped,) = await _day_closed_messages(db_session)
    assert skipped.status == "skipped"
    assert not [m for m in recording_mail_adapter.sent if "停課" in m["subject"]]
    first_created_at = skipped.created_at

    preview = (await _close(admin_client, booked["slot_date"], dry_run=True)).json()["campuses"][0]
    assert (preview["notified"], preview["already_notified"]) == (1, 0)
    closed = (await _close(admin_client, booked["slot_date"], reason="颱風又來了")).json()["campuses"][0]
    assert (closed["notified"], closed["already_notified"]) == (1, 0)

    db_session.expire_all()
    (message,) = await _day_closed_messages(db_session)  # 沿用同一列，不會多一封
    assert (message.status, message.attempts, message.payload["reason"]) == ("pending", 0, "颱風又來了")
    assert message.created_at > first_created_at
    await _run_outbox(db_session, app, recording_mail_adapter)
    (mail,) = [m for m in recording_mail_adapter.sent if "停課" in m["subject"]]
    assert "颱風又來了" in mail["body"]

    # 已經寄出之後再按一次，照舊不重寄。
    again = (await _close(admin_client, booked["slot_date"])).json()["campuses"][0]
    assert (again["notified"], again["already_notified"]) == (0, 1)


@pytest.mark.asyncio
async def test_closing_again_requeues_a_notice_that_failed(app, admin_client, public_client, db_session):
    """寄送失敗（重試滿次數）的停課通知：再按一次停課會重新排入，不算「之前寄過」。"""
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    await _close(admin_client, booked["slot_date"])
    db_session.expire_all()
    (message,) = await _day_closed_messages(db_session)
    message.status, message.attempts, message.error_code = "failed", 5, "SMTP_ERROR"
    await db_session.commit()

    again = (await _close(admin_client, booked["slot_date"])).json()["campuses"][0]

    assert (again["notified"], again["already_notified"]) == (1, 0)
    db_session.expire_all()
    (message,) = await _day_closed_messages(db_session)
    assert (message.status, message.attempts, message.error_code) == ("pending", 0, None)


@pytest.mark.asyncio
async def test_manually_stopped_slot_on_a_day_off_needs_attention(admin_client, public_client, db_session):
    """先「停止申請」（已約的照常參觀），之後那天整天休假：已約的家長一樣不能來。"""
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    slot = (await admin_client.get(f"{API}/admin/visit-calendar?campus_key=yihua&date_from={booked['slot_date']}&date_to={booked['slot_date']}")).json()[0]
    stopped = await admin_client.patch(
        f"{API}/admin/slots/{booked['slot_id']}", json={"closed": True, "expected_version": slot["version"]}
    )
    assert stopped.status_code == 200, stopped.text
    attention = await admin_client.get(f"{API}/admin/visit-requests?needs_attention=true")
    assert booked["receipt_id"] not in {row["id"] for row in attention.json()}

    await _close(admin_client, booked["slot_date"], notify=False)

    attention = await admin_client.get(f"{API}/admin/visit-requests?needs_attention=true")
    assert booked["receipt_id"] in {row["id"] for row in attention.json()}
    db_session.expire_all()
    assert (await db_session.get(VisitSlot, booked["slot_id"])).closed_source == "manual"


@pytest.mark.asyncio
async def test_closure_with_notice_and_concurrent_reschedule_do_not_deadlock(
    app, admin_client, public_client, db_session, monkeypatch, caplog
):
    """停課（要寄通知）與後台改期同一筆預約同時進行不能死結（2026-10-22 稽核）。

    改期先鎖預約、再鎖新舊場次；舊的停課先由 add_exception 鎖當天場次，逐筆通知時才鎖預約
    → 互等，Postgres 中止其中一筆（500）。同步點讓改期鎖住預約後、鎖場次前先停，等停課
    在資料庫裡卡在鎖上才繼續。修正後停課先依 id 鎖當天預約再鎖場次，只會排在改期後面。"""
    import asyncio

    from sqlalchemy import text

    from app.booking import slot_service
    from app.booking.models import VisitRequest

    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    other_slot = await create_slot(admin_client, days_ahead=4)

    reschedule_has_visit = asyncio.Event()
    closure_waiting = asyncio.Event()
    original_get = slot_service.get_slot_for_update
    calls = 0

    async def get_with_barrier(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 1:
            reschedule_has_visit.set()
            await asyncio.wait_for(closure_waiting.wait(), 15)
        return await original_get(*args, **kwargs)

    monkeypatch.setattr(slot_service, "get_slot_for_update", get_with_barrier)
    reschedule = asyncio.create_task(admin_client.post(
        f"{API}/admin/visit-requests/{booked['receipt_id']}/reschedule",
        json={"new_slot_id": other_slot, "reason": "家長來電改期"},
    ))
    closure = None
    try:
        await asyncio.wait_for(reschedule_has_visit.wait(), 5)
        closure = asyncio.create_task(_close(admin_client, booked["slot_date"]))
        for _ in range(200):
            # 每次輪詢開新連線：同一條連線在交易裡看到的 pg_stat_activity 是固定的快照。
            async with app.state.engine.connect() as conn:
                waiting = await conn.scalar(text(
                    "SELECT count(*) FROM pg_stat_activity "
                    "WHERE datname = current_database() AND wait_event_type = 'Lock'"
                ))
            if waiting:
                break
            if closure.done():
                result = closure.result()
                raise AssertionError(f"停課沒有卡在鎖上就結束了：{result.status_code} {result.text}")
            await asyncio.sleep(0.05)
        assert waiting, "停課沒有卡在鎖上，測不到取鎖順序"
        closure_waiting.set()
        results = await asyncio.wait_for(asyncio.gather(reschedule, closure, return_exceptions=True), 20)
    finally:
        for task in (reschedule, closure):
            if task is not None and not task.done():
                task.cancel()
        await asyncio.gather(*(t for t in (reschedule, closure) if t is not None), return_exceptions=True)
    assert "deadlock detected" not in caplog.text.lower()
    assert all(not isinstance(r, BaseException) for r in results), results
    rescheduled, closed = results
    assert rescheduled.status_code == 200, rescheduled.text
    assert closed.status_code == 200, closed.text
    # 改期先完成：案件已在別天，停課那天沒有要通知的預約。
    assert closed.json()["campuses"][0]["confirmed_requests"] == 0
    slot_id = await db_session.scalar(select(VisitRequest.slot_id).where(VisitRequest.id == booked["receipt_id"]))
    assert str(slot_id) == other_slot

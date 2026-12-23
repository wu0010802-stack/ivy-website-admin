from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select, update

from app.booking.models import OutboxMessage, OutboxStatus, VisitRequest, VisitSlot
from app.notifications.models import NotificationInboxItem
from app.workers import lease_service
from app.workers.runner import process_outbox_batch
from tests.conftest import book_slot, create_slot, open_manage


# 預約表單要有已發布的同意文字（切 slots、官網送單）。
pytestmark = pytest.mark.usefixtures("booking_consent")


async def _book_and_get_id(admin_client, public_client):
    booked = await book_slot(admin_client, public_client)
    return booked["receipt_id"]


async def _created_message(db_session) -> OutboxMessage:
    """園方「新的參觀預約」那一筆（家長確認信不在此列）。"""
    result = await db_session.execute(
        select(OutboxMessage).where(OutboxMessage.kind == "visit_request_created")
    )
    return result.scalars().one()


@pytest.mark.asyncio
async def test_mail_failure_does_not_lose_request(
    admin_client, public_client, run_outbox_once, failing_mail_adapter, db_session
):
    from uuid import UUID

    receipt_id = await _book_and_get_id(admin_client, public_client)

    result = await run_outbox_once(failing_mail_adapter)
    # 園方一則（新的參觀預約）加家長確認信，寄信全數失敗。
    assert result["failed"] == 2

    request = await db_session.get(VisitRequest, UUID(receipt_id))
    assert request is not None
    assert request.status == "confirmed"  # 案件本身完全不受通知失敗影響


@pytest.mark.asyncio
async def test_failed_job_is_retried_and_succeeds_later(
    admin_client, public_client, run_outbox_once, failing_mail_adapter, recording_mail_adapter, db_session
):
    await _book_and_get_id(admin_client, public_client)

    first = await run_outbox_once(failing_mail_adapter)
    assert first["failed"] == 2

    # 還沒到 next_attempt_at，這時用好的 adapter 重跑也不該被認領到。
    message = await _created_message(db_session)
    assert message.status == OutboxStatus.PENDING.value
    assert message.attempts == 1
    assert message.next_attempt_at > datetime.now(timezone.utc)

    # 手動把 next_attempt_at 往前調，模擬時間到了（測試不用真的等 10 秒）。
    message.next_attempt_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    await db_session.commit()

    second = await run_outbox_once(recording_mail_adapter)
    assert second["sent"] == 1
    assert len(recording_mail_adapter.sent) == 1  # 只會有一份對應通知，不會重複

    await db_session.refresh(message)
    assert message.status == OutboxStatus.SENT.value


@pytest.mark.asyncio
async def test_max_attempts_marks_failed_for_manual_retry(
    admin_client, public_client, db_session, failing_mail_adapter
):
    await _book_and_get_id(admin_client, public_client)

    message = await _created_message(db_session)
    # 預約同時排了家長確認信。claim_next 只依 next_attempt_at
    # 排序，迴圈可能先認領到別筆；先把其他筆標成已寄出，測試只依賴目標這一筆。
    await db_session.execute(
        update(OutboxMessage).where(OutboxMessage.id != message.id).values(status=OutboxStatus.SENT.value)
    )
    await db_session.commit()

    for _ in range(lease_service.MAX_ATTEMPTS):
        message.next_attempt_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        await db_session.commit()
        await process_outbox_batch(db_session, failing_mail_adapter, limit=1)
        await db_session.refresh(message)

    assert message.status == OutboxStatus.FAILED.value
    assert message.attempts == lease_service.MAX_ATTEMPTS


@pytest.mark.asyncio
async def test_worker_crash_lease_recovers(admin_client, public_client, db_session, recording_mail_adapter):
    """模擬 worker 認領後沒有 ack 就當掉：租約過期後，另一個 worker
    應該能重新認領同一筆工作，不會卡死。"""
    await _book_and_get_id(admin_client, public_client)

    message = await lease_service.claim_next(db_session, worker_id="worker-crashed")
    assert message is not None
    await db_session.commit()

    # 模擬租約已過期（worker 當掉，沒有 ack 也沒有 fail）。
    message.leased_until = datetime.now(timezone.utc) - timedelta(seconds=1)
    await db_session.commit()

    reclaimed = await lease_service.claim_next(db_session, worker_id="worker-2")
    assert reclaimed is not None
    assert reclaimed.id == message.id
    await lease_service.ack(db_session, reclaimed)
    await db_session.commit()

    await db_session.refresh(message)
    assert message.status == OutboxStatus.SENT.value


@pytest.mark.asyncio
async def test_notification_inbox_scoped_by_campus(
    admin_client, minghua_client, public_client, run_outbox_once, recording_mail_adapter
):
    await _book_and_get_id(admin_client, public_client)
    await run_outbox_once(recording_mail_adapter)

    yihua_view = await admin_client.get("/api/website/v1/admin/notifications?campus_key=yihua")
    # 站內通知只有園方一則（新的參觀預約）；家長確認信只寄 Email，不進收件匣。
    assert [item["kind"] for item in yihua_view.json()] == ["visit_request_created"]

    minghua_view = await minghua_client.get("/api/website/v1/admin/notifications?campus_key=minghua")
    assert len(minghua_view.json()) == 0

    # minghua 沒有 yihua 的權限，查 yihua 的通知應該被擋。
    forbidden = await minghua_client.get("/api/website/v1/admin/notifications?campus_key=yihua")
    assert forbidden.status_code == 404


@pytest.mark.asyncio
async def test_inactive_user_excluded_from_recipients(
    admin_client, public_client, db_session, recording_mail_adapter, run_outbox_once
):
    from tests.conftest import _create_user
    from app.auth.models import Role

    other_admin = await _create_user(
        db_session, "other-super@ivy.example", "other-super-password-123", Role.SUPER_ADMIN
    )
    # 停權這個帳號
    me = await admin_client.get("/api/website/v1/admin/users")
    target = next(u for u in me.json() if u["email"] == "other-super@ivy.example")
    await admin_client.patch(
        f"/api/website/v1/admin/users/{target['id']}/active", json={"is_active": False}
    )

    await _book_and_get_id(admin_client, public_client)
    await run_outbox_once(recording_mail_adapter)

    recipients = [entry["to"] for entry in recording_mail_adapter.sent]
    assert "other-super@ivy.example" not in recipients
    assert "admin@ivy.example" in recipients


@pytest.mark.asyncio
async def test_notification_list_shows_visit_slot_and_parent_name_only(
    admin_client, public_client, db_session, run_outbox_once, recording_mail_adapter
):
    receipt_id = await _book_and_get_id(admin_client, public_client)
    await run_outbox_once(recording_mail_adapter)
    stored = await db_session.get(VisitRequest, uuid.UUID(receipt_id))
    slot = await db_session.get(VisitSlot, stored.slot_id)

    items = (await admin_client.get("/api/website/v1/admin/notifications?campus_key=yihua")).json()
    assert items
    for item in items:
        assert item["payload"]["receipt_id"] == receipt_id
        # 讀取時查出的參觀場次，只有日期時段。
        assert item["slot"] == {
            "slot_date": slot.slot_date.isoformat(),
            "start_time": slot.start_time.isoformat(),
            "end_time": slot.end_time.isoformat(),
        }
        # 2026-10-05 業主裁定通知顯示家長稱呼：讀取時查，不寫進 payload；電話照舊不放。
        assert item["parent_name"] == stored.parent_name
        assert stored.parent_name not in str(item["payload"])
        assert stored.phone not in str(item)

    # 匿名化之後不再對應到參觀日期，也不再有家長稱呼。
    await db_session.execute(
        update(VisitRequest).where(VisitRequest.id == stored.id).values(anonymized_at=datetime.now(timezone.utc))
    )
    await db_session.commit()
    items = (await admin_client.get("/api/website/v1/admin/notifications?campus_key=yihua")).json()
    assert all(item["slot"] is None for item in items)
    assert all(item["parent_name"] is None for item in items)


# ---- 取消與改期是誰做的（2026-12-22） ----


async def _done_by(client) -> list[tuple[str, str | None]]:
    """由舊到新的（種類, 誰做的）。"""
    items = (await client.get("/api/website/v1/admin/notifications?campus_key=yihua")).json()
    return [(item["kind"], item["done_by"]) for item in reversed(items)]


@pytest.mark.asyncio
async def test_notification_tells_who_rescheduled_and_that_the_parent_cancelled(
    admin_client, public_client, run_outbox_once, recording_mail_adapter
):
    booked = await book_slot(admin_client, public_client)
    case_id = booked["receipt_id"]
    second = await create_slot(admin_client, days_ahead=5)
    third = await create_slot(admin_client, days_ahead=6)
    await open_manage(public_client, booked["manage_path"])
    manage = "/api/website/v1/public/visit-manage"

    # 每一步都先送出通知，下面看到的順序就是發生的順序。
    await run_outbox_once(recording_mail_adapter)
    for client, path, body in (
        (public_client, f"{manage}/reschedule", {"visit_request_id": case_id, "slot_id": second}),
        (admin_client, f"/api/website/v1/admin/visit-requests/{case_id}/reschedule", {"new_slot_id": third}),
        (public_client, f"{manage}/cancel", {"visit_request_id": case_id}),
    ):
        response = await client.post(path, json=body)
        assert response.status_code == 200, response.text
        await run_outbox_once(recording_mail_adapter)

    assert await _done_by(admin_client) == [
        ("visit_request_created", None),
        ("visit_request_rescheduled", "parent"),
        ("visit_request_rescheduled", "staff"),
        ("visit_request_cancelled", "parent"),
    ]


@pytest.mark.asyncio
async def test_notification_tells_that_the_campus_cancelled(
    admin_client, public_client, run_outbox_once, recording_mail_adapter
):
    receipt_id = await _book_and_get_id(admin_client, public_client)
    cancelled = await admin_client.post(f"/api/website/v1/admin/visit-requests/{receipt_id}/cancel")
    assert cancelled.status_code == 200, cancelled.text
    await run_outbox_once(recording_mail_adapter)

    assert ("visit_request_cancelled", "staff") in await _done_by(admin_client)


@pytest.mark.asyncio
async def test_older_notifications_do_not_guess_who_did_it(admin_client, public_client, db_session):
    """以前的改期通知沒有記是誰、以前取消的案件沒有取消方：回 null，不猜。"""
    receipt_id = await _book_and_get_id(admin_client, public_client)
    await db_session.execute(
        update(VisitRequest)
        .where(VisitRequest.id == uuid.UUID(receipt_id))
        .values(status="cancelled", cancelled_at=datetime.now(timezone.utc), cancel_reason=None)
    )
    now = datetime.now(timezone.utc)
    db_session.add_all(
        NotificationInboxItem(
            id=uuid.uuid4(),
            campus_key="yihua",
            kind=kind,
            payload={"campus_key": "yihua", "receipt_id": receipt_id},
            created_at=now + timedelta(seconds=index),
        )
        for index, kind in enumerate(("visit_request_rescheduled", "visit_request_cancelled"))
    )
    await db_session.commit()

    assert await _done_by(admin_client) == [("visit_request_rescheduled", None), ("visit_request_cancelled", None)]


# ---- 全部標記已讀（POST /admin/notifications/read-all） ----

READ_ALL_PATH = "/api/website/v1/admin/notifications/read-all"


async def _add_inbox_items(db_session, campus_key: str, count: int, *, read: int = 0) -> list[NotificationInboxItem]:
    """直接寫入 count 則站內通知，其中前 read 則是已讀（read_at 為固定的舊時間）。"""
    now = datetime.now(timezone.utc)
    old_read_at = now - timedelta(days=1)
    items = [
        NotificationInboxItem(
            id=uuid.uuid4(),
            campus_key=campus_key,
            kind="visit_request_created",
            payload={"receipt_id": str(uuid.uuid4())},
            created_at=now - timedelta(seconds=index),
            read_at=old_read_at if index < read else None,
        )
        for index in range(count)
    ]
    db_session.add_all(items)
    await db_session.commit()
    return items


async def _unread_by_campus(db_session) -> dict[str, int]:
    db_session.expire_all()
    rows = await db_session.execute(
        select(NotificationInboxItem.campus_key, func.count())
        .where(NotificationInboxItem.read_at.is_(None))
        .group_by(NotificationInboxItem.campus_key)
    )
    return dict(rows.all())


@pytest.mark.asyncio
async def test_read_all_campus_admin_only_marks_own_campus(minghua_client, db_session):
    await _add_inbox_items(db_session, "minghua", 3, read=1)
    await _add_inbox_items(db_session, "yihua", 2)

    response = await minghua_client.post(READ_ALL_PATH)
    assert response.status_code == 200, response.text
    # 明華 3 則裡本來就有 1 則已讀，只算實際從未讀變已讀的 2 則。
    assert response.json() == {"updated": 2}
    # 別校的通知（沒有權限的範圍）一則都沒動。
    assert await _unread_by_campus(db_session) == {"yihua": 2}

    # 再按一次：已經全是已讀，不重複計數。
    again = await minghua_client.post(READ_ALL_PATH)
    assert again.status_code == 200
    assert again.json() == {"updated": 0}


@pytest.mark.asyncio
async def test_read_all_keeps_original_read_at_of_read_items(minghua_client, db_session):
    items = await _add_inbox_items(db_session, "minghua", 2, read=1)
    original = items[0].read_at

    assert (await minghua_client.post(READ_ALL_PATH)).json() == {"updated": 1}

    db_session.expire_all()
    rows = {item.id: item for item in (await db_session.execute(select(NotificationInboxItem))).scalars()}
    # 本來就已讀的不被覆寫成新時間。
    assert rows[items[0].id].read_at == original
    assert rows[items[1].id].read_at is not None and rows[items[1].id].read_at > original


@pytest.mark.asyncio
async def test_read_all_with_other_campus_key_is_denied_and_changes_nothing(minghua_client, db_session):
    await _add_inbox_items(db_session, "yihua", 2)
    await _add_inbox_items(db_session, "minghua", 1)

    # 沒有義華權限：照既有慣例（同單筆標記、通知列表）當作這個範圍不存在，回 404。
    denied = await minghua_client.post(f"{READ_ALL_PATH}?campus_key=yihua")
    assert denied.status_code == 404
    assert await _unread_by_campus(db_session) == {"yihua": 2, "minghua": 1}

    own = await minghua_client.post(f"{READ_ALL_PATH}?campus_key=minghua")
    assert own.status_code == 200
    assert own.json() == {"updated": 1}
    assert await _unread_by_campus(db_session) == {"yihua": 2}


@pytest.mark.asyncio
async def test_read_all_denied_for_reception_even_in_own_campus(app, db_session):
    from app.auth.models import Role
    from tests.conftest import _create_user, _logged_in_client

    await _create_user(db_session, "desk-readall@ivy.example", "desk-password-1234", Role.RECEPTION, ["yihua"])
    client = await _logged_in_client(app, "desk-readall@ivy.example", "desk-password-1234")
    try:
        await _add_inbox_items(db_session, "yihua", 2)
        # 已讀是全校共用的狀態，櫃台只看、不能標（與單筆標記一致）。
        assert (await client.post(READ_ALL_PATH)).status_code == 403
        assert (await client.post(f"{READ_ALL_PATH}?campus_key=yihua")).status_code == 403
        assert await _unread_by_campus(db_session) == {"yihua": 2}
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_read_all_denied_for_campus_admin_without_any_campus(app, db_session):
    from app.auth.models import Role
    from tests.conftest import _create_user, _logged_in_client

    await _create_user(db_session, "no-campus@ivy.example", "no-campus-password-123", Role.CAMPUS_ADMIN)
    client = await _logged_in_client(app, "no-campus@ivy.example", "no-campus-password-123")
    try:
        await _add_inbox_items(db_session, "yihua", 1)
        assert (await client.post(READ_ALL_PATH)).status_code == 403
        assert await _unread_by_campus(db_session) == {"yihua": 1}
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_read_all_super_admin_without_campus_key_marks_every_campus(admin_client, db_session):
    await _add_inbox_items(db_session, "yihua", 2)
    await _add_inbox_items(db_session, "minghua", 1)
    await _add_inbox_items(db_session, "renwu", 1, read=1)

    response = await admin_client.post(READ_ALL_PATH)
    assert response.status_code == 200, response.text
    assert response.json() == {"updated": 3}
    assert await _unread_by_campus(db_session) == {}


@pytest.mark.asyncio
async def test_read_all_super_admin_with_campus_key_marks_only_that_campus(admin_client, db_session):
    await _add_inbox_items(db_session, "yihua", 2)
    await _add_inbox_items(db_session, "minghua", 1)

    response = await admin_client.post(f"{READ_ALL_PATH}?campus_key=yihua")
    assert response.status_code == 200, response.text
    assert response.json() == {"updated": 2}
    assert await _unread_by_campus(db_session) == {"minghua": 1}


@pytest.mark.asyncio
async def test_read_all_covers_unread_beyond_the_list_limit(admin_client, db_session):
    """列表端點最多回最新 100 則；一次標完是資料庫裡全部未讀，不是只標畫面上那些。"""
    await _add_inbox_items(db_session, "yihua", 105)

    listed = await admin_client.get("/api/website/v1/admin/notifications?campus_key=yihua")
    assert len(listed.json()) == 100

    response = await admin_client.post(f"{READ_ALL_PATH}?campus_key=yihua")
    assert response.json() == {"updated": 105}
    assert await _unread_by_campus(db_session) == {}
    after = await admin_client.get("/api/website/v1/admin/notifications?campus_key=yihua")
    assert all(item["read_at"] is not None for item in after.json())

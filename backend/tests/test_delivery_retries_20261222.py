"""通知寄送的重試（2026-12-22）：服務中斷要撐幾小時、拒收照舊早點標失敗、一位收件人失敗不擋其他人。"""

from __future__ import annotations

import asyncio
import smtplib
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import select, update

from app.auth.models import Role
from app.booking.models import OutboxMessage, OutboxStatus
from app.notifications.delivery_errors import is_transient, most_retryable
from app.notifications.email_adapter import (
    EmailNotConfigured,
    ResendAuthError,
    ResendQuotaError,
    ResendRejectedError,
    ResendServerError,
)
from app.notifications.line import LinePushError, PnpNotSent, PnpRejected
from app.notifications.models import NotificationDelivery
from app.notifications.service import EXTERNAL_DELIVERY_STALE_AFTER
from app.workers import lease_service
from app.workers.runner import process_outbox_batch
from tests.conftest import _create_user, book_slot, create_slot
from tests.test_line_integrations_20261116 import API, _link, _run_outbox, fake_line  # noqa: F401 —— fake_line 是 fixture

pytestmark = pytest.mark.usefixtures("booking_consent")


@pytest.mark.parametrize(("error", "expected"), [
    (ResendServerError(503, "x"), True),
    (ResendQuotaError(429, "daily_quota_exceeded"), True),
    (ResendQuotaError(429, "rate_limit_exceeded"), True),
    # 當月額度用完要等下個月或升級方案，重試幾小時沒有用。
    (ResendQuotaError(429, "monthly_quota_exceeded"), False),
    (httpx.ConnectTimeout("x"), True),
    (httpx.ConnectError("x"), True),
    (TimeoutError(), True),
    (ConnectionRefusedError(), True),
    (smtplib.SMTPServerDisconnected("x"), True),
    (smtplib.SMTPConnectError(421, b"x"), True),
    (smtplib.SMTPDataError(451, b"greylisted"), True),
    (LinePushError("LINE_HTTP_500", status_code=500), True),
    (PnpNotSent("LINE_UNREACHABLE", unreachable=True), True),
    (ResendRejectedError(422, "x"), False),
    (ResendAuthError(401, "x"), False),
    (EmailNotConfigured("x"), False),
    (smtplib.SMTPRecipientsRefused({}), False),
    (smtplib.SMTPAuthenticationError(535, b"x"), False),
    (smtplib.SMTPDataError(550, b"x"), False),
    (LinePushError("LINE_HTTP_401", status_code=401), False),
    # 429 多半是這個月的則數用完：重試幾小時也不會好。
    (LinePushError("LINE_HTTP_429", status_code=429), False),
    (PnpRejected("LINE_HTTP_422"), False),
    (RuntimeError("程式錯誤"), False),
])
def test_which_failures_are_worth_waiting_for(error, expected):
    assert is_transient(error) is expected


def test_one_message_reports_the_failure_that_can_still_recover():
    rejected, down = ResendRejectedError(422, "x"), ResendServerError(503, "x")
    assert most_retryable([None, rejected, down]) is down
    assert most_retryable([None, rejected]) is rejected
    assert most_retryable([None, None]) is None


def test_waiting_hours_stays_inside_the_window_where_mail_is_still_sent():
    steps = lease_service._BACKOFF_SECONDS
    waits = [steps[min(n, len(steps) - 1)] for n in range(lease_service.MAX_TRANSIENT_ATTEMPTS - 1)]
    assert timedelta(hours=9) < timedelta(seconds=sum(waits)) < EXTERNAL_DELIVERY_STALE_AFTER / 2
    # 服務恢復後，最久半小時就會再試。
    assert max(waits) == 1800


class Mail:
    """send 依收件人決定要不要失敗。"""

    def __init__(self, failures: dict[str, Exception] | None = None, default: Exception | None = None) -> None:
        self.failures, self.default = failures or {}, default
        self.tried: list[str] = []
        self.sent: list[str] = []

    def send(self, *, to: str, subject: str, body: str) -> None:
        self.tried.append(to)
        error = self.failures.get(to, self.default)
        if error is not None:
            raise error
        self.sent.append(to)


async def _only(db_session, kind: str) -> OutboxMessage:
    await db_session.execute(update(OutboxMessage).where(OutboxMessage.kind != kind).values(status=OutboxStatus.SENT.value))
    await db_session.commit()
    return (await db_session.execute(select(OutboxMessage).where(OutboxMessage.kind == kind))).scalar_one()


async def _attempt(db_session, message: OutboxMessage, mail: Mail) -> None:
    message.next_attempt_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    await db_session.commit()
    await process_outbox_batch(db_session, mail, limit=1)
    await db_session.refresh(message)


async def test_staff_mail_survives_hours_of_outage(admin_client, public_client, db_session):
    await book_slot(admin_client, public_client)
    message = await _only(db_session, "visit_request_created")
    down = Mail(default=ResendServerError(503, "x"))
    for _ in range(lease_service.MAX_ATTEMPTS):
        await _attempt(db_session, message, down)
    assert (message.status, message.attempts) == (OutboxStatus.PENDING.value, lease_service.MAX_ATTEMPTS)
    assert message.next_attempt_at - datetime.now(timezone.utc) > timedelta(minutes=14)
    # 服務恢復後的下一次就寄出。
    up = Mail()
    await _attempt(db_session, message, up)
    assert message.status == OutboxStatus.SENT.value and up.sent


async def test_an_outage_that_never_ends_is_marked_failed(admin_client, public_client, db_session):
    await book_slot(admin_client, public_client)
    message = await _only(db_session, "visit_request_created")
    for attempt in range(1, lease_service.MAX_TRANSIENT_ATTEMPTS + 1):
        await _attempt(db_session, message, Mail(default=ResendServerError(503, "x")))
        expected = OutboxStatus.FAILED if attempt == lease_service.MAX_TRANSIENT_ATTEMPTS else OutboxStatus.PENDING
        assert (message.attempts, message.status) == (attempt, expected.value)


@pytest.mark.parametrize("error", [ResendRejectedError(422, "x"), smtplib.SMTPRecipientsRefused({}), httpx.ReadTimeout("x")])
async def test_one_refused_colleague_does_not_block_the_others(admin_client, public_client, db_session, error):
    for name in ("a-bad", "b-desk", "z-manager"):
        await _create_user(db_session, f"{name}@ivy.example", "retry-password-12345", Role.CAMPUS_ADMIN, ["yihua"])
    await book_slot(admin_client, public_client)
    message = await _only(db_session, "visit_request_created")
    mail = Mail({"a-bad@ivy.example": error})
    await _attempt(db_session, message, mail)
    assert {"b-desk@ivy.example", "z-manager@ivy.example"} <= set(mail.sent)
    assert message.status == OutboxStatus.PENDING.value and message.error_code == type(error).__name__
    # 重試只補沒成功的那一位，其他人不會收到第二封。
    again = Mail({"a-bad@ivy.example": error})
    await _attempt(db_session, message, again)
    assert again.tried == ["a-bad@ivy.example"]
    delivered = (await db_session.execute(
        select(NotificationDelivery.recipient_key).where(NotificationDelivery.channel == "email")
    )).scalars().all()
    assert "a-bad@ivy.example" not in delivered and "z-manager@ivy.example" in delivered


async def test_a_dead_mail_server_does_not_make_every_colleague_wait(admin_client, public_client, db_session):
    for name in ("a", "b", "c", "d"):
        await _create_user(db_session, f"{name}-desk@ivy.example", "retry-password-12345", Role.CAMPUS_ADMIN, ["yihua"])
    await book_slot(admin_client, public_client)
    message = await _only(db_session, "visit_request_created")
    mail = Mail(default=httpx.ConnectTimeout("x"))
    await _attempt(db_session, message, mail)
    assert len(mail.tried) == 2


OUTBOX = f"{API}/admin/notification-outbox"
PARENT_EMAIL = "parent@example.com"


async def test_still_retrying_message_is_listed_and_can_be_resent_at_once(admin_client, public_client, db_session):
    """服務中斷時同仁照樣第 8 分鐘就看得到、可以馬上重寄，不必等系統放棄（獨立審查 2026-12-22）。"""
    await book_slot(admin_client, public_client)
    message = await _only(db_session, "visit_request_created")
    down = Mail(default=ResendServerError(503, "x"))
    for _ in range(lease_service.MAX_ATTEMPTS - 1):
        await _attempt(db_session, message, down)
    assert (await admin_client.get(OUTBOX)).json()["total"] == 0
    await _attempt(db_session, message, down)
    page = (await admin_client.get(OUTBOX)).json()
    assert [(row["id"], row["status"]) for row in page["items"]] == [(str(message.id), "pending")] and page["total"] == 1
    summary = await admin_client.get(f"{API}/admin/dashboard")
    assert summary.json()["failed_notifications"] == 1, summary.text
    retried = await admin_client.post(f"{OUTBOX}/{message.id}/retry")
    assert retried.status_code == 200 and retried.json()["attempts"] == 0
    assert (await admin_client.get(OUTBOX)).json()["total"] == 0
    # 剛重新排入的不能再按一次。
    assert (await admin_client.post(f"{OUTBOX}/{message.id}/retry")).status_code == 409


async def test_new_parent_change_wakes_up_the_waiting_mail(admin_client, public_client, db_session):
    """變更信在等下一次重試時，園方重新產生連結：舊的作廢、另排一封馬上寄（舊連結已經失效）。
    不能沿用同一筆：試寄過的那封可能其實已被收下，同一把防重複鍵換了內容不會再送。"""
    booked = await book_slot(admin_client, public_client, email=PARENT_EMAIL)
    case = f"{API}/admin/visit-requests/{booked['receipt_id']}"
    slot = await create_slot(admin_client, days_ahead=5, start_time="09:00:00", end_time="09:30:00")
    assert (await admin_client.post(f"{case}/reschedule", json={"new_slot_id": slot})).status_code == 200
    message = await _only(db_session, "parent_visit_changed")
    for _ in range(lease_service.MAX_ATTEMPTS + 1):
        await _attempt(db_session, message, Mail(default=ResendServerError(503, "x")))
    assert message.next_attempt_at > datetime.now(timezone.utc) + timedelta(minutes=20)
    assert (await admin_client.post(f"{case}/access-link")).status_code == 200
    rows = (await db_session.scalars(
        select(OutboxMessage).where(OutboxMessage.kind == "parent_visit_changed").execution_options(populate_existing=True)
    )).all()
    assert {(row.id == message.id, row.status, row.attempts) for row in rows} == {
        (True, "skipped", lease_service.MAX_ATTEMPTS + 1), (False, "pending", 0),
    }
    mail = Mail()
    result = await process_outbox_batch(db_session, mail, limit=5, public_origin="https://ivy.example")
    assert mail.sent == [PARENT_EMAIL] and result["sent"] == 1
    # 還沒試寄過的那封照舊併進去，連改幾次也只寄一封。
    for _ in range(2):
        assert (await admin_client.post(f"{case}/access-link")).status_code == 200
    waiting = (await db_session.scalars(
        select(OutboxMessage.id).where(OutboxMessage.kind == "parent_visit_changed", OutboxMessage.status == "pending")
    )).all()
    assert len(waiting) == 1


async def test_parent_message_keeps_trying_when_only_one_channel_can_recover(
    app, fake_line, admin_client, public_client, db_session  # noqa: F811
):
    """Email 被拒收、LINE 只是暫時掛掉：照 LINE 的算，不能因為 Email 先失敗就只試 5 次。"""
    app.state.settings.smtp_host, app.state.settings.smtp_from = "smtp.example.invalid", "noreply@ivy.example"
    booked = await _link(app, admin_client, public_client, email=PARENT_EMAIL)
    fake_line.push_status = [500] * 5
    await _run_outbox(app, db_session, Mail({PARENT_EMAIL: ResendRejectedError(422, "x")}))
    message = (await db_session.execute(
        select(OutboxMessage)
        .where(OutboxMessage.kind == "parent_visit_booked", OutboxMessage.visit_request_id == uuid.UUID(booked["receipt_id"]))
        .execution_options(populate_existing=True)
    )).scalar_one()
    assert (message.status, message.attempts, message.error_code) == ("pending", 1, "LinePushError")


@pytest.mark.parametrize(("minutes", "cancelled", "requeued", "mailed"), [
    (5, True, False, True), (40, True, False, False), (40, False, False, True),
    # 恢復後同仁按「全部重新寄送」也一樣。
    (40, True, True, False), (40, False, True, True),
])
async def test_late_new_booking_notice_is_dropped_once_the_visit_is_cancelled(
    admin_client, public_client, db_session, minutes, cancelled, requeued, mailed
):
    """服務中斷很久後才恢復：已經取消的案件不再補一則「新的參觀預約」，排在「已取消」後面會像又有一筆。"""
    booked = await book_slot(admin_client, public_client)
    if cancelled:
        response = await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/cancel", json={"reason": "家長來電取消"})
        assert response.status_code == 200, response.text
    message = await _only(db_session, "visit_request_created")
    message.created_at = datetime.now(timezone.utc) - timedelta(minutes=minutes)
    if requeued:
        lease_service.requeue(message)
    await db_session.commit()
    mail = Mail()
    await _attempt(db_session, message, mail)
    assert message.status == OutboxStatus.SENT.value
    assert bool(mail.sent) is mailed


async def test_two_closed_slots_at_the_same_time_cannot_both_reopen(admin_client, db_session):
    """兩場同一開始時間的關閉場次同時按恢復：只有一場成功（先鎖預約設定列）。"""
    from datetime import time

    from app.booking.models import VisitSlot
    from app.common.timezones import today_local

    slots = [
        VisitSlot(
            id=uuid.uuid4(), campus_key="yihua", slot_date=today_local() + timedelta(days=3), start_time=time(9, 0), end_time=time(9, end),
            capacity=1, closed=True, closed_source="manual", created_at=datetime.now(timezone.utc),
        )
        for end in (30, 45)
    ]
    db_session.add_all(slots)
    await db_session.commit()
    ids = [(slot.id, slot.version) for slot in slots]
    responses = await asyncio.gather(*(
        admin_client.patch(f"{API}/admin/slots/{slot_id}", json={"closed": False, "expected_version": version}) for slot_id, version in ids
    ))
    assert sorted(response.status_code for response in responses) == [200, 409]

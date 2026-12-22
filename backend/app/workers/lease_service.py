from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, or_, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.booking.models import OutboxMessage, OutboxStatus

DEFAULT_LEASE_SECONDS = 60
# 重試也一樣的失敗（拒收、金鑰失效）：5 次、約 8 分鐘就標失敗，同仁早點看得到。
MAX_ATTEMPTS = 5
# 暫時性的失敗（服務掛掉、連不上、當日寄信額度用完，notifications/delivery_errors.py）：25 次、約 10 小時才放棄（2026-12-22）。
# 原本一律 5 次，最後那格 900 秒其實永遠用不到，服務中斷超過 8 分鐘家長確認信就停在失敗。
# 間隔最長 30 分鐘：服務恢復後半小時內就會送出，不會再乾等幾個小時。試滿 MAX_ATTEMPTS 次還沒送出的，不管會不會再自動試，
# 都列進「寄送失敗」（undelivered_condition），同仁照樣第 8 分鐘就看得到、可以馬上重寄。
# 總時長要短於 notifications/service.py 的 EXTERNAL_DELIVERY_STALE_AFTER（24 小時），LINE 與 Resend 的防重複鍵也只保 24 小時。
MAX_TRANSIENT_ATTEMPTS = 25
_BACKOFF_SECONDS = [10, 30, 60, 300, 900, 1800]  # 第 n 次失敗後等多久，之後都等最後一格
_DISPATCH_LOCK_KEY = "ivy-website-outbox-dispatch"
logger = logging.getLogger("app.outbox")


@asynccontextmanager
async def exclusive_dispatch(engine: AsyncEngine) -> AsyncIterator[AsyncSession | None]:
    """用送通知的同一條連線持鎖，跨各管道的 commit 仍維持互斥。"""
    params = {"key": _DISPATCH_LOCK_KEY}
    async with engine.connect() as conn:
        try:
            acquired = await conn.scalar(text("SELECT pg_try_advisory_lock(hashtext(:key))"), params)
            await conn.commit()
        except BaseException:
            # 查詢送出後若被取消，這條連線也可能已經持鎖。
            await asyncio.shield(conn.invalidate())
            raise
        if not acquired:
            yield None
            return
        try:
            async with AsyncSession(bind=conn, expire_on_commit=False) as db:
                yield db
        finally:
            if not conn.invalidated:
                try:
                    await conn.execute(text("SELECT pg_advisory_unlock(hashtext(:key))"), params)
                except BaseException as exc:
                    # 解鎖狀態不明的連線不能還給 pool。
                    await asyncio.shield(conn.invalidate())
                    if not isinstance(exc, Exception):
                        raise
                    logger.warning("通知工作解鎖失敗，已關閉連線", exc_info=True)


Lease = tuple[str | None, datetime | None]


def lease_identity(message: OutboxMessage) -> Lease:
    return message.leased_by, message.leased_until


async def _owns_lease(db: AsyncSession, message: OutboxMessage, lease: Lease | None) -> bool:
    expected = lease if lease is not None else lease_identity(message)
    result = await db.execute(
        select(OutboxMessage.leased_by, OutboxMessage.leased_until)
        .where(OutboxMessage.id == message.id, OutboxMessage.status == OutboxStatus.LEASED.value)
        .with_for_update()
    )
    return expected[0] is not None and expected[1] is not None and result.one_or_none() == expected


async def claim_next(db: AsyncSession, worker_id: str) -> OutboxMessage | None:
    """認領一筆該處理的工作：本來就是 pending 且到了 next_attempt_at，
    或者是被別的 worker 租走但租約已過期（worker crash 沒 ack，租約
    到期後視為可以被重新認領——這是 worker crash 後恢復的機制）。"""
    now = datetime.now(timezone.utc)
    result = await db.execute(
        select(OutboxMessage)
        .where(
            OutboxMessage.next_attempt_at <= now,
            (
                (OutboxMessage.status == OutboxStatus.PENDING.value)
                | (
                    (OutboxMessage.status == OutboxStatus.LEASED.value)
                    & (OutboxMessage.leased_until < now)
                )
            ),
        )
        .order_by(OutboxMessage.next_attempt_at)
        .limit(1)
        .with_for_update(skip_locked=True)
        # 同一個 session 裡先前載入過的舊值（例如後台剛重新排入、重試次數
        # 已歸零）不能沿用，認領時一律以資料庫為準。
        .execution_options(populate_existing=True)
    )
    message = result.scalar_one_or_none()
    if message is None:
        return None

    message.status = OutboxStatus.LEASED.value
    message.leased_by = worker_id
    message.leased_until = now + timedelta(seconds=DEFAULT_LEASE_SECONDS)
    await db.flush()
    return message


async def ack(db: AsyncSession, message: OutboxMessage, *, lease: Lease | None = None) -> bool:
    if not await _owns_lease(db, message, lease):
        return False
    message.status = OutboxStatus.SENT.value
    message.sent_at = datetime.now(timezone.utc)
    message.leased_by = None
    message.leased_until = None
    message.error_code = None
    await db.flush()
    return True


async def fail(
    db: AsyncSession, message: OutboxMessage, error_code: str, *, transient: bool = False, lease: Lease | None = None
) -> bool:
    if not await _owns_lease(db, message, lease):
        return False
    message.attempts += 1
    message.error_code = error_code
    message.leased_by = None
    message.leased_until = None
    if message.attempts >= (MAX_TRANSIENT_ATTEMPTS if transient else MAX_ATTEMPTS):
        message.status = OutboxStatus.FAILED.value
    else:
        message.status = OutboxStatus.PENDING.value
        backoff_index = min(message.attempts - 1, len(_BACKOFF_SECONDS) - 1)
        message.next_attempt_at = datetime.now(timezone.utc) + timedelta(
            seconds=_BACKOFF_SECONDS[backoff_index]
        )
    await db.flush()
    return True


async def skip(db: AsyncSession, message: OutboxMessage, *, lease: Lease | None = None) -> bool:
    """提醒到寄送當下已不適用（例如已改期、已取消）：不寄、不算失敗。"""
    if not await _owns_lease(db, message, lease):
        return False
    message.status = OutboxStatus.SKIPPED.value
    message.leased_by = None
    message.leased_until = None
    message.error_code = None
    await db.flush()
    return True


def still_retrying_condition():
    """試過 MAX_ATTEMPTS 次還沒送出、之後還會自動再試的（對方服務中斷）。"""
    return and_(OutboxMessage.status == OutboxStatus.PENDING.value, OutboxMessage.attempts >= MAX_ATTEMPTS)


def undelivered_condition():
    """算「寄送失敗」的：已經放棄的，加上還在自動重試的。清單、總覽的數字、重新寄送都用這一個。"""
    return or_(OutboxMessage.status == OutboxStatus.FAILED.value, still_retrying_condition())


def is_undelivered(message: OutboxMessage) -> bool:
    return message.status == OutboxStatus.FAILED.value or (
        message.status == OutboxStatus.PENDING.value and message.attempts >= MAX_ATTEMPTS
    )


def requeue(message: OutboxMessage, now: datetime | None = None) -> None:
    """把寄送失敗（undelivered_condition）的訊息重新排入：重試次數歸零、清錯誤碼，
    下一輪定期工作就會認領。已送達的管道與收件人記在
    notification_deliveries，重送時會略過——站內通知不會多一則、LINE 群組
    不會再推一次，只補寄還沒寄成功的信。"""
    now = now or datetime.now(timezone.utc)
    message.status = OutboxStatus.PENDING.value
    message.attempts = 0
    message.error_code = None
    message.next_attempt_at = now
    message.requeued_at = now
    message.leased_by = None
    message.leased_until = None

"""停班停課（2026-10-14 規格 §3）：把一天設成休假日（可一次好幾校），再請已約的家長
用修改連結自己改約或取消。

已約的預約不自動取消（同既有休假規則）：有 Email 而且正式站有設寄信時排一封停課通知
（去重鍵：預約＋日期，同一筆同一天只寄一次）；沒有 Email 的照舊列在「待人工處理」由
櫃台來電。停課日家長不受線上修改期限限制（parent_policy.day_closed）。"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.booking import access_service, history, schedule_service, slot_service, workflow_service
from app.booking.history import Actor
from app.booking.models import OutboxMessage, OutboxStatus, VisitException, VisitRequest, VisitRequestStatus, VisitSlot
from app.notifications import line_parent
from app.notifications.models import NotificationDelivery
from app.booking.outbox import (
    DAY_CLOSED_RESENDABLE, PARENT_VISIT_BOOKED, PARENT_VISIT_CHANGED, day_closed_dedupe_key, enqueue_day_closed_email, update_day_closed_reason,
)

CLOSURE_NOTICE_EVENT = "closure_notice"


@dataclass
class CampusClosureResult:
    campus_key: str
    # 動手前那天就已經是休假日（這次只更新原因、補寄通知）。
    already_closed: bool = False
    # 這次關掉的場次（dry run：會關掉的）。
    closed_slots: int = 0
    # 那天已確認、要來參觀的預約。
    confirmed_requests: int = 0
    with_email: int = 0
    # 這次排入的停課通知（dry run：會排入的）。
    notified: int = 0
    # 之前已經排過停課通知、這次不重寄的。
    already_notified: int = 0
    # 沒有 Email、要櫃台來電的。
    no_email: int = 0
    # 沒有 Email、但綁了 LINE 通知（這校有開家長 LINE 通知，2026-11-16）：停課通知走 LINE，不必來電。
    with_line: int = 0


async def _confirmed_visits(db: AsyncSession, campus_key: str, day: date) -> list[VisitRequest]:
    """那天要來參觀的預約（已確認）。停課時 add_exception 會關掉那天所有場次，所以不看
    關閉來源：先停止申請、之後整天休假的場次，已約的家長一樣不能來（同
    attention.needs_attention_condition）；dry run 時場次還沒關，數字也一樣。"""
    result = await db.execute(
        select(VisitRequest)
        .options(selectinload(VisitRequest.slot))
        .join(VisitSlot, VisitRequest.slot_id == VisitSlot.id)
        .where(
            VisitSlot.campus_key == campus_key,
            VisitSlot.slot_date == day,
            slot_service.awaiting_visit_condition(),
        )
        .order_by(VisitRequest.id)
    )
    return list(result.scalars())


async def _notified_ids(db: AsyncSession, visits: list[VisitRequest], day: date) -> set[uuid.UUID]:
    """已經通知過（或還排著）的預約。被略過、寄送失敗的不算（2026-12-22）：停課取消後同一天再停課，
    家長沒收到過信，不能顯示「之前寄過」；enqueue_day_closed_email 會把那一列重新排入。"""
    if not visits:
        return set()
    keys = {day_closed_dedupe_key(v.id, day): v.id for v in visits}
    result = await db.execute(
        select(OutboxMessage.dedupe_key).where(
            OutboxMessage.dedupe_key.in_(list(keys)),
            OutboxMessage.status.not_in(DAY_CLOSED_RESENDABLE),
        )
    )
    return {keys[key] for key in result.scalars()}


async def notified_visits(db: AsyncSession, campus_key: str, day: date) -> list[VisitRequest]:
    """家長已經收到那天停課消息、預約仍是已確認的案件（依場次時間）。有一個管道送到就算收到；還排著沒寄出的
    不算：取消休假後送出前會再查一次休假，不會寫停課。

    停課通知以外，休假建立之後才寄出的預約成功信、變更信也會改寫成停課內容（notifications.service），一併算。"""
    visits = await _confirmed_visits(db, campus_key, day)
    closed_at = await db.scalar(
        select(VisitException.created_at).where(
            VisitException.campus_key == campus_key, VisitException.exception_date == day
        )
    )
    if not visits or closed_at is None:
        return []
    delivered = exists().where(NotificationDelivery.outbox_message_id == OutboxMessage.id)
    notice = and_(
        OutboxMessage.dedupe_key.in_([day_closed_dedupe_key(visit.id, day) for visit in visits]),
        or_(OutboxMessage.status == OutboxStatus.SENT.value, delivered),
    )
    rewritten = and_(
        OutboxMessage.visit_request_id.in_([visit.id for visit in visits]),
        OutboxMessage.kind.in_((PARENT_VISIT_BOOKED, PARENT_VISIT_CHANGED)),
        or_(
            and_(OutboxMessage.status == OutboxStatus.SENT.value, OutboxMessage.sent_at >= closed_at),
            delivered.where(NotificationDelivery.created_at >= closed_at),
        ),
    )
    told = set(await db.scalars(select(OutboxMessage.visit_request_id).where(or_(notice, rewritten))))
    return sorted(
        (visit for visit in visits if visit.id in told), key=lambda visit: (visit.slot.start_time, visit.created_at)
    )


async def close_day(
    db: AsyncSession,
    campus_key: str,
    day: date,
    reason: str,
    *,
    actor_id: uuid.UUID,
    notify: bool,
    secret: str,
    dry_run: bool,
    email_enabled: bool = True,
    line_account: str | None = None,
    notify_line: bool = False,
) -> CampusClosureResult:
    """一校停課。notify＝要寄信（呼叫端已確認正式站有設寄信）；email_enabled＝正式站有沒有設寄信；
    line_account＝這校的家長 LINE 通知帳號（沒開是 None）；notify_line＝這次要推 LINE。呼叫端負責 commit 與操作紀錄。

    分類（2026-11-16）：有 Email 而且有設寄信→with_email；否則綁了 LINE→with_line（停課通知走 LINE、不必來電）；
    否則有 Email（正式站沒設寄信）→with_email（後台會算進要來電）；都沒有→no_email。with_line 不看這次勾不勾
    通知，後台才知道取消勾選後有幾位要改成來電。"""
    out = CampusClosureResult(campus_key=campus_key)
    existing = await db.scalar(
        select(VisitException.id).where(
            VisitException.campus_key == campus_key, VisitException.exception_date == day
        )
    )
    out.already_closed = existing is not None
    if dry_run:
        out.closed_slots = (
            await db.scalar(
                select(func.count())
                .select_from(VisitSlot)
                .where(VisitSlot.campus_key == campus_key, VisitSlot.slot_date == day, VisitSlot.closed.is_(False))
            )
        ) or 0
    else:
        if notify or notify_line:
            # 只推 LINE 時也一樣（2026-12-24）：下面逐筆通知會鎖預約列；改期是先鎖預約、再鎖場次。先依 id 鎖住當天的預約
            # 再讓 add_exception 鎖場次，兩邊同一個順序，同時改約時才不會互鎖成死結。
            await db.execute(
                select(VisitRequest.id)
                .join(VisitSlot, VisitRequest.slot_id == VisitSlot.id)
                .where(
                    VisitSlot.campus_key == campus_key,
                    VisitSlot.slot_date == day,
                    slot_service.awaiting_visit_condition(),
                )
                .order_by(VisitRequest.id)
                .with_for_update(of=VisitRequest)
            )
        _, out.closed_slots, _ = await schedule_service.add_exception(db, campus_key, day, reason, actor_id)
    visits = await _confirmed_visits(db, campus_key, day)

    out.confirmed_requests = len(visits)
    notified_before = await _notified_ids(db, visits, day)
    if notified_before and not dry_run:
        # 還沒寄出的停課通知換成這次的原因（2026-12-24）：原因打錯馬上改，家長才不會收到舊的。
        await update_day_closed_reason(db, sorted(notified_before), day=day, reason=reason)
    linked = (
        await line_parent.linked_visit_ids(db, [visit.id for visit in visits], line_account)
        if line_account is not None
        else set()
    )
    actor = Actor.staff(actor_id)
    for visit in visits:
        on_line = visit.id in linked
        if visit.email and email_enabled:
            out.with_email += 1
            reachable = notify or (notify_line and on_line)
        elif on_line:
            out.with_line += 1
            reachable = notify_line
        elif visit.email:
            out.with_email += 1
            reachable = notify
        else:
            out.no_email += 1
            continue
        if not reachable:
            continue
        if visit.id in notified_before:
            out.already_notified += 1
            continue
        if dry_run:
            out.notified += 1
            continue
        # 上面讀到的狀態沒上鎖：家長正好同時取消的話，取消會撤銷連結並先提交，這裡再發
        # 連結就會讓已結案的案件留著一條有效的修改連結。鎖住案件列重讀，已不是已確認就跳過
        # （visits 依 id 排序，鎖的順序固定）。
        await workflow_service.lock_status(db, visit)
        if visit.status != VisitRequestStatus.CONFIRMED.value:
            continue
        if not await enqueue_day_closed_email(db, visit, day=day, reason=reason):
            out.already_notified += 1
            continue
        # 信裡要放得進修改連結：沒有可重算的連結就發一條（舊的隨機連結會換新並記歷程）。
        await access_service.ensure_access_token(db, visit.id, secret=secret, slot=visit.slot, actor=actor)
        history.record_event(
            db, visit.id, CLOSURE_NOTICE_EVENT, actor=actor, after={"date": day.isoformat()}, reason=reason
        )
        out.notified += 1
    await db.flush()
    return out


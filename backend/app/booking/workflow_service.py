from __future__ import annotations

import uuid
from dataclasses import dataclass
from dataclasses import field as dataclass_field
from datetime import datetime, timedelta, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from sqlalchemy import func, select

from app.booking import access_service, history, slot_service
from app.booking.exceptions import DuplicateBooking, InvalidTransition, SlotClosed, SlotFull, SlotNotFound
from app.booking.export_labels import status_label
from app.booking.history import PARENT, SYSTEM, Actor
from app.booking.models import VisitContactNote, VisitRequest, VisitRequestEvent, VisitRequestStatus, VisitSlot
from app.booking.outbox import (
    PARENT_VISIT_CANCELLED,
    PARENT_VISIT_CHANGED,
    enqueue_email_changed_notice,
    enqueue_outbox,
    enqueue_parent_email,
)
from app.common.timezones import today_local
from app.operations import analytics_service
from app.operations.models import CANCEL_REASON_PARENT, AnalyticsEventType

__all__ = ["PARENT", "SYSTEM", "Actor", "DuplicateBooking", "InvalidTransition", "SlotClosed", "SlotFull", "SlotNotFound"]


def record_event(
    db: AsyncSession,
    visit_request_id: uuid.UUID,
    event_type: str,
    *,
    actor: Actor | None = None,
    before: dict | None = None,
    after: dict | None = None,
    reason: str | None = None,
) -> None:
    """給路由層記錄歷程（例如人工補登關聯舊案）。"""
    history.record_event(
        db, visit_request_id, event_type, actor=actor, before=before, after=after, reason=reason
    )


def _resolver_id(actor: Actor | None) -> uuid.UUID | None:
    return actor.user_id if actor is not None else None


async def _lock_status(db: AsyncSession, visit_request: VisitRequest) -> None:
    """鎖住案件列後重讀狀態。家長取消與園方結案可能同時發生；只用請求
    最初讀到的狀態判斷，較晚提交的一方會覆寫另一方已寫入的終態。"""
    await db.refresh(
        visit_request,
        attribute_names=["status", "slot_id"],
        with_for_update=True,
    )


# 路由層要先鎖案件、再鎖其他列時用同一把鎖。
lock_status = _lock_status


async def _close(
    db: AsyncSession,
    visit_request: VisitRequest,
    event_type: str,
    *,
    before: dict,
    actor: Actor | None,
    reason: str | None = None,
    after_extra: dict | None = None,
) -> None:
    """結案的共同收尾：撤銷家長連結、寫歷程。"""
    await access_service.revoke_access_for_visit_request(db, visit_request.id)
    history.record_event(
        db,
        visit_request.id,
        event_type,
        actor=actor,
        before=before,
        after={"status": visit_request.status, **(after_extra or {})},
        reason=reason,
    )


def _details_change(link_reset: bool) -> dict:
    """改資料的變更信要寫什麼（outbox.enqueue_parent_email 的 change）。"""
    return {"details": True, **({"new_link": True} if link_reset else {})}


def _by_parent(actor: Actor | None) -> bool:
    """家長自己的動作（官網修改頁、LINE 一對一）：家長通知的通知型訊息要套每案每日上限（outbox.enqueue_parent_email）。"""
    return actor is not None and actor.source in (PARENT.source, Actor.line_parent().source)


async def cancel(
    db: AsyncSession,
    visit_request: VisitRequest,
    *,
    actor: Actor | None = None,
    reason: str | None = None,
    requested_by_parent: bool = False,
) -> VisitRequest:
    """requested_by_parent：家長來電說不來、由同仁代按。取消原因記家長；操作者仍是同仁。

    取消是冪等的：已經是 cancelled 就直接回傳，不重複寫事件、
    不會因為重試而「重複釋放」名額（名額本來就是即時算出來的，
    不是可變計數器）。"""
    await _lock_status(db, visit_request)
    if visit_request.status == VisitRequestStatus.CANCELLED.value:
        return visit_request
    if visit_request.status in (VisitRequestStatus.NO_SHOW.value, VisitRequestStatus.COMPLETED.value):
        raise InvalidTransition(f"這筆案件現在是「{status_label(visit_request.status)}」，不能取消")

    before = await history.state_of(db, visit_request)
    visit_request.status = VisitRequestStatus.CANCELLED.value
    visit_request.cancelled_at = datetime.now(timezone.utc)
    reason_code = CANCEL_REASON_PARENT if requested_by_parent else analytics_service.cancel_reason(actor)
    visit_request.cancel_reason = reason_code
    await _close(db, visit_request, "cancelled", before=before, actor=actor, reason=reason)
    enqueue_outbox(
        db,
        visit_request.id,
        "visit_request_cancelled",
        {"campus_key": visit_request.campus_key, "receipt_id": str(visit_request.id)},
    )
    slot = await history.load_slot(db, visit_request.slot_id)
    # 場次已經開始才補按取消的，是園方在整理紀錄，不再寄信給家長。
    if slot is not None and not slot_service.has_started(slot):
        await enqueue_parent_email(db, visit_request, PARENT_VISIT_CANCELLED, by_parent=_by_parent(actor))
    await analytics_service.record_cancelled(db, visit_request, reason=reason_code)
    await db.flush()
    return visit_request


async def _require_visit_started(db: AsyncSession, visit_request: VisitRequest, message: str) -> None:
    """未到場／完成會保留這一場的名額（規格 225 防止歷史時段重新出售），所以
    只能用在已經開始的場次。提早按下去，未來那一場的名額就被永久占住、案件
    也改不回來；家長事先說不來要走取消。"""
    slot = await history.load_slot(db, visit_request.slot_id)
    if slot is not None and not slot_service.has_started(slot):
        raise InvalidTransition(message)


async def mark_no_show(
    db: AsyncSession, visit_request: VisitRequest, *, actor: Actor | None = None
) -> VisitRequest:
    """規格 225：未到場仍占著這一格名額，不會釋出給別人。"""
    await _lock_status(db, visit_request)
    if visit_request.status != VisitRequestStatus.CONFIRMED.value:
        raise InvalidTransition("只有已確認的案件可以標記未到場")
    await _require_visit_started(
        db, visit_request, "參觀時段開始後才能標記未到場；家長事先說不來，請改用取消預約"
    )
    before = await history.state_of(db, visit_request)
    visit_request.status = VisitRequestStatus.NO_SHOW.value
    await _close(db, visit_request, "no_show", before=before, actor=actor)
    await db.flush()
    return visit_request


def arrives_early(slot: VisitSlot | None) -> bool:
    """場次還沒開始，家長就到了。路由在鎖內用鎖內讀到的場次判斷一次，稽核動作與
    歷程用同一個答案。"""
    return slot is not None and not slot_service.has_started(slot)


async def mark_completed(
    db: AsyncSession,
    visit_request: VisitRequest,
    *,
    actor: Actor | None = None,
    admissions_enabled: bool = False,
    early: bool = False,
) -> VisitRequest:
    """規格 225：完成參觀後名額仍算已使用。

    提早到（early，2026-10-12 使用者裁定；呼叫端先用 arrives_early 判斷）：不等場次
    開始。約的是今天就保留場次；約的是之後的日子就不再掛場次、釋出那一場的名額，招生
    訪視的參觀日期因此是今天。原本的場次留在歷程的 before；after 記 early，釋出時另記
    slot: None（時間線寫「釋出 …」）。

    招生入學（2026-10 規格 6.1）：admissions_enabled（路由傳入
    Settings.admissions_enabled，預設關閉）時，同一個交易建立這筆預約的招生訪視
    （已有就略過）；關閉時只標記已到場，之後開啟可從預約明細補建（2026-10-05
    拿掉「官網預約」分頁）。
    建立路徑不做會丟例外的資料檢查；不吞例外——資料庫錯誤就讓整個「標記已到場」
    回滾，不會出現已到場卻沒有招生訪視。這是確認到場的附帶效果，操作者只需要
    booking.handle。"""
    # 函式內匯入：admissions 模組在載入時會匯入 booking，避免循環匯入。
    from app.admissions import booking_link

    await _lock_status(db, visit_request)
    if visit_request.status != VisitRequestStatus.CONFIRMED.value:
        raise InvalidTransition("只有已確認的案件可以標記完成")
    if not early:
        await _require_visit_started(db, visit_request, "參觀時段開始後才能標記完成參觀")
    before = await history.state_of(db, visit_request)
    visit_request.status = VisitRequestStatus.COMPLETED.value
    after_extra: dict | None = None
    if early:
        after_extra = {"early": True}
        slot = await history.load_slot(db, visit_request.slot_id)
        if slot is not None and slot.slot_date > today_local():
            # 關聯與外鍵一起清：下面建立招生訪視讀 slot_id，回應讀 slot。
            visit_request.slot = None
            visit_request.slot_id = None
            after_extra["slot"] = None
    await _close(db, visit_request, "completed", before=before, actor=actor, after_extra=after_extra)
    # 到場回傳廣告平台（2026-11-16 規格 §2）：案件有點擊識別碼才排；同一個交易，回滾就一起不見。
    from app.ad_conversions import service as ad_conversions

    await ad_conversions.enqueue(db, visit_request, ad_conversions.VISIT_ATTENDED)
    if admissions_enabled:
        # 招生訪視的資料要用鎖住之後的值：路由讀到這筆預約時還沒上鎖，同事或家長正好改了
        # 電話、孩子資料並先提交的話，記憶體裡是舊值；用舊值建了招生訪視，之後再改也會因為
        # 「招生端另外改過」而不同步（2026-10-13）。_lock_status 只重讀狀態與場次。
        await db.refresh(visit_request, attribute_names=list(_ADMISSIONS_CREATE_FIELDS))
        await booking_link.ensure_from_visit_request(db, visit_request, actor_user_id=_resolver_id(actor))
    await analytics_service.record_internal_event(
        db,
        event_type=AnalyticsEventType.VISIT_COMPLETED,
        campus_key=visit_request.campus_key,
        visit_request=visit_request,
    )
    await db.flush()
    return visit_request


async def reschedule(
    db: AsyncSession,
    visit_request: VisitRequest,
    new_slot_id: uuid.UUID,
    *,
    actor: Actor | None = None,
    reason: str | None = None,
) -> VisitRequest:
    """已確認的案件換時段（規格 L211）：保留案件 id，舊時段釋放與新時段
    占位在同一個交易。新時段名額不足、已關閉或已開始時整筆回滾，原預約
    不受影響。

    先鎖案件列（與取消、結案同一把鎖），再以固定次序鎖住新舊時段避免
    deadlock：一律先鎖 id 字串較小的那個。"""
    await _lock_status(db, visit_request)
    if visit_request.status != VisitRequestStatus.CONFIRMED.value:
        raise InvalidTransition("只有已確認的案件可以改期")
    if visit_request.slot_id is None:
        raise InvalidTransition("這筆案件沒有時段可以改")
    if new_slot_id == visit_request.slot_id:
        return visit_request

    old_slot_id = visit_request.slot_id
    # 固定用字串排序決定鎖定順序，兩個併發的改期請求就算新舊時段
    # 互換，也會用同一個順序搶鎖，不會互相等待造成 deadlock。
    ordered_ids = sorted([old_slot_id, new_slot_id], key=str)
    locked_slots = {}
    for sid in ordered_ids:
        locked_slots[sid] = await slot_service.get_slot_for_update(db, sid)
    new_slot = locked_slots[new_slot_id]

    if new_slot is None or new_slot.campus_key != visit_request.campus_key:
        raise SlotNotFound()
    if new_slot.closed:
        raise SlotClosed()
    if slot_service.has_started(new_slot):
        raise slot_service.SlotNotBookable(slot_service.SLOT_STARTED_MESSAGE)

    # 家長自己改期和送單同一條規則（2026-12-24）：同一支手機同一場次只能有一筆，否則一家占兩個名額。
    # 排在額滿之前，理由同送單。園方改期不擋（後台只提示）。
    if _by_parent(actor) and await slot_service.phone_already_booked(
        db, new_slot.id, visit_request.phone, exclude_id=visit_request.id
    ):
        raise DuplicateBooking()

    booked = await slot_service.count_booked(db, new_slot.id)
    if booked >= new_slot.capacity:
        raise SlotFull()

    visit_request.slot = new_slot
    await access_service.extend_token_expiry(db, visit_request.id, new_slot)
    history.record_event(
        db,
        visit_request.id,
        "rescheduled",
        actor=actor,
        before={"status": visit_request.status, "slot": history.slot_brief(locked_slots[old_slot_id])},
        after={"status": visit_request.status, "slot": history.slot_brief(new_slot)},
        reason=reason,
    )
    previous_slot = history.slot_brief(locked_slots[old_slot_id])
    payload: dict = {
        "campus_key": visit_request.campus_key, "receipt_id": str(visit_request.id), "previous_slot": previous_slot
    }
    if actor is not None:
        # 一筆案件可以改期好幾次，誰改的只能跟著這一則通知記（站內通知「家長改期／園方改期」，2026-12-22）。
        payload["by_parent"] = _by_parent(actor)
    enqueue_outbox(db, visit_request.id, "visit_request_rescheduled", payload)
    await enqueue_parent_email(
        db, visit_request, PARENT_VISIT_CHANGED, by_parent=_by_parent(actor), change={"previous_slot": previous_slot}
    )
    await db.flush()
    return visit_request


async def add_contact_note(
    db: AsyncSession,
    visit_request: VisitRequest,
    *,
    note: str,
    follow_up_at: datetime | None,
    clear_follow_up: bool = False,
    created_by: uuid.UUID,
) -> VisitContactNote:
    """follow_up_at 有值就改成這個時間；clear_follow_up 是「不用再追」，清掉案件
    上的追蹤時間（總覽的「到期待追蹤」才不會一直留著舊提醒）。兩者都沒有＝不動。"""
    record = VisitContactNote(
        id=uuid.uuid4(),
        visit_request_id=visit_request.id,
        note=note,
        created_by=created_by,
        created_at=datetime.now(timezone.utc),
    )
    db.add(record)
    previous_follow_up = visit_request.follow_up_at
    changed = follow_up_at is not None or clear_follow_up
    if changed:
        visit_request.follow_up_at = follow_up_at
        if follow_up_at != previous_follow_up:
            visit_request.version += 1
    # 內容本身在聯絡紀錄裡；歷程只記誰記了一筆，改了下次聯絡時間才記前後。
    history.record_event(
        db,
        visit_request.id,
        "contact_logged",
        actor=Actor.staff(created_by),
        before={"follow_up_at": previous_follow_up.isoformat() if previous_follow_up else None} if changed else None,
        after={"follow_up_at": follow_up_at.isoformat() if follow_up_at else None} if changed else None,
    )
    await db.flush()
    return record


class ParentEditLimitReached(Exception):
    """家長這一案近 24 小時改資料的次數已達上限。"""


class VersionConflict(Exception):
    """案件的可編輯欄位（下次聯絡時間）已被別人改過。"""

    def __init__(self, current_version: int) -> None:
        self.current_version = current_version
        super().__init__(current_version)


async def lock_editable(db: AsyncSession, visit_request: VisitRequest, expected_version: int | None) -> None:
    """鎖住案件列、重讀可編輯欄位後比對 version；expected_version 為 None
    表示這次操作不會蓋掉任何欄位（例如只新增一筆聯絡紀錄），只鎖不比對。
    anonymized_at 一起在鎖內重讀：保存政策清理與寫入同列互斥，呼叫端據此判斷
    案件是否已匿名化，不會看到鎖外讀到的舊值。"""
    await db.refresh(
        visit_request,
        attribute_names=["version", "follow_up_at", "status", "anonymized_at"],
        with_for_update=True,
    )
    if expected_version is not None and visit_request.version != expected_version:
        raise VersionConflict(visit_request.version)


EDITABLE_BY_PARENT = (
    "parent_name", "phone", "email", "child_name", "child_birthdate", "party_size", "questions", "expected_start",
)


async def details_version(db: AsyncSession, visit_request_id: uuid.UUID) -> int:
    """家長資料的樂觀鎖版本：1 加上家長改過幾次資料（歷程 details_updated）。

    不用 visit_requests.version：那是園方下次聯絡時間的鎖（見 models），共用的話
    家長改一次 Email，園方開著的案件頁存下次聯絡就 409，反過來也一樣（2026-10-06
    稽核）。改這組欄位的是家長（update_details_by_parent）與後台人員
    （update_details_by_staff，2026-10-12），兩邊共用這個版本號，同時改的後送者 409。"""
    count = await db.scalar(
        select(func.count())
        .select_from(VisitRequestEvent)
        .where(VisitRequestEvent.visit_request_id == visit_request_id, VisitRequestEvent.event_type == "details_updated")
    )
    return 1 + int(count or 0)


async def _phone_carried_link(db: AsyncSession, visit_request: VisitRequest, changed: list[str]) -> bool:
    """改了電話，而這筆預約送過通知型訊息（line_pnp）：修改連結可能在舊電話的 LINE 裡，要比照 Email 更正作廢
    （2026-11-26 資安檢查）。電話打錯時，通知型訊息會送到陌生人的 LINE，按鈕就是修改連結；原本只有改 Email
    會作廢連結，改正電話之後陌生人照樣看得到資料、能改期取消，還能把自己的 LINE 綁上來、從此收走所有通知。

    不看改之前有沒有 Email：通知型訊息只在送出當下沒有 Email 時送，但 Email 可以事後才補（家長、園方，或拿到
    連結的陌生人自己補），補 Email 那次舊值是空的、不作廢，連結也跟著變更信寄到新信箱；之後另一次只改電話時
    若因「已有 Email」略過，誤送的連結、session 與陌生人綁的 LINE 就都留著（2026-11-26 修正）。一開始就留
    Email 的預約沒有送出紀錄，查詢一樣回 False，改電話不影響連結。"""
    if "phone" not in changed:
        return False
    from app.notifications import line_pnp

    return await line_pnp.link_may_have_reached_phone(db, visit_request.id)


async def _reset_access_after_contact_change(
    db: AsyncSession,
    visit_request: VisitRequest,
    *,
    actor: Actor,
    secret: str | None,
    slot: VisitSlot | None,
    reissue: bool,
    keep_session_id: str | None = None,
    unlink_line: bool | None = None,
) -> bool:
    """收過修改連結的聯絡方式被改掉：原本有值的 Email 改成別的或清空，或改了收過通知型訊息的電話
    （_phone_carried_link）。舊收件人手上的家長連結與 session 一律作廢
    （2026-10-13 審查）。連結寄到打錯的信箱時，改正之後那條連結不能還看得到電話、孩子資料，也不能拿來
    取消或改期。

    unlink_line：要不要一起解除家長 LINE 綁定；沒指定時園方更正（keep_session_id 為 None）才解除。

    只要 Email 改掉就無條件撤銷案件所有的連結與 session，不看「目前有沒有有效連結」：連結已到期、
    但兩小時的 session 還活著時，誤寄的收件人仍讀得到更正後的資料。有連結而且 reissue 時，換發一條新的
    （信在寄件當下重算，寄到新信箱的就是新連結），其餘只撤銷。keep_session_id 是家長自己更正時正在用的
    session，不撤銷。呼叫端已持有案件列鎖。回傳作廢前是否有有效連結。"""
    had_link = await access_service.active_access_token(db, visit_request.id) is not None
    if unlink_line is None:
        unlink_line = keep_session_id is None
    if unlink_line:
        # 園方更正 Email（連結寄錯信箱）：拿到那條連結的人可能已經綁了 LINE，一起解除（2026-11-16 審查）。
        # 家長自己改 Email（keep_session_id）時，他的 LINE 是他自己綁的，不動。電話更正一律解除：送通知型訊息
        # 的當下這筆預約沒有綁 LINE，之後才綁的可能是收到誤送連結的陌生人。
        from app.notifications import line_parent

        await line_parent.unlink(db, visit_request.id)
    if had_link and reissue and secret:
        _, expires_at = await access_service.issue_access_token(
            db, visit_request.id, secret=secret, slot=slot, keep_session_id=keep_session_id
        )
        # 只記到期時間，原始 token 不進歷程（同「重新產生」）。
        history.record_event(
            db,
            visit_request.id,
            "access_link_created",
            actor=actor,
            after={"expires_at": expires_at.isoformat(), "replaced_previous": True},
        )
        return True
    await access_service.revoke_access_for_visit_request(db, visit_request.id, keep_session_id=keep_session_id)
    if had_link:
        history.record_event(db, visit_request.id, "access_link_revoked", actor=actor)
    return had_link


async def update_details_by_parent(
    db: AsyncSession,
    visit_request: VisitRequest,
    changes: dict,
    *,
    expected_version: int,
    access_secret: str | None = None,
    keep_session_id: str | None = None,
) -> list[str]:
    """家長從修改連結改資料。歷程只記改了哪些欄位，不記內容（歷程不放個資）。
    回傳實際改變的欄位；沒有變化就什麼都不寫。expected_version 是 details_version。

    Email 改掉時，原本那條連結與其他 session 作廢，換發新連結寄到新信箱（2026-10-13 審查）：
    原本誤填成別人的信箱時，真正的家長自己更正之後，舊收件人不能還握著同一條連結。
    keep_session_id 是家長正在用的 session，留著，他不會一改完就被登出。"""
    await db.refresh(visit_request, attribute_names=["status", "slot_id", *EDITABLE_BY_PARENT], with_for_update=True)
    if visit_request.status != VisitRequestStatus.CONFIRMED.value:
        raise InvalidTransition(f"這筆案件現在是「{status_label(visit_request.status)}」，不能修改資料")
    current = await details_version(db, visit_request.id)
    if current != expected_version:
        raise VersionConflict(current)
    changed = [f for f in EDITABLE_BY_PARENT if f in changes and getattr(visit_request, f) != changes[f]]
    if not changed:
        return []
    # 每案每日上限在案件列鎖內再數一次（2026-10-27 資安稽核）：路由的限流器是「先看、成功後才記」，
    # 同時送出的修改都會先通過那一關；每次改 Email 都會寄信到舊信箱，比照改期在鎖內重數。
    edits_today = await db.scalar(
        select(func.count())
        .select_from(VisitRequestEvent)
        .where(
            VisitRequestEvent.visit_request_id == visit_request.id,
            VisitRequestEvent.event_type == "details_updated",
            VisitRequestEvent.source == PARENT.source,
            VisitRequestEvent.created_at > datetime.now(timezone.utc) - timedelta(days=1),
        )
    )
    if (edits_today or 0) >= access_service.PARENT_EDITS_PER_DAY:
        raise ParentEditLimitReached()
    if "phone" in changed and visit_request.slot_id is not None:
        # 改成同一場次另一筆預約的手機，等於一家占兩個名額（2026-12-24，規則同送單）。先鎖場次再查：同時用那支
        # 手機送單的人也鎖這一列。取鎖順序「案件 → 場次」同改期。
        await slot_service.get_slot_for_update(db, visit_request.slot_id)
        if await slot_service.phone_already_booked(
            db, visit_request.slot_id, changes["phone"], exclude_id=visit_request.id
        ):
            raise DuplicateBooking()
    old_email = visit_request.email
    phone_carried_link = await _phone_carried_link(db, visit_request, changed)
    for field in changed:
        setattr(visit_request, field, changes[field])
    history.record_event(db, visit_request.id, "details_updated", actor=PARENT, after={"fields": changed})
    link_reset = False
    if ("email" in changed and old_email) or phone_carried_link:
        link_reset = await _reset_access_after_contact_change(
            db,
            visit_request,
            actor=PARENT,
            secret=access_secret,
            slot=await history.load_slot(db, visit_request.slot_id),
            reissue=True,
            keep_session_id=keep_session_id,
            unlink_line=True if phone_carried_link else None,
        )
        # 舊信箱也要知道（2026-10-22 資安稽核）：外流的修改連結能把 Email 改成別人的，之後的信
        # 和新連結都只寄到新信箱，原家長毫無線索。只改大小寫不算換人。後台改 Email 不通知舊信箱
        # （見 update_details_by_staff），那是在更正打錯的信箱。
        if "email" in changed and old_email and old_email.casefold() != (visit_request.email or "").casefold():
            enqueue_email_changed_notice(db, visit_request, old_email)
    await enqueue_parent_email(
        db, visit_request, PARENT_VISIT_CHANGED, by_parent=True, change=_details_change(link_reset)
    )
    await db.flush()
    return changed


# 後台人員可以改的家長資料（2026-10-12 規格 3.1）：不含參觀人數與想了解的事；2026-10-15 加預計入學時間。
EDITABLE_BY_STAFF = ("parent_name", "phone", "email", "child_name", "child_birthdate", "expected_start")
# 其中會同步到招生訪視的四欄（招生訪視沒有 Email；預計入學時間只在到場建立訪視時帶一次，之後不同步，規格 X4）。
_ADMISSIONS_SOURCE_FIELDS = ("parent_name", "phone", "child_name", "child_birthdate")
# 標記已到場建立招生訪視時讀的預約欄位（booking_link.fields_from_visit_request 與追蹤欄位）。
_ADMISSIONS_CREATE_FIELDS = (*_ADMISSIONS_SOURCE_FIELDS, "referral_sources", "questions", "follow_up_at", "expected_start")


class DetailsAnonymized(Exception):
    """案件已依保存政策匿名化，家長資料不能再改。"""


@dataclass
class StaffDetailsResult:
    changed: list[str] = dataclass_field(default_factory=list)
    # 變更通知已排給新信箱（Email 改成新值、案件仍是預約成立且場次還沒開始）。
    email_notified: bool = False
    # 原本的 Email 被改掉時，舊的家長修改連結已失效（換發新的寄到新信箱，或只撤銷）。
    access_link_reset: bool = False
    admissions_synced: list[str] = dataclass_field(default_factory=list)
    admissions_skipped: list[str] = dataclass_field(default_factory=list)


async def update_details_by_staff(
    db: AsyncSession,
    visit_request: VisitRequest,
    changes: dict,
    *,
    expected_version: int,
    actor: Actor,
    admissions_enabled: bool = False,
    access_secret: str | None = None,
) -> StaffDetailsResult:
    """後台人員改家長資料（規格 3.1、3.2）。任何狀態都能改，已匿名化的不行（DetailsAnonymized）；
    不受家長端的線上異動期限與次數限制。expected_version 是 details_version，和家長端共用。

    歷程只記改了哪些欄位，不記內容（歷程不放個資）；沒有變化就什麼都不寫。Email 改成
    新值而且案件仍是預約成立、場次還沒開始時，排一封變更信寄到新信箱（內含修改連結；
    舊信箱不通知）——寄送當下才依案件狀態組信，其他情況 worker 一律略過，所以不排。

    原本的 Email 有值又被改掉（改成別的或清空）而案件還有有效的修改連結時，舊連結作廢
    （2026-10-13）：補登打錯信箱時，連結已經寄到陌生人手上，改正之後那條連結不能還看得到
    電話、孩子資料，也不能拿來取消或改期。會寄變更信時換發一條新的（信在寄件當下重算，
    寄到新信箱的就是新連結；access_secret 由路由傳入），其他情況只撤銷，園方需要時再
    「重新產生」。原本沒有 Email（連結是園方直接交給家長的）時改 Email 不動；但改了收過通知型訊息的
    電話時一樣作廢、並解除家長 LINE 綁定（_phone_carried_link，2026-11-26 資安檢查；事後才補上 Email 的也算）。
    admissions_enabled 時，同一個交易把招生訪視上仍是當初帶過去的值一起改
    （booking_link.sync_from_visit_request）。"""
    # 函式內匯入：admissions 模組在載入時會匯入 booking，避免循環匯入。
    from app.admissions import booking_link

    # slot_id 也要在鎖內重讀（2026-10-13 審查）：下面依場次決定要不要補發連結、效期算多久。路由讀到案件
    # 後、取得鎖之前，園方可能剛把預約改到別的場次；用舊場次算，新連結效期會偏短，原場次已開始時
    # 甚至只撤銷、不補發。
    # FOR NO KEY UPDATE（key_share，2026-12-24）：下面會接著鎖招生訪視；標記預繳（funnel.transition）則是先鎖訪視、
    # 再寫廣告回傳工作，那筆新增的外鍵檢查要案件列的 KEY SHARE。這裡用 FOR UPDATE 就會兩邊互等成死結。
    # 這種鎖仍和其他改案件的操作互斥，只是不擋別張表新增指向這筆案件的列。
    await db.refresh(
        visit_request,
        attribute_names=["status", "slot_id", "anonymized_at", *EDITABLE_BY_STAFF],
        with_for_update={"key_share": True},
    )
    if visit_request.anonymized_at is not None:
        raise DetailsAnonymized()
    current = await details_version(db, visit_request.id)
    if current != expected_version:
        raise VersionConflict(current)
    changed = [f for f in EDITABLE_BY_STAFF if f in changes and getattr(visit_request, f) != changes[f]]
    if not changed:
        return StaffDetailsResult()
    old = {f: getattr(visit_request, f) for f in _ADMISSIONS_SOURCE_FIELDS}
    old_email = visit_request.email
    phone_carried_link = await _phone_carried_link(db, visit_request, changed)
    for name in changed:
        setattr(visit_request, name, changes[name])
    history.record_event(db, visit_request.id, "details_updated", actor=actor, after={"fields": changed})
    result = StaffDetailsResult(changed=changed)
    notify = False
    slot = None
    if "email" in changed and visit_request.email and visit_request.status == VisitRequestStatus.CONFIRMED.value:
        slot = await history.load_slot(db, visit_request.slot_id)
        notify = slot is None or not slot_service.has_started(slot)
    # 更正收過通知型訊息的電話（phone_carried_link，2026-11-26 資安檢查）也作廢連結、解除 LINE 綁定。只改電話時
    # 不自動送到新電話（notify 只在同時補上 Email 時成立，新連結跟著變更信寄到新信箱）；後台照「原本的連結已失效」
    # 提示園方，要給家長連結時到「家長管理連結」重新產生。
    if ("email" in changed and old_email) or phone_carried_link:
        result.access_link_reset = await _reset_access_after_contact_change(
            db, visit_request, actor=actor, secret=access_secret, slot=slot, reissue=notify
        )
    if notify:
        await enqueue_parent_email(
            db, visit_request, PARENT_VISIT_CHANGED, change=_details_change(result.access_link_reset)
        )
        result.email_notified = True
    if admissions_enabled and any(f in changed for f in _ADMISSIONS_SOURCE_FIELDS):
        new = {f: getattr(visit_request, f) for f in _ADMISSIONS_SOURCE_FIELDS}
        result.admissions_synced, result.admissions_skipped = await booking_link.sync_from_visit_request(
            db, visit_request.id, old, new, actor_user_id=actor.user_id
        )
    await db.flush()
    return result

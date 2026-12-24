from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.booking.exceptions import SlotClosed, SlotFull, SlotNotFound
from app.booking.models import SlotClosedSource, VisitException, VisitRequest, VisitRequestStatus, VisitSlot
from app.common.timezones import now_utc, slot_start_utc, today_local

MAX_QUERY_RANGE_DAYS = 62

# 規格 225-226 的時間窗初始規則：最短提前 24 小時、最遠開放 60 天。
MIN_LEAD_TIME = timedelta(hours=24)
MAX_ADVANCE_DAYS = 60


class SlotQueryRangeTooWide(Exception):
    pass


class SlotNotBookable(Exception):
    """時段存在但目前不可被公開預約：已過去、未達最短提前時間、
    或超過最遠開放天數。"""

    def __init__(self, message: str = "這個時段目前無法預約") -> None:
        self.message = message
        super().__init__(message)


def is_publicly_bookable(
    slot: VisitSlot,
    now: datetime | None = None,
    *,
    min_lead: timedelta = MIN_LEAD_TIME,
    max_advance_days: int = MAX_ADVANCE_DAYS,
) -> bool:
    """公開查詢與公開送單共用同一份判斷（規格 404：server 是唯一判斷
    來源）。原本兩邊都沒有檢查日期，導致已經過去的時段仍然可以被查到、
    被預約，名額從此永久被佔住、也永遠不會有人來。

    時間窗由各校設定（BookingConfig.min_lead_hours／max_advance_days），
    呼叫端用 `window_for(config)` 取得。"""
    if slot.closed:
        return False
    current = now or now_utc()
    starts_at = slot_start_utc(slot.slot_date, slot.start_time)
    if starts_at - current < min_lead:
        return False
    if (slot.slot_date - today_local(current)).days > max_advance_days:
        return False
    return True


def advance_days(config) -> int:
    """該校的最遠開放天數；還沒有設定列的校區用預設值。"""
    return config.max_advance_days if config is not None else MAX_ADVANCE_DAYS


def query_range_end(date_from: date, date_to: date, *, today: date, max_advance_days: int) -> date:
    """查場次的實際終點（2026-10-20 稽核）。最遠開放可以設到 62 天以上（後台有 90 天），
    單次 62 天的查詢上限會讓 61 天以後的場次永遠查不到；所以超過 62 天的查詢放寬到
    該校開放範圍的最後一天為止，更遠的部分截掉（公開端本來就不列開放範圍外的場次）。
    62 天以內的查詢照舊不截，後台月曆看得到開放範圍外另外加開的場次。"""
    allowed = max(date_from + timedelta(days=MAX_QUERY_RANGE_DAYS), today + timedelta(days=max_advance_days))
    return min(date_to, allowed)


# 前端用自己的「今天」當起點：跨午夜送出、或手機／後台電腦時鐘慢一點，date_from 會比伺服器
# 的今天早一兩天。截短後的寬度是 (今天 - date_from) + 開放天數，不留這幾天就會整頁讀不到場次。
QUERY_CLOCK_SLACK_DAYS = 2


def query_range_limit(max_advance_days: int) -> int:
    """搭配 query_range_end 的區間上限；從很久以前開始的寬區間仍然擋下。"""
    return max(MAX_QUERY_RANGE_DAYS, max_advance_days + QUERY_CLOCK_SLACK_DAYS)


def window_for(config) -> dict:
    """把該校設定轉成 is_publicly_bookable 的關鍵字參數；沒有設定列時用預設。"""
    if config is None:
        return {}
    return {
        "min_lead": timedelta(hours=config.min_lead_hours),
        "max_advance_days": config.max_advance_days,
    }


def has_started(slot: VisitSlot, now: datetime | None = None) -> bool:
    """時段已經開始（或結束）。後台人工排入與改期不受公開的最短提前時間
    限制，但不能排進已經過去的場次——那等於把歷史時段重新賣出去。"""
    return slot_start_utc(slot.slot_date, slot.start_time) <= (now or now_utc())


SLOT_STARTED_MESSAGE = "這個時段已經開始或結束，請選擇其他時段"


class SlotCapacityBelowBooked(Exception):
    def __init__(self, booked_count: int) -> None:
        self.booked_count = booked_count
        super().__init__(
            f"目前已有 {booked_count} 組占用名額（含已確認、已完成與未到場），容量不能低於這個數字"
        )


async def slot_exists(db: AsyncSession, campus_key: str, slot_date: date, start_time: time) -> bool:
    found = await db.scalar(
        select(VisitSlot.id)
        .where(VisitSlot.campus_key == campus_key, VisitSlot.slot_date == slot_date, VisitSlot.start_time == start_time)
        .limit(1)
    )
    return found is not None


async def slot_campus(db: AsyncSession, slot_id: uuid.UUID) -> str | None:
    return await db.scalar(select(VisitSlot.campus_key).where(VisitSlot.id == slot_id))


async def _open_slot_at(db: AsyncSession, slot: VisitSlot) -> bool:
    """同校同一天同一個開始時間，有沒有另一場開著。"""
    found = await db.scalar(
        select(VisitSlot.id)
        .where(
            VisitSlot.campus_key == slot.campus_key, VisitSlot.slot_date == slot.slot_date,
            VisitSlot.start_time == slot.start_time, VisitSlot.closed.is_(False), VisitSlot.id != slot.id,
        )
        .limit(1)
    )
    return found is not None


async def day_off(db: AsyncSession, campus_key: str, slot_date: date) -> bool:
    """這校這天設了整天休假（2026-12-16）。休假時手動停的場次保留 manual 來源（取消休假才不會被打開），
    所以不能只看單場的關閉來源：加開、恢復開放都要先查這裡，休假還在就不讓這天出現可預約的場次。
    依規則產生、規則重開、取消休假三條路原本就查休假日。"""
    found = await db.scalar(
        select(VisitException.id)
        .where(VisitException.campus_key == campus_key, VisitException.exception_date == slot_date)
        .limit(1)
    )
    return found is not None


async def create_slot(
    db: AsyncSession,
    *,
    campus_key: str,
    slot_date: date,
    start_time: time,
    end_time: time,
    capacity: int,
    created_by: uuid.UUID,
) -> VisitSlot:
    slot = VisitSlot(
        id=uuid.uuid4(),
        campus_key=campus_key,
        slot_date=slot_date,
        start_time=start_time,
        end_time=end_time,
        capacity=capacity,
        closed=False,
        created_by=created_by,
        created_at=datetime.now(timezone.utc),
    )
    db.add(slot)
    await db.flush()
    return slot


# 規格 225：completed／no_show 保留已使用名額，防止對歷史時段重新出售。
_USED_STATUSES = (
    VisitRequestStatus.CONFIRMED.value,
    VisitRequestStatus.COMPLETED.value,
    VisitRequestStatus.NO_SHOW.value,
)


def occupying_condition():
    """占名額的條件：已確認、已完成、未到場（只有已取消不占）。

    規格 225：completed／no_show 保留已使用的名額，家長來過或沒來，這一格
    都已經用掉了，不能再排別人進去；月曆的已排數與「容量不得低於已占數」
    也因此跟實際接待數一致。舊流程的人工待確認占位已在 2026-10-06 拿掉。"""
    return VisitRequest.status.in_(_USED_STATUSES)


def awaiting_visit_condition():
    """還在等參觀日的案件（已確認）。休假日要另外聯絡改期的是這些；已完成／
    未到場雖然占名額，但不需要再聯絡。"""
    return VisitRequest.status == VisitRequestStatus.CONFIRMED.value


async def count_booked(db: AsyncSession, slot_id: uuid.UUID) -> int:
    result = await db.execute(
        select(func.count())
        .select_from(VisitRequest)
        .where(VisitRequest.slot_id == slot_id, occupying_condition())
    )
    return result.scalar_one()


async def phone_already_booked(
    db: AsyncSession, slot_id: uuid.UUID, phone: str, *, exclude_id: uuid.UUID | None = None
) -> bool:
    """這支手機在這一場已經有一筆占名額的預約（2026-11-12：同一支手機同一場次只能有一筆）。官網送單、家長自己
    改期、家長改電話共用（2026-12-24）；呼叫前要已鎖住場次列，同時送出的才看得到彼此。後台補登與園方改期
    刻意不擋。exclude_id 是正在改的那一筆。"""
    stmt = select(VisitRequest.id).where(
        VisitRequest.slot_id == slot_id, VisitRequest.phone == phone, occupying_condition()
    )
    if exclude_id is not None:
        stmt = stmt.where(VisitRequest.id != exclude_id)
    return await db.scalar(stmt.limit(1)) is not None


async def count_booked_by_slot(db: AsyncSession, slot_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    """多個時段的已占名額一次查完（沒有占用的時段不在結果裡）。公開時段查詢
    原本每個時段各查一次，匿名者一個請求就能換到上百次查詢。"""
    if not slot_ids:
        return {}
    result = await db.execute(
        select(VisitRequest.slot_id, func.count())
        .where(VisitRequest.slot_id.in_(slot_ids), occupying_condition())
        .group_by(VisitRequest.slot_id)
    )
    return dict(result.all())


async def count_bookable_slots(db: AsyncSession, campus_key: str, config, now: datetime | None = None) -> int:
    """官網現在列得出來、訂得到的場次數：與公開時段查詢同一個判斷（開放中、
    在該校的最短提前與最遠開放區間內、還有名額）。啟用 slots 的條件與總覽的
    「開放選時段卻沒有場次」都用這個數字。"""
    current = now or now_utc()
    window = window_for(config)
    max_days = window.get("max_advance_days", MAX_ADVANCE_DAYS)
    today = today_local(current)
    booked = (
        select(func.count())
        .select_from(VisitRequest)
        .where(VisitRequest.slot_id == VisitSlot.id, occupying_condition())
        .correlate(VisitSlot)
        .scalar_subquery()
    )
    result = await db.execute(
        select(VisitSlot, booked).where(
            VisitSlot.campus_key == campus_key,
            VisitSlot.closed.is_(False),
            VisitSlot.slot_date >= today,
            VisitSlot.slot_date <= today + timedelta(days=max_days),
        )
    )
    return sum(
        1
        for slot, booked_count in result.all()
        if slot.capacity > booked_count and is_publicly_bookable(slot, current, **window)
    )


async def get_slot_for_update(db: AsyncSession, slot_id: uuid.UUID) -> VisitSlot | None:
    """鎖住時段列並以資料庫為準重讀。同一個 session 可能在上鎖前就讀過這個時段
    （例如家長改期先不上鎖檢查），identity map 裡的舊值不能沿用：等鎖期間別的
    交易可能剛停止申請或降了名額。"""
    result = await db.execute(
        select(VisitSlot)
        .where(VisitSlot.id == slot_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def lock_for_staff_booking(
    db: AsyncSession, campus_key: str, slot_id: uuid.UUID, now: datetime | None = None
) -> VisitSlot:
    """後台補登排入場次前鎖住時段並檢查。不受公開的最短提前時間限制（電話裡
    約明天也行），但不能排進已關閉、已經開始（規格 225：不對歷史時段重新
    出售）或已額滿的場次。"""
    slot = await get_slot_for_update(db, slot_id)
    if slot is None or slot.campus_key != campus_key:
        raise SlotNotFound()
    if slot.closed:
        raise SlotClosed()
    if has_started(slot, now or now_utc()):
        raise SlotNotBookable(SLOT_STARTED_MESSAGE)
    if await count_booked(db, slot.id) >= slot.capacity:
        raise SlotFull()
    return slot


async def list_slots(
    db: AsyncSession, campus_key: str, date_from: date, date_to: date, *, max_range_days: int = MAX_QUERY_RANGE_DAYS
) -> list[VisitSlot]:
    """max_range_days：呼叫端已用 query_range_end 截到該校開放範圍時，傳
    query_range_limit(該校最遠開放天數)。"""
    if (date_to - date_from).days > max_range_days:
        raise SlotQueryRangeTooWide()
    result = await db.execute(
        select(VisitSlot)
        .where(
            VisitSlot.campus_key == campus_key,
            VisitSlot.slot_date >= date_from,
            VisitSlot.slot_date <= date_to,
        )
        .order_by(VisitSlot.slot_date, VisitSlot.start_time)
    )
    return list(result.scalars())


class SlotVersionConflict(Exception):
    def __init__(self, current_version: int) -> None:
        self.current_version = current_version
        super().__init__(current_version)


class SlotDayOff(Exception):
    """要恢復開放的場次那天設了整天休假（2026-12-16）。"""


class SlotDuplicate(Exception):
    """要恢復開放的場次，同一個開始時間已經有另一場開著（2026-12-22，#175）。"""


async def update_slot(
    db: AsyncSession,
    slot: VisitSlot,
    *,
    capacity: int | None,
    closed: bool | None,
    expected_version: int | None = None,
) -> VisitSlot:
    """降低容量時，若已低於目前確認案件數則拒絕——不自動取消任何案件。

    slot 必須是 get_slot_for_update 鎖住的列；expected_version 不符丟
    SlotVersionConflict（別人剛改過容量或開關、或休假日剛關掉它）。

    休假前手動停的場次保留 manual 來源，單看來源會以為能恢復；整天休假還在就丟 SlotDayOff，
    調名額不受影響（2026-12-16）。排在版本比對之後：開著舊畫面的人先拿到版本衝突、重新載入。
    設休假的交易要鎖到這一列才能關它，這裡已鎖住，兩邊同時送出結果仍是關著。

    改過場次長度後，舊長度的場次（有取消過的預約、刪不掉）會停用留著；手動把它恢復時，同一個開始時間已經有
    新長度的那場，就丟 SlotDuplicate。判斷和加開（slot_exists）一樣只看開始時間：部分重疊的場次本來就允許手動加開。"""
    if expected_version is not None and slot.version != expected_version:
        raise SlotVersionConflict(slot.version)
    if closed is False and slot.closed and await day_off(db, slot.campus_key, slot.slot_date):
        raise SlotDayOff()
    if closed is False and slot.closed and await _open_slot_at(db, slot):
        raise SlotDuplicate()
    if capacity is not None and capacity < slot.capacity:
        booked = await count_booked(db, slot.id)
        if capacity < booked:
            raise SlotCapacityBelowBooked(booked)
    changed = False
    if capacity is not None and capacity != slot.capacity:
        slot.capacity = capacity
        changed = True
    if closed is not None and closed != slot.closed:
        slot.closed = closed
        # 記下是園方手動關的：取消休假日時不會把它重新打開。
        slot.closed_source = SlotClosedSource.MANUAL.value if closed else None
        changed = True
    if changed:
        slot.version += 1
    await db.flush()
    return slot

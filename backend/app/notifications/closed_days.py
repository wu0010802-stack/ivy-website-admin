"""園方群組名單與到場按鈕用的「這天停課」判斷。

條件同 booking.parent_policy.day_closed（場次關閉，而且那天有休假日），但不看那天過了沒有：停課日的參觀沒有發生，
隔天在「待標記」裡也不能標成未到場。"""

from __future__ import annotations

from sqlalchemy import ColumnElement, and_, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.booking.models import VisitException, VisitSlot


def condition() -> ColumnElement[bool]:
    """查詢裡已有 VisitSlot 時用。"""
    return and_(
        VisitSlot.closed.is_(True),
        exists()
        .where(VisitException.campus_key == VisitSlot.campus_key, VisitException.exception_date == VisitSlot.slot_date)
        .correlate(VisitSlot),
    )


async def is_closed(db: AsyncSession, slot: VisitSlot | None) -> bool:
    """這個場次現在是不是停課（重讀資料庫，不看已載入的 slot）。"""
    if slot is None:
        return False
    return bool(await db.scalar(select(condition()).where(VisitSlot.id == slot.id)))

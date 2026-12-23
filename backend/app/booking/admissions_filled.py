"""這筆預約的招生資料填過沒有（2026-12-22）：後台決定要不要再提醒「填招生資料」。

標到場時自動建立的招生訪視不帶「帶參觀老師」與「來源分類」，所以這兩欄有任一欄就是有人填過。
只回布林，不帶招生內容；看不到招生的人一律 null，不能從預約案件推得出招生資料。"""
from __future__ import annotations

import uuid

from sqlalchemy import func, null, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions.models import RecruitmentVisit
from app.auth.models import User
from app.auth.permissions import has_capability
from app.booking.models import VisitRequest


def visible(user: User, *, admissions_enabled: bool) -> bool:
    return admissions_enabled and has_capability(user, "admissions.read")


def _filled():
    return or_(
        RecruitmentVisit.tour_guide_user_id.is_not(None),
        func.coalesce(RecruitmentVisit.tour_guide_name, "") != "",
        RecruitmentVisit.source_category.is_not(None),
    )


def column(*, include: bool):
    """案件查詢用的欄位（相關子查詢，和案件同一次查完）；沒有招生訪視是 null。
    一筆預約最多一筆招生訪視（uq_recruitment_visits_visit_request）。"""
    if not include:
        return null().label("admissions_filled")
    return (
        select(_filled())
        .where(RecruitmentVisit.visit_request_id == VisitRequest.id)
        .correlate(VisitRequest)
        .scalar_subquery()
        .label("admissions_filled")
    )


async def of(db: AsyncSession, visit_request_id: uuid.UUID) -> bool | None:
    return await db.scalar(select(_filled()).where(RecruitmentVisit.visit_request_id == visit_request_id))

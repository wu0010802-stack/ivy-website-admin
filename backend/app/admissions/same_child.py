"""同一個孩子來參觀兩次（2026-12-23）：帶爺爺奶奶再來看一次的家庭會有兩筆訪視。

只給 SQL 條件、不查資料庫。自己一個檔：未預繳名單（facts.py）與待處理（completeness.py）都要用，
而 completeness 被 records 匯入、facts 又經 funnel 匯入 records，放在其中一邊會變成循環匯入。"""
from __future__ import annotations

from sqlalchemy import ColumnElement, func, literal_column, select, tuple_
from sqlalchemy.orm import aliased

from app.admissions.constants import MISSING_CHILD_NAME
from app.admissions.models import RecruitmentVisit


def paid_on_another_visit() -> ColumnElement[bool]:
    """這一筆訪視的孩子（同校、同姓名生日）另一次參觀已經預繳：不能再叫人打電話問要不要讀，也不用補「未預繳原因」。
    沒填生日的認不出是不是同一個孩子，當成不是。不跟外層連動，整批只算一次。"""
    v, other = RecruitmentVisit, aliased(RecruitmentVisit)
    same_child = tuple_(v.campus_key, v.child_name, v.birthday).in_(
        select(other.campus_key, other.child_name, other.birthday).where(
            other.has_deposit.is_(True), other.anonymized_at.is_(None), other.birthday.is_not(None), other.child_name != MISSING_CHILD_NAME,
        )
    )
    return func.coalesce(same_child, literal_column("false"))

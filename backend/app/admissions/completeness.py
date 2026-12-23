"""訪視資料還沒填的欄位（2026-12-23 規格 §3.3、§4）。

招生進度的「資料沒填完」與訪視明細的「要補的資料」篩選都從這裡取條件，數字點進去才會是同一批
（同 booking/pending_kinds.py 的做法）。只看近半年參觀的：更早的補了也很少影響現在的判斷，
一直列著只會變成沒有人看的清單。入學學期例外、不限哪天參觀：沒填的不會算進任何一個入學學期，
連已經註冊的都漏掉。"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Literal, get_args

from sqlalchemy import ColumnElement, and_, func, literal_column, not_, or_

from app.admissions.academic import current_term
from app.admissions.grades import underage
from app.admissions.models import RecruitmentVisit
from app.admissions.same_child import paid_on_another_visit
from app.common.timezones import today_local

# 後三個不是欄位沒填：
# - enroll 狀態沒跟上：已預繳、入學學期也開始了，還沒標記註冊（或退預繳、改期）。
# - follow_up 已預繳的家長，約好的聯絡時間到了（還沒預繳的在「該聯絡的」名單，見 waiting.py）。
# - withdraw_reason 改版前退出、還沒選退出原因分類的（已匿名化的補不了，不算）。
MissingField = Literal["term", "grade", "category", "guide", "reason", "enroll", "follow_up", "withdraw_reason"]
MISSING_FIELDS: tuple[MissingField, ...] = get_args(MissingField)
# 近半年。
WINDOW_DAYS = 180
# 未預繳原因：參觀滿這麼多天還沒預繳才算漏填（同「逾 14 天」）。
REASON_AFTER_DAYS = 14
# 入學學期開始這麼多天之後，還掛著已預繳的才列出來：開學頭兩週還在陸續辦註冊。
ENROLL_AFTER_DAYS = 14


def _blank(column: ColumnElement[str]) -> ColumnElement[bool]:
    return or_(column.is_(None), func.btrim(column) == literal_column("''"))


def _term_starts_by(day: date) -> ColumnElement[bool]:
    """入學學期在 day 以前（含）開始；沒填學期的只有整個學年都過了才算得出來。沒填學年是 NULL。"""
    school_year, semester = current_term(day)
    v = RecruitmentVisit
    return or_(v.target_school_year < school_year, and_(v.target_school_year == school_year, v.target_semester <= semester))


def missing_condition(field: MissingField, now: datetime) -> ColumnElement[bool]:
    v = RecruitmentVisit
    today = today_local(now)
    still_deposited = and_(v.anonymized_at.is_(None), v.has_deposit.is_(True), v.enrolled.is_(False), v.withdrawn_at.is_(None))
    if field == "enroll":
        # 不限半年內參觀：預繳半年以上、早該入學的更要處理。轉其他學期的在表單上標了，不算。
        return and_(still_deposited, v.transfer_term.is_(False), _term_starts_by(today - timedelta(days=ENROLL_AFTER_DAYS)))
    if field == "follow_up":
        return and_(still_deposited, v.follow_up_at <= now)
    if field == "withdraw_reason":
        return and_(v.anonymized_at.is_(None), v.withdrawn_at.is_not(None), v.withdraw_reason_category.is_(None))
    if field == "term":
        return and_(v.anonymized_at.is_(None), or_(v.target_school_year.is_(None), v.target_semester.is_(None)))
    fields: dict[MissingField, ColumnElement[bool]] = {
        # 年齡還不到幼幼班的不是漏填（grades.grade_label 寫「未滿 2 歲」）。
        "grade": and_(v.grade.is_(None), func.coalesce(underage(), literal_column("false")).is_(False)),
        "category": v.source_category.is_(None),
        "guide": _blank(v.tour_guide_name),
        # 同一個孩子另一次參觀已經預繳的不用補：替他填一個「未預繳原因」會混進原因分佈。
        "reason": and_(
            v.no_deposit_reason.is_(None), v.has_deposit.is_(False), v.withdrawn_at.is_(None),
            v.visit_date <= today - timedelta(days=REASON_AFTER_DAYS),
            not_(paid_on_another_visit()),
        ),
    }
    return and_(v.anonymized_at.is_(None), v.visit_date > today - timedelta(days=WINDOW_DAYS), fields[field])

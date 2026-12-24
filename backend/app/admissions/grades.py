"""統計用的班別（2026-12-23）：把「年齡還不到幼幼班」和「沒填」分開。

班別是依生日與入學學年推的（academic.grade_for_birthday）；入學那年 9/1 還沒滿 2 歲的推不出來，存成空的。
滿 2 歲就能在學期中入學，這些家長是真的有需求，混在「未填寫」裡看不出有幾位，也會叫老師去補其實填過的資料。
只給 SQL 條件、不查資料庫；訪視明細的篩選（completeness.py）與統計（facts.py、stats.py）共用。"""
from __future__ import annotations

from sqlalchemy import ColumnElement, case, func, literal_column

from app.admissions.constants import UNDERAGE_LABEL
from app.admissions.models import RecruitmentVisit


def underage() -> ColumnElement[bool]:
    """入學那年 9/1 還沒滿 2 歲（年級換算同 academic.grade_for_birthday）；沒有生日或入學學年是 NULL。
    數字寫成字面值：這個條件會出現在 GROUP BY，用參數的話 asyncpg 會把兩處當成不同的運算式。"""
    v = RecruitmentVisit
    return v.birthday > func.make_date(v.target_school_year + literal_column("1909"), literal_column("9"), literal_column("1"))


def grade_label() -> ColumnElement[str | None]:
    """統計用的班別：填了就照填的；沒填但年齡還不到幼幼班的寫「未滿 2 歲」，其餘沒填的是 NULL。"""
    v = RecruitmentVisit
    return case((v.grade.is_not(None), v.grade), (underage(), literal_column(f"'{UNDERAGE_LABEL}'")), else_=None).label("grade")

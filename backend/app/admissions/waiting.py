"""參觀後還沒預繳的家長，現在是哪一種（2026-12-23 規格 §3.2）。

原本「逾 14 天待追」「冷名單」只看參觀幾天了：一年前參觀、那一學期早就開學的也一直列著，數字只增不減，
看不出今天該打給誰。這裡改看三件事——入學時間還來不來得及、有沒有聯絡過、排了下次沒有。

只有純函式、不碰資料庫：招生進度（progress.py）、未預繳名單與警示（stats.py）都用這一份，
同一位家長在每個畫面上才會是同一種。
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from app.admissions.academic import term_bounds

# 一直沒聯絡過的家長：入學學期開始、參觀也滿這麼多天，就當成入學時間已過（同「冷名單」的 90 天）。
# 還不確定什麼時候入學的會記成參觀當時的學期，所以要從參觀那天起算，留三個月讓老師打第一通電話。
INTAKE_GRACE_DAYS = 90
# 參觀滿這麼多天還沒聯絡過、也沒排下次，就該聯絡了。
FIRST_CONTACT_DAYS = 3

WaitingState = Literal["open", "dropped", "passed"]
ContactState = Literal["due", "never", "new", "scheduled"]
# 「該聯絡的」：約好的時間到了，或參觀後還沒排聯絡時間（never：大多一次都沒聯絡過，也有聯絡過、預繳後又取消的）。
NEEDS_CONTACT: tuple[ContactState, ...] = ("due", "never")


def intake_start(visit_date: date, school_year: int | None, semester: int | None) -> date:
    """這位家長想入學的那個學期從哪一天開始。沒填入學學期的，當成參觀之後最近的 8 月
    （新學年是主要的入學時間）：寧可多留在名單上，也不要因為資料沒填就不見。"""
    if school_year is not None:
        return term_bounds(school_year, semester or 1)[0]
    this_august = date(visit_date.year, 8, 1)
    return this_august if visit_date <= this_august else date(visit_date.year + 1, 8, 1)


def intake_passed(visit_date: date, school_year: int | None, semester: int | None, today: date) -> bool:
    """入學學期已經開始、而且從開始那天與參觀那天較晚的算起滿 INTAKE_GRACE_DAYS 天。
    學期中才來參觀、想盡快入學的，從參觀那天算，不會一參觀就變成「已過」。
    這是系統依日期推的，不是誰決定的，所以只用在一直沒聯絡過的家長（見 waiting_state）。"""
    return (today - max(intake_start(visit_date, school_year, semester), visit_date)).days >= INTAKE_GRACE_DAYS


def waiting_state(
    *, visit_date: date, school_year: int | None, semester: int | None,
    follow_up_at: datetime | None, last_contacted_at: datetime | None, given_up: bool, today: date,
) -> WaitingState:
    """只給「參觀過、沒預繳、沒退出」的訪視用。

    - given_up（facts.given_up）＝不用再追：老師最後一次的決定是「不用再追」，或同一個孩子另一次參觀已經預繳。
      是人決定的，比依日期推的優先。不能只看「聯絡過、沒有排下次」：預繳後又取消的、只改過下次聯絡的都會認錯。
    - 排了下次聯絡就是還在考慮：有人正在追，不管入學時間過了沒。
    - 一次都沒聯絡過、入學時間就過了＝入學時間已過：看得出有多少家長是沒人打過電話的。
    - 其餘都還在考慮，包括取消預繳、取消退出之後又回到「已訪視」、還沒重新聯絡的。"""
    if given_up:
        return "dropped"
    if follow_up_at is not None:
        return "open"
    return "passed" if last_contacted_at is None and intake_passed(visit_date, school_year, semester, today) else "open"


def contact_state(*, visit_date: date, follow_up_at: datetime | None, now: datetime, today: date) -> ContactState:
    """還在考慮的家長：約好的時間到了、還沒到、沒聯絡也沒排，或剛參觀完。"""
    if follow_up_at is not None:
        return "due" if follow_up_at <= now else "scheduled"
    return "never" if (today - visit_date).days >= FIRST_CONTACT_DAYS else "new"

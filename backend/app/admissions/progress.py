"""招生進度：招生統計打開的第一頁（2026-12-23，docs/specs/2026-12-23-admissions-progress-design.md）。

由上到下回答三件事：最近好不好（近 30 天與前 30 天）、各入學學期招到哪裡（離目標還差幾位）、
該做什麼（只列處理了就會消失的事）。看這一校全部的入學學期，不受頁首學年學期影響。

本檔分兩層：`compute_*` 只吃整理好的事實（facts.VisitFact），純函式、不碰資料庫；`query_progress`、
`query_campuses` 查庫再組起來。只描述已經發生的事，不預測、不替家長打分數。只讀：不 flush、不 commit。

單位是招生訪視（一個孩子一次參觀算一筆），同招生統計其他表。每一筆剛好在一種狀態，所以
參觀＝預繳（含已註冊）＋退出＋還在考慮＋不用再追＋入學時間已過。
"""
from __future__ import annotations

from collections.abc import Callable, Iterable, Sequence
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions import completeness, constants
from app.admissions.academic import current_term, roc_month, shift_roc_month, term_bounds
from app.admissions.channels import channels_of
from app.admissions.facts import RECENT_DAYS, VisitFact, load_facts
from app.admissions.history.models import CampusTermEnrollment
from app.admissions.models import RecruitmentVisit
from app.admissions.roster import service as roster_service
from app.admissions.waiting import contact_state
from app.booking import exclusion, pending_kinds
from app.booking.models import VisitRequest
from app.common.timezones import now_utc, today_local

# 走勢最多往回看幾個月（含本月）。
MONTHS_LIMIT = 12
# 「參觀後幾天內就預繳」：各月都給同樣長的時間才比得起，剛參觀的月份還沒滿就不寫。
EARLY_DAYS = 30
CHANNEL_DAYS = 90
# 主要在招的學期：最近這麼多天最多家長要的那一個。
MAIN_TERM_DAYS = 90

# 一筆訪視剛好在一種狀態（deposited 不含已註冊的）。
STATUSES = ("enrolled", "deposited", "withdrawn", "open", "dropped", "passed")
GRADE_ROWS: tuple[str | None, ...] = (*constants.GRADES, constants.UNDERAGE_LABEL, None)

Term = tuple[int, int]


def status_of(fact: VisitFact, today: date) -> str:
    return fact.waiting(today) or fact.stage


def _counts(facts: Iterable[VisitFact], today: date) -> dict[str, int]:
    """參觀、預繳（含已註冊，同其他表的「預繳人數」）、註冊，與還沒預繳的三種加退出。"""
    counts = dict.fromkeys(STATUSES, 0)
    for fact in facts:
        counts[status_of(fact, today)] += 1
    return {
        "visits": sum(counts.values()),
        "deposits": counts["deposited"] + counts["enrolled"],
        "enrolled": counts["enrolled"],
        "withdrawn": counts["withdrawn"],
        "open": counts["open"],
        "dropped": counts["dropped"],
        "passed": counts["passed"],
    }


def _between(facts: Iterable[VisitFact], get: Callable[[VisitFact], date | None], start: date, end: date) -> int:
    return sum(1 for fact in facts if (day := get(fact)) is not None and start <= day <= end)


# 依「發生的那一天」數：和「那段期間參觀的人裡有幾位預繳」是兩回事。
EVENTS: dict[str, Callable[[VisitFact], date | None]] = {
    "visits": lambda fact: fact.visit_date,
    "deposits": lambda fact: fact.deposit_on,
    "enrollments": lambda fact: fact.enrolled_on,
    "withdrawals": lambda fact: fact.withdrawn_on,
}


def compute_recent(facts: Sequence[VisitFact], today: date) -> dict[str, Any]:
    """近 30 天（含今天）與前 30 天各發生幾件。這一校最早一筆的參觀日或建檔日晚於前 30 天的開頭時 comparable 是假：
    才剛開始記的學校，前一段少不是真的少；補登了更早的參觀也一樣，那時候的預繳不知道是哪一天收到的。"""
    start = today - timedelta(days=RECENT_DAYS - 1)
    before_end = start - timedelta(days=1)
    before_start = before_end - timedelta(days=RECENT_DAYS - 1)
    first = min((fact.visit_date for fact in facts), default=None)
    entered = min((fact.entered_on for fact in facts if fact.entered_on is not None), default=first)
    return {
        "days": RECENT_DAYS,
        "date_from": start,
        "date_to": today,
        "comparable": first is not None and entered is not None and max(first, entered) <= before_start,
        **{
            name: {"current": _between(facts, get, start, today), "previous": _between(facts, get, before_start, before_end)}
            for name, get in EVENTS.items()
        },
        "deposits_without_date": sum(1 for fact in facts if fact.missing_deposit_time),
        "enrollments_without_date": sum(1 for fact in facts if fact.missing_enroll_time),
    }


def compute_months(facts: Sequence[VisitFact], today: date) -> list[dict[str, Any]]:
    """每個參觀月份一列：那個月參觀的家長現在到哪一步，另外寫那個月發生幾件預繳、註冊、退出（註冊日填在未來的，到那天才算）。
    從第一筆訪視的月份開始，最多 MONTHS_LIMIT 個月；中間沒有人參觀的月份也列。"""
    if not facts:
        return []
    last = roc_month(today)
    earliest = roc_month(min(fact.visit_date for fact in facts))
    months = [shift_roc_month(last, -offset) for offset in range(MONTHS_LIMIT - 1, -1, -1)]
    # 「115.09」這種寫法，同樣位數時字串順序就是時間順序（三位數民國年）。
    shown = [month for month in months if month >= earliest]
    by_visit: dict[str, list[VisitFact]] = {month: [] for month in shown}
    happened = {month: dict.fromkeys(("deposits", "enrollments", "withdrawals"), 0) for month in shown}
    for fact in facts:
        if fact.month in by_visit:
            by_visit[fact.month].append(fact)
        for name, counted in (("deposits", fact.deposit_on), ("enrollments", fact.enrolled_on), ("withdrawals", fact.withdrawn_on)):
            if counted is not None and counted <= today and (month := roc_month(counted)) in happened:
                happened[month][name] += 1
    return [
        {"month": month, **_counts(group, today), "happened": happened[month], "early": _early(group, today)}
        for month, group in by_visit.items()
    ]


def _early(group: Sequence[VisitFact], today: date) -> dict[str, int] | None:
    """參觀後 EARLY_DAYS 天內預繳的筆數；這個月還有人沒滿那麼多天（或沒有算得出來的）就是 None。
    事後補登的、預繳過卻沒有紀錄時間的都不知道花了幾天，分子分母都不算。"""
    known = [fact for fact in group if not fact.backfilled and not fact.missing_deposit_time]
    if not known or max(fact.visit_date for fact in group) > today - timedelta(days=EARLY_DAYS):
        return None
    quick = sum(1 for fact in known if fact.deposit_on is not None and (fact.deposit_on - fact.visit_date).days <= EARLY_DAYS)
    return {"deposits": quick, "visits": len(known)}


def _term_of(fact: VisitFact) -> Term | None:
    """入學學期；學年、學期少一個就算沒填（同「沒填入學學期」的篩選，名單與明細也篩不到只填一半的）。"""
    return None if fact.school_year is None or fact.semester is None else (fact.school_year, fact.semester)


def next_first_term(today: date) -> Term:
    """下一個 8 月入學的學期（還沒開學的上學期）。"""
    return current_term(today)[0] + 1, 1


def main_term(facts: Iterable[VisitFact], today: date) -> Term:
    """主要在招的學期：開頭那句話講的、預設展開的那一個。下一個 8 月是主要的入學時間，最近 90 天要它的家長
    只要有最多那一學期的一半就看它（不會這週講 2 月、下週講 8 月）；明顯比較少才看最多家長要、還沒結束的那一個。"""
    since = today - timedelta(days=MAIN_TERM_DAYS - 1)
    counts: dict[Term, int] = {}
    for fact in facts:
        term = _term_of(fact)
        if term is not None and since <= fact.visit_date <= today and term_bounds(*term)[1] >= today:
            counts[term] = counts.get(term, 0) + 1
    coming = next_first_term(today)
    if not counts:
        return coming
    most = max(counts, key=lambda term: (counts[term], term))
    return coming if counts.get(coming, 0) * 2 >= counts[most] else most


def compute_terms(facts: Sequence[VisitFact], today: date, always: Iterable[Term] = ()) -> list[dict[str, Any]]:
    """各入學學期招到哪裡，舊到新；沒填入學學期的放最後（school_year 是 None）。目前學期、下一個 8 月與 always（有缺額
    可以看的學期）一定列，還沒有人要也看得到是 0。每一列附各年級（未滿 2 歲、沒填年級的有才列）。"""
    groups: dict[Term | None, list[VisitFact]] = {current_term(today): [], next_first_term(today): [], **{term: [] for term in always}}
    for fact in facts:
        groups.setdefault(_term_of(fact), []).append(fact)
    rows = []
    for term in sorted(groups, key=lambda item: (item is None, item or (0, 0))):
        group = groups[term]
        starts_on, ends_on = term_bounds(*term) if term is not None else (None, None)
        rows.append({
            "school_year": term[0] if term else None,
            "semester": term[1] if term else None,
            "starts_on": starts_on,
            "ended": ends_on is not None and ends_on < today,
            **_counts(group, today),
            "grades": [
                {"grade": grade, **_counts(of_grade, today)}
                for grade in GRADE_ROWS
                if (of_grade := [fact for fact in group if fact.grade == grade]) or grade in constants.GRADES
            ],
        })
    return rows


def compute_contact(facts: Iterable[VisitFact], now: datetime, today: date) -> dict[str, Any]:
    """該聯絡的家長：約好的時間到了（due）、參觀後還沒排聯絡時間（never）。"""
    due: list[date] = []
    never: list[date] = []
    for fact in facts:
        if fact.waiting(today) != "open":
            continue
        state = contact_state(visit_date=fact.visit_date, follow_up_at=fact.follow_up_at, now=now, today=today)
        if state == "due" and fact.follow_up_at is not None:
            due.append(today_local(fact.follow_up_at))
        elif state == "never":
            never.append(fact.visit_date)
    return {
        "total": len(due) + len(never),
        "due": len(due),
        "due_since": min(due, default=None),
        "never": len(never),
        "never_since": min(never, default=None),
    }


def compute_channels(facts: Iterable[VisitFact], today: date) -> dict[str, Any]:
    """近 90 天參觀的家長怎麼知道我們，複選的每個管道各算一次（同來源分析）。"""
    since = today - timedelta(days=CHANNEL_DAYS - 1)
    recent = [fact for fact in facts if since <= fact.visit_date <= today]
    rows: dict[str, dict[str, Any]] = {}
    for fact in recent:
        for channel in channels_of(fact.source):
            row = rows.setdefault(channel, {"channel": channel, "visits": 0, "deposits": 0})
            row["visits"] += 1
            row["deposits"] += fact.has_deposit
    return {
        "days": CHANNEL_DAYS,
        "visits": len(recent),
        "rows": sorted(rows.values(), key=lambda row: (-row["visits"], row["channel"])),
    }


def _seats(block: Any) -> dict[str, Any]:
    """編班與缺額的一個區塊（GapBlockOut）→ 這裡要的幾個數字。gap 是負的代表還缺。"""
    estimate = next(rows for name, rows in block.rows.items() if name in ("estimate", "estimate_next"))
    return {
        "estimate": estimate["total"],
        "target": block.targets["total"] if block.gap["total"] is not None else None,
        "gap": block.gap["total"],
        "next_tier": block.tier.next,
        "next_tier_short": block.tier.short,
        "grades": [
            {"grade": grade, "estimate": estimate[grade], "target": block.targets[grade], "gap": block.gap[grade]}
            for grade in constants.GRADES
        ],
    }


async def _seats_by_term(db: AsyncSession, campus_key: str, today: date) -> tuple[dict[Term, dict[str, Any]], int]:
    """各學期的預估對目標，與編班表還沒跟上看板退預繳的人數。"""
    school_year, _ = current_term(today)
    outlook = await roster_service.gap_outlook(db, campus_key, school_year, today)
    if outlook is None:
        return {}, 0
    return {(school_year, 2): _seats(outlook.current), (school_year + 1, 1): _seats(outlook.next)}, outlook.stale_deposits


async def _last_year(db: AsyncSession, campus_key: str, term: Term) -> dict[str, Any] | None:
    """去年同一個學期最後的新生數字：園方「目標執行統計表」（資料匯入的歷年註冊），四個年級都有才加總。"""
    rows = list(await db.scalars(
        select(CampusTermEnrollment).where(
            CampusTermEnrollment.campus_key == campus_key,
            CampusTermEnrollment.school_year == term[0] - 1,
            CampusTermEnrollment.semester == term[1],
        )
    ))
    if len(rows) < len(constants.GRADES):
        return None
    totals: dict[str, int] = {}
    for name, column in (("visits", "new_visits"), ("deposits", "new_deposits"), ("registered", "new_registered")):
        values = [getattr(row, column) for row in rows]
        if any(value is None for value in values):
            return None
        totals[name] = sum(values)
    return {"school_year": term[0] - 1, "semester": term[1], "as_of": max(row.as_of for row in rows), **totals}


async def _unmarked(db: AsyncSession, campus_keys: Sequence[str], now: datetime) -> dict[str, int]:
    """場次過了、還沒標記到場或沒來的預約（同總覽與參觀預約的「待標記」，測試與重複的不算）。"""
    rows = await db.execute(
        select(VisitRequest.campus_key, func.count())
        .where(
            VisitRequest.campus_key.in_(campus_keys),
            pending_kinds.condition("awaiting_attendance", now),
            exclusion.not_excluded(),
        )
        .group_by(VisitRequest.campus_key)
    )
    return {key: int(count) for key, count in rows.all()}


async def _missing(db: AsyncSession, campus_key: str, now: datetime) -> dict[str, int]:
    """每一項待處理各有幾筆（同訪視明細 missing 篩選的條件，點過去就是同一批）。"""
    row = (await db.execute(
        select(
            *(func.count().filter(completeness.missing_condition(field, now)).label(field) for field in completeness.MISSING_FIELDS),
        ).select_from(RecruitmentVisit).where(RecruitmentVisit.campus_key == campus_key)
    )).one()
    return {name: int(value) for name, value in row._mapping.items()}


async def query_progress(db: AsyncSession, campus_key: str, now: datetime | None = None) -> dict[str, Any]:
    now = now or now_utc()
    today = today_local(now)
    facts = await load_facts(db, [RecruitmentVisit.campus_key == campus_key])
    seats, stale_deposits = await _seats_by_term(db, campus_key, today)
    main = main_term(facts, today)
    terms = [
        {**row, "seats": seats.get((row["school_year"], row["semester"]))}
        for row in compute_terms(facts, today, seats)
    ]
    return {
        "as_of": now,
        "campus_key": campus_key,
        "visits": len(facts),
        "recent": compute_recent(facts, today),
        "months": compute_months(facts, today),
        "early_days": EARLY_DAYS,
        "terms": terms,
        "main_term": {"school_year": main[0], "semester": main[1]},
        "last_year": await _last_year(db, campus_key, main),
        "contact": compute_contact(facts, now, today),
        "unmarked": (await _unmarked(db, [campus_key], now)).get(campus_key, 0),
        "roster_stale": stale_deposits,
        "missing": await _missing(db, campus_key, now),
        "channels": compute_channels(facts, today),
    }


async def query_campuses(db: AsyncSession, campus_keys: list[str], now: datetime | None = None) -> dict[str, Any]:
    """看得到的各校一校一列，都看下一個 8 月入學的那一屆，五校才比得起。"""
    now = now or now_utc()
    today = today_local(now)
    term = next_first_term(today)
    facts = await load_facts(db, [RecruitmentVisit.campus_key.in_(campus_keys)])
    unmarked = await _unmarked(db, campus_keys, now)
    rows = []
    for campus_key in campus_keys:
        own = [fact for fact in facts if fact.campus_key == campus_key]
        recent = compute_recent(own, today)
        intake = _counts([fact for fact in own if _term_of(fact) == term], today)
        rows.append({
            "campus_key": campus_key,
            "visits": recent["visits"],
            "deposits": recent["deposits"],
            "comparable": recent["comparable"],
            "intake": intake,
            "seats": (await _seats_by_term(db, campus_key, today))[0].get(term),
            "contact": compute_contact(own, now, today)["total"],
            "unmarked": unmarked.get(campus_key, 0),
        })
    return {"as_of": now, "days": RECENT_DAYS, "term": {"school_year": term[0], "semester": term[1]}, "rows": rows}

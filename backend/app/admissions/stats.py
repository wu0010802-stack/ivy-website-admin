"""招生統計（規格第 9 節）。

移植園務 ivy-backend dfd230c3 的 api/recruitment/stats.py::_query_stats 與 api/recruitment/shared.py
（_visit_metric_cases、_metric_snapshot、_select_reference_month、_build_month_over_month、
_build_ytd_snapshot、_build_alerts、_build_action_queue、_find_source_imbalance）。
只讀：不 flush、不 commit、不寫稽核。

刻意與園務不同（contracts/ivy-recruitment/README.md「## 刻意與園務不同的地方」）：
- 比率分母 0 回 None（園務回 0）；月比任一邊是 None，delta 也是 None。
- 來源不做別名合併；不做童年綠地、預計就讀月份。行政區與里由區域分析另外算
  （area.py，2026-10-08 區域分析規格），不進 /stats。
- 同票排序加第二鍵：標籤字串升序。
- 行動入口「查看區域機會」改為「查看來源結構」（REVIEW_SOURCE），只在來源失衡時出現。
- 未預繳的逾期、冷名單看參觀日（台北日期），園務看 created_at（2026-10-06，第 16 點）。
- 參考月份格式錯丟 InvalidReferenceMonth（路由轉 422）；園務是未處理的 ValueError。
- SQL 只 GROUP BY 原始欄位，「未填寫」「未分類」在 Python 合併：asyncpg 用伺服器端參數，
  GROUP BY coalesce(x, $2) 與 SELECT coalesce(x, $1) 會被判定成不同運算式。
- 「本月漏斗轉換下滑」改判斷（2026-10-12，契約第 19 點）：不再比月比的百分點，改看本月家長依過去的預繳速度
  到今天應有幾筆預繳（deposit_pace.py）；也不再比參觀轉註冊。標題改「本月預繳比過去慢」。
- 「來源結構失衡」改判斷（同上）：占比 ≥ 40% 不變，改拿這個來源和同一個 90 天窗口內的其他來源比預繳速度。
- 班別、來源、帶參觀老師每列加可能範圍 visit_to_deposit_range（estimation.rate_range）；回應多 deposit_timing、deposit_pace。
- 2026-12-23（契約第 21–25 點）：近 30／90 天看參觀日，補登一批舊資料不會變成「近 30 天」；來源依管道歸類
  （channels.py），複選的各算一次；高潛力積壓只算現在該聯絡的（waiting.py），處理完警示會消失；
  五校比較可以不選學年，另給「同樣給 60 天」的比率；沒填班別但年齡還不到幼幼班的寫「未滿 2 歲」；
  排除轉期→註冊率的分子也排除轉期（園務沒有排除，會超過 100%）；參考月份預設不取還沒到的月份。
- 月比改同期（2026-12-23 使用者裁定，契約第 26 點）：上個月只看到一個月前的今天，狀態也照歷程還原成那一天的。
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta
from typing import Any, Callable, Iterable

from sqlalchemy import String, and_, case, cast, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions import deposit_pace, estimation, intake
from app.admissions.academic import ROC_MONTH_RE, roc_month, same_day_last_month, shift_roc_month
from app.admissions.channels import OTHER, UNFILLED, channels_of
from app.admissions.constants import (
    GRADES, MISSING_CHILD_NAME, NO_DEPOSIT_PRIORITY, UNDERAGE_LABEL, WITHDRAW_REASON_CATEGORIES, split_tour_guides,
)
from app.admissions.facts import VisitFact, given_up, load_facts, stages_as_of
from app.admissions.grades import grade_label
from app.admissions.models import RecruitmentVisit
from app.admissions.waiting import FIRST_CONTACT_DAYS, NEEDS_CONTACT, contact_state, waiting_state
from app.common.timezones import now_utc, today_local

# 門檻（園務 shared.py:54、77-82）。
TOP_SOURCES_COUNT = 10
HIGH_POTENTIAL_BACKLOG_THRESHOLD = 5
DEFAULT_OVERDUE_DAYS = 14
COLD_LEAD_DAYS = 90
SOURCE_IMBALANCE_SHARE_THRESHOLD = 40.0
ACTION_QUEUE_LIMIT = 3
ROLLING_SHORT_DAYS = 30
ROLLING_LONG_DAYS = 90
# 一個管道最多列幾種寫法；其餘只算種數。
VARIANT_LIMIT = 12
# 五校比較「同樣給 60 天」：各校開始記錄的時間不同，剛開始記的學校家長多半還沒走到註冊，
# 直接比註冊率等於比誰的資料比較舊（2026-12-23）。
MATURE_DAYS = 60

# 官網 month 必填，資料不會走到「未知」與 roc_month_sort_key／_by_year 的防禦分支；照搬以利對照園務。
UNKNOWN_MONTH = "未知"
UNCLASSIFIED_REASON = "未分類"
MONTH_TOTAL = "合計"

COUNT_FIELDS = ("visit", "deposit", "enrolled", "transfer_term", "pending_deposit", "effective_deposit", "effective_enrolled")
RATE_FIELDS = ("visit_to_deposit_rate", "visit_to_enrolled_rate", "deposit_to_enrolled_rate", "effective_to_enrolled_rate")
_MOM_COUNT_FIELDS = ("visit", "deposit", "enrolled", "effective_deposit", "pending_deposit")
_FUNNEL_FIELDS = ("visit", "deposit", "enrolled", "transfer_term", "effective_deposit", "pending_deposit")
_REASON_PRIORITY = {reason: level for level, reasons in NO_DEPOSIT_PRIORITY.items() for reason in reasons}
_SUMMARY_FIELDS = ("high_potential_count", "overdue_followup_count", "cold_count")
_MONTH_GRADE_FIELDS = ("visit", "deposit", "enrolled", "deposit_received", "enrolled_received", "withdrawn")


class InvalidReferenceMonth(ValueError):
    """參考月份不是「民國年.月」。訊息照園務 utils/roc_month_utils.py 原文。"""


def pct(num: int, den: int) -> float | None:
    """百分比到小數一位；分母 0 回 None（規格 9.2，園務回 0）。"""
    return round(num / den * 100, 1) if den else None


def metric_snapshot(
    visit: int = 0,
    deposit: int = 0,
    enrolled: int = 0,
    transfer_term: int = 0,
    pending_deposit: int = 0,
    effective_deposit: int = 0,
    effective_enrolled: int = 0,
) -> dict[str, Any]:
    return {
        "visit": visit,
        "deposit": deposit,
        "enrolled": enrolled,
        "transfer_term": transfer_term,
        "pending_deposit": pending_deposit,
        "effective_deposit": effective_deposit,
        "effective_enrolled": effective_enrolled,
        "visit_to_deposit_rate": pct(deposit, visit),
        "visit_to_enrolled_rate": pct(enrolled, visit),
        "deposit_to_enrolled_rate": pct(enrolled, deposit),
        "effective_to_enrolled_rate": pct(effective_enrolled, effective_deposit),
    }


def normalize_roc_month(value: str | None) -> str | None:
    """「115.3」→「115.03」；空值回 None；格式錯丟 InvalidReferenceMonth。"""
    if value is None:
        return None
    text = value.strip()
    if not text:
        return None
    parts = text.split(".")
    if len(parts) != 2:
        raise InvalidReferenceMonth("月份格式應為 民國年.月，如 115.03")
    try:
        year, month = int(parts[0]), int(parts[1])
    except ValueError as exc:
        raise InvalidReferenceMonth("月份格式錯誤") from exc
    if year <= 0:
        raise InvalidReferenceMonth(f"年份須為正整數，收到 {parts[0]}")
    if not 1 <= month <= 12:
        raise InvalidReferenceMonth(f"月份須在 1-12 之間，收到 {month}")
    return f"{year}.{month:02d}"


def _safe_normalize(value: str | None) -> str | None:
    try:
        return normalize_roc_month(value)
    except InvalidReferenceMonth:
        stripped = (value or "").strip()
        return stripped or None


def roc_month_sort_key(value: str | None) -> tuple[int, int, str]:
    """園務 roc_month_sort_key：無法解析的排倒數第二，空值與「未知」排最後。
    官網 month 必填，資料不會走到 999998／999999 兩個分支；照搬以利對照園務。"""
    normalized = _safe_normalize(value)
    if normalized in (None, "", UNKNOWN_MONTH):
        return (999999, 99, normalized or "")
    parts = normalized.split(".")
    if len(parts) != 2 or not parts[0].isdigit() or not parts[1].isdigit():
        return (999998, 99, normalized)
    return (int(parts[0]), int(parts[1]), normalized)


def _month_parts(value: str) -> tuple[int, int]:
    normalized = normalize_roc_month(value)
    if normalized is None:
        raise InvalidReferenceMonth("月份格式錯誤")
    year, month = normalized.split(".")
    return int(year), int(month)


def _latest_month(monthly: list[dict[str, Any]], this_month: str) -> str | None:
    """最新有資料的月份，不晚於這個月：參觀日打錯年份的一筆（2027 年）不會讓「本月」變成那個月。
    全部都在未來時才退回最後一個月。"""
    months = [month for row in monthly if (month := _safe_normalize(row["month"]))]
    past = [month for month in months if roc_month_sort_key(month) <= roc_month_sort_key(this_month)]
    return (past or months or [None])[-1]


def _previous_month(month: str | None) -> str | None:
    if not month:
        return None
    try:
        _month_parts(month)
    except InvalidReferenceMonth:
        return None
    return shift_roc_month(month, -1)


def _label(value: str | None, fallback: str) -> str:
    return fallback if value is None else value


def _metric_cases() -> dict[str, Any]:
    """園務 _visit_metric_cases：effective＝預繳且未轉學期；pending＝預繳、未註冊、未轉學期。"""
    v = RecruitmentVisit
    return {
        "deposit": case((v.has_deposit.is_(True), 1), else_=0),
        "enrolled": case((v.enrolled.is_(True), 1), else_=0),
        "transfer_term": case((v.transfer_term.is_(True), 1), else_=0),
        "pending_deposit": case(
            (and_(v.has_deposit.is_(True), v.enrolled.is_(False), v.transfer_term.is_(False)), 1), else_=0
        ),
        "effective_deposit": case((and_(v.has_deposit.is_(True), v.transfer_term.is_(False)), 1), else_=0),
        # 排除轉期→註冊率的分子：分母不算轉期，分子也不能算，不然會超過 100%。
        "effective_enrolled": case(
            (and_(v.enrolled.is_(True), v.has_deposit.is_(True), v.transfer_term.is_(False)), 1), else_=0
        ),
    }


def _count_columns() -> list[Any]:
    return [
        func.count(RecruitmentVisit.id).label("visit"),
        *(func.coalesce(func.sum(expr), 0).label(name) for name, expr in _metric_cases().items()),
    ]


def _counts(row: Any) -> dict[str, int]:
    return {name: int(getattr(row, name) or 0) for name in COUNT_FIELDS}


def _base_filters(campus_key: str, school_year: int | None, semester: int | None) -> list[Any]:
    filters: list[Any] = [RecruitmentVisit.campus_key == campus_key]
    if school_year is not None:
        filters.append(RecruitmentVisit.target_school_year == school_year)
    if semester is not None:
        filters.append(RecruitmentVisit.target_semester == semester)
    return filters


async def _without_term(db: AsyncSession, campus_key: str, school_year: int | None, semester: int | None) -> int:
    """選了入學學年或學期時，這一校有幾筆沒填、所以選哪一個都不會算到（看板同樣會提醒）；沒選就是 0。"""
    v = RecruitmentVisit
    blank = [column.is_(None) for column, wanted in ((v.target_school_year, school_year), (v.target_semester, semester)) if wanted is not None]
    if not blank:
        return 0
    return int(await db.scalar(select(func.count(v.id)).where(v.campus_key == campus_key, or_(*blank))) or 0)


async def _aggregate(db: AsyncSession, filters: list[Any]) -> dict[str, Any]:
    row = (await db.execute(select(*_count_columns()).where(*filters))).one()
    return metric_snapshot(**_counts(row))


async def _grouped(db: AsyncSession, filters: list[Any], *columns: Any) -> list[Any]:
    stmt = select(*columns, *_count_columns()).where(*filters).group_by(*columns)
    return list((await db.execute(stmt)).all())


def _merge(rows: Iterable[Any], key: Callable[[Any], Any]) -> dict[Any, dict[str, int]]:
    """依標籤合併計數：NULL 與字面上的「未填寫」併成同一組（園務 SQL 分組後也是同一個標籤）。"""
    merged: dict[Any, dict[str, int]] = {}
    for row in rows:
        bucket = merged.setdefault(key(row), dict.fromkeys(COUNT_FIELDS, 0))
        for name, value in _counts(row).items():
            bucket[name] += value
    return merged


async def _unique_counts(db: AsyncSession, filters: list[Any]) -> tuple[int, int]:
    """園務 stats.py:122-139：coalesce(姓名,'')||'|'||coalesce(生日字串,'')，不 trim、不分大小寫。
    已匿名化的列姓名都是同一段固定文字、生日為空，照園務的鍵會被併成同一個孩子；
    改用列 id 當鍵，一筆算一個。到場時自動建立、還沒補姓名的訪視也一樣：姓名都是
    「（未填姓名）」、生日為空，不同家庭會被算成同一個孩子（2026-11-12 QA M7），同樣一筆算一個；
    有填生日的照舊用鍵。"""
    person_key = func.coalesce(RecruitmentVisit.child_name, "") + "|" + func.coalesce(cast(RecruitmentVisit.birthday, String), "")
    unnamed = and_(RecruitmentVisit.child_name == MISSING_CHILD_NAME, RecruitmentVisit.birthday.is_(None))
    key = case(
        (RecruitmentVisit.anonymized_at.is_not(None), "anonymized|" + cast(RecruitmentVisit.id, String)),
        (unnamed, "unnamed|" + cast(RecruitmentVisit.id, String)),
        else_=person_key,
    )
    deposit_key = case((RecruitmentVisit.has_deposit.is_(True), key), else_=None)
    row = (
        await db.execute(select(func.count(func.distinct(key)), func.count(func.distinct(deposit_key))).where(*filters))
    ).one()
    return int(row[0] or 0), int(row[1] or 0)


def _monthly(rows: list[Any]) -> list[dict[str, Any]]:
    merged = _merge(rows, lambda row: _label(row.month, UNKNOWN_MONTH))
    return sorted(
        ({"month": month, **metric_snapshot(**counts)} for month, counts in merged.items()),
        key=lambda item: roc_month_sort_key(item["month"]),
    )


def _by_year(monthly: list[dict[str, Any]]) -> list[dict[str, Any]]:
    yearly: dict[str, dict[str, int]] = {}
    for row in monthly:
        label = row["month"]
        # 官網 month 必填，不會有「未知」；照搬園務以利對照。
        if label in (None, "", UNKNOWN_MONTH) or "." not in label:
            continue
        bucket = yearly.setdefault(label.split(".", 1)[0], dict.fromkeys(COUNT_FIELDS, 0))
        for name in COUNT_FIELDS:
            bucket[name] += row[name]
    order = sorted(yearly, key=lambda year: (int(year) if year.isdigit() else 999999, year))
    return [{"year": year, **metric_snapshot(**yearly[year])} for year in order]


def _with_range(rows: list[dict[str, Any]], prior: float | None) -> list[dict[str, Any]]:
    """各列加可能範圍（2026-10-12 規格 §7）：預繳數、參觀數照列上的值，全體由呼叫端給。"""
    return [{**row, "visit_to_deposit_range": estimation.rate_range(row["deposit"], row["visit"], prior)} for row in rows]


def _by_grade(rows: list[Any]) -> list[dict[str, Any]]:
    merged = _merge(rows, lambda row: _label(row.grade, UNFILLED))
    result = [
        {
            "grade": grade,
            "visit": c["visit"],
            "deposit": c["deposit"],
            "enrolled": c["enrolled"],
            "visit_to_deposit_rate": pct(c["deposit"], c["visit"]),
            "visit_to_enrolled_rate": pct(c["enrolled"], c["visit"]),
            "deposit_to_enrolled_rate": pct(c["enrolled"], c["deposit"]),
        }
        for grade, c in merged.items()
    ]
    return sorted(result, key=lambda item: (-item["visit"], item["grade"]))


def _month_grade(rows: list[Any]) -> dict[str, dict[str, int]]:
    result: dict[str, dict[str, int]] = {}
    for row in rows:
        bucket = result.setdefault(_label(row.month, UNKNOWN_MONTH), {})
        grade = _label(row.grade, UNFILLED)
        bucket[grade] = bucket.get(grade, 0) + row.visit
        bucket[MONTH_TOTAL] = bucket.get(MONTH_TOTAL, 0) + row.visit
    return result


def _by_source(rows: list[Any]) -> list[dict[str, Any]]:
    merged = _merge(rows, lambda row: _label(row.source, UNFILLED))
    result = [
        {"source": source, "visit": c["visit"], "deposit": c["deposit"], "visit_to_deposit_rate": pct(c["deposit"], c["visit"])}
        for source, c in merged.items()
    ]
    return sorted(result, key=lambda item: (-item["visit"], -item["deposit"], item["source"]))


def _by_channel(rows: list[Any]) -> list[dict[str, Any]]:
    """家長怎麼知道我們（2026-12-23）：rows 依來源備註原文分組，這裡再歸到管道。一筆有幾個管道就各算一次，
    所以各列相加會大於參觀人數；variants 列出歸進來的寫法，歸錯了看得出來。"""
    channels: dict[str, dict[str, Any]] = {}
    texts: dict[str, dict[str, int]] = {}
    for row in rows:
        counts = _counts(row)
        for channel, written in channels_of(row.source).items():
            bucket = channels.setdefault(channel, {"channel": channel, "visit": 0, "deposit": 0})
            bucket["visit"] += counts["visit"]
            bucket["deposit"] += counts["deposit"]
            seen = texts.setdefault(channel, {})
            for text in written:
                seen[text] = seen.get(text, 0) + counts["visit"]
    result = []
    for channel, bucket in channels.items():
        written = sorted(texts[channel].items(), key=lambda item: (-item[1], item[0]))
        result.append({
            **bucket,
            "visit_to_deposit_rate": pct(bucket["deposit"], bucket["visit"]),
            "variants": [{"text": text, "count": count} for text, count in written[:VARIANT_LIMIT]],
            "variant_total": len(written),
        })
    return sorted(result, key=lambda item: (-item["visit"], -item["deposit"], item["channel"]))


def _by_source_category(rows: list[Any]) -> list[dict[str, Any]]:
    """老師在訪視表單選的來源分類（九個代碼，沒填是 None）；顯示文字由前端給（sourceCategories.ts）。"""
    result = [
        {"code": code, "visit": c["visit"], "deposit": c["deposit"], "visit_to_deposit_rate": pct(c["deposit"], c["visit"])}
        for code, c in _merge(rows, lambda row: row.source_category).items()
    ]
    return sorted(result, key=lambda item: (-item["visit"], -item["deposit"], item["code"] or ""))


def _month_grade_rows(facts: list[VisitFact], today: date) -> list[dict[str, Any]]:
    """參觀、預繳、註冊統計表（2026-12-23）：月份 × 年級，「那個月參觀的人」與「那個月發生的」並列。
    註冊日填在未來的還沒發生，到那天才算。"""
    cells: dict[tuple[str, str | None], dict[str, int]] = {}

    def add(month: str, grade: str | None, name: str, count: int = 1) -> None:
        cells.setdefault((month, grade), dict.fromkeys(_MONTH_GRADE_FIELDS, 0))[name] += count

    for fact in facts:
        add(fact.month, fact.grade, "visit")
        add(fact.month, fact.grade, "deposit", fact.has_deposit)
        add(fact.month, fact.grade, "enrolled", fact.enrolled)
        for name, day in (("deposit_received", fact.deposit_on), ("enrolled_received", fact.enrolled_on), ("withdrawn", fact.withdrawn_on)):
            if day is not None and day <= today:
                add(roc_month(day), fact.grade, name)
    order = {grade: index for index, grade in enumerate((*GRADES, UNDERAGE_LABEL))}
    keys = sorted(cells, key=lambda key: (roc_month_sort_key(key[0]), order.get(key[1] or "", len(order))))
    return [{"month": month, "grade": grade, **cells[month, grade]} for month, grade in keys]


def _tour_guide_names(value: str | None) -> list[str]:
    """一筆有多位老師時每位各算一次；沒填歸未填寫。"""
    return split_tour_guides(value) or [UNFILLED]


def _by_tour_guide(rows: list[Any]) -> list[dict[str, Any]]:
    guides: dict[str, dict[str, Any]] = {}
    for row in rows:
        counts = _counts(row)
        for name in _tour_guide_names(row.tour_guide_name):
            bucket = guides.setdefault(name, {"tour_guide": name, "visit": 0, "deposit": 0, "by_grade": {}})
            bucket["visit"] += counts["visit"]
            bucket["deposit"] += counts["deposit"]
            cell = bucket["by_grade"].setdefault(_label(row.grade, UNFILLED), {"visit": 0, "deposit": 0})
            cell["visit"] += counts["visit"]
            cell["deposit"] += counts["deposit"]
    result = [{**bucket, "visit_to_deposit_rate": pct(bucket["deposit"], bucket["visit"])} for bucket in guides.values()]
    return sorted(result, key=lambda item: (-item["visit"], item["tour_guide"]))


def _tour_guide_source_cross(rows: list[Any], channels: list[str]) -> dict[str, Any]:
    """欄位是管道（2026-12-23 起，原本是原文前 10 名）；total 是這位老師帶的參觀筆數，不是各管道相加（可複選）。"""
    raw: dict[str, dict[str, int]] = {}
    totals: dict[str, int] = {}
    for row in rows:
        for name in _tour_guide_names(row.tour_guide_name):
            totals[name] = totals.get(name, 0) + row.visit
            sources = raw.setdefault(name, {})
            for channel in channels_of(row.source):
                sources[channel] = sources.get(channel, 0) + row.visit
    guides = [
        {"tour_guide": name, "sources": {channel: counts.get(channel, 0) for channel in channels}, "total": totals[name]}
        for name, counts in raw.items()
    ]
    guides.sort(key=lambda item: (-item["total"], item["tour_guide"]))
    return {"tour_guides": guides, "sources": list(channels)}


def _no_deposit_reasons(rows: list[Any]) -> list[dict[str, Any]]:
    reasons: dict[str, dict[str, Any]] = {}
    for row in rows:
        reason = _label(row.no_deposit_reason, UNCLASSIFIED_REASON)
        bucket = reasons.setdefault(
            reason, {"reason": reason, "count": 0, "by_grade": {}, "priority": _REASON_PRIORITY.get(reason)}
        )
        grade = _label(row.grade, UNFILLED)
        bucket["count"] += row.visit
        bucket["by_grade"][grade] = bucket["by_grade"].get(grade, 0) + row.visit
    return sorted(reasons.values(), key=lambda item: (-item["count"], item["reason"]))


def _withdraw_reasons(rows: Iterable[Any]) -> list[dict[str, Any]]:
    """退出原因分佈（2026-10-15 規格 W8）：rows 是 (分類, withdrawn_from, 筆數)。八項依清單順序、
    沒有分類的歸「未分類」排最後；0 筆的列也回（畫面自己決定要不要列）。"""
    buckets = {
        reason: {"reason": reason, "deposited": 0, "enrolled": 0, "total": 0}
        for reason in (*WITHDRAW_REASON_CATEGORIES, UNCLASSIFIED_REASON)
    }
    for category, withdrawn_from, count in rows:
        bucket = buckets.get(category or UNCLASSIFIED_REASON, buckets[UNCLASSIFIED_REASON])
        side = "enrolled" if withdrawn_from == "enrolled" else "deposited"
        bucket[side] += int(count)
        bucket["total"] += int(count)
    return list(buckets.values())


def _priority_totals(reasons: list[dict[str, Any]]) -> dict[str, int]:
    totals = {"high": 0, "medium": 0, "low": 0, "other": 0}
    for row in reasons:
        totals[row["priority"] or "other"] += row["count"]
    return totals


def _visit_cutoff(now: datetime, days: int) -> date:
    """參觀滿 days 天的截止日：參觀日 <= 這天就算（台北日期）。逾期、冷名單看參觀日（2026-10-06 起，
    和園務看 created_at 分歧）：補登舊訪視、預約隔很多天才按已到場，都不會從建檔那天重新起算。"""
    return today_local(now) - timedelta(days=days)


async def _no_deposit_summary(db: AsyncSession, filters: list[Any], now: datetime) -> dict[str, int]:
    """園務 /no-deposit-analysis 的 summary（/stats 只回數字；名單在 C2b 的 no_deposit_records）。"""
    v = RecruitmentVisit
    row = (
        await db.execute(
            select(
                func.count(v.id).filter(v.no_deposit_reason.in_(NO_DEPOSIT_PRIORITY["high"])).label("high_potential_count"),
                func.count(v.id).filter(v.visit_date <= _visit_cutoff(now, DEFAULT_OVERDUE_DAYS)).label("overdue_followup_count"),
                func.count(v.id).filter(v.visit_date <= _visit_cutoff(now, COLD_LEAD_DAYS)).label("cold_count"),
            ).where(*filters)
        )
    ).one()
    return {name: int(getattr(row, name) or 0) for name in _SUMMARY_FIELDS}


def _high_potential_backlog(facts: list[VisitFact], now: datetime) -> int:
    """現在該聯絡的高潛力家長（2026-12-23，契約第 23 點）。
    原本看參觀滿 14 天：一年前參觀、那一學期早就開學的永遠算在內，警示一亮就不會再熄；剛參觀、一次都沒聯絡過的
    反而不算。「該聯絡」已經看過日子了，不再另外加天數，和名單上數得到的才是同一批。"""
    today = today_local(now)
    return sum(
        1
        for fact in facts
        if fact.no_deposit_reason in NO_DEPOSIT_PRIORITY["high"]
        and fact.waiting(today) == "open"
        and contact_state(visit_date=fact.visit_date, follow_up_at=fact.follow_up_at, now=now, today=today) in NEEDS_CONTACT
    )


def _find_source_imbalance(visits: list[deposit_pace.PaceVisit], today: date) -> dict[str, Any] | None:
    """近 90 天參觀的家長裡占比 >= 40% 的管道，預繳速度明顯比同一個 90 天窗口內的其他家長慢才算失衡
    （2026-10-12 規格 §6.3；比較組限同一窗口是最終審查裁定：不限時間會把「這一季大家都慢」說成「這個來源慢」）。
    2026-12-23 起依管道（channels.py，複選的各算一次）、窗口看參觀日，和「來源分析」同一種分法；
    「其他」與沒填的不是一個管道，不判斷。兩個都失衡取占比高的，同占比取標籤升序第一個。"""
    window = [visit for visit in visits if today - timedelta(days=ROLLING_LONG_DAYS) < visit.visit_date <= today]
    if not window:
        return None
    groups: dict[str, set[int]] = {}
    for index, visit in enumerate(window):
        for channel in channels_of(visit.source):
            groups.setdefault(channel, set()).add(index)
    candidate: dict[str, Any] | None = None
    for source in sorted(groups.keys() - {OTHER, UNFILLED}):
        share = round(len(groups[source]) / len(window) * 100, 1)
        if share < SOURCE_IMBALANCE_SHARE_THRESHOLD:
            continue
        inside = [visit for index, visit in enumerate(window) if index in groups[source]]
        others = [visit for index, visit in enumerate(window) if index not in groups[source]]
        result = deposit_pace.pace_check(inside, others, today)
        if result.slow and (candidate is None or share > candidate["share"]):
            candidate = {"source": source, "share": share, "expected": result.expected, "observed": result.observed}
    return candidate


def _funnel_pace(
    visits: list[deposit_pace.PaceVisit], reference_month: str | None, today: date
) -> dict[str, Any]:
    """參考月份參觀的家長 vs 其他月份的預繳速度（2026-10-12 規格 §6.2、§6.4）。"""
    if reference_month is None:
        result = deposit_pace.PaceResult(
            evaluable=False, reason="no_reference_month", visits=0, expected=None, observed=0, slow=False,
        )
        return deposit_pace.pace_dict(result, None)
    in_month = [visit for visit in visits if (_safe_normalize(visit.month) or visit.month) == reference_month]
    others = [visit for visit in visits if (_safe_normalize(visit.month) or visit.month) != reference_month]
    return deposit_pace.pace_dict(deposit_pace.pace_check(in_month, others, today), reference_month)


def _ytd_snapshot(reference_month: str | None, monthly_map: dict[str, dict[str, Any]]) -> dict[str, Any]:
    if not reference_month:
        return metric_snapshot()
    ref_year, ref_month = _month_parts(reference_month)
    totals = dict.fromkeys(COUNT_FIELDS, 0)
    for label, row in monthly_map.items():
        try:
            year, month = _month_parts(label)
        except InvalidReferenceMonth:
            continue
        if year != ref_year or month > ref_month:
            continue
        for name in COUNT_FIELDS:
            totals[name] += row[name]
    return metric_snapshot(**totals)


def _snapshot_of(visits: Iterable[tuple[str, bool]]) -> dict[str, Any]:
    """(階段, 是否轉其他學期) → 計數與比率；定義同 _metric_cases（已退出的 has_deposit、enrolled 都清掉了）。"""
    rows = list(visits)
    paid = [(stage, transfer) for stage, transfer in rows if stage in ("deposited", "enrolled")]
    kept = [stage for stage, transfer in paid if not transfer]
    return metric_snapshot(
        visit=len(rows), deposit=len(paid), enrolled=sum(stage == "enrolled" for stage, _ in rows),
        transfer_term=sum(transfer for _, transfer in rows),
        pending_deposit=kept.count("deposited"), effective_deposit=len(kept), effective_enrolled=kept.count("enrolled"),
    )


def _compare_until(month: str | None, today: date) -> date | None:
    """月比的上個月看到哪一天：一個月前的今天，兩邊才過了一樣多天。參考月份還沒到的（參觀日打錯）照現在的比。"""
    if month is None:
        return None
    return today if roc_month_sort_key(month) > roc_month_sort_key(roc_month(today)) else same_day_last_month(today)


async def _month_as_of(
    db: AsyncSession, facts: list[VisitFact], month: str | None, until: date | None
) -> tuple[dict[str, Any], int]:
    """那個月參觀的孩子在 until 那天是什麼樣子（只算那天以前參觀、也建檔了的），與那天之後才建檔的筆數。

    原本拿整個上個月、而且是現在的狀態來比：上個月的家長多了一個月可以決定，月中以前幾乎一定是下降。
    那天之後才建檔的整筆不算：不知道當時的狀態；這個月也有還沒建檔、數不到的，建檔慣例晚幾天的學校兩邊才公平。"""
    if month is None or until is None:
        return metric_snapshot(), 0
    seen = [fact for fact in facts if (_safe_normalize(fact.month) or fact.month) == month and fact.visit_date <= until]
    known = [fact for fact in seen if fact.entered_on is None or fact.entered_on <= until]
    stages = await stages_as_of(db, [fact.visit_id for fact in known], until)
    # 沒有歷程的舊資料不知道哪一天換的階段，照現在的；轉其他學期只有現在的，歷程不記哪一天勾的。
    snapshot = _snapshot_of((stages.get(fact.visit_id, fact.stage), fact.transfer_term) for fact in known)
    return snapshot, len(seen) - len(known)


def _month_over_month(
    current_month: str | None, previous_month: str | None, current: dict[str, Any], previous: dict[str, Any],
    until: date | None, entered_later: int,
) -> dict[str, Any]:
    result: dict[str, Any] = {
        "current_month": current_month, "previous_month": previous_month,
        "previous_until": until, "previous_entered_later": entered_later,
    }
    for name in _MOM_COUNT_FIELDS:
        result[name] = {"current": current[name], "previous": previous[name], "delta": current[name] - previous[name]}
    for name in RATE_FIELDS:
        cur, prev = current[name], previous[name]
        delta = round(cur - prev, 1) if cur is not None and prev is not None else None
        result[name] = {"current": cur, "previous": prev, "delta": delta}
    return result


def _alerts(
    paces: list[tuple[str, dict[str, Any]]], backlog: int, imbalance: dict[str, Any] | None
) -> list[dict[str, Any]]:
    """園務 shared.py:377-439；FUNNEL_DROP 與 SOURCE_IMBALANCE 的判斷與文案 2026-10-12 起改看預繳速度（契約第 19 點）。
    paces 是（怎麼稱呼, 速度比較）依優先順序：本月剛開始時大家都還沒到會預繳的時候，慢了也看不出來，
    所以連上一個整月一起看（2026-12-23），兩個都慢只列第一個。"""
    alerts: list[dict[str, Any]] = []
    slow = next(((name, pace) for name, pace in paces if pace["slow"] and pace["month"]), None)
    if slow:
        name, pace = slow
        alerts.append({
            "code": "FUNNEL_DROP",
            "level": "warning",
            "title": f"{name}預繳比過去慢",
            "message": (
                f"{pace['month']} 參觀的 {pace['visits']} 位家長，依過去的預繳速度到今天應有約 "
                f"{pace['expected']:.1f} 筆預繳，實際預繳過 {pace['observed']} 筆（含之後退出）。"
            ),
            "target_tab": "records",
            "target_filter": {"month": pace["month"]},
        })
    if backlog >= HIGH_POTENTIAL_BACKLOG_THRESHOLD:
        alerts.append({
            "code": "HIGH_POTENTIAL_BACKLOG",
            "level": "danger",
            "title": "高潛力未預繳名單堆積",
            "message": f"現在該聯絡的高潛力家長有 {backlog} 位。",
            "target_tab": "nodeposit",
            "target_filter": {"state": "contact", "priority": "high"},
        })
    if imbalance:
        alerts.append({
            "code": "SOURCE_IMBALANCE",
            "level": "info",
            "title": "來源結構失衡",
            "message": (
                f"{imbalance['source']} 近 90 天占比 {imbalance['share']:.1f}%，依其他來源的預繳速度應有約 "
                f"{imbalance['expected']:.1f} 筆預繳，實際預繳過 {imbalance['observed']} 筆（含之後退出）。"
            ),
            "target_tab": "source",
            "target_filter": {"source": imbalance["source"]},
        })
    return alerts


def _month_name(month: str | None, today: date) -> str:
    """參考月份就是這個月才叫「本月」；選了過去的月份、或這個月還沒有人參觀時寫月份本身（2026-12-23）。"""
    return "本月" if month == roc_month(today) else f" {month} "


def _action_queue(
    current_month: str | None, backlog: int, imbalance: dict[str, Any] | None, month_name: str
) -> list[dict[str, Any]]:
    """園務 shared.py:442-491。官網不做區域機會判讀（2026-10-08 區域分析也不做），
    AREA_OPPORTUNITY 改成 REVIEW_SOURCE。"""
    actions: list[dict[str, Any]] = []
    if backlog:
        actions.append({
            "code": "FOLLOW_HIGH_POTENTIAL",
            "title": "查看該聯絡的高潛力家長",
            "description": f"有 {backlog} 位高潛力家長該聯絡了。",
            "target_tab": "nodeposit",
            "target_filter": {"state": "contact", "priority": "high"},
        })
    if current_month:
        actions.append({
            "code": "REVIEW_CURRENT_MONTH",
            "title": f"查看{month_name}明細",
            "description": f"到訪視明細看 {current_month} 參觀的家長現在到哪一步。",
            "target_tab": "records",
            "target_filter": {"month": current_month},
        })
    if imbalance:
        actions.append({
            "code": "REVIEW_SOURCE",
            "title": "查看來源結構",
            "description": f"{imbalance['source']} 近 90 天占比 {imbalance['share']:.1f}%，預繳比其他來源慢，先看這個來源的後續追蹤。",
            "target_tab": "source",
            "target_filter": {"source": imbalance["source"]},
        })
    return actions[:ACTION_QUEUE_LIMIT]


async def query_stats(
    db: AsyncSession,
    campus_key: str,
    *,
    school_year: int | None,
    semester: int | None,
    reference_month: str | None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """單校統計。school_year／semester 為 None 時不篩（同園務）；沒填入學學期的訪視在有篩選時不算。"""
    now = now or now_utc()
    requested_month = normalize_roc_month(reference_month)
    # A 的 shift_roc_month 只收三位數年份（99.12 會丟一般 ValueError）：這裡一併擋下。
    if requested_month is not None and ROC_MONTH_RE.match(requested_month) is None:
        raise InvalidReferenceMonth("月份格式應為 民國年.月，如 115.03")
    filters = _base_filters(campus_key, school_year, semester)
    v = RecruitmentVisit
    today = today_local(now)
    facts = await load_facts(db, filters)
    pace_visits = deposit_pace.visits_of(facts)

    kpi = await _aggregate(db, filters)
    prior = estimation.prior_rate(kpi["deposit"], kpi["visit"])
    unique_visit, unique_deposit = await _unique_counts(db, filters)
    monthly = _monthly(await _grouped(db, filters, v.month))
    source_rows = await _grouped(db, filters, v.source)
    by_source = _with_range(_by_source(source_rows), prior)
    top_source_names = [row["source"] for row in by_source[:TOP_SOURCES_COUNT]]
    by_channel = _with_range(_by_channel(source_rows), prior)

    # 未預繳母體排除已退出（園務 stats.py:395-435）：退預繳／退註冊會清 has_deposit，
    # 不排除的話會把「預繳過又退掉」算成從未預繳，舊的高潛力原因也會灌進積壓數。
    no_deposit_filters = [*filters, v.has_deposit.is_(False), v.withdrawn_at.is_(None)]
    no_deposit_reasons = _no_deposit_reasons(await _grouped(db, no_deposit_filters, v.no_deposit_reason, grade_label()))
    summary = await _no_deposit_summary(db, no_deposit_filters, now)
    # 退出原因分佈（2026-10-15）：同一個頁首範圍內已退出的訪視，分退預繳、退註冊。
    withdraw_reasons = _withdraw_reasons(
        (
            await db.execute(
                select(v.withdraw_reason_category, v.withdrawn_from, func.count())
                .where(*filters, v.withdrawn_at.is_not(None))
                .group_by(v.withdraw_reason_category, v.withdrawn_from)
            )
        ).all()
    )

    monthly_map = {(_safe_normalize(row["month"]) or row["month"]): row for row in monthly}
    resolved_month = requested_month or _latest_month(monthly, roc_month(today))
    previous_month = _previous_month(resolved_month)
    current_row = monthly_map.get(resolved_month) if resolved_month else None
    current_snapshot = metric_snapshot(**{name: current_row[name] for name in COUNT_FIELDS}) if current_row else metric_snapshot()
    until = _compare_until(resolved_month, today)
    previous_snapshot, entered_later = await _month_as_of(db, facts, previous_month, until)
    month_over_month = _month_over_month(resolved_month, previous_month, current_snapshot, previous_snapshot, until, entered_later)
    imbalance = _find_source_imbalance(pace_visits, today)
    funnel_pace = _funnel_pace(pace_visits, resolved_month, today)
    # 參考月份就是這個月（還沒過完）時，也看上一個整月。
    month_name = _month_name(resolved_month, today)
    paces = [(month_name.lstrip(), funnel_pace)]
    if resolved_month == roc_month(today):
        paces.append(("上個月", _funnel_pace(pace_visits, previous_month, today)))
    backlog = _high_potential_backlog(facts, now)

    def recent(days: int) -> list[Any]:
        """近 days 天參觀的（含今天，台北日期）。"""
        return [*filters, v.visit_date > today - timedelta(days=days), v.visit_date <= today]

    return {
        "as_of": now,
        "filters": {
            "campus_key": campus_key, "school_year": school_year, "semester": semester, "reference_month": requested_month,
        },
        "reference_month": resolved_month,
        "kpi": {**kpi, "unique_visit": unique_visit, "unique_deposit": unique_deposit},
        "decision_summary": {
            "current_month": current_snapshot,
            # 近 30／90 天看參觀日（2026-12-23，契約第 21 點；園務看 created_at）。
            "rolling_30d": await _aggregate(db, recent(ROLLING_SHORT_DAYS)),
            "rolling_90d": await _aggregate(db, recent(ROLLING_LONG_DAYS)),
            "ytd": _ytd_snapshot(resolved_month, monthly_map),
        },
        "funnel_snapshot": {name: current_snapshot[name] for name in _FUNNEL_FIELDS},
        "month_over_month": month_over_month,
        "alerts": _alerts(paces, backlog, imbalance),
        "top_action_queue": _action_queue(resolved_month, backlog, imbalance, month_name),
        "monthly": monthly,
        "by_year": _by_year(monthly),
        "by_grade": _with_range(_by_grade(await _grouped(db, filters, grade_label())), prior),
        "month_grade": _month_grade(await _grouped(db, filters, v.month, grade_label())),
        "month_grade_rows": _month_grade_rows(facts, today),
        "deposits_without_date": sum(1 for fact in facts if fact.missing_deposit_time),
        "enrollments_without_date": sum(1 for fact in facts if fact.missing_enroll_time),
        "without_term": await _without_term(db, campus_key, school_year, semester),
        "by_source": by_source,
        "top_source_names": top_source_names,
        "by_channel": by_channel,
        "by_source_category": _with_range(_by_source_category(await _grouped(db, filters, v.source_category)), prior),
        "by_tour_guide": _with_range(_by_tour_guide(await _grouped(db, filters, v.tour_guide_name, grade_label())), prior),
        "tour_guide_source_cross": _tour_guide_source_cross(
            await _grouped(db, filters, v.tour_guide_name, v.source), [row["channel"] for row in by_channel]
        ),
        "no_deposit_reasons": no_deposit_reasons,
        "no_deposit_total": sum(row["count"] for row in no_deposit_reasons),
        "no_deposit_priority": _priority_totals(no_deposit_reasons),
        "no_deposit_summary": {**summary, "high_potential_backlog_count": backlog},
        "withdraw_reasons": withdraw_reasons,
        "withdraw_total": sum(row["total"] for row in withdraw_reasons),
        "deposit_timing": deposit_pace.deposit_timing(pace_visits, today),
        "deposit_pace": funnel_pace,
    }


def _rate(numerator: int, denominator: int) -> dict[str, Any]:
    return {"value": pct(numerator, denominator), "numerator": numerator, "denominator": denominator}


def _matured(facts: list[VisitFact], today: date) -> dict[str, Any]:
    """參觀滿 MATURE_DAYS 天的家長，在那些天之內就預繳、註冊的比率：每一校都給同樣長的時間才比得起。
    之後退出的也算預繳、註冊過；事後補登的整筆不列入（同預繳速度），預繳過卻不知道是哪一天的也不列入。"""
    group = [
        fact for fact in facts
        if (today - fact.visit_date).days >= MATURE_DAYS and not fact.backfilled and not fact.missing_deposit_time
    ]

    def within(day: date | None, fact: VisitFact) -> bool:
        return day is not None and (day - fact.visit_date).days <= MATURE_DAYS

    return {
        "days": MATURE_DAYS,
        "deposit_rate": _rate(sum(1 for fact in group if within(fact.deposit_on, fact)), len(group)),
        "enrolled_rate": _rate(sum(1 for fact in group if within(fact.enrolled_on, fact)), len(group)),
    }


async def compare(
    db: AsyncSession, campus_keys: list[str], *, school_year: int | None, semester: int | None, now: datetime | None = None
) -> dict[str, Any]:
    """五校比較（官網延伸，規格 9.3）。依 campus_keys 的順序每校一列；呼叫端負責只傳授權範圍內的校區。

    件數：semester 有帶就只算該學期，沒帶就算整學年；school_year 沒帶就不限入學學年（2026-12-23，母體規則同 query_stats）。
    名額剩餘：名額規劃是逐學期設定，沒帶 semester 時用上學期，實際用的學期放 seat_semester；不限學年時沒有名額可比。"""
    now = now or now_utc()
    seat_semester = semester or 1
    v = RecruitmentVisit
    term_filters = [v.target_school_year == school_year] if school_year is not None else []
    if semester is not None:
        term_filters.append(v.target_semester == semester)
    rows = (
        await db.execute(
            select(v.campus_key, *_count_columns())
            .where(v.campus_key.in_(campus_keys), *term_filters)
            .group_by(v.campus_key)
        )
    ).all()
    counts_by_campus = {row.campus_key: _counts(row) for row in rows}
    facts = await load_facts(db, [v.campus_key.in_(campus_keys), *term_filters])
    today = today_local(now)
    # 可能範圍的全體＝這次回傳的各校相加（2026-10-12 規格 §7.2）。
    pooled = estimation.prior_rate(
        sum(counts_by_campus.get(key, {}).get("deposit", 0) for key in campus_keys),
        sum(counts_by_campus.get(key, {}).get("visit", 0) for key in campus_keys),
    )
    result: list[dict[str, Any]] = []
    for campus_key in campus_keys:
        c = counts_by_campus.get(campus_key, dict.fromkeys(COUNT_FIELDS, 0))
        plan = await intake.intake_plan(db, campus_key, school_year, seat_semester) if school_year is not None else None
        configured = [row for row in plan["rows"] if row["target_seats"] is not None] if plan else []
        result.append({
            "campus_key": campus_key,
            **c,
            "visit_to_deposit_rate": _rate(c["deposit"], c["visit"]),
            "visit_to_deposit_range": estimation.rate_range(c["deposit"], c["visit"], pooled),
            "visit_to_enrolled_rate": _rate(c["enrolled"], c["visit"]),
            "deposit_to_enrolled_rate": _rate(c["enrolled"], c["deposit"]),
            "effective_to_enrolled_rate": _rate(c["effective_enrolled"], c["effective_deposit"]),
            "matured": _matured([fact for fact in facts if fact.campus_key == campus_key], today),
            "target_seats": plan["totals"]["target_seats"] if plan else None,
            "remaining_seats": plan["totals"]["remaining"] if plan else None,
            "grades_with_target": len(configured),
        })
    return {
        "as_of": now, "school_year": school_year, "semester": semester, "seat_semester": seat_semester, "rows": result,
    }


_LEADING_DIGITS = re.compile(r"\d+")
_NO_DEPOSIT_SUMMARY_FIELDS = ("high_potential_count", "overdue_followup_count", "cold_count")


def seq_sort_key(seq_no: str | None) -> tuple[int, int, str]:
    """序號依開頭數字升序（「2」在「10」前面）；沒有開頭數字的排在有數字的後面，沒有序號的排最後。"""
    if seq_no is None:
        return (2, 0, "")
    digits = _LEADING_DIGITS.match(seq_no)
    if digits is None:
        return (1, 0, seq_no)
    return (0, int(digits.group()), seq_no)


async def no_deposit_records(
    db: AsyncSession,
    campus_key: str,
    *,
    school_year: int | None,
    semester: int | None,
    reason: str | None,
    grade: str | None,
    priority: str | None,
    overdue_days: int | None,
    cold_only: bool | None,
    page: int,
    page_size: int,
    state: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """未預繳明細（園務 GET /no-deposit-analysis，stats.py:938-1005）。只讀。

    母體同 query_stats 的未預繳：篩校區與入學學年學期、未預繳且未退出（退預繳會清 has_deposit，
    不排除的話統計寫 N 筆、名單會多出已退出的）。reason／grade 名單與 summary 都套；
    priority／overdue_days／cold_only 只篩名單，其中 overdue_days 也決定 summary 的逾期天數（沒給用 14）。
    排序與園務不同：園務 ORDER BY month DESC, seq_no 是字串排序（同月「10」在「2」前面），
    官網用 roc_month_sort_key 降序、seq_sort_key 升序，再以 created_at、id 收尾，換頁結果可重現。

    2026-12-23 起每筆附「現在是哪一種、該不該聯絡」（waiting.py），states 是各種各有幾位（受其他篩選影響，
    不受 state 影響）；state 有給時改依 _urgency 排：最近才該聯絡的在最上面。
    """
    now = now or now_utc()
    today = today_local(now)
    v = RecruitmentVisit
    filters = [*_base_filters(campus_key, school_year, semester), v.has_deposit.is_(False), v.withdrawn_at.is_(None)]
    if reason:
        # 「未分類」是原因分佈最多的一列：名單上也要篩得到。
        filters.append(v.no_deposit_reason.is_(None) if reason == UNCLASSIFIED_REASON else v.no_deposit_reason == reason)
    if grade:
        filters.append(v.grade == grade)
    overdue_cutoff = _visit_cutoff(now, overdue_days or DEFAULT_OVERDUE_DAYS)
    cold_cutoff = _visit_cutoff(now, COLD_LEAD_DAYS)

    summary_row = (
        await db.execute(
            select(
                func.count(v.id).filter(v.no_deposit_reason.in_(NO_DEPOSIT_PRIORITY["high"])).label("high_potential_count"),
                func.count(v.id).filter(v.visit_date <= overdue_cutoff).label("overdue_followup_count"),
                func.count(v.id).filter(v.visit_date <= cold_cutoff).label("cold_count"),
            ).where(*filters)
        )
    ).one()
    summary = {name: int(getattr(summary_row, name) or 0) for name in _NO_DEPOSIT_SUMMARY_FIELDS}

    list_filters = list(filters)
    if priority:
        list_filters.append(v.no_deposit_reason.in_(NO_DEPOSIT_PRIORITY[priority]))
    if overdue_days is not None:
        list_filters.append(v.visit_date <= overdue_cutoff)
    if cold_only:
        list_filters.append(v.visit_date <= cold_cutoff)
    rows = (
        await db.execute(
            select(
                v.id, v.month, v.seq_no, v.child_name, grade_label(), v.no_deposit_reason, v.no_deposit_reason_detail,
                v.source, v.referrer, v.parent_response, v.created_at, v.visit_date, v.target_school_year, v.target_semester,
                v.follow_up_at, v.last_contacted_at, v.anonymized_at, given_up().label("given_up"),
            ).where(*list_filters)
        )
    ).all()
    situations = {row.id: _situation(row, now, today) for row in rows}
    states = dict.fromkeys(("contact", "due", "never", "open", "dropped", "passed"), 0)
    for waiting, contact in situations.values():
        states[waiting] += 1
        if contact in NEEDS_CONTACT:
            states["contact"] += 1
            states[contact] += 1
    if state is not None:
        rows = [
            row for row in rows
            if (situations[row.id][1] in NEEDS_CONTACT if state == "contact" else situations[row.id][0] == state)
        ]
    # Python 的排序是穩定的（reverse=True 也是）：先排最次要的鍵，最後排月份。
    ordered = sorted(rows, key=lambda row: (row.created_at, str(row.id)))
    ordered.sort(key=lambda row: seq_sort_key(row.seq_no))
    ordered.sort(key=lambda row: roc_month_sort_key(row.month), reverse=True)
    if state is not None:
        ordered.sort(key=lambda row: _urgency(row, situations[row.id][1]))
    start = (page - 1) * page_size
    records = [
        {
            "id": row.id,
            "month": row.month,
            "seq_no": row.seq_no,
            "child_name": row.child_name,
            "grade": row.grade,
            "no_deposit_reason": row.no_deposit_reason,
            "no_deposit_reason_detail": row.no_deposit_reason_detail,
            "source": row.source,
            "referrer": row.referrer,
            "parent_response": row.parent_response,
            "created_at": row.created_at,
            "priority": _REASON_PRIORITY.get(row.no_deposit_reason) if row.no_deposit_reason else None,
            "cold": row.visit_date <= cold_cutoff,
            "visit_date": row.visit_date,
            "target_school_year": row.target_school_year,
            "target_semester": row.target_semester,
            "follow_up_at": row.follow_up_at,
            "last_contacted_at": row.last_contacted_at,
            "state": situations[row.id][0],
            "anonymized": row.anonymized_at is not None,
            "contact": situations[row.id][1],
        }
        for row in ordered[start : start + page_size]
    ]
    return {"total": len(ordered), "page": page, "page_size": page_size, "summary": summary, "states": states, "records": records}


def _situation(row: Any, now: datetime, today: date) -> tuple[str, str | None]:
    """未預繳的一筆現在是哪一種、還在考慮的該不該聯絡（同 facts.VisitFact.waiting：已匿名化的算入學時間已過）。"""
    if row.anonymized_at is not None:
        return "passed", None
    waiting = waiting_state(
        visit_date=row.visit_date, school_year=row.target_school_year, semester=row.target_semester,
        follow_up_at=row.follow_up_at, last_contacted_at=row.last_contacted_at, given_up=bool(row.given_up), today=today,
    )
    if waiting != "open":
        return waiting, None
    return waiting, contact_state(visit_date=row.visit_date, follow_up_at=row.follow_up_at, now=now, today=today)


def _urgency(row: Any, contact: str | None) -> tuple[int, float, int, float]:
    """最近才該聯絡的在最上面：約好的看約好那天，一直沒聯絡的看參觀滿 FIRST_CONTACT_DAYS 天那天。同一天的先列約好的、
    照約好的時間先後。剛參觀完的最有機會；照拖最久的排，最上面永遠是幾個月前那幾位。
    再來是剛參觀的、約好還沒到的（時間近的在前），其他（不用再追、入學時間已過）最近參觀的在前。"""
    if contact == "due":
        return 0, -today_local(row.follow_up_at).toordinal(), 0, row.follow_up_at.timestamp()
    if contact == "never":
        return 0, -(row.visit_date.toordinal() + FIRST_CONTACT_DAYS), 1, 0
    if contact == "scheduled":
        return 2, row.follow_up_at.timestamp(), 0, 0
    return (1 if contact == "new" else 3), -row.visit_date.toordinal(), 0, 0

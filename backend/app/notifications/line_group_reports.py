"""群組指令的報表類回覆（2026-11-25，docs/specs/2026-11-25-line-group-commands-design.md §2–§7）：
待追蹤的名單、名額、休假日、待辦、統計、額度。

全是唯讀查詢，條件一律取自後台已有的那一份（待標記、待追蹤、待人工處理、預約結果、名額占用、收到預繳），
群組看到的數字才會和後台相同。「收到預繳」是那段期間標記預繳的，同後台「招生進度」（facts.happened_condition，2026-12-23
使用者裁定）；原本數那段期間送單的預約裡已經預繳的，家長要先來參觀、再過一陣子才決定，所以一直接近 0。
回覆只有數字、校名、日期與家長稱呼；不放電話、Email、孩子資料。
呼叫端（line_group_commands）負責授權（群組服務哪些校區、是不是總部群組）與限流。"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from sqlalchemy import Date, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions import facts, follow_up
from app.admissions.models import RecruitmentVisit
from app.booking import exclusion, pending_kinds, slot_service
from app.booking.attention import needs_attention_condition
from app.booking.models import BookingConfig, VisitException, VisitRequest, VisitRequestEvent, VisitRequestStatus, VisitSlot
from app.campuses.models import CAMPUS_KEYS, Campus
from app.common.timezones import OPERATING_TZ, local_day_bounds_utc, now_utc, today_local
from app.config import Settings
from app.content import service as content_service
from app.notifications import line_accounts
from app.notifications.line_flex import DEPOSIT_NOTE, FollowUpRow
from app.operations import booking_outcomes_service
from app.operations.analytics_service import FunnelRange
from app.operations.models import AnalyticsEvent, AnalyticsEventType

_WEEKDAYS = "一二三四五六日"
# LINE 文字訊息上限 5000 字；留一點空間給結尾的提示。
TEXT_MAX = 4800
TOO_LONG_HINT = "\n…（內容太長，請在指令前加校名，例如「義華 本週名額」）"
CLOSURE_DAYS = 14
REASON_MAX = 30
MODE_LABELS = {"line": "LINE 預約", "phone": "電話預約", "external": "外部網站預約", "paused": "暫停預約"}
STATS_PERIODS = ("week", "last_week", "month", "last_month")
_STATS_TITLES = {"week": "本週統計", "last_week": "上週統計", "month": "本月統計", "last_month": "上月統計"}
_TODAY_STATUSES = (
    VisitRequestStatus.CONFIRMED.value,
    VisitRequestStatus.COMPLETED.value,
    VisitRequestStatus.NO_SHOW.value,
)
_URLISH_RE = re.compile(r"(?i)(?:[a-z][a-z0-9+.-]*://|www\.)\S*|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:/\S*)?")


def ordered(keys: list[str]) -> list[str]:
    """照五校固定的順序（義華、明華、崇德、國際、仁武）；不在表上的排後面。"""
    return [key for key in CAMPUS_KEYS if key in keys] + [key for key in keys if key not in CAMPUS_KEYS]


async def campus_names(db: AsyncSession) -> dict[str, str]:
    """校區 → 校名：先讀已發布的「五校介紹」，和官網、確認信同一個來源（2026-12-24；campuses.name 只在初始化時寫入，
    後台改校名不會動到它），沒發布過才用它。"""
    names = {key: name for key, name in (await db.execute(select(Campus.key, Campus.name))).all()}
    for key in names:
        profile = await content_service.published_payload(db, "campus_profile", key) or {}
        names[key] = str(profile.get("name") or "").strip() or names[key]
    return names


def _md(day: date) -> str:
    return f"{day.month}/{day.day}"


def _day(day: date) -> str:
    return f"{_md(day)}（{_WEEKDAYS[day.weekday()]}）"


def _capped(lines: list[str]) -> str:
    text = "\n".join(lines)
    return text if len(text) <= TEXT_MAX else text[:TEXT_MAX].rsplit("\n", 1)[0] + TOO_LONG_HINT


def _clean(value: str | None, limit: int) -> str:
    """自由文字放進群組前：拿掉網址（LINE 會變成可點的連結）、收成一行、限長度。"""
    return " ".join(_URLISH_RE.sub(" ", value or "").split())[:limit].strip()


async def _grouped(db: AsyncSession, stmt) -> dict[str, int]:
    return {key: int(count) for key, count in (await db.execute(stmt)).all()}


# ---- 待追蹤（§2）----


async def follow_up_rows(
    db: AsyncSession, campuses: list[str], names: dict[str, str], now: datetime | None = None
) -> list[FollowUpRow]:
    """下次聯絡時間已到的招生訪視（同後台待追蹤的「到期」），依應聯絡時間舊到新。只取聯絡人稱呼，不取孩子姓名與電話。"""
    if not campuses:
        return []
    current = now or now_utc()
    today = today_local(current)
    visit = RecruitmentVisit
    rows = (
        await db.execute(
            select(visit.id, visit.campus_key, visit.contact_name, visit.visit_date, visit.follow_up_at, visit.visit_request_id)
            .where(visit.campus_key.in_(campuses), follow_up.condition("due", current))
            .order_by(visit.follow_up_at, visit.created_at, visit.id)
        )
    ).all()
    result = []
    for visit_id, campus_key, contact_name, visit_date, due_at, visit_request_id in rows:
        local = due_at.astimezone(OPERATING_TZ)
        overdue = (today - local.date()).days
        result.append(
            FollowUpRow(
                visit_id=str(visit_id),
                campus_name=names.get(campus_key, campus_key),
                contact=_clean(contact_name, 20) or None,
                visited=_day(visit_date),
                due=f"{_day(local.date())}{local:%H:%M}" + (f"（逾 {overdue} 天）" if overdue > 0 else "（今天）"),
                receipt_id=str(visit_request_id) if visit_request_id else None,
            )
        )
    return result


# ---- 名額（§3）----


async def seats_text(
    db: AsyncSession,
    campuses: list[str],
    names: dict[str, str],
    start: date,
    end: date,
    title: str,
    now: datetime | None = None,
) -> str:
    """單日列每個場次的已約／名額；多日每天一列剩幾組。已約數同後台月曆（已確認、已完成、未到場都占名額）。"""
    current = now or now_utc()
    slots = (
        await db.execute(
            select(VisitSlot)
            .where(VisitSlot.campus_key.in_(campuses), VisitSlot.slot_date >= start, VisitSlot.slot_date <= end)
            .order_by(VisitSlot.slot_date, VisitSlot.start_time)
        )
    ).scalars().all()
    booked = await slot_service.count_booked_by_slot(db, [slot.id for slot in slots])
    modes = {
        key: mode.value if mode is not None else None
        for key, mode in (
            await db.execute(select(BookingConfig.campus_key, BookingConfig.mode).where(BookingConfig.campus_key.in_(campuses)))
        ).all()
    }
    single = start == end
    lines = [title]
    for key in campuses:
        mode = MODE_LABELS.get(modes.get(key) or "")
        lines.append(names.get(key, key) + (f"（目前是{mode}）" if mode else ""))
        own = [slot for slot in slots if slot.campus_key == key]
        if not own:
            lines.append("・這天沒有場次" if single else "・這段期間沒有場次")
            continue
        if single:
            for slot in own:
                used = booked.get(slot.id, 0)
                span = f"{slot.start_time:%H:%M}–{slot.end_time:%H:%M}"
                if slot.closed:
                    state = "已關閉"
                elif used >= slot.capacity:
                    state = f"額滿（{used}／{slot.capacity} 組）"
                else:
                    state = f"已約 {used}／{slot.capacity} 組"
                if not slot.closed and slot_service.has_started(slot, current):
                    state += "（已開始）"
                lines.append(f"・{span}　{state}")
            continue
        for day in sorted({slot.slot_date for slot in own}):
            day_slots = [slot for slot in own if slot.slot_date == day]
            opened = [slot for slot in day_slots if not slot.closed and not slot_service.has_started(slot, current)]
            if not opened:
                lines.append(f"・{_day(day)}" + ("已關閉" if all(slot.closed for slot in day_slots) else "場次都已開始"))
                continue
            left = sum(max(slot.capacity - booked.get(slot.id, 0), 0) for slot in opened)
            lines.append(f"・{_day(day)}" + (f"剩 {left} 組" if left else "額滿") + f"（{len(opened)} 場）")
    return _capped(lines)


# ---- 休假日（§4）----


async def closures_text(db: AsyncSession, campuses: list[str], names: dict[str, str], today: date | None = None) -> str:
    """今天起 14 天內的休假日（含停班停課）與那天還要聯絡的已確認預約數。"""
    start = today or today_local()
    end = start + timedelta(days=CLOSURE_DAYS - 1)
    exceptions = (
        await db.execute(
            select(VisitException.exception_date, VisitException.campus_key, VisitException.reason)
            .where(
                VisitException.campus_key.in_(campuses),
                VisitException.exception_date >= start,
                VisitException.exception_date <= end,
            )
            .order_by(VisitException.exception_date)
        )
    ).all()
    if not exceptions:
        return f"近 {CLOSURE_DAYS} 天沒有休假日。"
    waiting = {
        (key, day): int(count)
        for key, day, count in (
            await db.execute(
                select(VisitRequest.campus_key, VisitSlot.slot_date, func.count())
                .join(VisitSlot, VisitRequest.slot_id == VisitSlot.id)
                .where(
                    VisitRequest.campus_key.in_(campuses),
                    slot_service.awaiting_visit_condition(),
                    exclusion.not_excluded(),
                    VisitSlot.slot_date >= start,
                    VisitSlot.slot_date <= end,
                )
                .group_by(VisitRequest.campus_key, VisitSlot.slot_date)
            )
        ).all()
    }
    order = {key: index for index, key in enumerate(campuses)}
    lines = [f"近 {CLOSURE_DAYS} 天的休假日（{_md(start)}–{_md(end)}）"]
    for day, key, reason in sorted(exceptions, key=lambda row: (row[0], order.get(row[1], 99))):
        parts = [f"・{_day(day)}{names.get(key, key)}"]
        cleaned = _clean(reason, REASON_MAX)
        if cleaned:
            parts.append(cleaned)
        count = waiting.get((key, day), 0)
        if count:
            parts.append(f"還有 {count} 筆預約要聯絡")
        lines.append("　".join(parts))
    return _capped(lines)


# ---- 待辦（§5）----


async def todo_text(
    db: AsyncSession, campuses: list[str], names: dict[str, str], *, admissions_enabled: bool, now: datetime | None = None
) -> str:
    """每校現在的今天參觀、待標記、待追蹤、停課要聯絡；條件和後台總覽同一份。"""
    current = now or now_utc()
    in_scope = VisitRequest.campus_key.in_(campuses)
    counts = {
        "今天參觀": await _grouped(
            db,
            select(VisitRequest.campus_key, func.count())
            .join(VisitSlot, VisitRequest.slot_id == VisitSlot.id)
            .where(
                in_scope,
                VisitRequest.status.in_(_TODAY_STATUSES),
                VisitSlot.slot_date == today_local(current),
                exclusion.not_excluded(),
            )
            .group_by(VisitRequest.campus_key),
        ),
        "待標記": await _grouped(
            db,
            select(VisitRequest.campus_key, func.count())
            .where(in_scope, pending_kinds.condition("awaiting_attendance", current), exclusion.not_excluded())
            .group_by(VisitRequest.campus_key),
        ),
    }
    if admissions_enabled:
        counts["待追蹤"] = await _grouped(
            db,
            select(RecruitmentVisit.campus_key, func.count())
            .where(RecruitmentVisit.campus_key.in_(campuses), follow_up.condition("due", current))
            .group_by(RecruitmentVisit.campus_key),
        )
    counts["停課要聯絡"] = await _grouped(
        db,
        select(VisitRequest.campus_key, func.count())
        .where(in_scope, needs_attention_condition(current), exclusion.not_excluded())
        .group_by(VisitRequest.campus_key),
    )

    def line(label: str, pick) -> str:
        return f"{label}　" + "｜".join(f"{name} {pick(values)}" for name, values in counts.items())

    lines = ["目前待辦"] + [line(names.get(key, key), lambda values, key=key: values.get(key, 0)) for key in campuses]
    if len(campuses) > 1:
        lines.append(line("合計", lambda values: sum(values.get(key, 0) for key in campuses)))
    hints = ["今天參觀", "待標記", *(["待追蹤"] if admissions_enabled else []), "休假日"]
    lines.append("看名單請輸入：" + "、".join(hints))
    return _capped(lines)


# ---- 統計（§6，只有總部群組）----


def stats_range(period: str, today: date) -> tuple[date, date]:
    """本週＝週一到今天；上週＝上週一到上週日；本月＝1 號到今天；上月＝整個上個月。"""
    monday = today - timedelta(days=today.weekday())
    first = today.replace(day=1)
    if period == "week":
        return monday, today
    if period == "last_week":
        return monday - timedelta(days=7), monday - timedelta(days=1)
    if period == "month":
        return first, today
    last = first - timedelta(days=1)
    return last.replace(day=1), last


async def stats_text(
    db: AsyncSession, campuses: list[str], names: dict[str, str], period: str, now: datetime | None = None
) -> str:
    """同後台成效統計「預約結果」（booking_outcomes：依預約送出日、排除測試／重複），加上那段期間收到的預繳。"""
    current = now or now_utc()
    start, end = stats_range(period, today_local(current))
    window = FunnelRange(start, end)
    outcomes = await booking_outcomes_service.booking_outcomes(db, campuses, window, current)
    deposited = await facts.count_happened(db, campuses, "deposits", start, end)

    def line(label: str, row: dict, deposits: int) -> str:
        return (
            f"{label}　預約 {row['cases']}｜到場 {row['completed']}｜未到場 {row['no_show']}｜取消 {row['cancelled']}"
            f"｜待標記 {row['awaiting_attendance']}｜尚未參觀 {row['upcoming']}｜收到預繳 {deposits}"
        )

    lines = [f"{_STATS_TITLES[period]}（{_md(start)}–{_md(end)}，依預約送出日）"]
    for row in outcomes["campuses"]:
        key = row["campus_key"]
        lines.append(line(names.get(key, key), row, deposited.get(key, 0)))
    totals = outcomes["totals"]
    if len(campuses) > 1:
        lines.append(line("合計", totals, sum(deposited.values())))
    rate = totals["attendance_rate"]
    if rate["value"] is None:
        lines.append("到場率 —（還沒有標記到場或未到場的）")
    else:
        lines.append(f"到場率 {rate['value']:g}%（到場 {rate['numerator']} ÷ 已標記 {rate['denominator']}）")
    lines.append(DEPOSIT_NOTE)
    return _capped(lines)


# ---- 週報、月報（2026-11-26，docs/specs/2026-11-26-line-group-reports-design.md §2、§3；只有總部群組）----


def _delta(current: int, previous: int, word: str) -> str:
    """「（前一週 9，+3）」；相同寫持平。"""
    change = "持平" if current == previous else f"{current - previous:+d}"
    return f"（{word} {previous}，{change}）"


def _rate_text(completed: int, no_show: int) -> str:
    marked = completed + no_show
    return "—" if marked == 0 else f"{round(completed * 100 / marked)}%"


def _visited_on():
    """參觀日，同後台案件列表（booking/admin_visit_routes.py `_visited_on_column`）：有場次用場次日期；提早到場、
    場次已釋出的已完成案件改取最後一筆 completed 歷程的台北日期。"""
    completed_on = (
        select(func.max(cast(func.timezone(OPERATING_TZ.key, VisitRequestEvent.created_at), Date)))
        .where(
            VisitRequestEvent.visit_request_id == VisitRequest.id,
            VisitRequestEvent.event_type == "completed",
            VisitRequest.status == VisitRequestStatus.COMPLETED.value,
        )
        .correlate(VisitRequest)
        .scalar_subquery()
    )
    return func.coalesce(VisitSlot.slot_date, completed_on)


async def visited_counts(db: AsyncSession, campuses: list[str], start: date, end: date) -> dict[str, dict[str, int]]:
    """參觀日在 [start, end] 的參觀裡，已到場／未到場各幾筆（排除測試／重複案件）。提早到場、場次已釋出的
    算在標記到場那天（2026-12-24；原本只看場次日期，這些家長整個漏算）。"""
    counts = {key: {"completed": 0, "no_show": 0} for key in campuses}
    if not campuses:
        return counts
    rows = await db.execute(
        select(VisitRequest.campus_key, VisitRequest.status, func.count())
        .outerjoin(VisitSlot, VisitRequest.slot_id == VisitSlot.id)
        .where(
            VisitRequest.campus_key.in_(campuses),
            VisitRequest.status.in_((VisitRequestStatus.COMPLETED.value, VisitRequestStatus.NO_SHOW.value)),
            _visited_on().between(start, end),
            exclusion.not_excluded(),
        )
        .group_by(VisitRequest.campus_key, VisitRequest.status)
    )
    for key, status, count in rows.all():
        counts[key][status] = int(count)
    return counts


def weekly_range(today: date) -> tuple[date, date]:
    """上週一到上週日。"""
    return stats_range("last_week", today)


async def weekly_report_text(
    db: AsyncSession, campuses: list[str], names: dict[str, str], now: datetime | None = None
) -> str:
    """上週送出的預約（同 stats_text 的口徑，加上與前一週的差）、上週實際來參觀的（依參觀日）、上週收到的預繳。"""
    current = now or now_utc()
    start, end = weekly_range(today_local(current))
    before_start, before_end = start - timedelta(days=7), end - timedelta(days=7)
    outcomes = await booking_outcomes_service.booking_outcomes(db, campuses, FunnelRange(start, end), current)
    previous = await booking_outcomes_service.booking_outcomes(db, campuses, FunnelRange(before_start, before_end), current)
    cases_before = {row["campus_key"]: row["cases"] for row in previous["campuses"]}

    def line(label: str, row: dict, was: int) -> str:
        return (
            f"{label}　預約 {row['cases']}{_delta(row['cases'], was, '前一週')}｜到場 {row['completed']}"
            f"｜未到場 {row['no_show']}｜取消 {row['cancelled']}｜待標記 {row['awaiting_attendance']}"
            f"｜尚未參觀 {row['upcoming']}"
        )

    lines = [f"週報（{_md(start)}–{_md(end)}）", "【上週送出的預約】"]
    for row in outcomes["campuses"]:
        key = row["campus_key"]
        lines.append(line(names.get(key, key), row, cases_before.get(key, 0)))
    if len(campuses) > 1:
        lines.append(line("合計", outcomes["totals"], previous["totals"]["cases"]))
    visited = await visited_counts(db, campuses, start, end)
    lines.append("【上週實際來參觀的（依參觀日）】")
    for key in campuses:
        row = visited[key]
        lines.append(
            f"{names.get(key, key)}　到場 {row['completed']}｜未到場 {row['no_show']}"
            f"｜到場率 {_rate_text(row['completed'], row['no_show'])}"
        )
    if len(campuses) > 1:
        completed = sum(row["completed"] for row in visited.values())
        no_show = sum(row["no_show"] for row in visited.values())
        lines.append(f"合計　到場 {completed}｜未到場 {no_show}｜到場率 {_rate_text(completed, no_show)}")
    deposited = await facts.count_happened(db, campuses, "deposits", start, end)
    deposited_before = await facts.count_happened(db, campuses, "deposits", before_start, before_end)
    lines.append("【上週收到的預繳（依標記預繳那天）】")
    for key in campuses:
        deposits = deposited.get(key, 0)
        lines.append(f"{names.get(key, key)}　{deposits} 筆{_delta(deposits, deposited_before.get(key, 0), '前一週')}")
    if len(campuses) > 1:
        deposits = sum(deposited.values())
        lines.append(f"合計　{deposits} 筆{_delta(deposits, sum(deposited_before.values()), '前一週')}")
    return _capped(lines)


@dataclass(frozen=True)
class MonthlyCampus:
    name: str
    cases: int
    attendance: str
    deposits: int


@dataclass(frozen=True)
class MonthlyReport:
    """月報卡片的資料（上個月，依預約送出日；到場率＝到場 ÷ 已標記，同後台）。deposits 是上個月收到的預繳。"""

    month: int
    cases: int
    cases_delta: str
    attendance: str
    attendance_before: str
    deposits: int
    deposits_delta: str
    campuses: list[MonthlyCampus]


def monthly_range(today: date) -> tuple[date, date]:
    """整個上個月。"""
    return stats_range("last_month", today)


async def monthly_report(
    db: AsyncSession, campuses: list[str], names: dict[str, str], now: datetime | None = None
) -> MonthlyReport:
    current = now or now_utc()
    start, end = monthly_range(today_local(current))
    before_start, before_end = monthly_range(start)
    window, before = FunnelRange(start, end), FunnelRange(before_start, before_end)
    outcomes = await booking_outcomes_service.booking_outcomes(db, campuses, window, current)
    previous = await booking_outcomes_service.booking_outcomes(db, campuses, before, current)
    deposited = await facts.count_happened(db, campuses, "deposits", start, end)
    deposited_before = await facts.count_happened(db, campuses, "deposits", before_start, before_end)
    totals, totals_before = outcomes["totals"], previous["totals"]
    deposits = sum(deposited.values())
    return MonthlyReport(
        month=start.month,
        cases=totals["cases"],
        cases_delta=_delta(totals["cases"], totals_before["cases"], "前一個月"),
        attendance=_rate_text(totals["completed"], totals["no_show"]),
        attendance_before=_rate_text(totals_before["completed"], totals_before["no_show"]),
        deposits=deposits,
        deposits_delta=_delta(deposits, sum(deposited_before.values()), "前一個月"),
        campuses=[
            MonthlyCampus(
                name=names.get(row["campus_key"], row["campus_key"]),
                cases=row["cases"],
                attendance=_rate_text(row["completed"], row["no_show"]),
                deposits=deposited.get(row["campus_key"], 0),
            )
            for row in outcomes["campuses"]
        ],
    )


# ---- 電話／LINE 點擊（2026-11-26 §4）----

_CLICK_TYPES = {AnalyticsEventType.CTA_CLICK_PHONE.value: "phone", AnalyticsEventType.CTA_CLICK_LINE.value: "line"}
NO_CAMPUS_LABEL = "不分校區"
CONTACT_NOTE = "按了不等於真的打來或傳訊。"


async def contact_clicks(
    db: AsyncSession, campuses: list[str], day: date, *, with_unassigned: bool = False
) -> dict[str | None, dict[str, int]]:
    """那一天（台北日界線）官網上按電話鈕、LINE 鈕的次數，每校一格；同後台「電話與 LINE 的時段」的事件。
    with_unassigned（總部群組）才算沒帶校區的事件（鍵是 None）。全是 0 的校區不回。"""
    start, end = local_day_bounds_utc(day)
    scope = AnalyticsEvent.campus_key.in_(campuses)
    if with_unassigned:
        scope = scope | AnalyticsEvent.campus_key.is_(None)
    rows = await db.execute(
        select(AnalyticsEvent.campus_key, AnalyticsEvent.event_type, func.count())
        .where(
            AnalyticsEvent.event_type.in_(tuple(AnalyticsEventType(value) for value in _CLICK_TYPES)),
            AnalyticsEvent.created_at >= start,
            AnalyticsEvent.created_at < end,
            scope,
        )
        .group_by(AnalyticsEvent.campus_key, AnalyticsEvent.event_type)
    )
    clicks: dict[str | None, dict[str, int]] = {}
    for key, event_type, count in rows.all():
        name = _CLICK_TYPES[AnalyticsEventType(event_type).value]
        clicks.setdefault(key, {"phone": 0, "line": 0})[name] += int(count)
    return clicks


def _clicks_phrase(row: dict[str, int]) -> str:
    return f"按電話 {row['phone']} 次｜按 LINE {row['line']} 次"


def contact_lines(clicks: dict[str | None, dict[str, int]], campuses: list[str], names: dict[str, str]) -> list[str]:
    """每校一行（只服務一校就不寫校名）；沒有任何點擊回空的。"""
    keys: list[str | None] = [key for key in campuses if key in clicks]
    if None in clicks:
        keys.append(None)
    if not keys:
        return []
    if len(campuses) == 1 and keys == [campuses[0]]:
        return [_clicks_phrase(clicks[campuses[0]])]
    return [f"{NO_CAMPUS_LABEL if key is None else names.get(key, key)}　{_clicks_phrase(clicks[key])}" for key in keys]


async def contact_summary(
    db: AsyncSession, campuses: list[str], names: dict[str, str], day: date, *, with_unassigned: bool = False
) -> str | None:
    """每日摘要第一張卡片的那一列（昨天的點擊）；沒有點擊回 None。"""
    lines = contact_lines(await contact_clicks(db, campuses, day, with_unassigned=with_unassigned), campuses, names)
    return "\n".join(lines) if lines else None


async def contact_text(
    db: AsyncSession, campuses: list[str], names: dict[str, str], *, with_unassigned: bool = False,
    now: datetime | None = None,
) -> str:
    """「聯絡」指令：今天到目前為止與昨天的點擊。"""
    today = today_local(now or now_utc())
    lines = ["官網的電話與 LINE 按鈕"]
    for label, day in (("今天到目前", today), ("昨天", today - timedelta(days=1))):
        found = contact_lines(await contact_clicks(db, campuses, day, with_unassigned=with_unassigned), campuses, names)
        lines.append(f"【{label}（{_md(day)}）】")
        lines += found or ["沒有人按"]
    lines.append(CONTACT_NOTE)
    return _capped(lines)


# ---- 週報、月報的各校明細（2026-11-27，docs/specs/2026-11-27-line-card-buttons-design.md §2）----

WEEKLY_CODE = "w"
MONTHLY_CODE = "m"
DETAIL_NAMES_MAX = 8
NO_TOUCH_LABEL = "沒記到"
NAMELESS_LABEL = "未留稱呼"
_OTHER_CANCEL_LABEL = "其他"


def report_period(code: str, start: date) -> tuple[date, date] | None:
    """明細按鈕帶的那一期：週報是週一起 7 天，月報是 1 號起整個月；第一天不對回 None。"""
    if code == WEEKLY_CODE and start.weekday() == 0:
        return start, start + timedelta(days=6)
    if code == MONTHLY_CODE and start.day == 1:
        return start, (start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
    return None


@dataclass(frozen=True)
class CampusDetail:
    """一校一期的明細（依預約送出日、排除測試／重複；deposits 是那段期間收到的預繳）。各欄位的 (字面, 筆數) 只列非 0 的。
    名單是「家長稱呼（參觀日）」，各最多 DETAIL_NAMES_MAX 位；總數看 no_show、awaiting。"""

    name: str
    start: date
    end: date
    cases: int
    channels: list[tuple[str, int]]
    web_sources: list[tuple[str, int]]
    completed: int
    no_show: int
    awaiting: int
    upcoming: int
    cancelled: int
    cancel_sides: list[tuple[str, int]]
    attendance: str
    deposits: int
    no_show_names: list[str]
    awaiting_names: list[str]


async def _detail_names(db: AsyncSession, scope: list, condition) -> list[str]:
    rows = await db.execute(
        select(VisitRequest.parent_name, VisitSlot.slot_date)
        .join(VisitSlot, VisitRequest.slot_id == VisitSlot.id)
        .where(*scope, condition)
        .order_by(VisitSlot.slot_date, VisitSlot.start_time, VisitRequest.created_at)
        .limit(DETAIL_NAMES_MAX)
    )
    return [f"{_clean(name, 20) or NAMELESS_LABEL}（{_md(day)}）" for name, day in rows.all()]


async def campus_detail(
    db: AsyncSession, campus_key: str, names: dict[str, str], start: date, end: date, now: datetime | None = None
) -> CampusDetail:
    from app.booking.export_labels import SOURCE_LABELS, TOUCH_SOURCE_LABELS
    from app.booking.models import VisitRequestSource
    from app.notifications.line_flex import CANCEL_SIDE_LABELS

    current = now or now_utc()
    window = FunnelRange(start, end)
    scope = [VisitRequest.campus_key == campus_key, *window.on(VisitRequest.created_at), exclusion.not_excluded()]
    outcomes = await booking_outcomes_service.booking_outcomes(db, [campus_key], window, current)
    row = outcomes["campuses"][0]
    deposits = (await facts.count_happened(db, [campus_key], "deposits", start, end)).get(campus_key, 0)

    by_channel = await _grouped(db, select(VisitRequest.source, func.count()).where(*scope).group_by(VisitRequest.source))
    channels = [(label, by_channel[code]) for code, label in SOURCE_LABELS.items() if by_channel.get(code)]
    touch = func.coalesce(VisitRequest.first_touch_source, "")
    by_touch = await _grouped(
        db,
        select(touch, func.count())
        .where(*scope, VisitRequest.source == VisitRequestSource.WEB.value)
        .group_by(touch),
    )
    web_sources = [(label, by_touch[code]) for code, label in TOUCH_SOURCE_LABELS.items() if by_touch.get(code)]
    if by_touch.get(""):
        web_sources.append((NO_TOUCH_LABEL, by_touch[""]))

    cancel_sides = [
        (CANCEL_SIDE_LABELS.get(reason, _OTHER_CANCEL_LABEL), count)
        for reason, count in row["cancelled_by_reason"].items()
        if count
    ]
    return CampusDetail(
        name=names.get(campus_key, campus_key),
        start=start,
        end=end,
        cases=row["cases"],
        channels=channels,
        web_sources=web_sources,
        completed=row["completed"],
        no_show=row["no_show"],
        awaiting=row["awaiting_attendance"],
        upcoming=row["upcoming"],
        cancelled=row["cancelled"],
        cancel_sides=cancel_sides,
        attendance=_rate_text(row["completed"], row["no_show"]),
        deposits=deposits,
        no_show_names=await _detail_names(db, scope, VisitRequest.status == VisitRequestStatus.NO_SHOW.value),
        awaiting_names=await _detail_names(db, scope, pending_kinds.condition("awaiting_attendance", current)),
    )


# ---- 額度（§7，只有總部群組）----


async def quota_text(settings: Settings, transport=None) -> str:
    """每個設好的官方帳號本月已用／上限（line_accounts 有 5 分鐘快取）。"""
    lines = ["LINE 官方帳號本月用量"]
    for status in await line_accounts.all_statuses(settings, transport):
        name = status.display_name or status.key
        if status.quota_error or status.quota_used is None:
            lines.append(f"・{name}　查不到（金鑰可能失效）")
        elif not status.quota_limit:
            lines.append(f"・{name}　已用 {status.quota_used} 則（沒有上限）")
        else:
            percent = round(status.quota_used * 100 / status.quota_limit)
            warn = "，快用完了" if status.quota_warning else ""
            lines.append(f"・{name}　{status.quota_used}／{status.quota_limit} 則（{percent}%{warn}）")
    if len(lines) == 1:
        lines.append("・沒有設定任何官方帳號")
    lines.append("推到群組是幾個人收到算幾則；查詢與按鈕的回覆不計。")
    return _capped(lines)

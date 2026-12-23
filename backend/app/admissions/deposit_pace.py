"""預繳速度（2026-10-12 預繳速度與可能範圍規格 §4–§6）。

每筆訪視取參觀日與最後一筆 deposit_added 事件的台北日期，算「參觀後第 N 天的累積預繳率」
（Kaplan–Meier），並比較某一組訪視的預繳是否比另一組慢（Poisson-binomial）。
警示怎麼分組（本月 vs 其他月份、某來源 vs 其他來源）由 stats.py 決定；這裡不知道月份與來源的口徑。
事後補登的訪視（建檔比參觀晚一個多月，2026-12-23）整筆不列入：標預繳的那天是補登那天，不是真的收到那天；
只留沒預繳的又會把比率拉低，補登一批舊資料「本月預繳比過去慢」就再也不會響。
只有純函式：訪視由呼叫端用 facts.load_facts 讀好（同一批資料不查兩次）。
"""
from __future__ import annotations

import uuid
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from datetime import date, datetime
from typing import Any

from app.admissions import estimation
from app.admissions.facts import BACKFILL_DAYS, VisitFact
from app.common.timezones import OPERATING_TZ

PACE_MIN_EVENTS = 10
PACE_P_THRESHOLD = 0.10
PACE_MIN_SHORTFALL = 2.0
TIMING_CHECKPOINTS = (7, 14, 30, 60, 90)
HALF_HORIZON = 90
# 浮點誤差：F(d) 剛好等於 F(90) 的一半時也要算達到。
_HALF_TOLERANCE = 1e-12


@dataclass(frozen=True)
class PaceVisit:
    visit_id: uuid.UUID
    month: str
    source: str | None
    created_at: datetime
    visit_date: date
    # 預繳過＝目前已預繳，或已退出（只有已預繳、已註冊可以退出）。規格 §4.2。
    deposited: bool
    # 最後一筆 deposit_added 的台北日期；沒預繳過、或預繳過卻沒有事件時是 None。規格 §4.3。
    deposit_date: date | None

    @property
    def missing_time(self) -> bool:
        return self.deposited and self.deposit_date is None

    @property
    def backfilled(self) -> bool:
        return (self.created_at.astimezone(OPERATING_TZ).date() - self.visit_date).days > BACKFILL_DAYS


def visits_of(facts: Iterable[VisitFact]) -> list[PaceVisit]:
    """母體就是傳進來的訪視（/stats 的範圍），已匿名化的照算（事件在匿名化後保留）。"""
    return [
        PaceVisit(
            visit_id=fact.visit_id, month=fact.month, source=fact.source, created_at=fact.created_at,
            visit_date=fact.visit_date, deposited=fact.ever_deposited, deposit_date=fact.deposit_on,
        )
        for fact in facts
    ]


def _observation(visit: PaceVisit, today: date) -> tuple[int, bool] | None:
    """(天數, 是否預繳)；參觀日在未來、預繳過卻沒有時間（規格 §4.1、§4.3）、事後補登的不列入。"""
    if visit.visit_date > today or visit.missing_time or visit.backfilled:
        return None
    if visit.deposited and visit.deposit_date is not None:
        return max(0, (visit.deposit_date - visit.visit_date).days), True
    return (today - visit.visit_date).days, False


def _pct(value: float | None) -> float | None:
    return None if value is None else round(value * 100, 1)


def deposit_timing(visits: list[PaceVisit], today: date) -> dict[str, Any]:
    """/stats 的 deposit_timing（規格 §5、§9.1）。"""
    counted = [visit for visit in visits if _observation(visit, today) is not None]
    observations = [_observation(visit, today) for visit in counted]
    deposited = sum(1 for obs in observations if obs is not None and obs[1])
    base = {
        "visits": len(counted),
        "deposited": deposited,
        "missing_time": sum(1 for visit in visits if visit.missing_time and not visit.backfilled),
        "backfilled": sum(1 for visit in visits if visit.backfilled),
        "min_events": PACE_MIN_EVENTS,
    }
    if deposited < PACE_MIN_EVENTS:
        return {**base, "status": "insufficient", "checkpoints": [], "half_by_day": None}
    curve = estimation.kaplan_meier(obs for obs in observations if obs is not None)
    ages = [(today - visit.visit_date).days for visit in counted]
    checkpoints = []
    for day in TIMING_CHECKPOINTS:
        reached = sum(1 for age in ages if age >= day)
        value = estimation.cumulative_at(curve, day) if reached else None
        checkpoints.append({"day": day, "cumulative_rate": _pct(value), "visits_reached": reached})
    half = None
    if any(age >= HALF_HORIZON for age in ages):
        horizon = estimation.cumulative_at(curve, HALF_HORIZON)
        if horizon > 0:
            half = next(day for day, value in curve if value >= horizon / 2 - _HALF_TOLERANCE)
    return {**base, "status": "ok", "checkpoints": checkpoints, "half_by_day": half}


@dataclass(frozen=True)
class PaceResult:
    evaluable: bool
    reason: str | None
    visits: int
    expected: float | None
    observed: int
    slow: bool


def pace_check(test: list[PaceVisit], baseline: list[PaceVisit], today: date) -> PaceResult:
    """test 這組到今天的預繳，是否明顯比 baseline 的速度少（規格 §6.1）。"""
    tested = [visit for visit in test if _observation(visit, today) is not None]
    if not tested:
        return PaceResult(evaluable=False, reason="no_visits", visits=0, expected=None, observed=0, slow=False)
    observed = sum(1 for visit in tested if visit.deposited)
    base_observations = [obs for visit in baseline if (obs := _observation(visit, today)) is not None]
    if sum(1 for _, deposited in base_observations if deposited) < PACE_MIN_EVENTS:
        return PaceResult(
            evaluable=False, reason="insufficient_baseline", visits=len(tested), expected=None, observed=observed, slow=False,
        )
    curve = estimation.kaplan_meier(base_observations)
    probabilities = [estimation.cumulative_at(curve, (today - visit.visit_date).days) for visit in tested]
    expected = sum(probabilities)
    p_value = estimation.poisson_binomial_cdf(probabilities, observed)
    slow = p_value <= PACE_P_THRESHOLD and expected - observed >= PACE_MIN_SHORTFALL
    return PaceResult(
        evaluable=True, reason=None, visits=len(tested), expected=round(expected, 1), observed=observed, slow=slow,
    )


def pace_dict(result: PaceResult, month: str | None) -> dict[str, Any]:
    """/stats 的 deposit_pace（規格 §9.1）。"""
    return {**asdict(result), "month": month}

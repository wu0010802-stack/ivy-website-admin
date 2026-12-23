"""統計、比較與未預繳明細（C1、C2b）。"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel


# ── 統計（C1）：欄位照園務 api/recruitment/stats.py::_query_stats，比率分母 0 為 None ──

AdmissionsStatsTarget = Literal["records", "nodeposit", "source"]


class AdmissionsMetricSnapshot(BaseModel):
    visit: int
    deposit: int
    enrolled: int
    transfer_term: int
    pending_deposit: int
    effective_deposit: int
    # 有效預繳（預繳且沒有轉其他學期）裡已註冊的：排除轉期→註冊率的分子（2026-12-23）。
    effective_enrolled: int
    visit_to_deposit_rate: float | None
    visit_to_enrolled_rate: float | None
    deposit_to_enrolled_rate: float | None
    effective_to_enrolled_rate: float | None


class AdmissionsStatsKpi(AdmissionsMetricSnapshot):
    # 以「姓名|生日」去重，匿名化的列以列 id 計（園務 stats.py:122-139）。
    unique_visit: int
    unique_deposit: int


class AdmissionsMonthlyRow(AdmissionsMetricSnapshot):
    month: str


class AdmissionsYearlyRow(AdmissionsMetricSnapshot):
    # 民國年（月份字串的年份部分），不是學年。
    year: str


class AdmissionsDecisionSummary(BaseModel):
    current_month: AdmissionsMetricSnapshot
    rolling_30d: AdmissionsMetricSnapshot
    rolling_90d: AdmissionsMetricSnapshot
    ytd: AdmissionsMetricSnapshot


class AdmissionsFunnelSnapshot(BaseModel):
    visit: int
    deposit: int
    enrolled: int
    transfer_term: int
    effective_deposit: int
    pending_deposit: int


class AdmissionsCountDiff(BaseModel):
    current: int
    previous: int
    delta: int


class AdmissionsRateDiff(BaseModel):
    current: float | None
    previous: float | None
    # 任一邊是 None（分母 0）就是 None。
    delta: float | None


class AdmissionsMonthOverMonth(BaseModel):
    """參考月份到今天，和上個月到一個月前的今天比（2026-12-23）：兩邊過了一樣多天。"""

    current_month: str | None
    previous_month: str | None
    # 上個月只看到這一天：參觀日在這天以前的，狀態也是那天的（照招生歷程還原）。
    previous_until: date | None
    # 上個月那天以前參觀、但那天之後才建檔的筆數：不算進 previous 的任何一欄（這個月還沒建檔的也數不到）。
    previous_entered_later: int
    visit: AdmissionsCountDiff
    deposit: AdmissionsCountDiff
    enrolled: AdmissionsCountDiff
    effective_deposit: AdmissionsCountDiff
    pending_deposit: AdmissionsCountDiff
    visit_to_deposit_rate: AdmissionsRateDiff
    visit_to_enrolled_rate: AdmissionsRateDiff
    deposit_to_enrolled_rate: AdmissionsRateDiff
    effective_to_enrolled_rate: AdmissionsRateDiff


class AdmissionsStatsAlert(BaseModel):
    code: Literal["FUNNEL_DROP", "HIGH_POTENTIAL_BACKLOG", "SOURCE_IMBALANCE"]
    level: Literal["warning", "danger", "info"]
    title: str
    message: str
    # records＝訪視明細（帶 month）、nodeposit＝統計的未預繳原因、source＝統計的來源分析。
    target_tab: AdmissionsStatsTarget
    target_filter: dict[str, str | int]


class AdmissionsStatsAction(BaseModel):
    code: Literal["FOLLOW_HIGH_POTENTIAL", "REVIEW_CURRENT_MONTH", "REVIEW_SOURCE"]
    title: str
    description: str
    target_tab: AdmissionsStatsTarget
    target_filter: dict[str, str | int]


class AdmissionsRateRange(BaseModel):
    # 可能範圍（2026-10-12 規格 §7）：預繳率的 Beta 收縮 80% 範圍，百分比到小數一位。
    low: float
    high: float


class AdmissionsGradeRow(BaseModel):
    grade: str
    visit: int
    deposit: int
    enrolled: int
    visit_to_deposit_rate: float | None
    visit_to_deposit_range: AdmissionsRateRange | None
    visit_to_enrolled_rate: float | None
    deposit_to_enrolled_rate: float | None


class AdmissionsSourceRow(BaseModel):
    source: str
    visit: int
    deposit: int
    visit_to_deposit_rate: float | None
    visit_to_deposit_range: AdmissionsRateRange | None


class AdmissionsChannelVariant(BaseModel):
    text: str
    count: int


class AdmissionsChannelRow(BaseModel):
    """家長怎麼知道我們（2026-12-23）：來源備註依管道歸類，複選的每個管道各算一次。"""

    channel: str
    visit: int
    deposit: int
    visit_to_deposit_rate: float | None
    visit_to_deposit_range: AdmissionsRateRange | None
    # 歸到這個管道的寫法，多的在前（最多 VARIANT_LIMIT 種）；variant_total 是全部幾種。
    variants: list[AdmissionsChannelVariant]
    variant_total: int


class AdmissionsSourceCategoryRow(BaseModel):
    """老師在訪視表單選的來源分類（2026-12-23）；code 是 None＝沒填。"""

    code: str | None
    visit: int
    deposit: int
    visit_to_deposit_rate: float | None
    visit_to_deposit_range: AdmissionsRateRange | None


class AdmissionsMonthGradeRow(BaseModel):
    """參觀、預繳、註冊統計表的一格（2026-12-23）：月份 × 年級，兩種算法並列，0 的不回。

    - visit、deposit、enrolled：那個月參觀的人，現在有幾位預繳（含已註冊）、註冊。
    - deposit_received、enrolled_received、withdrawn：那個月收到的預繳、註冊與退出，不管哪個月參觀。
    grade 是 None＝沒填年級。"""

    month: str
    grade: str | None
    visit: int
    deposit: int
    enrolled: int
    deposit_received: int
    enrolled_received: int
    withdrawn: int


class AdmissionsGradeCount(BaseModel):
    visit: int
    deposit: int


class AdmissionsTourGuideRow(BaseModel):
    tour_guide: str
    visit: int
    deposit: int
    visit_to_deposit_rate: float | None
    visit_to_deposit_range: AdmissionsRateRange | None
    by_grade: dict[str, AdmissionsGradeCount]


class AdmissionsTourGuideCrossRow(BaseModel):
    tour_guide: str
    sources: dict[str, int]
    # 該位帶參觀老師全部來源的合計（含前 10 名以外），不一定等於 sources 加總。
    total: int


class AdmissionsTourGuideSourceCross(BaseModel):
    tour_guides: list[AdmissionsTourGuideCrossRow]
    sources: list[str]


class AdmissionsNoDepositReason(BaseModel):
    reason: str
    count: int
    by_grade: dict[str, int]
    priority: Literal["high", "medium", "low"] | None


class AdmissionsWithdrawReason(BaseModel):
    """退出原因分佈一列（2026-10-15 規格 W8）：八項依清單順序，「未分類」排最後；0 筆的列也回。"""

    reason: str
    deposited: int
    enrolled: int
    total: int


class AdmissionsNoDepositPriority(BaseModel):
    high: int
    medium: int
    low: int
    # 「未註明／待追蹤」與沒填原因（未分類）。
    other: int


class AdmissionsNoDepositSummary(BaseModel):
    high_potential_count: int
    overdue_followup_count: int
    cold_count: int
    high_potential_backlog_count: int


class AdmissionsTimingCheckpoint(BaseModel):
    day: int
    # 參觀後第 day 天的累積預繳率（%）；沒有人參觀滿 day 天時是 None。
    cumulative_rate: float | None
    visits_reached: int


class AdmissionsDepositTiming(BaseModel):
    """預繳速度卡（2026-10-12 規格 §5、§9.1）。預繳不到 min_events 筆時 status＝insufficient、checkpoints 是空的。"""

    status: Literal["ok", "insufficient"]
    visits: int
    deposited: int
    missing_time: int
    # 事後補登（建檔比參觀晚一個多月）、整筆不列入的（2026-12-23）。
    backfilled: int
    min_events: int
    checkpoints: list[AdmissionsTimingCheckpoint]
    half_by_day: int | None


class AdmissionsDepositPace(BaseModel):
    """參考月份家長的預繳速度比較（規格 §6.2、§6.4）；slow＝true 時另有 FUNNEL_DROP 警示。"""

    evaluable: bool
    reason: Literal["no_reference_month", "no_visits", "insufficient_baseline"] | None
    month: str | None
    visits: int
    expected: float | None
    observed: int
    slow: bool


class AdmissionsStatsFilters(BaseModel):
    campus_key: str
    school_year: int | None
    semester: int | None
    reference_month: str | None


class AdmissionsStatsOut(BaseModel):
    as_of: datetime
    filters: AdmissionsStatsFilters
    reference_month: str | None
    kpi: AdmissionsStatsKpi
    decision_summary: AdmissionsDecisionSummary
    funnel_snapshot: AdmissionsFunnelSnapshot
    month_over_month: AdmissionsMonthOverMonth
    alerts: list[AdmissionsStatsAlert]
    top_action_queue: list[AdmissionsStatsAction]
    monthly: list[AdmissionsMonthlyRow]
    by_year: list[AdmissionsYearlyRow]
    by_grade: list[AdmissionsGradeRow]
    # {民國月份: {年級: 筆數, "合計": 筆數}}；畫面依 monthly 的月份順序取用。
    month_grade: dict[str, dict[str, int]]
    # 參觀、預繳、註冊統計表（2026-12-23），month_grade 只有參觀、留給還沒重新整理的舊頁面。
    month_grade_rows: list[AdmissionsMonthGradeRow]
    # 預繳過、註冊了卻不知道是哪一天（舊資料沒有紀錄，或事後補登）的筆數：不在 month_grade_rows 的 deposit_received、enrolled_received 裡。
    deposits_without_date: int
    enrollments_without_date: int
    # 選了入學學年或學期時，這一校沒填、所以選哪一個都不會算到的筆數；沒選是 0（2026-12-23）。
    without_term: int
    # by_source、top_source_names 是來源備註的原文分組；2026-12-23 起畫面改看 by_channel 與 by_source_category。
    by_source: list[AdmissionsSourceRow]
    top_source_names: list[str]
    by_channel: list[AdmissionsChannelRow]
    by_source_category: list[AdmissionsSourceCategoryRow]
    by_tour_guide: list[AdmissionsTourGuideRow]
    tour_guide_source_cross: AdmissionsTourGuideSourceCross
    no_deposit_reasons: list[AdmissionsNoDepositReason]
    no_deposit_total: int
    no_deposit_priority: AdmissionsNoDepositPriority
    no_deposit_summary: AdmissionsNoDepositSummary
    withdraw_reasons: list[AdmissionsWithdrawReason]
    withdraw_total: int
    deposit_timing: AdmissionsDepositTiming
    deposit_pace: AdmissionsDepositPace


class AdmissionsRate(BaseModel):
    # 百分比到小數一位；分母 0 為 None。五校比較同時顯示分子與分母（規格 9.3）。
    value: float | None
    numerator: int
    denominator: int


class AdmissionsMatured(BaseModel):
    """同樣給 days 天（2026-12-23）：參觀滿 days 天的家長，在那些天之內就預繳、註冊的比率。"""

    days: int
    deposit_rate: AdmissionsRate
    enrolled_rate: AdmissionsRate


class AdmissionsCompareRow(BaseModel):
    """五校比較的一列：所選學年學期的「招生案件數」，不是跨校去重後的孩子數。"""

    campus_key: str
    visit: int
    deposit: int
    enrolled: int
    transfer_term: int
    effective_deposit: int
    effective_enrolled: int
    pending_deposit: int
    matured: AdmissionsMatured
    visit_to_deposit_rate: AdmissionsRate
    # 只有參觀→預繳有可能範圍（2026-10-12 規格 §9.3）。
    visit_to_deposit_range: AdmissionsRateRange | None
    visit_to_enrolled_rate: AdmissionsRate
    deposit_to_enrolled_rate: AdmissionsRate
    effective_to_enrolled_rate: AdmissionsRate
    # 只加總有計畫名額列的年級（計畫 0 也算有設定）；一個都沒有＝None（畫面「未設定」）。
    target_seats: int | None
    remaining_seats: int | None
    grades_with_target: int


class AdmissionsCompareOut(BaseModel):
    # 資料讀取時間（UTC）與實際套用的學年學期（規格 13）。
    as_of: datetime
    # null＝不限入學學年（2026-12-23）；名額兩欄這時一律是 null。
    school_year: int | None
    # 請求的學期；null＝件數算整學年。
    semester: int | None
    # 名額剩餘實際用的學期（名額規劃逐學期設定；沒帶學期時用上學期）。
    seat_semester: int
    rows: list[AdmissionsCompareRow]


# ── 未預繳明細（C2b）：園務 GET /no-deposit-analysis（stats.py:938-1005）。
# 名單含孩子姓名（2026-10-01 使用者裁定統計頁要列名單），只放畫面要的欄位，不含電話、地址、生日。


class NoDepositSummaryOut(BaseModel):
    """只受 reason／grade 篩選影響（園務 base_query）；潛力、冷名單篩選不改這三個數字。"""

    high_potential_count: int
    # 參觀滿 overdue_days 天（沒給用 14）仍未預繳；看參觀日、台北日期（2026-10-06 起，園務看建檔時間）。
    overdue_followup_count: int
    # 參觀滿 90 天仍未預繳。
    cold_count: int


class NoDepositStatesOut(BaseModel):
    """未預繳的家長現在各有幾位（2026-12-23，waiting.py）：受 reason、grade、priority 影響，不受 state 影響。
    contact＝due＋never，是 open 的一部分；open＋dropped＋passed＝全部。"""

    contact: int
    due: int
    never: int
    open: int
    dropped: int
    passed: int


class NoDepositRecordOut(BaseModel):
    id: uuid.UUID
    month: str
    seq_no: str | None
    child_name: str
    grade: str | None
    no_deposit_reason: str | None
    no_deposit_reason_detail: str | None
    source: str | None
    referrer: str | None
    parent_response: str | None
    created_at: datetime
    # 「未註明／待追蹤」與沒填原因是 None（畫面寫「—」）。
    priority: Literal["high", "medium", "low"] | None
    # 參觀滿 90 天（園務 COLD_LEAD_DAYS；園務看建檔時間）。
    cold: bool
    # 2026-12-23：現在是哪一種、該不該聯絡（waiting.py）。contact 只有 open 的才有值。
    visit_date: date
    target_school_year: int | None
    target_semester: int | None
    follow_up_at: datetime | None
    last_contacted_at: datetime | None
    state: Literal["open", "dropped", "passed"]
    # 已匿名化的不能再記錄聯絡（409）。
    anonymized: bool
    contact: Literal["due", "never", "new", "scheduled"] | None


class NoDepositRecordsOut(BaseModel):
    total: int
    page: int
    page_size: int
    summary: NoDepositSummaryOut
    states: NoDepositStatesOut
    records: list[NoDepositRecordOut]

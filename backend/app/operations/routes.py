from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import date, datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions import follow_up as admissions_follow_up
from app.auth.deps import get_current_user, get_db_session
from app.auth.models import User
from app.admissions.constants import SCHOOL_YEAR_MAX, SCHOOL_YEAR_MIN
from app.admissions.schemas import AdmissionsRate
from app.auth.permissions import (
    campus_scope,
    can_edit_shared_content,
    can_publish_shared_content,
    covers_campus,
    has_capability,
    require_scope,
)
from app.booking import admissions_filled, remembered_stats
from app.campuses.models import CAMPUS_KEYS, Campus
from app.common import ratelimit
from app.common.search_header import SEARCH_HEADER, SEARCH_HEADER_DESCRIPTION, search_term_list
from app.common.dates import InputDate
from app.common.timezones import local_day_bounds_utc, now_utc, today_local
from app.notifications import error_alerts
from app.notifications.email_adapter import EmailNotConfigured
from app.notifications.models import UserNotification
from app.operations import (
    analytics_service,
    audit_service,
    booking_outcomes_service,
    dashboard_service,
    engagement_service,
    error_reports,
    public_caps,
    retention_service,
    system_status,
    traffic_service,
)
from app.operations.models import (
    CTA_ENTRIES,
    ENGAGEMENT_CAMPUS_ACTIONS,
    ENGAGEMENT_MAX_ACTIVE_MS,
    ENGAGEMENT_MAX_KEYS,
    ENGAGEMENT_MAX_REV,
    ENGAGEMENT_MAX_SEQ,
    ENGAGEMENT_SOURCES,
    RETENTION_MAX_DAYS,
    RETENTION_MIN_DAYS,
    RetentionPolicy,
    RetentionRunTrigger,
)

logger = logging.getLogger("app.operations")

router = APIRouter(prefix="/api/website/v1", tags=["operations"])


CtaEntry = Literal[CTA_ENTRIES]  # type: ignore[valid-type]


class AnalyticsEventCreate(BaseModel):
    """規格 L279、L314：只收允許的點擊、event id、校區與入口代碼。
    event_id 由瀏覽器每次點擊產生一個 UUID，重送同一個 id 只算一次。"""

    model_config = ConfigDict(extra="forbid")

    event_type: str
    # 2026-10-27 資安稽核：不限長、不擋控制字元時，NUL 會打到 DB 炸成 500 並寫一段
    # traceback，而且這一步在限流之前。長度比照 Campus.key 的 String(32)。
    campus_key: str | None = Field(default=None, max_length=32)
    event_id: uuid.UUID
    entry: CtaEntry | None = None


def _trusted_source(request: Request) -> str | None:
    """每來源每日上限的 key；代理沒帶訪客 IP 時為 None（不套用，免得全站共用一桶）。"""
    return ratelimit.client_key(request) if ratelimit.trusted_client_ip(request) else None


@router.post("/public/analytics-events", status_code=status.HTTP_204_NO_CONTENT)
async def create_analytics_event(
    payload: AnalyticsEventCreate,
    request: Request,
    db: AsyncSession = Depends(get_db_session),
) -> None:
    if payload.campus_key:
        # 不是五校代碼就直接 404，不碰 DB（含控制字元的值也在這裡擋掉）。
        if payload.campus_key not in CAMPUS_KEYS:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個校區")
        result = await db.execute(select(Campus).where(Campus.key == payload.campus_key))
        if result.scalar_one_or_none() is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個校區")

    # 公開 API 一律經 Nuxt server route 代理進來，request.client.host 恆為
    # 代理的內網位址——用它當限流 key 等於全站訪客共用一個 20 次/分鐘的桶，
    # 正常流量就會把彼此的 CTA 點擊互相擠掉。改採代理帶進來的訪客 IP。
    client_key = ratelimit.client_key(request)
    try:
        await analytics_service.record_public_click(
            db,
            event_type=payload.event_type,
            campus_key=payload.campus_key,
            event_id=payload.event_id,
            entry=payload.entry,
            limiter=ratelimit.limiter(request),
            client_key=client_key,
            # 單一來源之外的全站每分鐘、每來源每日與全站每日上限；滿了安靜丟棄（仍回 204）。
            caps=public_caps.click_limits(request.app.state.settings, _trusted_source(request)),
        )
    except analytics_service.EventTypeNotAllowed as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "EVENT_TYPE_NOT_ALLOWED", "message": "這個事件類型不能由公開端點回報"},
        ) from exc
    except analytics_service.RateLimited as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="請求太頻繁"
        ) from exc
    await db.commit()


class TelemetryIn(BaseModel):
    """與 web/shared/telemetry.ts 的 validateTelemetry 同一套規則：web 端先驗過、
    這裡再驗一次，因為同源代理讓任何人都能直接打到這支公開端點。"""

    model_config = ConfigDict(extra="forbid")

    event: Literal["page_view", "visit_click", "LCP", "INP", "CLS"]
    # 2026-09-30 起公開內頁（關於、特色教學、環境、入學、最新消息）也回報；消息內文頁一律記成 news。
    # 2026-10-04 加 30 週年分頁（anniversary）。
    page: Literal["home", "campus", "visit", "about", "curriculum", "environment", "admission", "news", "anniversary"]
    campus: Literal["yihua", "minghua", "chongde", "international", "renwu"] | None
    device: Literal["mobile", "desktop"]
    value: float | None = None
    id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _consistent(self) -> "TelemetryIn":
        # 只有分校頁一定帶校、預約頁可帶可不帶；首頁與內頁都不帶
        if (self.page not in ("campus", "visit") and self.campus is not None) or (self.page == "campus" and self.campus is None):
            raise ValueError("page 與 campus 不一致")
        if self.event in ("LCP", "INP", "CLS"):
            limit = 100 if self.event == "CLS" else 3_600_000
            if self.value is None or self.id is None or not (0 <= self.value <= limit):
                raise ValueError("效能指標需要合理的 value 與 id")
        elif self.value is not None or self.id is not None:
            raise ValueError("非效能事件不接受 value／id")
        return self


# 單一來源每分鐘上限；正常瀏覽一頁約 1 筆瀏覽＋3–6 筆效能回報。另有全站
# 每分鐘、每來源每日與全站每日上限（public_caps），滿了安靜丟棄。
TELEMETRY_LIMIT = ratelimit.Limit("telemetry", window_seconds=60, max_per_window=120)


@router.post("/public/telemetry", status_code=status.HTTP_204_NO_CONTENT)
async def record_telemetry(
    payload: TelemetryIn,
    request: Request,
    db: AsyncSession = Depends(get_db_session),
) -> None:
    # 單一來源上限（被擋回 429）與全站／每來源每日上限（被擋安靜丟棄回 204）在
    # 同一個限流交易內依序檢查。visit_click 只留在 web 的日誌；預約轉換看「預約
    # 流程」的漏斗。不寫資料庫，也不佔全站上限。
    caps = () if payload.event == "visit_click" else public_caps.telemetry_limits(
        request.app.state.settings, _trusted_source(request)
    )
    try:
        admitted = await public_caps.admit(
            ratelimit.limiter(request), caps, gate=(TELEMETRY_LIMIT, ratelimit.client_key(request))
        )
    except ratelimit.RateLimited as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="請求太頻繁",
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc
    if not admitted or payload.event == "visit_click":
        return
    if payload.event == "page_view":
        await traffic_service.record_page_view(db, page=payload.page, campus_key=payload.campus, device=payload.device)
    elif payload.event in ("LCP", "INP", "CLS"):
        assert payload.id is not None and payload.value is not None
        await traffic_service.record_web_vital(
            db, sample_id=payload.id, metric=payload.event, page=payload.page,
            campus_key=payload.campus, device=payload.device, value=payload.value,
        )
    await db.commit()


EngagementSource = Literal[ENGAGEMENT_SOURCES]  # type: ignore[valid-type]
# 區塊與互動代碼：小寫英數、底線、連字號與冒號，最長 48 字。冒號給首頁點開的各校消息用
# （各校消息的代號帶校區前綴，例如 sn_yihua:open-day）。
EngagementKey = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9_:-]{0,47}$")]
# 活動代碼（utm_campaign）：小寫英數、底線、連字號，最長 32 字。
EngagementCampaign = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9_-]{0,31}$")]


class EngagementIn(BaseModel):
    """與 web/shared/engagement.ts 的 validateEngagement 同一套規則（web 端先驗過、這裡再驗一次）。
    一筆是一次頁面瀏覽到目前為止的累計：停留毫秒數、捲動深度、各區塊停留與互動次數。
    只收代碼與數字，不收網址、來源網址或任何家長資料。"""

    model_config = ConfigDict(extra="forbid")

    event: Literal["engagement"]
    id: uuid.UUID
    session: uuid.UUID
    page: Literal["home", "campus", "visit", "about", "curriculum", "environment", "admission", "news", "anniversary"]
    campus: Literal["yihua", "minghua", "chongde", "international", "renwu"] | None
    device: Literal["mobile", "desktop"]
    # 最新消息內文頁的消息代號；其他頁不帶。各校消息帶校區前綴（yihua:open-day）。
    item: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9_:-]{0,63}$")] | None = None
    source: EngagementSource
    returning: Annotated[bool, Field(strict=True)] | None = None
    active_ms: int = Field(ge=0, le=ENGAGEMENT_MAX_ACTIVE_MS)
    scroll: int = Field(ge=0, le=100)
    sections: dict[EngagementKey, Annotated[int, Field(ge=0, le=ENGAGEMENT_MAX_ACTIVE_MS)]] = Field(max_length=ENGAGEMENT_MAX_KEYS)
    actions: dict[EngagementKey, Annotated[int, Field(ge=1, le=99)]] = Field(max_length=ENGAGEMENT_MAX_KEYS + len(ENGAGEMENT_CAMPUS_ACTIONS))
    # 這次造訪的第幾頁、進站連結上的活動代碼（utm_campaign）：2026-11-11 第二輪加，
    # 還開著舊版頁面的瀏覽器不會帶，所以都是選填。
    seq: int | None = Field(default=None, ge=1, le=ENGAGEMENT_MAX_SEQ)
    campaign: EngagementCampaign | None = None
    # 這次瀏覽的第幾次回報：晚到的舊回報不蓋掉新的區塊與互動。
    rev: int | None = Field(default=None, ge=1, le=ENGAGEMENT_MAX_REV)
    # 2026-11-19（docs/specs/2026-11-19-cookie-stats-design.md）：browser 由官網代理從 HttpOnly 的 ivy_src 讀出來附上
    # （瀏覽器端的 validateEngagement 不收這一欄），這裡只存 HMAC 後的代號；pref 是造訪開始時 ivy_campus 記住的校區。
    browser: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{22}$")] | None = None
    pref: Literal["yihua", "minghua", "chongde", "international", "renwu"] | None = None

    @model_validator(mode="after")
    def _consistent(self) -> "EngagementIn":
        if len(self.actions.keys() - ENGAGEMENT_CAMPUS_ACTIONS) > ENGAGEMENT_MAX_KEYS:
            raise ValueError("互動代碼過多")
        if (self.page not in ("campus", "visit") and self.campus is not None) or (self.page == "campus" and self.campus is None):
            raise ValueError("page 與 campus 不一致")
        if self.item is not None and self.page != "news":
            raise ValueError("只有最新消息內文頁帶 item")
        return self


@router.post("/public/engagement", status_code=status.HTTP_204_NO_CONTENT)
async def record_engagement(
    payload: EngagementIn,
    request: Request,
    db: AsyncSession = Depends(get_db_session),
) -> None:
    # 和瀏覽量、效能樣本共用同一組上限：單一來源每分鐘（被擋回 429）、全站每分鐘、
    # 每來源每日與全站每日（被擋安靜丟棄、仍回 204）。
    try:
        admitted = await public_caps.admit(
            ratelimit.limiter(request),
            public_caps.telemetry_limits(request.app.state.settings, _trusted_source(request)),
            gate=(TELEMETRY_LIMIT, ratelimit.client_key(request)),
        )
    except ratelimit.RateLimited as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="請求太頻繁",
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc
    if not admitted:
        return
    await engagement_service.record_visit(
        db, visit_id=payload.id, session_id=payload.session, page=payload.page, campus_key=payload.campus,
        item=payload.item, device=payload.device, source=payload.source, active_ms=payload.active_ms,
        scroll_pct=payload.scroll, sections=dict(payload.sections), actions=dict(payload.actions),
        seq=payload.seq, campaign=payload.campaign, rev=payload.rev, returning=payload.returning,
        browser_key=engagement_service.browser_key(request.app.state.settings.session_secret, payload.browser),
        campus_pref=payload.pref,
    )
    await db.commit()


class ClientErrorIn(BaseModel):
    """與 web/shared/client-error.ts 的 validateClientError 同一組欄位：web 端先驗過、這裡再驗一次，
    因為同源代理讓任何人都能直接打到這支公開端點。長度上限只是擋掉離譜的本文，超過欄位長度的
    一律截斷後入庫（error_reports.client_entry），不拒收。"""

    model_config = ConfigDict(extra="forbid")

    source: Literal["web", "admin"]
    kind: str = Field(max_length=2_000)
    message: str = Field(max_length=20_000)
    # 本文比欄位上限長也不會拖慢事件迴圈：client_entry 先截到欄位上限再遮蔽（2026-11-26）。
    stack: str | None = Field(default=None, max_length=50_000)
    path: str = Field(max_length=2_000)
    release: str | None = Field(default=None, max_length=1_000)


@router.post("/public/client-errors", status_code=status.HTTP_204_NO_CONTENT)
async def record_client_error(
    payload: ClientErrorIn,
    request: Request,
    db: AsyncSession = Depends(get_db_session),
) -> None:
    # 單一來源每分鐘上限（被擋回 429）、單一來源每日與全站每日上限（被擋安靜丟棄、仍回 204），
    # 同一個限流交易內依序檢查，和 telemetry 一樣。
    source = _trusted_source(request)
    caps: list[public_caps.Cap] = []
    if source is not None:
        caps.append((error_reports.CLIENT_ERROR_SOURCE_DAILY, source))
    caps.append((error_reports.CLIENT_ERROR_DAILY, public_caps.GLOBAL_KEY))
    try:
        admitted = await public_caps.admit(
            ratelimit.limiter(request),
            caps,
            gate=(error_reports.CLIENT_ERROR_SOURCE_PER_MINUTE, ratelimit.client_key(request)),
        )
    except ratelimit.RateLimited as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="請求太頻繁",
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc
    if not admitted:
        return
    entry = error_reports.client_entry(
        source=payload.source,
        kind=payload.kind,
        message=payload.message,
        stack=payload.stack,
        path=payload.path,
        release=payload.release,
        user_agent=request.headers.get("user-agent"),
    )
    try:
        outcome = await error_reports.record_client_error(db, entry)
    except Exception:  # noqa: BLE001 —— 錯誤回報壞了不能讓回報端看到失敗，也不要再丟一筆 500
        logger.warning("錯誤回報寫入失敗（略過）")
        await db.rollback()
        return
    # 第一次出現或已處理後又發生：背景推到總管理者手機（沒啟用推播時什麼都不做，失敗只記 log）。
    if outcome is not None and outcome.notify:
        error_alerts.schedule(request.app, outcome.group_id)


class ErrorGroupOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source: Literal["web", "admin", "api"]
    kind: str
    message: str
    location: str | None
    path: str
    release: str | None
    sample_stack: str | None
    sample_user_agent: str | None
    count: int
    first_seen_at: datetime
    last_seen_at: datetime
    resolved_at: datetime | None


class ErrorGroupListOut(BaseModel):
    items: list[ErrorGroupOut]
    open_count: int
    open_last_24h: int


class ErrorGroupsResolvedOut(BaseModel):
    resolved: int


@router.get("/admin/error-groups", response_model=ErrorGroupListOut)
async def list_error_groups(
    status_filter: Literal["open", "resolved", "all"] = Query("open", alias="status"),
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> ErrorGroupListOut:
    """總管理者的錯誤回報（2026-11-05）：官網、後台與 API 的未處理錯誤，同一種錯誤一列。"""
    require_scope(current_user, "system.status")
    groups = await error_reports.list_groups(db, status=status_filter, limit=limit)
    open_count, open_last_24h = await error_reports.open_counts(db, now_utc())
    return ErrorGroupListOut(
        items=[ErrorGroupOut.model_validate(group) for group in groups],
        open_count=open_count,
        open_last_24h=open_last_24h,
    )


@router.post("/admin/error-groups/resolve-all", response_model=ErrorGroupsResolvedOut)
async def resolve_all_error_groups(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> ErrorGroupsResolvedOut:
    require_scope(current_user, "system.status")
    resolved = await error_reports.resolve_all(db, now_utc())
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="system.error_resolve_all",
        target_type="error_group",
        target_id="all",
        metadata={"resolved_count": resolved},
    )
    await db.commit()
    return ErrorGroupsResolvedOut(resolved=resolved)


@router.post("/admin/error-groups/{group_id}/resolve", response_model=ErrorGroupOut)
async def resolve_error_group(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> ErrorGroupOut:
    require_scope(current_user, "system.status")
    group = await error_reports.resolve(db, group_id, now_utc())
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "ERROR_GROUP_NOT_FOUND", "message": "找不到這筆錯誤紀錄"},
        )
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="system.error_resolve",
        target_type="error_group",
        target_id=str(group.id),
    )
    out = ErrorGroupOut.model_validate(group)
    await db.commit()
    return out


@router.get("/admin/analytics/traffic")
async def get_traffic(
    request: Request,
    days: int = Query(28, ge=7, le=90),
    device: Literal["mobile", "desktop"] | None = Query(None, description="瀏覽次數只看手機或電腦；省略＝全部。速度本來就分裝置，不受影響"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    # 全站匿名彙總（沒有個資、也不分權限範圍）；成效統計頁 2026-11-29 起只給總管理者。
    require_scope(current_user, "analytics.site")
    # 期間碰到成效統計的起算日就從起算日開始（since 會晚於「今天往前 days 天」）。
    summary = await traffic_service.get_traffic_summary(
        db, days, request.app.state.settings.analytics_stats_start, device=device
    )
    summary["as_of"] = now_utc()
    return summary


class EngagementPeriodOut(BaseModel):
    visits: int
    sessions: int
    booked_sessions: int
    booked_rate: float | None
    median_session_ms: int
    pages_per_session: float | None


class EngagementTotalsOut(EngagementPeriodOut):
    median_active_ms: int
    mobile_sessions: int


class EngagementPreviousOut(EngagementPeriodOut):
    # 上一期（算到同一個時刻）官網實際送出的預約數；沒有招生統計權限是 null。
    bookings: int | None


class EngagementDailyOut(BaseModel):
    day: date
    visits: int
    sessions: int
    # 那天官網實際送出的預約數（不分裝置）；沒有招生統計權限是 null。
    bookings: int | None


class EngagementStoryOut(BaseModel):
    kind: Literal["news", "event", "film"]
    id: str
    title: str | None
    visits: int


class EngagementClassOut(BaseModel):
    key: str
    visits: int


class EngagementCampaignOut(BaseModel):
    campaign: str
    source: str
    sessions: int
    booked_sessions: int
    booked_rate: float | None
    # 按過電話、LINE 的造訪數（不算預約，和送出預約分開列）。
    phone_sessions: int = 0
    line_sessions: int = 0


class EngagementFormStepOut(BaseModel):
    key: str
    sessions: int
    rate: float | None


class EngagementFormOut(BaseModel):
    """進過預約頁的造訪裡各走到哪一步（以造訪為單位）。"""

    sessions: int
    steps: list[EngagementFormStepOut]
    no_slots_sessions: int
    invalid_sessions: int


class EngagementJourneyPageOut(BaseModel):
    page: str
    sessions: int
    rate: float | None


class EngagementPathOut(BaseModel):
    pages: list[str]
    sessions: int
    rate: float | None


class EngagementJourneyOut(BaseModel):
    sessions: int
    entries: list[EngagementJourneyPageOut]
    exits: list[EngagementJourneyPageOut]
    paths: list[EngagementPathOut]


class EngagementHourOut(BaseModel):
    weekday: int
    hour: int
    visits: int


class EngagementCampusOut(BaseModel):
    campus_key: str
    tab_visits: int
    map_visits: int
    visit_sessions: int
    # 這段期間實際送出的預約數；沒有招生統計權限或不在校區範圍內是 null。
    bookings: int | None


class CampusDestinationRowOut(BaseModel):
    campus_key: str
    available: int
    empty: int
    phone: int
    line: int
    # 完成線上預約的造訪：比照各校實際預約數，沒有這校招生統計權限時是 None。
    booked: int | None
    contact_after_empty: int


class CampusPrefRowOut(BaseModel):
    """帶著記住的校區（ivy_campus）回來的造訪（2026-11-19 §7）。"""

    campus_key: str
    sessions: int
    visit_sessions: int
    # 同上，沒有這校招生統計權限時是 None。
    booked_same: int | None
    booked_other: int | None


class BrowserVisitsOut(BaseModel):
    # "1"、"2"、"3"、"4_plus"
    visits: str
    browsers: int


class BrowserSourceOut(BaseModel):
    source: str
    browsers: int
    booked_browsers: int
    booked_rate: float | None


class BrowserConversionOut(BaseModel):
    kind: Literal["page", "section"]
    page: str
    key: str | None
    browsers: int
    booked_browsers: int
    booked_rate: float | None


class BrowserStatsOut(BaseModel):
    """同一瀏覽器的跨次統計（2026-11-19 §4～6，只看有匿名代號的紀錄）。"""

    browsers: int
    booked_browsers: int
    booked_rate: float | None
    multi_visit_browsers: int
    first_day: date | None
    visits_before_booking: list[BrowserVisitsOut]
    sources: list[BrowserSourceOut]
    conversion: list[BrowserConversionOut]


class CampusDestinationsOut(BaseModel):
    tracked_visits: int
    first_day: date | None
    rows: list[CampusDestinationRowOut]


class EngagementPageOut(BaseModel):
    page: str
    campus_key: str | None
    visits: int
    previous_visits: int | None
    median_active_ms: int
    bounce_rate: float | None
    median_scroll_pct: int


class EngagementSectionOut(BaseModel):
    page: str
    key: str
    reached: int
    visits: int
    reach_rate: float | None
    median_ms: int


class EngagementActionOut(BaseModel):
    page: str
    key: str
    # 拍立得的卡片名稱（發布中的「孩子的一天」）；其他互動與已下架的卡為 null，後台用內建對照。
    label: str | None = None
    visits: int
    total: int


class EngagementNewsOut(BaseModel):
    id: str
    title: str | None
    visits: int
    previous_visits: int | None
    median_active_ms: int
    read_rate: float | None


class EngagementSourceOut(BaseModel):
    source: str
    sessions: int
    booked_sessions: int
    booked_rate: float | None
    # 按過電話、LINE 的造訪數（不算預約，和送出預約分開列）。
    phone_sessions: int = 0
    line_sessions: int = 0


class EngagementConversionOut(BaseModel):
    kind: Literal["page", "section"]
    page: str
    key: str | None
    sessions: int
    booked_sessions: int
    booked_rate: float | None


class EngagementCohortOut(BaseModel):
    returning: bool | None
    sessions: int
    campus_sessions: int
    contact_sessions: int
    visit_sessions: int


class EngagementSummaryOut(BaseModel):
    days: int
    since: date
    until: date
    as_of: datetime
    device: Literal["mobile", "desktop"] | None
    totals: EngagementTotalsOut
    # 上一期（往前同樣天數，算到同一個時刻）；紀錄只留 90 天，選 90 天時沒有上一期。
    previous: EngagementPreviousOut | None
    cohorts: list[EngagementCohortOut]
    daily: list[EngagementDailyOut]
    pages: list[EngagementPageOut]
    sections: list[EngagementSectionOut]
    actions: list[EngagementActionOut]
    news: list[EngagementNewsOut]
    stories: list[EngagementStoryOut]
    classes: list[EngagementClassOut]
    sources: list[EngagementSourceOut]
    campaigns: list[EngagementCampaignOut]
    conversion: list[EngagementConversionOut]
    booking_form: EngagementFormOut
    journey: EngagementJourneyOut
    hours: list[EngagementHourOut]
    campuses: list[EngagementCampusOut]
    campus_destinations: CampusDestinationsOut
    campus_prefs: list[CampusPrefRowOut]
    browser: BrowserStatsOut


@router.get("/admin/analytics/engagement", response_model=EngagementSummaryOut)
async def get_engagement(
    request: Request,
    days: int = Query(28, ge=7, le=90),
    device: Literal["mobile", "desktop"] | None = Query(None, description="只看手機或電腦；省略＝全部"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    # 和瀏覽量一樣是全站匿名彙總，2026-11-29 起只給總管理者（analytics.site）。
    require_scope(current_user, "analytics.site")
    # 只有「各校實際送出的預約數」比照招生統計：要有 admissions.stats，而且只給自己範圍內的校區。
    booking_campuses = frozenset(
        key for key in CAMPUS_KEYS if has_capability(current_user, "admissions.stats") and covers_campus(current_user, key)
    )
    summary = await engagement_service.get_engagement_summary(
        db, days, device, booking_campuses, stats_start=request.app.state.settings.analytics_stats_start
    )
    summary["as_of"] = now_utc()
    return summary


@router.get("/admin/dashboard")
async def get_dashboard(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    scope = campus_scope(current_user)
    campus_keys = None if scope is None else sorted(scope)
    summary = await dashboard_service.get_dashboard_summary(
        db,
        campus_keys,
        include_shared_content=can_edit_shared_content(current_user),
        include_shared_reviews=can_publish_shared_content(current_user),
        include_admissions=admissions_filled.visible(
            current_user, admissions_enabled=request.app.state.settings.admissions_enabled
        ),
    )
    if not has_capability(current_user, "booking.read"):
        # 今日名單帶家長姓名；沒有案件讀取權的角色只看數字。
        summary["today_visit_list"] = []
    # 給自己的站內通知（送審、核准或退回、排程沒有執行）還沒讀的則數，側欄
    # 「站內通知」旁的數字用；內容編輯也會讀這支 API。
    summary["my_unread_notifications"] = (
        await db.execute(
            select(func.count())
            .select_from(UserNotification)
            .where(UserNotification.recipient_user_id == current_user.id, UserNotification.read_at.is_(None))
        )
    ).scalar_one()
    # 招生待追蹤（2026-10-04 參觀後追蹤規格 7.7）：招生入學開啟且看得到招生的人才有這兩個鍵；
    # 條件與招生「待追蹤」分頁的已到期相同（admissions/follow_up.py）。
    if request.app.state.settings.admissions_enabled and has_capability(current_user, "admissions.read"):
        by_campus = await admissions_follow_up.due_counts(db, campus_keys)
        summary["admissions_follow_up_due"] = sum(by_campus.values())
        summary["admissions_follow_up_due_by_campus"] = by_campus
    # 系統狀態（2026-10-15）：只有總管理者有這個數字，其他人一律 None。查詢失敗不能拖垮總覽
    # （後台切回這個分頁、距上次讀取超過 30 秒就會重讀，計畫裁定 P10）：記下錯誤、回 None。
    # 放在最後，前面的數字都已經算好。
    summary["system_attention"] = None
    if has_capability(current_user, "system.status"):
        try:
            status_now = await system_status.build_status(
                db, request.app.state, request.app.state.settings, now_utc(),
                line_transport=getattr(request.app.state, "line_transport", None),
            )
        except Exception:  # noqa: BLE001
            logger.exception("營運總覽：系統狀態查詢失敗")
            await db.rollback()
        else:
            summary["system_attention"] = status_now.attention_count
    return summary


class FunnelSourceOut(BaseModel):
    # 案件來源（web／phone／line／walk_in／external）；unknown＝2026-09-25 以前的事件。
    source: str
    counts: dict[str, int]


class FunnelReferralOut(BaseModel):
    # 「從哪裡知道我們」（可複選）；none＝沒填、unknown＝舊事件。
    referral: str
    counts: dict[str, int]


class FunnelEntryOut(BaseModel):
    # 入口代碼（見 CTA_ENTRIES）；unknown＝舊事件或沒帶入口的點擊。
    entry: str
    counts: dict[str, int]


class AnalyticsFunnelOut(BaseModel):
    # 伺服器產生這份統計的時間（畫面寫「更新」）。
    as_of: datetime
    campus_key: str
    date_from: date | None
    date_to: date | None
    # 每一種事件類型都有鍵（沒有事件為 0）。
    counts: dict[str, int]
    # visit_cancelled 依原因：parent／staff／hold_expired；unknown＝舊事件。
    cancelled_by_reason: dict[str, int]
    # 伺服器事件（建案、確認、完成、取消）依來源分組。
    by_source: list[FunnelSourceOut]
    by_referral: list[FunnelReferralOut]
    # 公開點擊依入口分組。
    clicks_by_entry: list[FunnelEntryOut]
    # 不分校的點擊（首頁頁首往預約總頁等）。只有看得到全部校區的人才有值，
    # 其他人為 null。
    unassigned_clicks: dict[str, int] | None = None


# 日期區間最長一年多一點，夠看一整個招生季，也不會一次掃太多年。
FUNNEL_MAX_DAYS = 400


def _validate_range(date_from: date | None, date_to: date | None) -> None:
    """成效統計共用的台北日期區間檢查（兩端都有才檢查）。"""
    if date_from is None or date_to is None:
        return
    if date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_DATE_RANGE", "message": "開始日期不能晚於結束日期"},
        )
    if (date_to - date_from).days + 1 > FUNNEL_MAX_DAYS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_DATE_RANGE", "message": f"日期區間最長 {FUNNEL_MAX_DAYS} 天"},
        )


@router.get("/admin/analytics/funnel", response_model=AnalyticsFunnelOut)
async def get_analytics_funnel(
    campus_key: str,
    date_from: InputDate | None = Query(None, alias="from", description="台北日期（含），省略＝不限"),
    date_to: InputDate | None = Query(None, alias="to", description="台北日期（含），省略＝不限"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    require_scope(current_user, "admissions.stats", campus_keys=[campus_key])
    _validate_range(date_from, date_to)
    period = analytics_service.FunnelRange(date_from, date_to)
    funnel = await analytics_service.get_campus_funnel(db, campus_key, period)
    if campus_scope(current_user) is None:
        funnel["unassigned_clicks"] = await analytics_service.get_unassigned_clicks(db, period)
    funnel["as_of"] = now_utc()
    return funnel


class OutcomeCountsOut(BaseModel):
    """一批預約案件（期間內送出）現在的結果；各結果加總＝cases。單位是預約案件，
    同一個孩子預約兩校算兩筆，不依電話合併。"""

    cases: int
    # 官網表單送出的；其餘是後台補登（電話、LINE、親自到園、外部網站）。
    web_cases: int
    # 期間內送出、已標記排除的測試／重複案件（2026-10-15）；不在 cases 與各結果裡。
    excluded_cases: int = 0
    # 已確認、場次還沒開始。
    upcoming: int
    # 已確認、場次已開始，還沒標記到場或未到場。
    awaiting_attendance: int
    completed: int
    no_show: int
    cancelled: int
    # parent／staff／hold_expired／unknown（舊案沒記原因）。
    cancelled_by_reason: dict[str, int]
    # 已到場 ÷（已到場＋未到場）；還沒標記的不算進分母。
    attendance_rate: AdmissionsRate
    no_show_rate: AdmissionsRate
    # 已取消 ÷ cases。
    cancel_rate: AdmissionsRate


class PendingNowOut(BaseModel):
    """現在的待處理兩種（booking/pending_kinds.py），不受期間影響。"""

    awaiting_attendance: int
    follow_up_due: int


class CampusOutcomeOut(OutcomeCountsOut):
    campus_key: str
    active: bool
    # booking_configs.mode；還沒設定過為 null。
    booking_mode: str | None
    open_now: PendingNowOut


class BookingOutcomesOut(BaseModel):
    as_of: datetime
    date_from: date | None
    date_to: date | None
    unit: Literal["visit_request"]
    # 只有授權範圍內的校區，順序同 CAMPUS_KEYS。
    campuses: list[CampusOutcomeOut]
    totals: OutcomeCountsOut
    open_now_totals: PendingNowOut


@router.get("/admin/analytics/booking-outcomes", response_model=BookingOutcomesOut)
async def get_booking_outcomes(
    date_from: InputDate | None = Query(None, alias="from", description="送出日期起（台北，含），省略＝不限"),
    date_to: InputDate | None = Query(None, alias="to", description="送出日期迄（台北，含），省略＝不限"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    """五校並排與各校的預約結果（去識別統計）。只列授權範圍內的校區，沒有校區參數。"""
    require_scope(current_user, "admissions.stats")
    _validate_range(date_from, date_to)
    campus_keys = [key for key in CAMPUS_KEYS if covers_campus(current_user, key)]
    return await booking_outcomes_service.booking_outcomes(
        db, campus_keys, analytics_service.FunnelRange(date_from, date_to)
    )


class AttributionCountsOut(BaseModel):
    cases: int
    completed: int
    no_show: int
    # 招生訪視預繳過（現在已預繳、已轉正式，或從這兩種退出）。
    deposited: int
    # 已到場 ÷（已到場＋未到場）。
    attendance_rate: AdmissionsRate
    # 預繳 ÷ 已到場。
    deposit_rate: AdmissionsRate


class AttributionCampaignOut(AttributionCountsOut):
    campaign: str


class AttributionSourceOut(AttributionCountsOut):
    # 第一方統計的來源代碼（direct、search、facebook…），或 unrecorded（送單時沒有記錄）。
    source: str
    campaigns: list[AttributionCampaignOut]


class AttributionDelayOut(BaseModel):
    same_day: int
    days_1_3: int
    days_4_7: int
    days_8_30: int
    days_31_plus: int
    unrecorded: int


class AttributionDelayRowOut(BaseModel):
    """依第一次來源拆開的天數分段（只算有第一次進站日期的案件）。"""

    source: str
    cases: int
    same_day: int
    days_1_3: int
    days_4_7: int
    days_8_30: int
    days_31_plus: int
    median_days: float | None


class AttributionPathOut(AttributionCountsOut):
    """第一次 × 最後一次來源組合；last 是 no_external＝之後只直接進站過。"""

    first: str
    last: str


class AttributionReferralSourceOut(BaseModel):
    source: str
    cases: int


class AttributionReferralOut(BaseModel):
    """家長自填「如何知道常春藤」的一個選項（none＝沒勾）× 網站記到的第一次來源；複選的案件每個選項各算一次。"""

    referral: str
    cases: int
    sources: list[AttributionReferralSourceOut]


class RememberedUsageOut(BaseModel):
    """這台裝置記住預約的使用次數（2026-11-19 §7），依事件發生的台北日落在期間內。"""

    shown: int
    opened: int
    opened_without_email: int
    dismissed: int
    first_day: date | None


class BookingAttributionOut(BaseModel):
    as_of: datetime
    date_from: date | None
    date_to: date | None
    touch: Literal["first", "last"]
    rows: list[AttributionSourceOut]
    totals: AttributionCountsOut
    delays: AttributionDelayOut
    median_days: float | None
    delay_rows: list[AttributionDelayRowOut]
    source_paths: list[AttributionPathOut]
    referral_rows: list[AttributionReferralOut]
    remembered: RememberedUsageOut


@router.get("/admin/analytics/booking-attribution", response_model=BookingAttributionOut)
async def get_booking_attribution(
    date_from: InputDate | None = Query(None, alias="from", description="送出日期起（台北，含），省略＝不限"),
    date_to: InputDate | None = Query(None, alias="to", description="送出日期迄（台北，含），省略＝不限"),
    touch: Literal["first", "last"] = Query("last", description="first＝第一次進站；last＝預約前最後一次不是直接進站"),
    campus_key: str | None = Query(None, description="只看一校；省略＝授權範圍內的全部校區"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    """官網預約依網站來源分組的到場與預繳（2026-11-16，去識別統計）。權限與校區範圍同預約結果。"""
    # 指定校區時同班別分布的檢查（require_scope 帶 campus_keys）；不指定就是授權範圍內的全部校區。
    require_scope(current_user, "admissions.stats", campus_keys=[campus_key] if campus_key is not None else None)
    _validate_range(date_from, date_to)
    campus_keys = [key for key in CAMPUS_KEYS if covers_campus(current_user, key) and campus_key in (None, key)]
    result = await booking_outcomes_service.attribution_outcomes(
        db, campus_keys, analytics_service.FunnelRange(date_from, date_to), touch
    )
    result["remembered"] = await remembered_stats.summary(db, campus_keys, date_from, date_to)
    return result


class EventTrendDayOut(BaseModel):
    day: date
    request_created: int
    visit_completed: int
    visit_cancelled: int
    # 四種預約鈕點擊的合計（表單、LINE、電話、外部網站）。
    clicks: int


class EventTrendOut(BaseModel):
    as_of: datetime
    campus_key: str
    # 實際畫出的區間（沒給開始日＝從這校第一筆事件那天起）。
    date_from: date
    date_to: date
    # 超過 400 天時只回最近 400 天。
    truncated: bool
    unit: Literal["event"]
    # 每天一列，沒有事件的日子也列（全是 0）。
    days: list[EventTrendDayOut]


@router.get("/admin/analytics/event-trend", response_model=EventTrendOut)
async def get_event_trend(
    campus_key: str,
    date_from: InputDate | None = Query(None, alias="from", description="台北日期（含），省略＝從第一筆事件"),
    date_to: InputDate | None = Query(None, alias="to", description="台北日期（含），省略＝今天"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    require_scope(current_user, "admissions.stats", campus_keys=[campus_key])
    _validate_range(date_from, date_to)
    trend = await analytics_service.get_event_trend(
        db, campus_key, analytics_service.FunnelRange(date_from, date_to), today_local()
    )
    return {**trend, "as_of": now_utc(), "unit": "event"}


class GradeCountOut(BaseModel):
    grade: str
    count: int


class ClassDistributionOut(BaseModel):
    as_of: datetime
    campus_key: str
    date_from: date | None
    date_to: date | None
    school_year: int
    unit: Literal["visit_request"]
    total: int
    # 幼幼班～大班固定四列（0 也列）。
    grades: list[GradeCountOut]
    # 有生日但不在幼幼班～大班。
    out_of_range: int
    # 沒有生日：舊案只有年齡文字、補登沒問，或已匿名化。
    unrecorded: int
    # 已排除的測試／重複案件，不在 total 裡。
    excluded_cases: int = 0


@router.get("/admin/analytics/class-distribution", response_model=ClassDistributionOut)
async def get_class_distribution(
    campus_key: str,
    school_year: int = Query(ge=SCHOOL_YEAR_MIN, le=SCHOOL_YEAR_MAX, description="換算用的民國學年度"),
    date_from: InputDate | None = Query(None, alias="from", description="送出日期起（台北，含）"),
    date_to: InputDate | None = Query(None, alias="to", description="送出日期迄（台北，含）"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> dict:
    require_scope(current_user, "admissions.stats", campus_keys=[campus_key])
    _validate_range(date_from, date_to)
    return await booking_outcomes_service.class_distribution(
        db, campus_key, analytics_service.FunnelRange(date_from, date_to), school_year
    )


class AuditLogEntryOut(BaseModel):
    """操作紀錄一筆。actor_*、target_label 是讀取當下 join users 查出來的，
    不存在稽核表裡（metadata 不放同事的 email 或名字）。"""

    id: uuid.UUID
    actor_user_id: uuid.UUID | None
    # 誰做的：系統定期工作或帳號已刪除時為 null。
    actor_email: str | None
    actor_display_name: str | None
    action: str
    target_type: str
    target_id: str
    # 對哪個帳號（target_type 為 user 時）：對方的顯示名稱，沒填就用 email；
    # 其他對象或找不到帳號時為 null。
    target_label: str | None
    # 對參觀案件（target_type 為 visit_request）時：那筆案件現在還在不在，
    # 個資清理刪掉的案件為 false；其他對象為 null。不帶家長個資。
    target_exists: bool | None = None
    campus_key: str | None
    metadata: dict
    created_at: datetime
    # 操作當下的來源；2026-10-06 之前的紀錄、背景工作都是 null。IP 只給總部
    # （audit.read_all）看，其他人一律 null；User-Agent 都給，後台解析成裝置。
    ip_address: str | None = None
    user_agent: str | None = None


def _as_utc(value: datetime) -> datetime:
    # 沒帶時區的游標當成 UTC（API 回的 created_at 都有時區）。
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def _actor_filter(value: str | None) -> uuid.UUID | Literal["system"] | None:
    if value is None or value == "":
        return None
    if value == audit_service.SYSTEM_ACTOR:
        return audit_service.SYSTEM_ACTOR
    try:
        return uuid.UUID(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_ACTOR", "message": "操作者要是帳號 id 或 system"},
        ) from exc


def _search_terms(values: list[str]) -> list[str]:
    terms = list(dict.fromkeys(term.strip() for term in values if term.strip()))
    if len(terms) > audit_service.MAX_SEARCH_TERMS or any(len(term) > 100 for term in terms):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_SEARCH", "message": "搜尋字太長，請縮短後再試"},
        )
    return terms


class AuditActorOut(BaseModel):
    """操作者篩選的一個選項；actor_user_id 為 null 是「系統」（排程發布、每天清理等）。"""

    actor_user_id: uuid.UUID | None
    email: str | None
    display_name: str | None
    # 這個範圍內最近一次操作的時間。
    last_at: datetime


def _hidden_audit_actions(user: User) -> tuple[str, ...]:
    """分校帳號用 booking.read 看自己校的紀錄時，排除只有招生統計、通知設定權限才做得到的動作。"""
    hidden: tuple[str, ...] = ()
    if not has_capability(user, "admissions.stats"):
        hidden += audit_service.STATS_ONLY_ACTIONS
    if not has_capability(user, "notifications.manage"):
        hidden += audit_service.NOTIFICATION_SETTINGS_ACTIONS
    return hidden


@router.get("/admin/audit-log/actors", response_model=list[AuditActorOut])
async def get_audit_log_actors(
    campus_key: str | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> list[AuditActorOut]:
    """這個範圍內出現過的操作者（最近操作的在前，最多 200 個）。權限同操作紀錄列表：只列紀錄裡本來就看得到的人。"""
    if campus_key:
        require_scope(current_user, "audit.read", campus_keys=[campus_key])
    else:
        require_scope(current_user, "audit.read_all")
    rows = await audit_service.list_actors(db, campus_key, hide_actions=_hidden_audit_actions(current_user))
    return [
        AuditActorOut(actor_user_id=row.user_id, email=row.email, display_name=row.display_name, last_at=row.last_at)
        for row in rows
    ]


@router.get("/admin/audit-log", response_model=list[AuditLogEntryOut])
async def get_audit_log(
    campus_key: str | None = None,
    before: datetime | None = Query(None, description="上一頁最後一筆的 created_at；和 before_id 一起傳，讀更早的紀錄"),
    before_id: uuid.UUID | None = Query(None, description="上一頁最後一筆的 id"),
    exclude_login: bool = Query(False, description="不列例行的登入登出（登入失敗、帳號鎖定照列）"),
    created_from: InputDate | None = Query(None, description="紀錄日期起（含），台灣日期"),
    created_to: InputDate | None = Query(None, description="紀錄日期迄（含），台灣日期"),
    limit: int = Query(100, ge=1, le=500, description="一次幾筆；後台匯出時用 500 減少來回"),
    actor: str | None = Query(None, description="只看某個操作者：帳號 id，或 system（排程等沒有操作者的紀錄）"),
    q: list[str] = Query(
        [],
        description=(
            "搜尋詞，任一個符合就列出（最多 30 個、每個 100 字內）。比對動作、對象、校區、操作者、"
            "對象帳號、裝置與細節原文；IP 只有總部比對。後台會把中文名稱展開成對應的代碼一起送。"
        ),
    ),
    search: str | None = Header(default=None, alias=SEARCH_HEADER, description=SEARCH_HEADER_DESCRIPTION),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> list[AuditLogEntryOut]:
    """新的在前，一次最多 limit 筆；要更早的就帶上一頁最後一筆的 before／before_id。"""
    if campus_key:
        require_scope(current_user, "audit.read", campus_keys=[campus_key])
    else:
        require_scope(current_user, "audit.read_all")
    actor_filter = _actor_filter(actor)
    # 搜尋詞常是同仁 email 或 IP：後台改放 header（見 common/search_header.py），查詢參數 q 照收。
    header_terms = search_term_list(search, "q", max_items=audit_service.MAX_SEARCH_TERMS, max_length=100)
    terms = _search_terms(q if header_terms is None else header_terms)
    if (before is None) != (before_id is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_CURSOR", "message": "before 與 before_id 要一起傳"},
        )
    if created_from and created_to and created_from > created_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_DATE_RANGE", "message": "開始日期不能晚於結束日期"},
        )
    # LINE 群組按鈕紀錄的群組 ID 與 userId 同群組設定只給 notifications.manage（2026-11-17）。
    show_line_ids = has_capability(current_user, "notifications.manage")
    rows = await audit_service.list_recent(
        db,
        campus_key,
        limit=limit,
        before=(_as_utc(before), before_id) if before is not None and before_id is not None else None,
        exclude_login=exclude_login,
        since=local_day_bounds_utc(created_from)[0] if created_from else None,
        until=local_day_bounds_utc(created_to)[1] if created_to else None,
        actor_filter=actor_filter,
        terms=terms,
        search_ip=has_capability(current_user, "audit.read_all"),
        hide_actions=_hidden_audit_actions(current_user),
        hide_line_ids=not show_line_ids,
    )
    show_ip = has_capability(current_user, "audit.read_all")
    return [
        AuditLogEntryOut(
            id=row.entry.id,
            actor_user_id=row.entry.actor_user_id,
            actor_email=row.actor_email,
            actor_display_name=row.actor_display_name,
            action=row.entry.action,
            target_type=row.entry.target_type,
            target_id=row.entry.target_id,
            target_label=row.target_label,
            target_exists=row.target_exists,
            campus_key=row.entry.campus_key,
            metadata=audit_service.visible_metadata(
                row.entry.action, row.entry.metadata_json, show_line_ids=show_line_ids
            ),
            created_at=row.entry.created_at,
            ip_address=row.entry.ip_address if show_ip else None,
            user_agent=row.entry.user_agent,
        )
        for row in rows
    ]


class RetentionDaysOut(BaseModel):
    # 已取消、未到場：結案後幾天匿名化。
    cancelled_days: int
    # 已完成參觀：結案後幾天匿名化。
    completed_days: int
    # 送出超過幾天仍未結案就列入提醒（不會被清理）。
    open_overdue_days: int
    # 招生訪視：最後更新後幾天匿名化；None＝不自動清理（預設，天數待業主裁定）。
    # 舊的清理紀錄沒有這個鍵，讀出來也是 None。
    admissions_days: int | None = None


class RetentionCountsOut(BaseModel):
    # 各狀態到期、會被（或已被）匿名化的件數。
    cancelled: int = 0
    no_show: int = 0
    completed: int = 0
    # 招生訪視；沒設定天數時不清，為 0。
    admissions: int = 0


class RetentionReportOut(BaseModel):
    days: RetentionDaysOut
    counts: RetentionCountsOut
    total: int
    # 超過 open_overdue_days 但還沒結案、不會被清的件數。
    open_overdue_count: int
    dry_run: bool
    # 有留紀錄（真的執行）時是那一筆 retention_runs 的 id。
    run_id: uuid.UUID | None = None


class RetentionPolicyOut(RetentionDaysOut):
    auto_run_enabled: bool
    version: int
    updated_at: datetime | None
    updated_by_email: str | None
    updated_by_display_name: str | None = None
    last_scheduled_on: date | None
    # 部署設定 WEBSITE_RETENTION_ALLOW_REAL_RUN；關閉時自動與手動都只能試算。
    real_run_allowed: bool
    # 依目前天數、現在執行會處理幾筆（試算，不留紀錄）。
    preview: RetentionReportOut


class RetentionPolicyUpdate(BaseModel):
    expected_version: int = Field(ge=1)
    cancelled_days: int = Field(ge=RETENTION_MIN_DAYS, le=RETENTION_MAX_DAYS)
    completed_days: int = Field(ge=RETENTION_MIN_DAYS, le=RETENTION_MAX_DAYS)
    open_overdue_days: int = Field(ge=RETENTION_MIN_DAYS, le=RETENTION_MAX_DAYS)
    auto_run_enabled: bool
    # 只有請求帶了這個鍵才寫入（model_fields_set）：後台保存政策頁加上這個欄位
    # 之前（B6），現行畫面存檔不會把它清成 NULL。送 null＝不自動清理。
    admissions_days: int | None = Field(default=None, ge=RETENTION_MIN_DAYS, le=RETENTION_MAX_DAYS)


class RetentionRunOut(BaseModel):
    id: uuid.UUID
    created_at: datetime
    # manual＝總管理者在後台按下執行、scheduled＝定期工作。
    trigger: str
    actor_email: str | None
    actor_display_name: str | None = None
    days: RetentionDaysOut
    counts: RetentionCountsOut
    total: int
    open_overdue_count: int


def _report_out(report: retention_service.RetentionReport) -> RetentionReportOut:
    return RetentionReportOut(
        days=RetentionDaysOut(**report.days),
        counts=RetentionCountsOut(**report.counts),
        total=report.total,
        open_overdue_count=report.open_overdue_count,
        dry_run=report.dry_run,
        run_id=report.run_id,
    )


async def _policy_out(db: AsyncSession, request: Request, policy: RetentionPolicy) -> RetentionPolicyOut:
    days = retention_service.policy_days(policy)
    editor = await db.get(User, policy.updated_by) if policy.updated_by else None
    return RetentionPolicyOut(
        **days,
        auto_run_enabled=policy.auto_run_enabled,
        version=policy.version,
        updated_at=policy.updated_at,
        updated_by_email=editor.email if editor else None,
        updated_by_display_name=editor.display_name if editor else None,
        last_scheduled_on=policy.last_scheduled_on,
        real_run_allowed=request.app.state.settings.retention_allow_real_run,
        preview=_report_out(await retention_service.preview(db, days)),
    )


@router.get("/admin/site-policies/retention", response_model=RetentionPolicyOut)
async def get_retention_policy(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> RetentionPolicyOut:
    """個資保存政策（規格 L282）：已取消／未到場、已完成的保留天數，未結案
    提醒天數，是否每天自動清理，以及依目前天數試算會處理幾筆。"""
    require_scope(current_user, "retention.manage")
    policy = await retention_service.get_policy(db)
    out = await _policy_out(db, request, policy)
    await db.commit()
    return out


@router.put("/admin/site-policies/retention", response_model=RetentionPolicyOut)
async def update_retention_policy(
    payload: RetentionPolicyUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> RetentionPolicyOut:
    require_scope(current_user, "retention.manage")
    policy = await retention_service.get_policy(db, for_update=True)
    if policy.version != payload.expected_version:
        current = policy.version
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "RETENTION_POLICY_VERSION_CONFLICT",
                "message": "保存政策剛被其他人修改，請重新載入後再編輯",
                "current_version": current,
            },
        )
    before = {**retention_service.policy_days(policy), "auto_run_enabled": policy.auto_run_enabled}
    policy.cancelled_days = payload.cancelled_days
    policy.completed_days = payload.completed_days
    policy.open_overdue_days = payload.open_overdue_days
    policy.auto_run_enabled = payload.auto_run_enabled
    if "admissions_days" in payload.model_fields_set:
        policy.admissions_days = payload.admissions_days
    after = {**retention_service.policy_days(policy), "auto_run_enabled": policy.auto_run_enabled}
    if after != before:
        policy.version += 1
        policy.updated_at = datetime.now(timezone.utc)
        policy.updated_by = current_user.id
        await audit_service.log_action(
            db,
            actor_user_id=current_user.id,
            action="retention_policy.update",
            target_type="retention_policy",
            target_id="1",
            metadata={"before": before, "after": after},
        )
    await db.flush()
    out = await _policy_out(db, request, policy)
    await db.commit()
    return out


@router.post("/admin/retention/dry-run", response_model=RetentionReportOut)
async def retention_dry_run(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> RetentionReportOut:
    """依保存政策的天數試算，不改資料、不留紀錄。"""
    require_scope(current_user, "retention.manage")
    policy = await retention_service.get_policy(db)
    report = await retention_service.preview(db, retention_service.policy_days(policy))
    await db.commit()
    return _report_out(report)


class RetentionRunRequest(BaseModel):
    # 使用者確認清理時看到的政策版本。沒帶（更新前的後台）照舊依當下政策執行。
    expected_version: int | None = Field(default=None, ge=1)


@router.post("/admin/retention/run", response_model=RetentionReportOut)
async def retention_run(
    request: Request,
    payload: RetentionRunRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> RetentionReportOut:
    """依保存政策的天數立即匿名化，並留一筆清理紀錄。預設環境不允許真的
    清理（WEBSITE_RETENTION_ALLOW_REAL_RUN 需明確設為 true），避免意外把
    個資清掉。

    帶 expected_version 時和鎖住的政策比對，不一致回 409、不清任何資料：確認框寫的筆數是依當時
    天數試算的，確認框開著時別人把天數改短，執行範圍會比確認的大，而匿名化無法復原（2026-10-20 稽核）。"""
    require_scope(current_user, "retention.manage")
    # 鎖政策列：兩個人同時按執行（或剛好碰上定期工作）時排隊，不會重複處理。
    policy = await retention_service.get_policy(db, for_update=True)
    if payload is not None and payload.expected_version is not None and policy.version != payload.expected_version:
        current = policy.version
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "RETENTION_POLICY_VERSION_CONFLICT",
                "message": "保存政策剛被其他人修改，請重新試算後再執行清理",
                "current_version": current,
            },
        )
    days = retention_service.policy_days(policy)

    settings = request.app.state.settings
    if not settings.retention_allow_real_run:
        preview = await retention_service.preview(db, days)
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "RETENTION_REAL_RUN_DISABLED",
                "message": "部署設定沒有開放真正清理（WEBSITE_RETENTION_ALLOW_REAL_RUN），目前只能試算",
                "dry_run_preview": _report_out(preview).model_dump(mode="json"),
            },
        )

    report = await retention_service.run_sweep(
        db,
        days,
        trigger=RetentionRunTrigger.MANUAL,
        actor_user_id=current_user.id,
    )
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="retention.run",
        target_type="visit_requests",
        target_id="bulk",
        metadata=retention_service.audit_metadata(report, RetentionRunTrigger.MANUAL),
    )
    await db.commit()
    return _report_out(report)


@router.get("/admin/retention-runs", response_model=list[RetentionRunOut])
async def list_retention_runs(
    limit: int = Query(50, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> list[RetentionRunOut]:
    """真正執行過的清理紀錄（手動與定期工作；試算不留紀錄），最新的在前。"""
    require_scope(current_user, "retention.manage")
    runs = await retention_service.list_runs(db, limit=limit)
    actor_ids = {run.actor_user_id for run in runs if run.actor_user_id}
    actors: dict = {}
    if actor_ids:
        result = await db.execute(select(User.id, User.email, User.display_name).where(User.id.in_(actor_ids)))
        actors = {user_id: (email, display_name) for user_id, email, display_name in result.all()}
    return [
        RetentionRunOut(
            id=run.id,
            created_at=run.created_at,
            trigger=run.trigger,
            actor_email=actors.get(run.actor_user_id, (None, None))[0],
            actor_display_name=actors.get(run.actor_user_id, (None, None))[1],
            days=RetentionDaysOut(**run.policy),
            counts=RetentionCountsOut(**run.counts),
            total=run.total,
            open_overdue_count=run.open_overdue_count,
        )
        for run in runs
    ]


@router.get("/admin/system-status", response_model=system_status.SystemStatusOut)
async def get_system_status(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> system_status.SystemStatusOut:
    """總管理者的系統狀態（2026-10-15 規格）：設定有沒有設、背景工作、公開資料、寄送與發布失敗。唯讀。"""
    require_scope(current_user, "system.status")
    return await system_status.build_status(
        db, request.app.state, request.app.state.settings, now_utc(),
        line_transport=getattr(request.app.state, "line_transport", None),
    )


@router.post("/admin/system-status/test-email", response_model=system_status.SystemEmailTestOut)
async def send_system_test_email(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> system_status.SystemEmailTestOut:
    """寄一封測試信到自己帳號的 Email（規格 §3.4）：不走 outbox，結果當場回傳；不回原始錯誤訊息。"""
    require_scope(current_user, "system.status")
    settings = request.app.state.settings
    try:
        adapter = system_status.mail_adapter(settings)
    except EmailNotConfigured as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "EMAIL_NOT_CONFIGURED", "message": "尚未設定寄信，無法寄出測試信"},
        ) from exc
    try:
        await ratelimit.limiter(request).check(system_status.TEST_EMAIL_LIMIT, str(current_user.id))
    except ratelimit.RateLimiterUnavailable as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"code": "TEST_EMAIL_BUSY", "message": "系統忙碌，請稍候再試"},
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc
    except ratelimit.RateLimited as exc:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"code": "TEST_EMAIL_RATE_LIMITED", "message": "測試信寄太多次了，請 10 分鐘後再試"},
            headers={"Retry-After": str(exc.retry_after_seconds)},
        ) from exc
    # 寄信最久等 20 秒，不能讓 SMTP 佔著資料庫連線：先結束登入驗證時開的交易。rollback 會讓 ORM 物件過期，
    # 所以要用的值先取出來。
    user_id, to = current_user.id, current_user.email
    subject, body = system_status.build_test_email(settings, now_utc())
    await db.rollback()
    error: Exception | None = None
    try:
        await asyncio.wait_for(
            asyncio.to_thread(adapter.send, to=to, subject=subject, body=body),
            timeout=system_status.TEST_EMAIL_TIMEOUT_SECONDS,
        )
    except Exception as exc:  # noqa: BLE001 —— 任何寄送失敗都如實回報
        error = exc
    # 信已經寄出（或確定失敗）：操作紀錄寫不進去只記 log，不改變回應內容。
    try:
        await audit_service.log_action(
            db,
            actor_user_id=user_id,
            action="system.test_email",
            target_type="user",
            target_id=str(user_id),
            metadata={
                "result": "sent" if error is None else "failed",
                **({"error_code": type(error).__name__} if error is not None else {}),
            },
        )
        await db.commit()
    except Exception:  # noqa: BLE001
        logger.exception("系統狀態：測試信的操作紀錄寫入失敗")
        await db.rollback()
    if error is not None:
        return system_status.SystemEmailTestOut(ok=False, error=system_status.classify_email_error(error))
    return system_status.SystemEmailTestOut(ok=True)

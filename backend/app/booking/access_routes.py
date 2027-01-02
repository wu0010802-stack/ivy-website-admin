from __future__ import annotations

import logging
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Cookie, Depends, Header, HTTPException, Query, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.deps import get_current_user, get_db_session
from app.auth.models import User
from app.auth.permissions import require_scope
from app.booking import access_service, history, remember, remembered_stats, slot_service, workflow_service
from app.booking.history import PARENT, Actor
from app.booking.models import BookingConfig, BookingMode, VisitRequest, VisitRequestStatus
from app.booking.outbox import PARENT_VISIT_BOOKED, PARENT_VISIT_CHANGED, enqueue_parent_email
from app.notifications import line_parent
from app.booking.parent_policy import change_deadline_hours, day_closed, parent_change_open
from app.booking.schemas import (
    ParentAccessLinkCreatedOut,
    ParentDetailsUpdate,
    ParentRescheduleRequest,
    ParentVisitRequestOut,
    RememberedVisitOut,
    ResendConfirmationOut,
)
from app.campuses.models import Campus
from app.common.timezones import slot_start_utc
from app.common import ratelimit
from app.content import service as content_service
from app.operations import audit_service

logger = logging.getLogger("app.booking")

router = APIRouter(prefix="/api/website/v1", tags=["parent-access"])

PARENT_SESSION_COOKIE = "ivy_parent_session"
PARENT_REQUEST_LIMIT = ratelimit.Limit("parent_request", window_seconds=60, max_per_window=30)
# 每案每日上限：每次改期、改資料都會寄信給家長並通知園方，持有連結的人不能無限重送。
# 只有成功（commit 後）才記一次，失敗的嘗試不吃額度。
PARENT_RESCHEDULE_PER_CASE = ratelimit.Limit(
    "parent_reschedule_case", window_seconds=86400, max_per_window=access_service.PARENT_RESCHEDULES_PER_DAY
)
PARENT_EDIT_PER_CASE = ratelimit.Limit(
    "parent_edit_case", window_seconds=86400, max_per_window=access_service.PARENT_EDITS_PER_DAY
)


async def require_parent_request(request: Request, parent_header: str | None = Header(default=None, alias="X-Ivy-Parent")) -> None:
    # 非 simple request header：跨來源網頁無法以表單偽造，也不能在沒有
    # CORS 授權下通過 preflight。此 API 不開放跨來源 CORS。
    # 家長頁在官網主機上：後台搬到獨立子網域後 Origin 是 WEBSITE_PUBLIC_ORIGIN（2026-11-12）。
    origin_ok = request.app.state.settings.parent_origin_allowed(request.headers.get("origin") or None)
    if parent_header != "1" or request.headers.get("sec-fetch-site") == "cross-site" or not origin_ok:
        raise HTTPException(status_code=403, detail={"code": "PARENT_REQUEST_FORBIDDEN", "message": "請從官網管理頁操作"})
    try:
        await ratelimit.limiter(request).check(PARENT_REQUEST_LIMIT, ratelimit.client_key(request))
    except ratelimit.RateLimited as exc:
        raise HTTPException(status_code=429, detail={"code": "RATE_LIMITED", "message": "操作太頻繁，請稍後再試"}, headers={"Retry-After": str(exc.retry_after_seconds)}) from exc


async def require_change_window(
    db: AsyncSession, visit_request: VisitRequest, *, locked: bool = False, session_token: str | None = None
) -> None:
    """期限依該校設定（規格 L238），與家長頁顯示的截止時間同一個算法。

    locked=True（2026-10-13 審查）：先鎖住案件列、在鎖內重讀場次，再依鎖內的場次判斷。園方可能剛把
    預約改到期限之內；請求最初讀到的場次是鎖外載入的，只靠它檢查的話，卡在鎖上的請求等園方 commit
    之後仍會照舊取消、改資料或再改期。期限已過就先 rollback 放掉鎖再回 409。
    session_token：鎖內也重驗這個家長 session（園方在空檔換發連結、更正 Email 或撤銷存取後，
    已通過初驗的舊請求不能再落地），失效就 rollback 並回 401。
    限流器用自己的連線池，不能握著案件列鎖等它，所以有每案次數限制的路由先看次數，再做鎖內檢查。"""
    if locked:
        await workflow_service.lock_status(db, visit_request)
        if session_token is not None and not await access_service.parent_session_active(
            db, session_token, visit_request.id
        ):
            await db.rollback()
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="連結已過期，請重新取得")
        await db.refresh(visit_request, attribute_names=["slot"])
    hours = await change_deadline_hours(db, visit_request.campus_key)
    # 停課日不受期限限制（2026-10-14 規格 §3.4），同家長頁顯示的 day_closed。
    if not parent_change_open(visit_request, hours, day_closed=await day_closed(db, visit_request)):
        if locked:
            await db.rollback()
        raise HTTPException(status_code=409, detail={"code": "CHANGE_DEADLINE_PASSED", "message": "已超過線上異動時間，請直接聯絡園所"})


async def require_case_quota(request: Request, limit: ratelimit.Limit, visit_request_id: uuid.UUID) -> None:
    """寫入前檢查這一案今天的次數（只看不記）。在案件上鎖之前呼叫：限流器用自己的
    連線池，不能握著案件列鎖等它。"""
    if await ratelimit.limiter(request).is_limited(limit, str(visit_request_id)):
        # is_limited 不回剩餘秒數，Retry-After 給整個窗口（保守上限），與公開送單的手機上限相同。
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"code": "RATE_LIMITED", "message": "這筆預約今天已經修改很多次了，請明天再試，或直接聯絡園所"},
            headers={"Retry-After": str(limit.window_seconds)},
        )


async def count_case_change(request: Request, limit: ratelimit.Limit, visit_request_id: uuid.UUID) -> None:
    """操作成功並 commit 之後才記一次。"""
    try:
        await ratelimit.limiter(request).record(limit, str(visit_request_id))
    except SQLAlchemyError:
        # 已經改好了：記不到次數不該讓家長看到失敗、再送一次。
        logger.warning("家長異動的每案次數寫入失敗：bucket=%s", limit.bucket, exc_info=True)


def parent_email_enabled(request: Request) -> bool:
    """與公開預約設定的 parent_email_enabled 同一個判斷：沒設定寄信（SMTP 或 Resend）就不會真的寄給家長。"""
    return request.app.state.settings.real_email_enabled


class TokenExchangeRequest(BaseModel):
    token: str


class ParentCancelRequest(BaseModel):
    # 家長頁畫面上的案件；對不上目前 session 的案件就拒絕（_require_same_visit_request）。
    visit_request_id: uuid.UUID


async def _require_parent_session(
    db: AsyncSession,
    session_token: str | None,
) -> VisitRequest:
    if session_token is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未登入")
    visit_request = await access_service.get_visit_request_for_session(db, session_token)
    if visit_request is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="連結已過期，請重新取得")
    return visit_request


def _require_same_visit_request(visit_request: VisitRequest, expected_id: uuid.UUID | None) -> None:
    """同一個瀏覽器的分頁共用一個 session cookie：另一個分頁開了別筆預約的連結後，
    這個分頁畫面上還是舊的那筆，按取消或改期卻會照 cookie 改到另一筆（2026-09-30
    E2E）。帶了畫面上的案件 id 就比對，對不上就拒絕，兩筆都不動。

    沒帶（None）在這裡照舊放行，給 LINE 通知等唯讀或可重來的端點用；取消預約一定要帶，
    由 parent_cancel 自己擋（2026-11-18 QA）。"""
    if expected_id is not None and visit_request.id != expected_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PARENT_SESSION_CHANGED", "message": "這個瀏覽器已改為管理另一筆預約，請重新開啟這筆預約的管理連結"},
        )


def _already_booked(message: str) -> HTTPException:
    """同一支手機同一場次只能有一筆有效預約（2026-12-24 起家長改期、改電話也擋，代碼同官網送單）。"""
    return _conflict("ALREADY_BOOKED", message)


def _campus_phone(profile: dict) -> str | None:
    return str(profile.get("phone") or "").strip() or None


async def _parent_output(db: AsyncSession, visit_request: VisitRequest) -> ParentVisitRequestOut:
    campus = await db.get(Campus, visit_request.campus_key)
    config = await db.get(BookingConfig, visit_request.campus_key)
    profile = await content_service.published_payload(db, "campus_profile", visit_request.campus_key) or {}
    output = ParentVisitRequestOut.from_visit_request(
        visit_request,
        deadline_hours=await change_deadline_hours(db, visit_request.campus_key),
        campus_name=str(profile.get("name") or "").strip() or (campus.name if campus is not None else ""),
        campus_active=campus is None or campus.active,
        campus_phone=_campus_phone(profile),
        slots_open=config is not None and config.mode == BookingMode.SLOTS,
        day_closed=await day_closed(db, visit_request),
    )
    # 家長改資料用自己的版本（不是園方下次聯絡的 version）。
    output.version = await workflow_service.details_version(db, visit_request.id)
    return output


@router.post("/public/visit-manage/exchange", response_model=ParentVisitRequestOut, dependencies=[Depends(require_parent_request)])
async def exchange_parent_token(
    payload: TokenExchangeRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db_session),
) -> ParentVisitRequestOut:
    response.headers["Cache-Control"] = "private, no-store"
    try:
        raw_session_token, visit_request = await access_service.exchange_token(db, payload.token)
    except access_service.TokenInvalid as exc:
        await db.rollback()
        # 開啟另一條失效連結時，也清除這個瀏覽器上一筆案件的 cookie，
        # 避免重新整理後意外顯示上一筆預約。
        _clear_parent_session(response, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "TOKEN_INVALID", "message": "連結已失效或過期"},
            headers={"Set-Cookie": response.headers["set-cookie"]},
        ) from exc
    await db.commit()
    _set_parent_session(response, request, raw_session_token)
    return await _parent_output(db, visit_request)


def _set_parent_session(response: Response, request: Request, raw_session_token: str) -> None:
    response.set_cookie(
        key=PARENT_SESSION_COOKIE,
        value=raw_session_token,
        httponly=True,
        secure=request.app.state.settings.environment == "production",
        samesite="lax",
        max_age=int(access_service.SESSION_TTL.total_seconds()),
        path="/",
    )


def _clear_parent_session(response: Response, request: Request) -> None:
    response.delete_cookie(
        PARENT_SESSION_COOKIE, path="/", httponly=True,
        secure=request.app.state.settings.environment == "production", samesite="lax",
    )


# 這台裝置記住預約（2026-11-16，docs/specs/2026-11-16-cookie-features-design.md §3、booking/remember.py）。
# 三個端點都要 X-Ivy-Parent（和其他家長端點同一道跨站防線與限流）。


def _forget(request: Request, *, status_code: int = status.HTTP_204_NO_CONTENT) -> Response:
    out = Response(status_code=status_code, headers={"Cache-Control": "private, no-store"})
    remember.clear_cookie(out, request.app.state.settings)
    return out


async def _remembers(db: AsyncSession, remembered: str | None, visit_request_id: uuid.UUID) -> bool:
    """這台裝置記住的是不是這一筆：從信裡開連結的共用電腦、記著另一筆預約的裝置都不算。"""
    found = await access_service.visit_request_for_token(db, remembered) if remembered else None
    return found is not None and found.id == visit_request_id


@router.get(
    "/public/visit-remembered",
    response_model=RememberedVisitOut,
    responses={204: {"description": "這台裝置沒有記住預約，或記住的那筆已失效（同時清掉 cookie）"}},
    dependencies=[Depends(require_parent_request)],
)
async def get_remembered_visit(
    request: Request,
    response: Response,
    remembered: str | None = Cookie(default=None, alias=remember.REMEMBER_COOKIE),
    check: bool = Query(default=False, description="只是送單前後核對，畫面沒有顯示那一列：不計入顯示次數"),
    db: AsyncSession = Depends(get_db_session),
):
    """只回日期、場次與校區。案件已不是「已確認」（取消、完成、未到場時連結也已撤銷）、場次已結束、
    連結被園方重新產生或過期，都當作沒有，並清掉 cookie。"""
    if not remembered:
        return Response(status_code=status.HTTP_204_NO_CONTENT, headers={"Cache-Control": "private, no-store"})
    visit_request = await access_service.visit_request_for_token(db, remembered)
    slot = visit_request.slot if visit_request is not None else None
    if (
        visit_request is None
        or slot is None
        or visit_request.status != VisitRequestStatus.CONFIRMED.value
        or slot_start_utc(slot.slot_date, slot.end_time) <= datetime.now(timezone.utc)
    ):
        return _forget(request)
    campus = await db.get(Campus, visit_request.campus_key)
    profile = await content_service.published_payload(db, "campus_profile", visit_request.campus_key) or {}
    closed = await day_closed(db, visit_request)
    hours = await change_deadline_hours(db, visit_request.campus_key)
    token = await access_service.active_access_token(db, visit_request.id)
    # 使用次數（2026-11-19 §7）：預約頁或管理頁顯示了「您已預約…」那一列。
    if not check:
        await remembered_stats.record_safely(db, visit_request, "shown")
        await db.commit()
    response.headers["Cache-Control"] = "private, no-store"
    # 改期（包含園方代改）會延長連結：cookie 跟著校正，才不會比連結早消失。
    if token is not None:
        remember.set_cookie(response, request.app.state.settings, remembered, token.expires_at)
    return RememberedVisitOut(
        campus_key=visit_request.campus_key,
        campus_name=campus.name if campus is not None else visit_request.campus_key,
        slot_date=slot.slot_date,
        start_time=slot.start_time,
        end_time=slot.end_time,
        day_closed=closed,
        can_modify=parent_change_open(visit_request, hours, day_closed=closed),
        campus_phone=_campus_phone(profile),
    )


@router.post(
    "/public/visit-remembered/open",
    response_model=ParentVisitRequestOut,
    dependencies=[Depends(require_parent_request)],
)
async def open_remembered_visit(
    request: Request,
    response: Response,
    remembered: str | None = Cookie(default=None, alias=remember.REMEMBER_COOKIE),
    db: AsyncSession = Depends(get_db_session),
) -> ParentVisitRequestOut:
    """用記住的那條修改連結換 2 小時的家長 session（和點信裡的連結同一個流程），前端接著整頁開 /visit/manage。"""
    response.headers["Cache-Control"] = "private, no-store"
    if not remembered:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail={"code": "TOKEN_INVALID", "message": "連結已失效或過期"})
    try:
        raw_session_token, visit_request = await access_service.exchange_token(db, remembered)
    except access_service.TokenInvalid as exc:
        await db.rollback()
        cleared = _forget(request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "TOKEN_INVALID", "message": "連結已失效或過期"},
            headers={"Set-Cookie": cleared.headers["set-cookie"], "Cache-Control": "private, no-store"},
        ) from exc
    await remembered_stats.record_safely(db, visit_request, "opened")
    await db.commit()
    _set_parent_session(response, request, raw_session_token)
    return await _parent_output(db, visit_request)


@router.delete(
    "/public/visit-remembered",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_parent_request)],
)
async def forget_remembered_visit(
    request: Request,
    remembered: str | None = Cookie(default=None, alias=remember.REMEMBER_COOKIE),
    session_token: str | None = Cookie(default=None, alias=PARENT_SESSION_COOKIE),
    db: AsyncSession = Depends(get_db_session),
) -> Response:
    """「不是我」：這台裝置不再記住預約。這台裝置登入的是同一筆時一起登出；不動預約本身與修改連結。"""
    out = _forget(request)
    if remembered:
        # 使用次數（2026-11-19 §7）：只在 cookie 還對得到案件時記，查不到就只清 cookie。
        visit_request = await access_service.visit_request_for_token(db, remembered)
        if visit_request is not None:
            # 先撤銷再記次數：和 open 取鎖的順序相同，兩邊同時按才不會互等。
            if session_token and await access_service.revoke_session(db, session_token, visit_request.id):
                _clear_parent_session(out, request)
            await remembered_stats.record_safely(db, visit_request, "dismissed")
            await db.commit()
    return out


@router.delete(
    "/public/visit-manage/session",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_parent_request)],
)
async def end_parent_session(
    request: Request,
    session_token: str | None = Cookie(default=None, alias=PARENT_SESSION_COOKIE),
    db: AsyncSession = Depends(get_db_session),
) -> Response:
    """管理頁「結束並清除這台裝置的登入」：登出並忘記這台裝置記住的預約（只登出的話，從預約頁的提示列
    又能直接打開）。不動預約本身與修改連結。"""
    if session_token:
        await access_service.revoke_session(db, session_token)
        await db.commit()
    out = _forget(request)
    _clear_parent_session(out, request)
    return out


@router.get("/public/visit-manage/me", response_model=ParentVisitRequestOut)
async def get_own_visit_request(
    response: Response,
    session_token: str | None = Cookie(default=None, alias=PARENT_SESSION_COOKIE),
    db: AsyncSession = Depends(get_db_session),
) -> ParentVisitRequestOut:
    response.headers["Cache-Control"] = "private, no-store"
    visit_request = await _require_parent_session(db, session_token)
    return await _parent_output(db, visit_request)


@router.post("/public/visit-manage/cancel", response_model=ParentVisitRequestOut, dependencies=[Depends(require_parent_request)])
async def parent_cancel(
    response: Response,
    payload: ParentCancelRequest | None = Body(default=None),
    session_token: str | None = Cookie(default=None, alias=PARENT_SESSION_COOKIE),
    db: AsyncSession = Depends(get_db_session),
) -> ParentVisitRequestOut:
    response.headers["Cache-Control"] = "private, no-store"
    visit_request = await _require_parent_session(db, session_token)
    # 取消不可逆：沒帶畫面上的案件 id（部署前就開著的舊頁面）就不照 cookie 猜，
    # 免得 A 分頁取消到 B 分頁換成的那筆（2026-11-18 QA）。
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PARENT_SESSION_CHANGED", "message": "請重新開啟預約管理連結後再操作"},
        )
    _require_same_visit_request(visit_request, payload.visit_request_id)
    await require_change_window(db, visit_request, locked=True, session_token=session_token)
    try:
        await workflow_service.cancel(db, visit_request, actor=PARENT)
    except workflow_service.InvalidTransition as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "INVALID_TRANSITION", "message": exc.message},
        ) from exc
    await db.commit()
    return await _parent_output(db, visit_request)


@router.post("/public/visit-manage/reschedule-request", include_in_schema=False)
async def parent_request_reschedule_retired() -> None:
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail={"code": "ENDPOINT_RETIRED", "message": "改期已改成直接選新場次，請重新整理頁面"},
    )


def _conflict(code: str, message: str, **extra) -> HTTPException:
    return HTTPException(status_code=status.HTTP_409_CONFLICT, detail={"code": code, "message": message, **extra})


@router.post(
    "/public/visit-manage/reschedule",
    response_model=ParentVisitRequestOut,
    dependencies=[Depends(require_parent_request)],
)
async def parent_reschedule(
    payload: ParentRescheduleRequest,
    response: Response,
    request: Request,
    session_token: str | None = Cookie(default=None, alias=PARENT_SESSION_COOKIE),
    remembered: str | None = Cookie(default=None, alias=remember.REMEMBER_COOKIE),
    db: AsyncSession = Depends(get_db_session),
) -> ParentVisitRequestOut:
    response.headers["Cache-Control"] = "private, no-store"
    visit_request = await _require_parent_session(db, session_token)
    _require_same_visit_request(visit_request, payload.visit_request_id)
    await require_change_window(db, visit_request)
    visit_request_id = visit_request.id
    await require_case_quota(request, PARENT_RESCHEDULE_PER_CASE, visit_request_id)
    # 上面那次是鎖外的快速檢查；鎖內再看一次，才擋得住「剛被園方改到期限之內」的預約，
    # 也才看得到剛被撤銷的 session。
    await require_change_window(db, visit_request, locked=True, session_token=session_token)
    try:
        await access_service.validate_parent_reschedule(db, visit_request, payload.slot_id)
        await workflow_service.reschedule(db, visit_request, payload.slot_id, actor=PARENT)
    except access_service.RescheduleNotAllowed as exc:
        await db.rollback()
        if exc.code == "SLOT_NOT_FOUND":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail={"code": exc.code, "message": exc.message}
            ) from exc
        if exc.code == "RATE_LIMITED":
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={"code": exc.code, "message": exc.message},
                headers={"Retry-After": str(PARENT_RESCHEDULE_PER_CASE.window_seconds)},
            ) from exc
        raise _conflict(exc.code, exc.message) from exc
    except workflow_service.SlotNotFound as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail={"code": "SLOT_NOT_FOUND", "message": "找不到這個時段"}
        ) from exc
    except workflow_service.SlotClosed as exc:
        await db.rollback()
        raise _conflict("SLOT_CLOSED", "這個場次已停止申請") from exc
    except workflow_service.SlotFull as exc:
        await db.rollback()
        raise _conflict("SLOT_FULL", "這個場次剛好額滿了，請選擇其他場次") from exc
    except workflow_service.DuplicateBooking as exc:
        await db.rollback()
        raise _already_booked("這支手機在這個場次已經有另一筆預約，請選擇其他場次，或直接聯絡園所") from exc
    except slot_service.SlotNotBookable as exc:
        await db.rollback()
        raise _conflict("SLOT_NOT_BOOKABLE", "這個場次目前無法預約") from exc
    except workflow_service.InvalidTransition as exc:
        await db.rollback()
        raise _conflict("INVALID_TRANSITION", exc.message) from exc
    # 改到較晚的場次會延長連結：這台裝置記住的是這一筆時，cookie 的期限跟著延。
    token = await access_service.active_access_token(db, visit_request_id)
    renewed_until = token.expires_at if token is not None and await _remembers(db, remembered, visit_request_id) else None
    await db.commit()
    if renewed_until is not None:
        remember.set_cookie(response, request.app.state.settings, remembered, renewed_until)
    await count_case_change(request, PARENT_RESCHEDULE_PER_CASE, visit_request_id)
    await db.refresh(visit_request, attribute_names=["slot"])
    return await _parent_output(db, visit_request)


@router.patch(
    "/public/visit-manage/me",
    response_model=ParentVisitRequestOut,
    dependencies=[Depends(require_parent_request)],
)
async def parent_update_details(
    payload: ParentDetailsUpdate,
    response: Response,
    request: Request,
    session_token: str | None = Cookie(default=None, alias=PARENT_SESSION_COOKIE),
    remembered: str | None = Cookie(default=None, alias=remember.REMEMBER_COOKIE),
    db: AsyncSession = Depends(get_db_session),
) -> ParentVisitRequestOut:
    """改掉收過修改連結的 Email（或電話）會作廢舊連結、換發新的（workflow_service）。回應的 link_reissued 讓家長頁
    講清楚；這台裝置原本就記著這一筆的話，記住的連結也換成新的（2026-12-24），「您已預約…」才不會消失。"""
    response.headers["Cache-Control"] = "private, no-store"
    visit_request = await _require_parent_session(db, session_token)
    _require_same_visit_request(visit_request, payload.visit_request_id)
    await require_change_window(db, visit_request)
    # 與 can_edit 同一個條件：停用的分校不接受線上異動（取消照常）。
    campus = await db.get(Campus, visit_request.campus_key)
    if campus is not None and not campus.active:
        raise _conflict("BOOKING_UNAVAILABLE", "本校目前暫停受理線上參觀預約，要修改資料請來電洽詢")
    visit_request_id = visit_request.id
    await require_case_quota(request, PARENT_EDIT_PER_CASE, visit_request_id)
    await require_change_window(db, visit_request, locked=True, session_token=session_token)
    settings = request.app.state.settings
    link_before = await access_service.active_access_token(db, visit_request_id)
    # 只換「本來就記著這一筆」的裝置。
    remembers_this = await _remembers(db, remembered, visit_request_id)
    try:
        changed = await workflow_service.update_details_by_parent(
            db,
            visit_request,
            payload.changes(),
            expected_version=payload.expected_version,
            access_secret=settings.session_secret,
            keep_session_id=access_service.session_id_of(session_token),
        )
    except workflow_service.InvalidTransition as exc:
        await db.rollback()
        raise _conflict("INVALID_TRANSITION", exc.message) from exc
    except workflow_service.VersionConflict as exc:
        await db.rollback()
        raise _conflict(
            "VISIT_REQUEST_VERSION_CONFLICT",
            "這筆預約剛被修改過，請重新載入後再改",
            current_version=exc.current_version,
        ) from exc
    except workflow_service.DuplicateBooking as exc:
        await db.rollback()
        # 這裡也記一次：否則拿著修改連結的人可以一支一支手機試出誰約了同一場。
        await count_case_change(request, PARENT_EDIT_PER_CASE, visit_request_id)
        raise _already_booked("這支手機在這個場次已經有另一筆預約，不能改成這支；需要協助請直接聯絡園所") from exc
    except workflow_service.ParentEditLimitReached as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={"code": "RATE_LIMITED", "message": "這筆預約今天已經修改很多次了，請明天再試，或直接聯絡園所"},
            headers={"Retry-After": str(PARENT_EDIT_PER_CASE.window_seconds)},
        ) from exc
    link_after = await access_service.active_access_token(db, visit_request_id)
    link_reissued = link_before is not None and link_after is not None and link_after.id != link_before.id
    new_access = (
        await access_service.current_access(db, visit_request_id, secret=settings.session_secret)
        if link_reissued
        else None
    )
    await db.commit()
    if changed:
        # 沒有實際變更時什麼都沒寫、也不寄信，不吃額度。
        await count_case_change(request, PARENT_EDIT_PER_CASE, visit_request_id)
    if new_access is not None and remembers_this:
        remember.set_cookie(response, settings, *new_access)
    output = await _parent_output(db, visit_request)
    output.link_reissued = link_reissued
    output.link_emailed = link_reissued and bool(visit_request.email) and parent_email_enabled(request)
    return output


# ---------------------------------------------------------------------------
# Admin：產生分享連結
# ---------------------------------------------------------------------------


# 已結案的案件不再發連結：終態轉換時已經撤銷，家長也不能再取消或改期。
_CLOSED_STATUSES = {
    VisitRequestStatus.CANCELLED.value,
    VisitRequestStatus.COMPLETED.value,
    VisitRequestStatus.NO_SHOW.value,
}


async def _lock_with_current_slot(db: AsyncSession, visit_request: VisitRequest) -> None:
    """鎖住案件列，並把場次換成鎖內讀到的那一場（2026-10-20 稽核）。lock_status 只重讀 slot_id，
    鎖外預先載入的場次物件不會跟著換：等鎖期間同事剛好改期的話，新連結的效期會照舊場次算、
    在新場次之前就失效。同 routes._lock_for_transition。"""
    await workflow_service.lock_status(db, visit_request)
    loaded_slot_id = visit_request.slot.id if visit_request.slot is not None else None
    if loaded_slot_id != visit_request.slot_id:
        await db.refresh(visit_request, attribute_names=["slot"])


def _visit_started(visit_request: VisitRequest) -> bool:
    return visit_request.slot is not None and slot_service.has_started(visit_request.slot)


@router.post("/admin/visit-requests/{visit_request_id}/access-link", response_model=ParentAccessLinkCreatedOut)
async def create_parent_access_link(
    visit_request_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> ParentAccessLinkCreatedOut:
    """重新產生家長管理連結並寄出（規格 3.6）。同一時間只有一條有效：重新產生會先
    撤銷舊連結與舊連結換到的 session，遺失或外流時直接換一條。

    完整網址用公開官網 origin（WEBSITE_ADMIN_ORIGIN），前端不寫死網域。原始 token
    不存資料庫（只存雜湊），由密鑰與 token 列 id 重算；稽核與歷程都只記產生這件事。

    有 Email 時排一封「預約已變更」給家長（信在寄件當下重算連結）。emailed 只有在
    真的會寄出（另外還要有設定寄信：SMTP 或 Resend）時為 True，否則園方要自行把連結交給家長。"""
    result = await db.execute(
        select(VisitRequest)
        .options(selectinload(VisitRequest.slot))
        .where(VisitRequest.id == visit_request_id)
    )
    visit_request = result.scalar_one_or_none()
    if visit_request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個項目")
    require_scope(current_user, "booking.handle", campus_keys=[visit_request.campus_key])
    # 與取消、結案同一把案件列鎖，鎖住後重讀狀態：同時按兩次「重新產生」時
    # 後到的一方才看得到前一方剛建的連結並撤銷它；取消先提交時，這裡讀到
    # 的是已取消，不會替結案的案件留下一條可兌換的連結。
    await _lock_with_current_slot(db, visit_request)
    if visit_request.status in _CLOSED_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "INVALID_TRANSITION", "message": "案件已結案，不需要家長管理連結"},
        )

    replaced = await access_service.active_access_token(db, visit_request_id) is not None
    raw_token, expires_at = await access_service.issue_access_token(
        db, visit_request_id, secret=request.app.state.settings.session_secret, slot=visit_request.slot
    )
    # 重新產生是為了切斷外流的連結：拿外流連結綁了 LINE 的人也要一起切斷，否則新連結照樣推到他的 LINE
    # （2026-11-16 審查）。家長要用 LINE 收，拿到新連結後再綁一次。
    await line_parent.unlink(db, visit_request_id)
    # 場次已經開始的，寄送端一律略過（notifications/service._dispatch_parent_email）：不排，emailed 回 False，
    # 後台才會請園方直接把連結交給家長（2026-12-24）。
    mail_parent = bool(visit_request.email) and not _visit_started(visit_request)
    if mail_parent:
        # 沒設定寄信也照排，但下一輪背景工作會把這封標成略過（notifications/service._dispatch_parent_email：
        # 沒有寄信管道就回 False），之後才設好寄信也不會補寄；所以 emailed 在沒設定寄信時是 False，
        # 園方要自行把連結交給家長。
        await enqueue_parent_email(db, visit_request, PARENT_VISIT_CHANGED, change={"new_link": True})
    emailed = mail_parent and parent_email_enabled(request)
    fragment = access_service.manage_path(raw_token)
    # 家長點的是官網的改期頁，不是後台（2026-11-12：後台可能在獨立子網域）。
    origin = request.app.state.settings.parent_origin
    history.record_event(
        db,
        visit_request.id,
        "access_link_created",
        actor=Actor.staff(current_user.id),
        after={"expires_at": expires_at.isoformat(), "replaced_previous": replaced},
    )
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="visit_request.create_access_link",
        target_type="visit_request",
        target_id=str(visit_request_id),
        campus_key=visit_request.campus_key,
        metadata={"expires_at": expires_at.isoformat(), "replaced_previous": replaced},
    )
    await db.commit()
    return ParentAccessLinkCreatedOut(
        manage_url=f"{origin.rstrip('/')}{fragment}" if origin else None,
        manage_url_fragment=fragment,
        expires_at=expires_at,
        replaced_previous=replaced,
        emailed=emailed,
    )


@router.post(
    "/admin/visit-requests/{visit_request_id}/resend-confirmation",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=ResendConfirmationOut,
)
async def resend_parent_confirmation(
    visit_request_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> ResendConfirmationOut:
    """重寄預約成功信給家長。連結沿用目前有效的那條（寄件時重算），沒有就補發。
    場次已經開始回 409 RESEND_NOT_AVAILABLE；沒設定寄信（SMTP 或 Resend）時回 409 PARENT_EMAIL_DISABLED：不排信、不記稽核，園方改把連結直接交給家長。"""
    result = await db.execute(
        select(VisitRequest).options(selectinload(VisitRequest.slot)).where(VisitRequest.id == visit_request_id)
    )
    visit_request = result.scalar_one_or_none()
    if visit_request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個項目")
    require_scope(current_user, "booking.handle", campus_keys=[visit_request.campus_key])
    await _lock_with_current_slot(db, visit_request)
    if visit_request.status != VisitRequestStatus.CONFIRMED.value or not visit_request.email:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "RESEND_NOT_AVAILABLE", "message": "只有已排入場次、有 Email 的預約可以重寄確認信"},
        )
    if _visit_started(visit_request):
        # 寄送端會略過，不能回「已排入寄送」（2026-12-24）。
        raise _conflict("RESEND_NOT_AVAILABLE", "參觀時間已過，不會再寄確認信；需要的話請直接把連結交給家長")
    if not parent_email_enabled(request):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "PARENT_EMAIL_DISABLED", "message": "尚未設定寄信，無法寄出確認信；請把修改連結直接交給家長"},
        )
    await access_service.ensure_access_token(
        db,
        visit_request.id,
        secret=request.app.state.settings.session_secret,
        slot=visit_request.slot,
        actor=Actor.staff(current_user.id),
    )
    await enqueue_parent_email(db, visit_request, PARENT_VISIT_BOOKED)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="visit_request.resend_confirmation",
        target_type="visit_request",
        target_id=str(visit_request.id),
        campus_key=visit_request.campus_key,
        metadata={},
    )
    await db.commit()
    return ResendConfirmationOut(queued=True)


@router.post("/admin/visit-requests/{visit_request_id}/revoke-access", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_parent_access_link(
    visit_request_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    """規格 6.4 要求 token「可撤銷」。家長回報連結外流時，園方要有辦法
    讓它立刻失效——在此之前 repo 裡沒有任何撤銷路徑。"""
    result = await db.execute(select(VisitRequest).where(VisitRequest.id == visit_request_id))
    visit_request = result.scalar_one_or_none()
    if visit_request is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個項目")
    require_scope(current_user, "booking.handle", campus_keys=[visit_request.campus_key])

    # 和重新產生、更正 Email、取消同一把案件列鎖：撤銷要和卡在鎖上的家長異動序列化，
    # 鎖後那些請求才看得到自己的 session 已被撤銷（2026-10-13 審查）。
    await workflow_service.lock_status(db, visit_request)
    had_link = await access_service.active_access_token(db, visit_request_id) is not None
    await access_service.revoke_access_for_visit_request(db, visit_request_id)
    # 撤銷＝連結外流：LINE 綁定也一起解除（同重新產生）。
    await line_parent.unlink(db, visit_request_id)
    if had_link:
        history.record_event(db, visit_request.id, "access_link_revoked", actor=Actor.staff(current_user.id))
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="visit_request.revoke_access",
        target_type="visit_request",
        target_id=str(visit_request_id),
        campus_key=visit_request.campus_key,
    )
    await db.commit()

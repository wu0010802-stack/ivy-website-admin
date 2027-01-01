from __future__ import annotations

import asyncio
import logging
import math
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request, status
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from fastapi.utils import is_body_allowed_for_status_code
from sqlalchemy.exc import SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException
from sqlalchemy.ext.asyncio import async_sessionmaker

# 回傳廣告平台的待送表（2026-11-16）只在函式內匯入，這裡先註冊模型（schema 比對、測試清表都靠 Base.metadata）。
from app.ad_conversions import models as _ad_conversion_models  # noqa: F401
from app.insights import models as _insights_models  # noqa: F401
from app.auth.routes import router as auth_router
from app.auth.password_reset_routes import router as password_reset_router
from app.common.body_limit import BodySizeLimitMiddleware
from app.common.client_info import ClientInfoMiddleware
from app.common.host_cookies import HostPrefixCookieMiddleware
from app.common.json_guard import reject_unusable_json
from app.common.request_id import REQUEST_ID_HEADER, RequestIdMiddleware, request_id_of
from app.common.ratelimit import RateLimiter
from app.auth.google import configure_google_oauth, router as google_auth_router
from app.auth.line import configure_line_oauth, router as line_auth_router
from app.auth.passkey import router as passkey_auth_router
from app.booking.access_routes import router as booking_access_router
from app.admissions.geo import boundaries as geo_boundaries
from app.admissions.ad_roi_routes import router as admissions_ad_roi_router
from app.admissions.import_routes import router as admissions_import_router
from app.admissions.roster.routes import router as admissions_roster_router
from app.admissions.routes import router as admissions_router
from app.booking.routes import router as booking_router
from app.booking.schedule_routes import router as booking_schedule_router
from app.campuses.routes import router as campuses_router
from app.contact_phrases.routes import router as contact_phrases_router
from app.facebook.routes import router as facebook_router
from app.meta_ads.routes import router as meta_ads_router
from app.meta_leads.routes import router as meta_leads_router
from app.insights.crux import CruxHistory
from app.insights.ga4_ads import Ga4Ads
from app.insights.google_data_routes import router as google_data_router
from app.insights.routes import router as insights_router
from app.insights.search_console import SearchConsole
from app.integrations.ivy_management.routes import router as ivy_sync_router
from app.content.release_routes import router as content_release_router
from app.content.routes import router as content_router
from app.media.routes import public_router as media_public_router
from app.media.routes import router as media_router
from app.notifications.line_rich_menu_routes import router as line_rich_menu_router
from app.notifications.line_routes import router as line_router
from app.notifications.line_tools_routes import router as line_tools_router
from app.notifications.push_routes import router as push_router
from app.notifications.routes import router as notifications_router
from app.operations.analytics_more_routes import router as analytics_more_router
from app.operations.routes import router as operations_router
from app.config import Settings, get_settings
from app.logging_config import configure_logging
from app.operations import error_reports
from app.db import create_engine, create_rate_limit_engine, create_session_factory
from app.workers.facebook_loop import FacebookSyncLoop
from app.workers.geo_loop import GeoSyncLoop
from app.workers.google_loop import GoogleSyncLoop
from app.workers.maintenance import MaintenanceLoop
from app.workers.media_loop import MediaJobLoop
from app.workers.meta_ads_loop import MetaAdsSyncLoop
from app.workers.meta_leads_loop import MetaLeadSyncLoop

logger = logging.getLogger("app")

_INTERNAL_ERROR = {"code": "INTERNAL_ERROR", "message": "系統發生未預期的錯誤，請稍後再試"}

# 後台與登入的回應（家長個資清單、CSV 匯出、一次性家長連結、session 資訊）
# 不能留在瀏覽器或中間快取；路由自己設了 Cache-Control（例如素材縮圖）就尊重。
_NO_STORE_PREFIXES = ("/api/website/v1/admin/", "/api/website/v1/auth/", "/api/website/v1/integrations/")


def _error_body(detail, request_id: str | None) -> dict:
    """錯誤本文維持 {"detail": ...}（前後台都這樣解析），另外帶 request_id：
    detail 是物件就放進去，字串與 422 的陣列則放在最外層，不改原本的形狀。"""
    if isinstance(detail, dict) and request_id:
        detail = {**detail, "request_id": request_id}
    body = {"detail": detail}
    if request_id:
        body["request_id"] = request_id
    return body


def _json_safe(value):
    """把 422 要帶回去的原始輸入整理成一定寫得出去的 JSON。

    json.loads 會收孤立的 surrogate（"\\ud800"）與 1e999／NaN／Infinity，pydantic 退回時
    把原值放進 errors() 的 input；這些值編不成 UTF-8、JSONResponse（allow_nan=False）也
    寫不出去，回應就從 422 變成 500——匿名訪客能藉此在系統狀態頁製造錯誤群組、觸發
    總管理者推播（2026-11-12 QA M1）。編不出去的字元換成 U+FFFD，非有限數字換成 None。"""
    if isinstance(value, str):
        return value.encode("utf-8", "replace").decode("utf-8", "replace") if not value.isascii() else value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, dict):
        return {_json_safe(key): _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    return value


# Content-Type 不是 JSON（例如 text/plain）時，FastAPI 直接拿原始 bytes 驗證收 JSON 模型的端點，422 的 input
# 就是那串 bytes；jsonable_encoder 對 bytes 用嚴格的 decode()，不是 UTF-8 就在 _json_safe 之前丟
# UnicodeDecodeError，同樣讓 422 變 500（2026-11-26）。解不開的位元組換成 U+FFFD，和 _json_safe 一致。
_LENIENT_BYTES_ENCODER = {bytes: lambda raw: raw.decode("utf-8", "replace")}


def _error_response(request: Request, status_code: int, detail, headers: dict | None = None) -> JSONResponse:
    request_id = request_id_of(request)
    merged = dict(headers or {})
    if request_id:
        merged[REQUEST_ID_HEADER] = request_id
    return JSONResponse(status_code=status_code, content=_error_body(detail, request_id), headers=merged)


def _error_code(detail) -> str | None:
    return detail.get("code") if isinstance(detail, dict) else None


def _register_exception_handlers(app: FastAPI) -> None:
    """未預期的例外一律回統一格式，不把 traceback 或 SQL 吐給呼叫端。

    SQLAlchemyError 註冊在 ExceptionMiddleware（會回應、不再往外拋），
    所以像 IntegrityError／MultipleResultsFound 這類資料層例外不會變成
    裸 500；Exception 這一支註冊在 ServerErrorMiddleware，回應後仍會
    重新拋出，讓 uvicorn 記錄完整堆疊、測試也能看到真正的錯。

    所有錯誤回應都帶 request_id（本文與 X-Request-ID header），並記一行
    log：4xx 記 info（方法、路徑、狀態、錯誤碼），5xx 記完整堆疊。5xx 的兩個 handler 另外把
    錯誤分組寫進 error_groups（總管理者在系統狀態頁看，operations/error_reports.py）；
    HTTPException 與 422 是呼叫端的問題，不記。"""

    @app.exception_handler(StarletteHTTPException)
    async def _handle_http_error(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        logger.info(
            "HTTP %s %s → %s code=%s request_id=%s",
            request.method, request.url.path, exc.status_code, _error_code(exc.detail), request_id_of(request),
        )
        if not is_body_allowed_for_status_code(exc.status_code):
            return Response(status_code=exc.status_code, headers=exc.headers)
        return _error_response(request, exc.status_code, exc.detail, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
        logger.info(
            "HTTP %s %s → 422 validation request_id=%s", request.method, request.url.path, request_id_of(request)
        )
        return _error_response(
            request,
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            _json_safe(jsonable_encoder(exc.errors(), custom_encoder=_LENIENT_BYTES_ENCODER)),
        )

    @app.exception_handler(SQLAlchemyError)
    async def _handle_db_error(request: Request, exc: SQLAlchemyError) -> JSONResponse:
        logger.exception(
            "資料層未預期例外：%s %s request_id=%s", request.method, request.url.path, request_id_of(request)
        )
        await error_reports.record_server_error(request, exc)
        return _error_response(request, status.HTTP_500_INTERNAL_SERVER_ERROR, _INTERNAL_ERROR)

    @app.exception_handler(Exception)
    async def _handle_unexpected(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "未預期例外：%s %s request_id=%s", request.method, request.url.path, request_id_of(request)
        )
        await error_reports.record_server_error(request, exc)
        return _error_response(request, status.HTTP_500_INTERNAL_SERVER_ERROR, _INTERNAL_ERROR)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Application factory；可注入隔離測試設定，import 本模組不連真實 DB。"""
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        # 排程發布、補時段、通知與限流清理原本只有 CLI，沒有任何排程在
        # 呼叫——改由 API 自己定期跑，見 app/workers/maintenance.py。
        interval = settings.background_jobs_interval
        if interval:
            app.state.maintenance = MaintenanceLoop(
                app.state.session_factory, settings, interval_seconds=interval
            )
            app.state.maintenance.start()
        # 影片 poster 與轉檔（app/media/jobs.py）；inline 模式在上傳請求裡做完，不必起迴圈。
        if settings.media_video_processing_mode == "background":
            app.state.media_jobs = MediaJobLoop(
                app.state.session_factory, settings, poll_seconds=settings.media_jobs_poll_seconds
            )
            app.state.media_jobs.start()
        # 里界 GeoJSON 解析與對照表先在執行緒裡算好（約 0.1 秒），不佔事件迴圈、也不讓第一個招生請求等
        # （2026-10-20）。失敗不擋啟動：用到時照舊在請求裡解析，錯誤會在那裡如實拋出。
        if settings.admissions_enabled:
            try:
                await asyncio.to_thread(geo_boundaries.warm)
            except Exception:  # noqa: BLE001
                logger.exception("里界資料預先載入失敗")
        # 招生區域分析的公開地理資料（app/workers/geo_loop.py）；兩個開關都開才跑。
        if settings.admissions_enabled and settings.geo_auto_sync:
            app.state.geo_sync = GeoSyncLoop(
                app.state.session_factory, settings, check_seconds=settings.geo_sync_check_seconds
            )
            app.state.geo_sync.start()
        # 各校 Facebook 粉專貼文（app/workers/facebook_loop.py）；token 與粉專清單都設了才跑。
        if settings.facebook_enabled:
            app.state.facebook_sync = FacebookSyncLoop(
                app.state.session_factory, settings, interval_seconds=settings.facebook_sync_seconds
            )
            app.state.facebook_sync.start()
        # Meta 名單型廣告的名單（app/workers/meta_leads_loop.py）；WEBSITE_META_LEADS_ENABLED 開著才跑。
        if settings.meta_leads_sync_enabled:
            app.state.meta_leads_sync = MetaLeadSyncLoop(
                app.state.session_factory, settings, interval_seconds=settings.meta_leads_sync_seconds
            )
            app.state.meta_leads_sync.start()
        # Meta 廣告活動的花費（app/workers/meta_ads_loop.py）；權杖與廣告帳號都設了、招生功能開著才跑。
        if settings.meta_ads_enabled and settings.admissions_enabled:
            app.state.meta_ads_sync = MetaAdsSyncLoop(
                app.state.session_factory, settings, interval_seconds=settings.meta_ads_sync_seconds
            )
            app.state.meta_ads_sync.start()
        # Google 商家檔案與 Keyword Planner（app/workers/google_loop.py）；任一個設定好才跑。
        if settings.gbp_enabled or settings.google_ads_enabled:
            app.state.google_sync = GoogleSyncLoop(
                app.state.session_factory, settings, interval_seconds=settings.google_sync_seconds
            )
            app.state.google_sync.start()
        try:
            yield
        finally:
            # 公開資料同步與轉檔迴圈各自最多等 10 秒，並行停，不疊加成 20 秒。先停轉檔迴圈：做到一半
            # 的影片放回佇列，下一個程序馬上接手（不算一次嘗試）；兩者都停了才停 maintenance。
            stops = [
                loop.stop()
                for loop in (
                    app.state.geo_sync, app.state.facebook_sync, app.state.meta_leads_sync, app.state.meta_ads_sync,
                    app.state.google_sync, app.state.media_jobs,
                )
                if loop is not None
            ]
            for outcome in await asyncio.gather(*stops, return_exceptions=True):
                if isinstance(outcome, BaseException):
                    logger.error("背景迴圈停止時出錯", exc_info=outcome)
            if app.state.maintenance is not None:
                await app.state.maintenance.stop()
            await app.state.rate_limit_engine.dispose()
            await app.state.engine.dispose()

    # 互動文件只在開發與測試開放：API 雖沒有公開 domain，但 web 同源代理若被
    # dot-segment（%2e%2e）繞到 API 根目錄，就能拿到整份後台 schema。契約由
    # scripts/export_openapi.py 直接呼叫 app.openapi() 產生，不需要這幾條路由。
    docs = settings.environment != "production"
    app = FastAPI(
        title="Ivy Website Admin API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if docs else None,
        redoc_url="/redoc" if docs else None,
        openapi_url="/openapi.json" if docs else None,
        dependencies=[Depends(reject_unusable_json)],
    )
    app.state.maintenance = None
    app.state.media_jobs = None
    app.state.geo_sync = None
    app.state.facebook_sync = None
    app.state.meta_leads_sync = None
    app.state.meta_ads_sync = None
    app.state.google_sync = None
    app.state.facebook_transport = None
    # Search Console 與 CrUX（app/insights）：權杖與結果快取各自在這兩個物件裡，測試注入 google_transport。
    app.state.search_console = SearchConsole()
    app.state.crux = CruxHistory()
    app.state.ga4_ads = Ga4Ads()
    app.state.google_transport = None
    app.state.settings = settings
    app.state.engine = create_engine(settings)
    app.state.session_factory: async_sessionmaker = create_session_factory(
        app.state.engine
    )
    # 限流用獨立的小連線池，不和請求 session 搶連線（見 app/db.py）。
    app.state.rate_limit_engine = create_rate_limit_engine(settings)
    app.state.rate_limiter = RateLimiter(app.state.rate_limit_engine, settings.session_secret)
    _register_exception_handlers(app)
    app.add_middleware(BodySizeLimitMiddleware)
    app.add_middleware(ClientInfoMiddleware, ip_header=settings.trusted_client_ip_header)
    # 最後加的在最外層：本文太大被擋下的 413 也帶得到 request id。
    app.add_middleware(RequestIdMiddleware)
    configure_google_oauth(app)
    configure_line_oauth(app)

    @app.middleware("http")
    async def parent_access_privacy_headers(request: Request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/api/website/v1/public/visit-manage/"):
            response.headers["Cache-Control"] = "private, no-store"
            response.headers["Referrer-Policy"] = "no-referrer"
            response.headers["X-Robots-Tag"] = "noindex, nofollow"
        elif path.startswith(_NO_STORE_PREFIXES) and "cache-control" not in response.headers:
            response.headers["Cache-Control"] = "private, no-store"
        return response

    # 一定要最後加（最外層）：裡面每一層（含 Google 的 SessionMiddleware、body_limit 讀 session）
    # 看到的都是去掉 __Host- 前綴的名稱，送出的 Set-Cookie 也都經過它改寫（見 common/host_cookies.py）。
    app.add_middleware(HostPrefixCookieMiddleware, enabled=settings.environment == "production")

    @app.get("/api/website/v1/health")
    async def health() -> dict:
        # 這支沒有驗證、經官網同源代理對所有人公開，只回部署檢查要的三項
        # （deploy/railway_ci.py smoke）。背景工作與轉檔迴圈的狀態（失敗步驟、
        # 最後成功時間）改在總管理者的系統狀態頁看（/admin/system-status），
        # 不讓外部輪詢得知哪個定期工作正在失敗（2026-10-22 資安稽核）。
        return {
            "status": "ok",
            "environment": settings.environment,
            "fixture_enabled": settings.enable_fixture,
        }

    app.include_router(auth_router)
    app.include_router(password_reset_router)
    app.include_router(google_auth_router)
    app.include_router(line_auth_router)
    app.include_router(passkey_auth_router)
    app.include_router(campuses_router)
    app.include_router(media_router)
    app.include_router(media_public_router)
    app.include_router(content_router)
    app.include_router(content_release_router)
    app.include_router(booking_router)
    app.include_router(booking_schedule_router)
    app.include_router(booking_access_router)
    app.include_router(notifications_router)
    app.include_router(line_router)
    app.include_router(line_rich_menu_router)
    app.include_router(line_tools_router)
    app.include_router(push_router)
    app.include_router(operations_router)
    app.include_router(analytics_more_router)
    app.include_router(contact_phrases_router)
    app.include_router(facebook_router)
    app.include_router(meta_leads_router)
    app.include_router(insights_router)
    app.include_router(google_data_router)
    if settings.admissions_enabled:
        # 預設關閉（見 Settings.admissions_enabled）：沒開就不掛路由，招生端點一律 404。
        app.include_router(admissions_router)
        app.include_router(admissions_import_router)
        app.include_router(admissions_ad_roi_router)
        app.include_router(meta_ads_router)
        app.include_router(admissions_roster_router)
    if settings.ivy_sync_enabled:
        # 園務系統拉招生資料的唯讀端點（2026-11-20）：沒設任何校區的金鑰雜湊就不掛路由（404）。
        # 不綁 admissions_enabled：招生關閉時仍可回預約資料，只是沒有招生訪視。
        app.include_router(ivy_sync_router)

    return app


def _build_default_app() -> FastAPI | None:
    """僅供 `uvicorn app.main:app` 使用。測試以 conftest 設定
    WEBSITE_SKIP_DEFAULT_APP=1，避免純 import 因缺環境變數而失敗；
    正常啟動時設定錯誤仍會如實拋出，訊息不含密碼。"""
    if os.environ.get("WEBSITE_SKIP_DEFAULT_APP") == "1":
        return None
    configure_logging()
    return create_app()


app = _build_default_app()

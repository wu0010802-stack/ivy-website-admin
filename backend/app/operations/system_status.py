"""總管理者的系統狀態頁（2026-10-15 規格 docs/specs/2026-10-15-admin-system-status-design.md）。

只讀、不寫任何資料：
- 設定只看「有沒有設」，不回傳金鑰、密碼、token；寄信例外，主機、port、加密方式與寄件地址不是秘密（S10）。
- 背景迴圈的狀態取自回應這次請求的程序記憶體（app.state 上的 loop 物件）；正式站目前單一副本（S13）。
- 維護排程與轉檔只回傳哪一步失敗，不回傳錯誤原文（可能夾帶 Email 或案件內容，S9）；公開資料的
  last_error 例外，內容是來源與 HTTP 錯誤、不含地址（GeoDatasetStatus 的說明）。
- 每一列只有 key、level 與結構化的 detail；文案在後台 utils/systemStatusFormat.ts。
- 例外：error_reports 一列讀 error_groups（官網、後台與 API 的未處理錯誤分組，只有次數與時間）。
- 粉專貼文與廣告名單同步（2026-12-22）只回哪幾校多久沒成功、授權哪天到期，不回權杖與 Meta 的錯誤原文。

營運總覽「系統狀態有 N 項要注意」用同一個 attention_count（S4）。"""

from __future__ import annotations

import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions.geo import elementary, providers
from app.admissions.geo.models import DATASETS, GeoDatasetStatus
from app.admissions.geo.sync import REFRESH_AFTER
from app.campuses.models import Campus
from app.common import ratelimit
from app.common.timezones import OPERATING_TZ
from app.config import Settings
from app.content.models import ContentItem, PublishJob
from app.content.publish_jobs import unresolved_condition
from app.facebook.models import FacebookPageSync
from app.media.models import MediaAsset, MediaJob, MediaStatus
from app.meta_leads.models import MetaLeadSync
from app.notifications import line_accounts, outbox_admin
from app.notifications.models import PushSubscription
from app.notifications.email_adapter import (
    EmailAdapter,
    ResendAuthError,
    ResendError,
    ResendQuotaError,
    ResendRejectedError,
    deployment_email_adapter,
)
from app.operations import error_reports
from app.operations.models import RetentionPolicy

Level = Literal["ok", "attention", "info", "off"]

# 維護排程：超過 max(5 分鐘, 5 輪) 沒跑完一輪算停擺（S8）。
MAINTENANCE_STALE_FLOOR = timedelta(minutes=5)
MAINTENANCE_STALE_ROUNDS = 5
# 公開資料同步迴圈：超過「檢查間隔＋2 小時」沒有結果算停擺（預設 26 小時，計畫裁定 P12）。
GEO_LOOP_SLACK = timedelta(hours=2)
# 門牌每月手動匯入一次（正式站連不到來源），35 天沒換版就提醒（S6）。
DOORPLATE_STALE_AFTER = timedelta(days=35)
# 粉專貼文（每小時）與廣告名單（每分鐘）同步：超過 max(下限, 3 輪) 沒有成功才算要注意，Meta 偶爾失敗一兩次不算。
FACEBOOK_STALE_FLOOR = timedelta(hours=3)
META_LEADS_STALE_FLOOR = timedelta(minutes=30)
SOCIAL_STALE_ROUNDS = 3
# 粉專授權到期前多久開始提醒（要本人登入 Meta 重新授權）；和廣告成效的花費授權一致（metaCampaignFormat.ts TOKEN_WARN_DAYS）。
ACCESS_WARN_BEFORE = timedelta(days=14)
# 其他公開資料：同步程式的更新週期再 3 天沒動算過期（S7）；沒列的用 REFRESH_AFTER（30 天）。
DATASET_GRACE = timedelta(days=3)
_DATASET_REFRESH = {
    "kindergartens": providers.PROVIDER_REFRESH_AFTER,
    "babycare": providers.PROVIDER_REFRESH_AFTER,
    "kindergarten_penalties": providers.PROVIDER_REFRESH_AFTER,  # 裁罰同名單每 7 天；評鑑每 30 天（預設）
    # 國小一年級人數每學年才有新檔（2026-10-20），用一年多，不然每次空窗都被誤報過期。
    "elementary": elementary.STALE_AFTER,
}
# 同步工作內部用的指紋，畫面不讀（GeoDatasetStatus 的說明）。
HIDDEN_DATASETS = frozenset({"campuses"})


class SystemStatusItem(BaseModel):
    key: str
    level: Level
    detail: dict[str, Any] = Field(default_factory=dict)


class SystemStatusOut(BaseModel):
    generated_at: datetime
    attention_count: int
    services: list[SystemStatusItem]
    background: list[SystemStatusItem]
    # None＝招生開關關閉，整區不回（規格 §3.1）。
    datasets: list[SystemStatusItem] | None
    notifications: list[SystemStatusItem]


def geo_sync_active(settings: Settings) -> bool:
    """公開資料自動同步有沒有在跑：招生關閉時同步迴圈不會啟動（main.py lifespan），所以兩個都開才算。"""
    return settings.admissions_enabled and settings.geo_auto_sync


def service_items(settings: Settings, *, policy_auto_run: bool, push_devices: int = 0) -> list[SystemStatusItem]:
    """對外服務設定。寄信沒設只在 production 算要注意；其他都是選擇，不是故障（S5）。
    push_devices：手機推播目前的訂閱裝置數（build_status 查好傳進來；只在推播啟用時用）。"""
    production = settings.environment == "production"
    if settings.smtp_host:
        smtp = SystemStatusItem(
            key="smtp",
            level="ok",
            detail={
                "host": settings.smtp_host,
                "port": settings.smtp_port,
                "security": settings.smtp_security,
                "sender": settings.smtp_from,
            },
        )
    elif settings.resend_api_key:
        # key 沿用 smtp（畫面與測試信按鈕都認這一列）；detail 的 provider 讓畫面知道走的是 Resend。只回寄件地址，不回金鑰。
        smtp = SystemStatusItem(key="smtp", level="ok", detail={"provider": "resend", "sender": settings.resend_from})
    elif settings.notification_email_sink_dir and not production:
        smtp = SystemStatusItem(key="smtp", level="info", detail={"sink": True})
    else:
        smtp = SystemStatusItem(key="smtp", level="attention" if production else "info")

    def configured(key: str, flag: bool) -> SystemStatusItem:
        return SystemStatusItem(key=key, level="ok" if flag else "info", detail={"configured": flag})

    def switch(key: str, enabled: bool) -> SystemStatusItem:
        return SystemStatusItem(key=key, level="info" if enabled else "off", detail={"enabled": enabled})

    retention_on = settings.retention_allow_real_run and policy_auto_run
    return [
        smtp,
        configured("line_messaging", settings.line_messaging_enabled),
        # 手機推播（2026-11-05）：金鑰有設就是 ok，detail 帶目前訂閱的裝置數；沒設是選擇，不是故障。
        SystemStatusItem(
            key="web_push",
            level="ok" if settings.web_push_enabled else "info",
            detail={"configured": settings.web_push_enabled, **({"devices": push_devices} if settings.web_push_enabled else {})},
        ),
        configured("turnstile", settings.turnstile_enabled),
        configured("google_login", settings.google_oauth_enabled),
        configured("line_login", settings.line_oauth_enabled),
        SystemStatusItem(key="media_storage", level="info", detail={"storage": settings.media_storage}),
        switch("admissions", settings.admissions_enabled),
        switch("geo_auto_sync", geo_sync_active(settings)),
        SystemStatusItem(
            key="retention_auto_run",
            level="info" if retention_on else "off",
            detail={"env_allowed": settings.retention_allow_real_run, "policy_enabled": policy_auto_run},
        ),
    ]


def maintenance_item(settings: Settings, loop: Any | None, now: datetime) -> SystemStatusItem:
    interval = settings.background_jobs_interval
    if not interval:
        return SystemStatusItem(key="maintenance", level="off", detail={"running": False})
    stale_after = max(MAINTENANCE_STALE_FLOOR, timedelta(seconds=interval * MAINTENANCE_STALE_ROUNDS))
    detail: dict[str, Any] = {
        "running": loop is not None,
        "interval_seconds": interval,
        "stale_minutes": int(stale_after.total_seconds() // 60),
    }
    if loop is None:
        # 背景工作開著卻沒有 loop：啟動失敗或程序不是用 lifespan 起來的。
        return SystemStatusItem(
            key="maintenance",
            level="attention",
            detail={**detail, "stalled": True, "failed_steps": [], "last_completed_at": None, "last_clean_at": None},
        )
    reference = loop.last_completed_at or loop.started_at
    stalled = reference is None or now - reference > stale_after
    failed = list(loop.last_failed_steps)
    detail.update(
        last_completed_at=loop.last_completed_at,
        last_clean_at=loop.last_clean_at,
        failed_steps=failed,
        stalled=stalled,
    )
    return SystemStatusItem(key="maintenance", level="attention" if stalled or failed else "ok", detail=detail)


async def media_item(db: AsyncSession, settings: Settings, loop: Any | None) -> SystemStatusItem:
    if settings.media_video_processing_mode != "background":
        return SystemStatusItem(key="media_jobs", level="info", detail={"mode": "inline"})
    queued = dict(
        (
            await db.execute(
                select(MediaJob.status, func.count())
                .where(MediaJob.status.in_(("pending", "running")))
                .group_by(MediaJob.status)
            )
        ).all()
    )
    # 看素材狀態，不看失敗的工作列：按「重新處理」會另建新工作，舊的失敗列不會消失（計畫裁定 P3）。
    failed = (
        await db.execute(
            select(func.count())
            .select_from(MediaAsset)
            .where(MediaAsset.status == MediaStatus.FAILED, MediaAsset.deleted_at.is_(None))
        )
    ).scalar_one()
    running = loop is not None and loop.running
    detail = {
        "mode": "background",
        "loop_running": running,
        "pending": queued.get("pending", 0),
        "running": queued.get("running", 0),
        "failed_assets": failed,
        "last_processed_at": loop.last_processed_at if loop is not None else None,
    }
    return SystemStatusItem(key="media_jobs", level="attention" if failed or not running else "ok", detail=detail)


async def error_reports_item(db: AsyncSession, now: datetime) -> SystemStatusItem:
    """官網、後台與 API 的未處理錯誤（2026-11-05，operations/error_reports.py）：過去 24 小時內還有發生、
    而且沒標為已處理的錯誤有幾種。有就要注意；舊的沒處理的只列在 detail，不算。"""
    open_total, open_last_24h = await error_reports.open_counts(db, now)
    return SystemStatusItem(
        key="error_reports",
        level="attention" if open_last_24h else "ok",
        detail={"open_last_24h": open_last_24h, "open_total": open_total},
    )


def _social_item(
    key: str, loop: Any | None, pages: dict[str, str], rows: dict[str, datetime | None],
    names: dict[str, str], stale_after: timedelta, now: datetime,
) -> SystemStatusItem:
    """一種 Meta 同步的狀態。rows：校區 → 最近成功時間（None＝試過但沒成功過）。
    failed_campuses 是成功過、但太久沒再成功的；never_synced 是從來沒成功過的（設定或授權不對，不必再等），
    包括跑過一輪卻連紀錄都沒有的（設定裡的校區代號打錯，同步程式只記警告就略過）。"""
    running = loop is not None and loop.running
    ran = loop is not None and loop.last_run_at is not None
    failed = [names.get(campus, campus) for campus in pages if (last := rows.get(campus)) is not None and now - last > stale_after]
    never = [names.get(campus, campus) for campus in pages if rows.get(campus) is None and (campus in rows or ran)]
    return SystemStatusItem(
        key=key,
        level="attention" if failed or never or not running else "ok",
        detail={
            "running": running,
            "stale_minutes": int(stale_after.total_seconds() // 60),
            "failed_campuses": failed,
            "never_synced": never,
            "last_success_at": min((last for campus in pages if (last := rows.get(campus)) is not None), default=None),
        },
    )


def _access_detail(
    loop: Any | None, posts: dict[str, str], leads: dict[str, str], names: dict[str, str], now: datetime
) -> dict[str, Any]:
    """粉專授權的到期日。expiring：已到期或 14 天內到期的，同一天到期、停掉的東西也相同的校區併成一組，早的在前；
    unknown：跑過一輪仍查不到到期日的校區；expires_at：最早的到期日（還早的時候寫出來給人對）。剩幾天照台北的日曆算。"""
    expires: dict[str, datetime | None] = getattr(loop, "access_expires", None) or {}
    ran = loop is not None and loop.last_run_at is not None
    campuses = list(dict.fromkeys([*posts, *leads]))
    groups: dict[tuple[Any, ...], dict[str, Any]] = {}
    for campus in sorted(campuses, key=lambda key: (expires.get(key) or datetime.max.replace(tzinfo=timezone.utc))):
        at = expires.get(campus)
        if at is None or at - now > ACCESS_WARN_BEFORE:
            continue
        day = at.astimezone(OPERATING_TZ).date()
        group = groups.setdefault((day, at <= now, campus in posts, campus in leads), {
            "campuses": [], "expires_at": at, "expired": at <= now,
            "days_left": max(0, (day - now.astimezone(OPERATING_TZ).date()).days),
            "posts": campus in posts, "leads": campus in leads,
        })
        group["campuses"].append(names.get(campus, campus))
    return {
        "access_expires_at": min((at for campus in campuses if (at := expires.get(campus)) is not None), default=None),
        "access_expiring": list(groups.values()),
        "access_unknown": [names.get(campus, campus) for campus in campuses if ran and campus not in expires],
    }


async def social_items(
    db: AsyncSession, settings: Settings, facebook_loop: Any | None, leads_loop: Any | None, now: datetime
) -> list[SystemStatusItem]:
    """粉專貼文與廣告名單的同步（2026-12-22）。授權到期只掛在貼文那一列：兩種同步用同一把授權，不重複算兩項。"""
    leads_off = SystemStatusItem(key="meta_leads_sync", level="off", detail={"enabled": False})
    if not settings.facebook_enabled:
        return [SystemStatusItem(key="facebook_sync", level="off", detail={"enabled": False}), leads_off]
    names = dict((await db.execute(select(Campus.key, Campus.name))).all())

    async def rows(model: type[FacebookPageSync | MetaLeadSync]) -> dict[str, datetime | None]:
        return dict((await db.execute(select(model.campus_key, model.last_success_at))).all())

    posts = settings.facebook_page_ids
    leads_pages = settings.meta_leads_page_ids if settings.meta_leads_sync_enabled else {}
    facebook = _social_item(
        "facebook_sync", facebook_loop, posts, await rows(FacebookPageSync), names,
        max(FACEBOOK_STALE_FLOOR, timedelta(seconds=settings.facebook_sync_seconds * SOCIAL_STALE_ROUNDS)), now,
    )
    facebook.detail |= _access_detail(facebook_loop, posts, leads_pages, names, now)
    if facebook.detail["access_expiring"]:
        facebook.level = "attention"
    if not settings.meta_leads_sync_enabled:
        return [facebook, leads_off]
    return [facebook, _social_item(
        "meta_leads_sync", leads_loop, leads_pages, await rows(MetaLeadSync), names,
        max(META_LEADS_STALE_FLOOR, timedelta(seconds=settings.meta_leads_sync_seconds * SOCIAL_STALE_ROUNDS)), now,
    )]


def geo_loop_item(settings: Settings, loop: Any | None, now: datetime) -> SystemStatusItem:
    if not geo_sync_active(settings):
        return SystemStatusItem(key="geo_sync_loop", level="off", detail={"running": False})
    stale_after = timedelta(seconds=settings.geo_sync_check_seconds) + GEO_LOOP_SLACK
    running = loop is not None and loop.running
    detail: dict[str, Any] = {"running": running, "stale_hours": int(stale_after.total_seconds() // 3600)}
    if not running:
        return SystemStatusItem(key="geo_sync_loop", level="attention", detail={**detail, "stalled": True, "last_run_at": None})
    reference = loop.last_run_at or loop.started_at
    stalled = reference is None or now - reference > stale_after
    return SystemStatusItem(
        key="geo_sync_loop",
        level="attention" if stalled else "ok",
        detail={**detail, "stalled": stalled, "last_run_at": loop.last_run_at},
    )


def dataset_item(dataset: str, row: GeoDatasetStatus | None, now: datetime, *, auto_sync: bool) -> SystemStatusItem:
    error = row.last_error if row is not None else None
    if row is None or row.synced_at is None:
        return SystemStatusItem(
            key=dataset, level="attention" if error else "info", detail={"imported": False, "error": error, "stale": False},
        )
    manual = dataset == "doorplates"
    if manual:
        # 門牌只看換版時間（S6）；確認過來源沒變不算數。
        threshold = DOORPLATE_STALE_AFTER
        age = now - row.synced_at
    else:
        threshold = _DATASET_REFRESH.get(dataset, REFRESH_AFTER) + DATASET_GRACE
        age = now - max(t for t in (row.synced_at, row.checked_at) if t is not None)
    stale = age > threshold
    # 非門牌資料靠自動同步更新：自動同步沒開時沒有人會去動它，過期只是資訊；同步出過錯（error）
    # 仍要注意。門牌每月手動匯入，不受這個開關影響（P-3）。
    auto_sync_off = not auto_sync and not manual
    if error or (stale and not auto_sync_off):
        level: Level = "attention"
    else:
        level = "info" if stale else "ok"
    return SystemStatusItem(
        key=dataset,
        level=level,
        detail={
            "imported": True,
            "label": row.label,
            "synced_at": row.synced_at,
            "checked_at": row.checked_at,
            "error": error,
            "stale": stale,
            "stale_days": threshold.days,
            "auto_sync_off": auto_sync_off,
        },
    )


async def dataset_items(db: AsyncSession, now: datetime, *, auto_sync: bool) -> list[SystemStatusItem]:
    rows = {row.dataset: row for row in (await db.execute(select(GeoDatasetStatus))).scalars()}
    # 動態跟著 DATASETS：新增資料時清單自己長出來，後台測試會要求補中文（計畫裁定 P11）。
    return [
        dataset_item(name, rows.get(name), now, auto_sync=auto_sync) for name in DATASETS if name not in HIDDEN_DATASETS
    ]


async def notification_items(db: AsyncSession) -> list[SystemStatusItem]:
    """寄送與排程發布失敗：列出筆數，不計入要注意（總覽各有一行，S11）；條件和總覽一致（P13）。"""
    failed_outbox = await outbox_admin.count_failed(db, None)
    retrying = await outbox_admin.count_retrying(db)
    failed_jobs = (
        await db.execute(
            select(func.count())
            .select_from(PublishJob)
            .join(ContentItem, ContentItem.id == PublishJob.content_item_id)
            .where(PublishJob.status == "failed", unresolved_condition())
        )
    ).scalar_one()
    return [
        SystemStatusItem(
            key="failed_outbox", level="info" if failed_outbox else "ok",
            # count 是已經放棄的；retrying 還會自動再試。兩種都在「通知」頁的寄送失敗清單裡。
            detail={"count": failed_outbox - retrying, "retrying": retrying},
        ),
        SystemStatusItem(key="failed_publish_jobs", level="info" if failed_jobs else "ok", detail={"count": failed_jobs}),
    ]


async def line_item(settings: Settings, transport=None) -> SystemStatusItem:
    """LINE 官方帳號（2026-11-16）：每個設好的帳號這個月用了幾則、上限多少。用到八成、或查不到額度
    （401＝金鑰失效、連不上）算要注意：額度用完 LINE 回 429，群組與家長通知都會一直重試失敗。
    configured 沿用原本的意思（園方群組推播帳號有沒有設）。"""
    accounts = []
    attention = False
    for status_ in await line_accounts.all_statuses(settings, transport):
        attention = attention or status_.quota_error or status_.quota_warning
        accounts.append({
            "key": status_.key,
            "name": status_.display_name,
            "used": status_.quota_used,
            "limit": status_.quota_limit,
            "error_status": (status_.quota_error_status or 0) if status_.quota_error else None,
        })
    return SystemStatusItem(
        key="line_messaging",
        level="attention" if attention else "ok",
        detail={"configured": settings.line_messaging_enabled, "accounts": accounts},
    )


async def build_status(
    db: AsyncSession, state: Any, settings: Settings, now: datetime, *, line_transport=None
) -> SystemStatusOut:
    # 只讀：不用 retention_service.get_policy（沒有政策列時它會建一列）。
    policy = await db.get(RetentionPolicy, 1)
    push_devices = (
        (await db.execute(select(func.count()).select_from(PushSubscription))).scalar_one()
        if settings.web_push_enabled
        else 0
    )
    services = service_items(
        settings, policy_auto_run=bool(policy is not None and policy.auto_run_enabled), push_devices=push_devices
    )
    if settings.line_accounts:
        # 查 LINE 之前先結束讀取交易，不握著連線等外部 API。
        await db.commit()
        line = await line_item(settings, line_transport)
        services = [line if item.key == "line_messaging" else item for item in services]
    background = [
        maintenance_item(settings, getattr(state, "maintenance", None), now),
        await media_item(db, settings, getattr(state, "media_jobs", None)),
        geo_loop_item(settings, getattr(state, "geo_sync", None), now),
        *await social_items(
            db, settings, getattr(state, "facebook_sync", None), getattr(state, "meta_leads_sync", None), now
        ),
        await error_reports_item(db, now),
    ]
    datasets = (
        await dataset_items(db, now, auto_sync=geo_sync_active(settings)) if settings.admissions_enabled else None
    )
    notifications = await notification_items(db)
    attention = sum(item.level == "attention" for item in [*services, *background, *(datasets or []), *notifications])
    return SystemStatusOut(
        generated_at=now,
        attention_count=attention,
        services=services,
        background=background,
        datasets=datasets,
        notifications=notifications,
    )


# --- 測試信（規格 §3.4） -------------------------------------------------------------

# 每位使用者 10 分鐘 3 封。
TEST_EMAIL_LIMIT = ratelimit.Limit("system_test_email", 600, 3)
TEST_EMAIL_TIMEOUT_SECONDS = 20.0
TEST_EMAIL_SUBJECT = "【常春藤官網後台】測試信"
SystemEmailTestError = Literal["not_configured", "auth_failed", "connect_failed", "rejected", "quota", "timeout", "other"]


class SystemEmailTestOut(BaseModel):
    ok: bool
    error: SystemEmailTestError | None = None


def mail_adapter(settings: Settings) -> EmailAdapter:
    """寄測試信用的 adapter；沒有可用的寄信管道時丟 EmailNotConfigured。測試以 monkeypatch 換掉
    （比照 auth/password_reset.mail_adapter）。

    正式環境只認真實寄信（SMTP 或 Resend）：都沒設時就算有 sink 資料夾也不寫檔，否則畫面會說「已寄出」，信卻只是
    躺在伺服器的資料夾裡（規則在 email_adapter.deployment_email_adapter，三處共用）。"""
    return deployment_email_adapter(settings)


def build_test_email(settings: Settings, now: datetime) -> tuple[str, str]:
    local = now.astimezone(OPERATING_TZ)
    body = "\n".join(
        [
            "這是從官網後台「系統狀態」寄出的測試信。",
            f"寄出時間：{local:%Y-%m-%d %H:%M}（台北）",
            f"環境：{settings.environment}",
            "",
            "收到這封信，代表後台的寄信設定可以把信寄出去。",
            "這封信由系統自動寄出，請勿直接回覆。",
        ]
    )
    return TEST_EMAIL_SUBJECT, body


def classify_email_error(exc: BaseException) -> SystemEmailTestError:
    """例外類型 → 給畫面看的原因；不回傳原始錯誤訊息（可能含伺服器回應與地址）。
    smtplib 的例外都是 OSError 的子類別，所以先判斷 SMTP 專屬的，再判斷一般連線錯誤。
    伺服器不支援 STARTTLS（SMTPNotSupportedError）與憑證或加密錯（ssl.SSLError）都是主機、port 或
    加密方式設錯，歸 connect_failed，畫面叫人檢查這三項。"""
    if isinstance(exc, (smtplib.SMTPAuthenticationError, ResendAuthError)):
        return "auth_failed"
    if isinstance(exc, (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPDataError, ResendRejectedError)):
        return "rejected"
    if isinstance(exc, ResendQuotaError):
        return "quota"
    if isinstance(exc, ResendError):
        return "other"
    # Resend 走 httpx：逾時與連不上是 httpx 自己的例外，不是 OSError 的子類別。
    if isinstance(exc, (TimeoutError, httpx.TimeoutException)):
        return "timeout"
    if isinstance(exc, httpx.TransportError):
        return "connect_failed"
    if isinstance(exc, (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, smtplib.SMTPNotSupportedError)):
        return "connect_failed"
    if isinstance(exc, smtplib.SMTPException):
        return "other"
    if isinstance(exc, (ssl.SSLError, OSError)):
        return "connect_failed"
    return "other"

from __future__ import annotations

import asyncio
import os
import tempfile
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Cookie, Depends, File, Form, HTTPException, Request, UploadFile, Query, status
from fastapi.responses import Response
from sqlalchemy import Text, case, cast, false, func, literal, or_, select, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.deps import SESSION_COOKIE_NAME, get_current_user, get_db_session
from app.auth.models import User
from app.auth.permissions import (
    CapabilityDenied,
    ScopeDenied,
    campus_scope,
    can_edit_shared_content,
    can_publish_shared_content,
    covers_campus,
    has_capability,
    require_scope,
)
from app.auth.service import get_session_by_token
from app.booking.route_common import _campus_or_404
from app.booking.schemas import has_control_chars
from app.config import Settings
from app.content.registry import managed_as_shared
from app.media import jobs as media_jobs
from app.media import references as media_references
from app.media import service
from app.media.models import MediaAsset, MediaKind, MediaStatus, MediaUsage, MediaVariant, VariantKind
from app.media.schemas import (
    MediaAssetOut,
    MediaAssetPageOut,
    MediaHistoryReferenceOut,
    MediaReferenceOut,
    MediaUpdateRequest,
    MediaUploadLimitsOut,
    MediaUsagesOut,
    MediaUsedInOut,
    has_lone_surrogates,
)
from app.media.storage import MediaFileMissing, MediaStorage
from app.media.validation import MediaValidationError
from app.operations import audit_service

_UPLOAD_CHUNK_BYTES = 1024 * 1024


def _media_audit(asset: MediaAsset) -> dict:
    return {
        "kind": asset.kind.value,
        "content_type": asset.content_type,
        "size_bytes": asset.size_bytes,
        "status": asset.status.value,
    }


def _require_media_manage(user: User, campus_key: str | None) -> None:
    """共用素材（campus_key 為 NULL）五校共同使用，任何一校的管理者都能
    改寫或刪除等於跨校破壞——manage 一律限 super_admin，跟 content 模組的
    `_require_shared_or_scope` 同一套裁定。read 維持開放（大家都要看得到）。"""
    if campus_key is None:
        require_scope(user, "media.manage")
        # 有「全站共用內容」授權的人要能替首頁、消息換共用照片。
        if not can_edit_shared_content(user):
            raise CapabilityDenied()
        return
    require_scope(user, "media.manage", campus_keys=[campus_key])


# 會直接輸出到公開官網的素材欄位（service.public_media）。
_LIVE_FIELDS = frozenset({"alt_text", "crop_focus_x", "crop_focus_y"})


def _can_publish_for(user: User, campus_key: str | None) -> bool:
    """能不能發布這個校區（None＝共用）的內容；跟 content 模組的 _require_publish 同一套判斷。"""
    if campus_key is None:
        return can_publish_shared_content(user)
    return has_capability(user, "content.publish") and covers_campus(user, campus_key)


def _too_large(max_bytes: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        detail={
            "code": "MEDIA_TOO_LARGE",
            "message": f"檔案超過大小限制（{max_bytes // (1024 * 1024)} MB）",
        },
    )


async def _receive_upload(file: UploadFile, max_bytes: int) -> tuple[Path, int]:
    """把上傳的檔案複製成有路徑的暫存檔（影片探測、解碼驗證、存進儲存體都
    要實體路徑），回傳 (暫存檔路徑, 大小)；呼叫端負責刪掉暫存檔。

    進到路由之前，Starlette 已經把整份 multipart 收完、檔案寫進它自己的
    SpooledTemporaryFile（超過 1 MB 落地），所以這裡擋不住「傳輸中」的大檔：
    傳輸中只有 BodySizeLimitMiddleware 依圖片、影片上限較大者擋整個本文，
    圖片的單檔上限要等收完才知道。這裡做的是：
    - UploadFile.size 已知就先比對這一類的上限，超過直接 413，不再複製；
    - 分塊複製，不整份讀進記憶體（影片最大 150 MB，幾個人同時上傳就會吃光
      API 記憶體）；
    - 複製完立刻關掉 Starlette 的暫存檔，之後的驗證與轉檔（影片可能很久）
      只佔一份磁碟空間；複製的那一下仍會短暫佔兩份。"""
    if file.size is not None and file.size > max_bytes:
        raise _too_large(max_bytes)
    fd, name = tempfile.mkstemp(prefix="media-upload-", suffix=".part")
    path = Path(name)
    total = 0
    try:
        with os.fdopen(fd, "wb") as out:
            while True:
                chunk = await file.read(_UPLOAD_CHUNK_BYTES)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise _too_large(max_bytes)
                await asyncio.to_thread(out.write, chunk)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    await file.close()
    return path, total


def _max_bytes(request: Request, kind: MediaKind) -> int:
    settings: Settings = request.app.state.settings
    return settings.media_max_bytes(kind.value)


def _media_error(exc: MediaValidationError) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail={"code": exc.code, "message": exc.message},
    )


def _media_busy() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={"code": "MEDIA_BUSY", "message": "同校區還有其他檔案正在處理，請稍後再上傳一次"},
    )


def _quota_exceeded() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "MEDIA_QUOTA_EXCEEDED",
            "message": "此校區素材空間已滿，請先刪除不用的素材（刪除的素材過了保留天數才會釋出空間）",
        },
    )


async def _release_db(db: AsyncSession) -> None:
    """送檔之前先結束交易、把連線還給連線池。

    get_db_session 的 session 要等整個回應本文送完才關；影片可達 150 MB，送檔期間
    一直握著一條 idle in transaction 的連線（與素材表的鎖），匿名請求一多就能把
    連線池耗盡，公開送單、後台登入、限流全部跟著停。這幾支路由只讀不寫，close()
    結束（回滾）唯讀交易並歸還連線；dependency 之後再 close 一次沒有影響。送檔會
    用到的屬性都已載好（素材與 variants 用 selectinload 讀進來，close 之後仍可讀）。"""
    await db.close()


async def _file_response(
    storage: MediaStorage,
    request: Request,
    asset: MediaAsset | MediaVariant,
    headers: dict[str, str],
) -> Response:
    """串流送檔：不把整個原檔讀進 API 記憶體（影片可達 150 MB，並行下載
    會按檔案大小 × 請求數吃記憶體）。本機與 S3 都支援 Range。衍生檔
    （縮圖、大圖、poster）走同一條路。"""
    try:
        return await storage.file_response(
            asset.storage_key,
            request=request,
            media_type=asset.content_type,
            headers={"X-Content-Type-Options": "nosniff", **headers},
        )
    except MediaFileMissing as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個素材") from exc


VariantName = Literal["thumbnail", "poster", "large", "medium", "video_desktop", "video_mobile"]


def _variant(asset: MediaAsset, name: VariantName) -> MediaVariant:
    """素材的某種衍生檔；沒有（例如小圖沒有大圖、舊素材處理失敗）回 404，
    官網與後台都不會組出不存在的網址（見 variants 欄位）。"""
    wanted = VariantKind(name)
    for variant in asset.variants:
        if variant.kind == wanted:
            return variant
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="這個素材沒有這種衍生檔")


router = APIRouter(prefix="/api/website/v1/admin/media", tags=["media"])

# 給公開官網用的唯讀路由：CMS 內容一旦發布引用某個素材，訪客看頁面時要
# 能直接載入圖片，不能要求先登入 admin。規格要求草稿素材授權才能取得，
# 所以匿名請求只服務「目前線上 release 有引用」的 ready 素材；帶有效後台
# session 的請求（/preview 草稿預覽）另依校區權限放行，且不給共用快取。
public_router = APIRouter(prefix="/api/website/v1/public/media", tags=["media-public"])


def _visible_campus_keys(user: User) -> list[str] | None:
    """None 代表不限（super_admin）；其餘角色只能看自己校 + 共用（campus_key IS NULL）。"""
    scope = campus_scope(user)
    return None if scope is None else sorted(scope)


async def _creators(db: AsyncSession, assets: list[MediaAsset]) -> dict[uuid.UUID, tuple[str, str | None]]:
    """上傳者的 email 與顯示名稱；帳號刪除後查不到，畫面寫「已移除的帳號」。"""
    ids = {asset.created_by for asset in assets if asset.created_by is not None}
    if not ids:
        return {}
    result = await db.execute(select(User.id, User.email, User.display_name).where(User.id.in_(ids)))
    return {user_id: (email, display_name) for user_id, email, display_name in result.all()}


def _used_in(asset: MediaAsset) -> list[MediaUsedInOut]:
    seen: list[tuple[str, str | None]] = []
    for usage in asset.usages:
        key = (usage.content_kind or usage.field_name, usage.campus_key)
        if usage.content_kind and key not in seen:
            seen.append(key)
    return [MediaUsedInOut(kind=kind, campus_key=campus_key) for kind, campus_key in seen]


def _out(
    asset: MediaAsset, settings: Settings, creators: dict[uuid.UUID, tuple[str, str | None]] | None = None
) -> MediaAssetOut:
    purge_after = (
        asset.deleted_at + timedelta(days=settings.media_purge_delay_days) if asset.deleted_at else None
    )
    # 沒有 created_by（系統匯入）或帳號已刪除時兩個都是 None。
    creator_email, creator_name = (creators or {}).get(asset.created_by, (None, None))
    width, height = service.display_size(asset)
    return MediaAssetOut(
        id=asset.id,
        campus_key=asset.campus_key,
        kind=asset.kind,
        status=asset.status,
        original_filename=asset.original_filename,
        content_type=asset.content_type,
        size_bytes=asset.size_bytes,
        width=width,
        height=height,
        duration_seconds=asset.duration_seconds,
        created_at=asset.created_at,
        created_by_email=creator_email,
        created_by_display_name=creator_name,
        archived_at=asset.archived_at,
        deleted_at=asset.deleted_at,
        purge_after=purge_after,
        replaces_media_id=asset.replaces_media_id,
        alt_text=asset.alt_text,
        source_attribution=asset.source_attribution,
        caption=asset.caption,
        license_note=asset.license_note,
        # schema 擋孤立代理字元之前存進去的標籤編不成 UTF-8，整個回應（詳情、列表那一頁）
        # 會序列化失敗；畫面上先拿掉，使用者存檔時送回去的清單就不含它，順便修好資料。
        tags=[tag for tag in asset.tags or [] if not has_lone_surrogates(tag)],
        crop_focus_x=asset.crop_focus_x,
        crop_focus_y=asset.crop_focus_y,
        processing_error=asset.processing_error,
        usage_count=len(asset.usages),
        used_in=_used_in(asset),
        variants=list(asset.variants),
        version=asset.version,
    )


async def _asset_out(db: AsyncSession, request: Request, asset: MediaAsset) -> MediaAssetOut:
    return _out(asset, request.app.state.settings, await _creators(db, [asset]))


def _can_edit_content(user: User, kind: str, campus_key: str | None) -> bool:
    if managed_as_shared(kind, campus_key):
        return can_edit_shared_content(user)
    return has_capability(user, "content.manage") and covers_campus(user, campus_key)


def usages_out(
    media_id: uuid.UUID, found: media_references.MediaReferences, user: User
) -> MediaUsagesOut:
    """引用清單。看不到那一校內容的人（共用素材被別校用到）只給內容種類與
    欄位位置，不給標題——那可能是別校還沒發布的消息。"""
    history: dict[uuid.UUID, MediaHistoryReferenceOut] = {}
    for ref in found.history:
        row = history.setdefault(
            ref.content_item_id,
            MediaHistoryReferenceOut(
                content_item_id=ref.content_item_id, kind=ref.kind, campus_key=ref.campus_key, versions=[]
            ),
        )
        if ref.version not in row.versions:
            row.versions.append(ref.version)
    return MediaUsagesOut(
        media_id=media_id,
        references=[
            MediaReferenceOut(
                content_item_id=ref.content_item_id,
                kind=ref.kind,
                campus_key=ref.campus_key,
                revision_id=ref.revision_id,
                version=ref.version,
                field_path=ref.path,
                label=ref.label if managed_as_shared(ref.kind, ref.campus_key) or covers_campus(user, ref.campus_key) else None,
                states=ref.states,
                publish_at=ref.publish_at,
                can_edit=_can_edit_content(user, ref.kind, ref.campus_key),
            )
            for ref in found.active
        ],
        history=list(history.values()),
        untracked_usages=found.untracked_usages,
        can_archive=not found.in_use,
        can_delete=not found.referenced,
    )


def _in_use(exc: service.MediaInUse, media_id: uuid.UUID, user: User, *, archiving: bool = False) -> HTTPException:
    found = exc.references
    if found is None:
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MEDIA_IN_USE", "message": "此素材仍被引用，無法刪除"},
        )
    usages = usages_out(media_id, found, user).model_dump(mode="json")
    if found.in_use:
        message = (
            "草稿、官網或已排程的內容還在用這個素材，先在內容頁換掉才能封存"
            if archiving
            else "草稿、官網或已排程的內容還在用這個素材，先在內容頁換掉才能刪除"
        )
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MEDIA_IN_USE", "message": message, "usages": usages},
        )
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail={
            "code": "MEDIA_IN_HISTORY",
            "message": "舊版本還用到這個素材，刪掉之後那些版本就無法還原；不想再看到它可以改用封存",
            "usages": usages,
        },
    )


async def _get_owned_asset(db: AsyncSession, user: User, media_id: uuid.UUID) -> MediaAsset:
    """含待清理的素材（要能復原）；呼叫端自己決定待清理時能不能做。"""
    result = await db.execute(
        select(MediaAsset)
        .options(selectinload(MediaAsset.variants), selectinload(MediaAsset.usages))
        .where(MediaAsset.id == media_id)
    )
    asset = result.scalar_one_or_none()
    if asset is None:
        raise ScopeDenied()
    if asset.campus_key is not None:
        require_scope(user, "media.read", campus_keys=[asset.campus_key])
    return asset


# 素材庫每頁 60 張；官網草稿預覽要拿到全部素材，用上限逐頁讀完。
MEDIA_PAGE_SIZE_DEFAULT = 60
MEDIA_PAGE_SIZE_MAX = 200
# 校區篩選的特殊值：只列跨校共用素材（campus_key 為 NULL）。
SHARED_CAMPUS_FILTER = "__shared"

# tags 欄的 JSON 文字（json.dumps 預設的 ASCII 跳脫）裡的代理字元跳脫。先把跳脫的反斜線
# （\\）換成一個普通字元，剩下的反斜線一定是某個跳脫的開頭，"\\ud83d" 這種字面文字就不會被
# 誤認；換成字元而不是刪掉，"\ud83d\\\ude00"（兩個孤立代理中間夾一個反斜線）才不會被接成
# 一對。再拿掉成對的代理（emoji），還剩代理字元跳脫的就是孤立的。
_JSON_ESCAPED_BACKSLASH = r"\\\\"
_JSON_SURROGATE_PAIR = r"\\u[dD][89abAB][0-9a-fA-F]{2}\\u[dD][c-fC-F][0-9a-fA-F]{2}"
_JSON_SURROGATE = r"\\u[dD][89a-fA-F][0-9a-fA-F]{2}"


def _has_lone_surrogate_escape(json_text):
    without_backslashes = func.regexp_replace(json_text, _JSON_ESCAPED_BACKSLASH, "_", "g")
    without_pairs = func.regexp_replace(without_backslashes, _JSON_SURROGATE_PAIR, "", "g")
    return without_pairs.regexp_match(_JSON_SURROGATE)


def _tags_jsonb():
    """tags 欄轉成 jsonb 陣列，給標籤篩選、關鍵字比對標籤與標籤統計用。

    列表要在資料庫分頁，篩選也只能在資料庫做；正式與測試都是 PostgreSQL（asyncpg），
    直接用 jsonb 的函式。欄位型別是 JSON（不是 JSONB），值由 json.dumps 寫入、中文
    存成 \\uXXXX 跳脫，轉成文字再 ILIKE 永遠比不到中文標籤；轉成 jsonb 才會解回原字。
    PATCH 明寫 `tags: null` 時存的是 JSON 的 null（不是 SQL NULL），展開成列之前
    當成空陣列，一筆這樣的資料不會讓整個列表變成 500。"""
    empty = cast(literal("[]"), JSONB)
    tags = cast(MediaAsset.tags, JSONB)
    tags_text = cast(MediaAsset.tags, Text)
    return case(
        # 含 \\u0000 的值轉 jsonb 會被 PostgreSQL 拒收（整個列表 500）；schema 已經不收，
        # 這裡是替更早存進去的資料把關：那一筆當成沒有標籤，其餘照常列出。
        (tags_text.contains("\\u0000", autoescape=True), empty),
        # 孤立的代理字元（"\\ud83d"）同理：jsonb 要求代理字元成對（2026-11-26）。
        (_has_lone_surrogate_escape(tags_text), empty),
        (func.jsonb_typeof(tags) == "array", tags),
        else_=empty,
    )


def _like_pattern(text: str) -> str:
    """ILIKE 用的「包含」樣式。使用者打的 % 與 _ 是字面值（同參觀案件列表的搜尋），
    不跳脫的話一個 % 就會列出全部素材。"""
    needle = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{needle}%"


@router.get("", response_model=MediaAssetPageOut)
async def list_media(
    request: Request,
    tag: str | None = Query(default=None, max_length=30, description="只列有這個標籤的素材"),
    q: str | None = Query(default=None, max_length=100, description="檔名、圖片說明、內部備註或標籤片段"),
    q_used_in: str | None = Query(
        default=None,
        max_length=500,
        description="和 q 一起用：名稱含搜尋字的內容種類代號（逗號分隔，後台依中文名稱換算），"
        "用在這些內容最新一版的素材也算符合；沒有 q 時不作用",
    ),
    state: Literal["active", "archived", "deleted"] = Query(
        default="active", description="active＝一般素材（選圖器用這個）；archived＝已封存；deleted＝待清理"
    ),
    campus: str | None = Query(
        default=None,
        max_length=50,
        description="__shared＝只列跨校共用；校區代號＝只列那一校（看不到的校區沒有結果）；不帶＝看得到的全部",
    ),
    include_shared: bool = Query(default=False, description="和 campus=校區代號 一起用：那一校加上跨校共用（選圖器）"),
    kind: MediaKind | None = Query(default=None, description="只列圖片或影片"),
    exclude_failed: bool = Query(default=False, description="不列處理失敗的素材（選圖器）"),
    # 上限只為了不讓 offset 超出 PostgreSQL 的 bigint（素材量遠小於這個數）。
    page: int = Query(default=1, ge=1, le=100_000),
    page_size: int = Query(default=MEDIA_PAGE_SIZE_DEFAULT, ge=1, le=MEDIA_PAGE_SIZE_MAX),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetPageOut:
    """素材庫與選圖器的清單：新的在前，同一時間再依 id 排，翻頁時不會重複或漏掉。
    只對這一頁的素材讀衍生檔、引用與上傳者。"""
    require_scope(current_user, "media.read")
    # 網址上的 %00 之類一路送到 PostgreSQL 會被拒收成 500；在這裡就回 422（同參觀案件列表）。
    if any(value and has_control_chars(value) for value in (tag, q, q_used_in, campus)):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="篩選條件含有不允許的控制字元")

    # 分頁狀態＋看得到的範圍（非 super_admin 只看共用＋自己校）：state_total 與標籤選單只看這些。
    if state == "deleted":
        in_state = [MediaAsset.deleted_at.is_not(None)]
    else:
        in_state = [
            MediaAsset.deleted_at.is_(None),
            MediaAsset.archived_at.is_not(None) if state == "archived" else MediaAsset.archived_at.is_(None),
        ]
    visible = _visible_campus_keys(current_user)
    if visible is not None:
        in_state.append(or_(MediaAsset.campus_key.is_(None), MediaAsset.campus_key.in_(visible)))

    filters = list(in_state)
    if campus == SHARED_CAMPUS_FILTER:
        filters.append(MediaAsset.campus_key.is_(None))
    elif campus:
        # 看不到的校區當成沒有素材（不像參觀案件列表回 404）：帶 include_shared 的選圖器
        # 照樣列得出跨校共用。後台遇到沒涵蓋的校區本來就不帶 campus（例如有共用授權的人
        # 編別校的校園探索），這裡是保險。
        own = MediaAsset.campus_key == campus if visible is None or campus in visible else false()
        filters.append(or_(own, MediaAsset.campus_key.is_(None)) if include_shared else own)
    if kind is not None:
        filters.append(MediaAsset.kind == kind)
    if exclude_failed:
        filters.append(MediaAsset.status != MediaStatus.FAILED)
    tags = _tags_jsonb()
    if tag and tag.strip():
        filters.append(tags.contains([tag.strip()]))
    if q and q.strip():
        pattern = _like_pattern(q.strip())
        tag_text = func.jsonb_array_elements_text(tags).column_valued("tag_text")
        matches = [
            MediaAsset.original_filename.ilike(pattern, escape="\\"),
            MediaAsset.alt_text.ilike(pattern, escape="\\"),
            MediaAsset.caption.ilike(pattern, escape="\\"),
            select(tag_text).where(tag_text.ilike(pattern, escape="\\")).exists(),
        ]
        used_kinds = [kind.strip() for kind in (q_used_in or "").split(",") if kind.strip()]
        if used_kinds:
            # 用在哪裡（2026-11-27）：MediaUsage 是各內容最新一版的引用，和卡片上的「用在：」同一份。
            matches.append(MediaAsset.usages.any(MediaUsage.content_kind.in_(used_kinds)))
        filters.append(or_(*matches))

    total = await db.scalar(select(func.count()).select_from(MediaAsset).where(*filters)) or 0
    state_total = (
        total
        if len(filters) == len(in_state)
        else await db.scalar(select(func.count()).select_from(MediaAsset).where(*in_state)) or 0
    )
    used_tags = func.jsonb_array_elements_text(tags).table_valued("value", name="used_tag").lateral()
    tag_rows = await db.execute(
        select(used_tags.c.value, func.count())
        .select_from(MediaAsset)
        .join(used_tags, true())
        .where(*in_state)
        .group_by(used_tags.c.value)
    )
    # 次數相同依字串排序在 Python 做，不受資料庫定序影響。
    tag_counts = sorted(tag_rows.all(), key=lambda row: (-row[1], row[0]))

    result = await db.execute(
        select(MediaAsset)
        .options(selectinload(MediaAsset.variants), selectinload(MediaAsset.usages))
        .where(*filters)
        .order_by(MediaAsset.created_at.desc(), MediaAsset.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    assets = list(result.scalars())
    creators = await _creators(db, assets)
    settings = request.app.state.settings
    return MediaAssetPageOut(
        items=[_out(a, settings, creators) for a in assets],
        total=total,
        state_total=state_total,
        page=page,
        page_size=page_size,
        tags=[value for value, _ in tag_counts],
    )


@router.get("/upload-limits", response_model=MediaUploadLimitsOut)
async def get_upload_limits(
    request: Request,
    current_user: User = Depends(get_current_user),
) -> MediaUploadLimitsOut:
    """後台提示與送出前檢查用：單檔上限來自部署設定。"""
    require_scope(current_user, "media.read")
    settings: Settings = request.app.state.settings
    return MediaUploadLimitsOut(
        max_image_bytes=settings.media_max_bytes("image"),
        max_video_bytes=settings.media_max_bytes("video"),
        image_types=["image/jpeg", "image/png", "image/webp"],
        video_types=["video/mp4"],
        purge_delay_days=settings.media_purge_delay_days,
    )


@router.post("", response_model=MediaAssetOut, status_code=status.HTTP_201_CREATED)
async def upload_media(
    request: Request,
    file: UploadFile = File(...),
    kind: str = Form(...),
    campus_key: str | None = Form(default=None),
    alt_text: str | None = Form(default=None, max_length=500),
    source_attribution: str | None = Form(default=None, max_length=255),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    _require_media_manage(current_user, campus_key)
    # 總管理者的 require_scope 對任何校區代號都放行：不存在的校區要回 404，不能寫到外鍵才變 500。
    if campus_key is not None:
        await _campus_or_404(db, campus_key)
    # 表單欄位不經 pydantic schema：NUL 會打到 PostgreSQL 才變成 500。
    if any(value is not None and has_control_chars(value) for value in (alt_text, source_attribution)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="內容含有不允許的控制字元"
        )
    try:
        declared_kind = MediaKind(kind)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="kind 必須是 image 或 video") from exc

    # 素材記的大小是去掉拍攝資訊後實際存下的檔案（service 算），不是上傳大小。
    source_path, _ = await _receive_upload(file, _max_bytes(request, declared_kind))
    storage = service.get_storage(request.app.state.settings)
    try:
        asset = await service.create_media_asset(
            db,
            storage,
            source_path=source_path,
            declared_kind=declared_kind,
            original_filename=file.filename or "unnamed",
            campus_key=campus_key,
            created_by=current_user.id,
            alt_text=alt_text,
            source_attribution=source_attribution,
            quota_bytes=request.app.state.settings.media_quota_bytes_per_campus,
            video_processing=request.app.state.settings.media_video_processing_mode,
        )
    except service.MediaQuotaExceeded as exc:
        await db.rollback()
        raise _quota_exceeded() from exc
    except service.MediaBusy as exc:
        await db.rollback()
        raise _media_busy() from exc
    except MediaValidationError as exc:
        await db.rollback()
        raise _media_error(exc) from exc
    finally:
        source_path.unlink(missing_ok=True)

    # 檔案已經寫進儲存空間：稽核或提交失敗時交易回滾，檔案也要刪掉，不留孤兒檔。
    stored_keys = [
        asset.storage_key,
        *(await db.scalars(select(MediaVariant.storage_key).where(MediaVariant.media_id == asset.id))),
    ]
    try:
        # 不記原始檔名：家長或孩子的名字常常直接寫在檔名裡。
        await audit_service.log_action(
            db,
            actor_user_id=current_user.id,
            action="media.upload",
            target_type="media_asset",
            target_id=str(asset.id),
            campus_key=asset.campus_key,
            metadata=_media_audit(asset),
        )
        await db.commit()
    except BaseException:
        await db.rollback()
        await service.delete_stored_files(storage, stored_keys)
        raise
    await db.refresh(asset, attribute_names=["variants", "usages"])
    return await _asset_out(db, request, asset)


@router.get("/{media_id}", response_model=MediaAssetOut)
async def get_media(
    media_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    asset = await _get_owned_asset(db, current_user, media_id)
    return await _asset_out(db, request, asset)


@router.get("/{media_id}/usages", response_model=MediaUsagesOut)
async def get_media_usages(
    media_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaUsagesOut:
    """用在哪裡（規格 L327）：草稿、官網、排程各是哪個內容項的哪一版、哪個
    欄位；只剩舊版本在用的另列。批次替換前的影響範圍也看這裡。"""
    await _get_owned_asset(db, current_user, media_id)
    found = await media_references.find_references(db, media_id)
    return usages_out(media_id, found, current_user)


@router.patch("/{media_id}", response_model=MediaAssetOut)
async def update_media(
    media_id: uuid.UUID,
    payload: MediaUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    """圖片與影片都能補說明、圖說、來源、授權與標籤（規格 L138）。"""
    asset = await _get_owned_asset(db, current_user, media_id)
    _require_media_manage(current_user, asset.campus_key)
    # 鎖列後重讀 version：兩個人同時存檔時後到的一方會等前一方提交，
    # 再看到新的 version 而被擋下，不會悄悄蓋掉前一個人改的說明。
    await db.refresh(asset, attribute_names=["version"], with_for_update=True)
    if asset.version != payload.expected_version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "MEDIA_VERSION_CONFLICT",
                "message": "這個素材的說明剛被其他人修改，請重新載入後再編輯",
                "current_version": asset.version,
            },
        )
    changed = []
    for field, value in payload.model_dump(exclude_unset=True, exclude={"expected_version"}).items():
        if getattr(asset, field) != value:
            changed.append(field)
        setattr(asset, field, value)
    if _LIVE_FIELDS.intersection(changed) and await service.is_referenced_by_current_release(db, asset.id):
        # 替代文字與裁切焦點會直接出現在公開官網（service.public_media），線上版本正在用的素材改這幾欄
        # 等於不經審核就改了官網：內容編輯只能送審，所以要有發布權限（2026-11-11 資安稽核）。
        if not _can_publish_for(current_user, asset.campus_key):
            await db.rollback()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "MEDIA_LIVE_NEEDS_PUBLISH",
                    "message": "這個素材正在官網上使用，替代文字與焦點要由有發布權限的同事修改",
                },
            )
    if changed:
        asset.version += 1
        # 只記改了哪些欄位；說明與圖說是自由文字，不抄進稽核。
        await audit_service.log_action(
            db,
            actor_user_id=current_user.id,
            action="media.update",
            target_type="media_asset",
            target_id=str(asset.id),
            campus_key=asset.campus_key,
            metadata={"fields": sorted(changed)},
        )
    await db.commit()
    await db.refresh(asset, attribute_names=["variants", "usages"])
    return await _asset_out(db, request, asset)


async def _archive(
    media_id: uuid.UUID, request: Request, user: User, db: AsyncSession, archived: bool
) -> MediaAssetOut:
    asset = await _get_owned_asset(db, user, media_id)
    _require_media_manage(user, asset.campus_key)
    if asset.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MEDIA_DELETED", "message": "這個素材已刪除（待清理），先復原才能封存"},
        )
    try:
        await service.set_archived(db, asset, archived, actor_id=user.id)
    except service.MediaInUse as exc:
        # 先組好錯誤再回滾：回滾會讓 user 過期，之後再讀校區範圍會觸發 lazy load。
        error = _in_use(exc, media_id, user, archiving=True)
        await db.rollback()
        raise error from exc
    await db.commit()
    await db.refresh(asset, attribute_names=["variants", "usages"])
    return await _asset_out(db, request, asset)


@router.post("/{media_id}/archive", response_model=MediaAssetOut)
async def archive_media(
    media_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    """封存（規格 L143）：沒被草稿、官網或排程用到的素材從素材庫與選圖器收起來，
    檔案保留，舊版本照樣能還原。"""
    return await _archive(media_id, request, current_user, db, True)


@router.post("/{media_id}/unarchive", response_model=MediaAssetOut)
async def unarchive_media(
    media_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    return await _archive(media_id, request, current_user, db, False)


@router.post("/{media_id}/restore", response_model=MediaAssetOut)
async def restore_media(
    media_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    """把待清理的素材救回來（清理工作執行之前都可以）。"""
    asset = await _get_owned_asset(db, current_user, media_id)
    _require_media_manage(current_user, asset.campus_key)
    if asset.deleted_at is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MEDIA_NOT_DELETED", "message": "這個素材沒有被刪除"},
        )
    await service.restore_deleted(db, asset, actor_id=current_user.id)
    await db.commit()
    await db.refresh(asset, attribute_names=["variants", "usages"])
    return await _asset_out(db, request, asset)


@router.delete("/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(
    media_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> None:
    """刪除＝標記待清理（規格 L322-327）。檔案過 media_purge_delay_days 天才由
    定期工作刪掉，期間可以 POST .../restore 復原。任何一版內容（含可還原的
    舊版本與排程）還在用就回 409 並列出引用處。"""
    asset = await _get_owned_asset(db, current_user, media_id)
    _require_media_manage(current_user, asset.campus_key)
    if asset.deleted_at is not None:
        return
    try:
        await service.mark_deleted(db, asset, actor_id=current_user.id)
    except service.MediaInUse as exc:
        error = _in_use(exc, media_id, current_user)
        await db.rollback()
        raise error from exc
    await db.commit()


@router.post("/{media_id}/retry", response_model=MediaAssetOut)
async def retry_media_processing(
    media_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    """處理失敗的影片重新排入背景轉檔（原檔還在，不必重傳）。"""
    asset = await _get_owned_asset(db, current_user, media_id)
    _require_media_manage(current_user, asset.campus_key)
    if asset.kind != MediaKind.VIDEO or asset.status != MediaStatus.FAILED or asset.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MEDIA_NOT_RETRYABLE", "message": "只有處理失敗的影片可以重新處理"},
        )
    try:
        job = await media_jobs.retry(db, asset, actor_id=current_user.id)
    except media_jobs.JobAlreadyActive as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MEDIA_ALREADY_PROCESSING", "message": "這支影片已經在處理了"},
        ) from exc
    if request.app.state.settings.media_video_processing_mode == "inline":
        await media_jobs.process_now(
            db,
            service.get_storage(request.app.state.settings),
            asset,
            job,
            quota_bytes=request.app.state.settings.media_quota_bytes_per_campus,
        )
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="media.retry",
        target_type="media_asset",
        target_id=str(asset.id),
        campus_key=asset.campus_key,
        metadata=_media_audit(asset),
    )
    await db.commit()
    await db.refresh(asset, attribute_names=["variants", "usages"])
    return await _asset_out(db, request, asset)


@router.post("/{media_id}/replace", response_model=MediaAssetOut, status_code=status.HTTP_201_CREATED)
async def replace_media(
    media_id: uuid.UUID,
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> MediaAssetOut:
    """上傳新檔案成為新素材（新 id，沿用舊素材的說明與標籤），舊素材不動。
    要讓內容改用新素材，接著呼叫 .../replace-references。"""
    old_asset = await _get_owned_asset(db, current_user, media_id)
    _require_media_manage(current_user, old_asset.campus_key)
    if old_asset.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "MEDIA_DELETED", "message": "這個素材已刪除（待清理），先復原才能替換"},
        )
    source_path, _ = await _receive_upload(file, _max_bytes(request, old_asset.kind))
    storage = service.get_storage(request.app.state.settings)
    try:
        new_asset = await service.replace_media_asset(
            db,
            storage,
            old_asset,
            source_path=source_path,
            original_filename=file.filename or "unnamed",
            created_by=current_user.id,
            quota_bytes=request.app.state.settings.media_quota_bytes_per_campus,
            video_processing=request.app.state.settings.media_video_processing_mode,
        )
    except service.MediaQuotaExceeded as exc:
        await db.rollback()
        raise _quota_exceeded() from exc
    except service.MediaBusy as exc:
        await db.rollback()
        raise _media_busy() from exc
    except MediaValidationError as exc:
        await db.rollback()
        raise _media_error(exc) from exc
    finally:
        source_path.unlink(missing_ok=True)
    await audit_service.log_action(
        db,
        actor_user_id=current_user.id,
        action="media.replace",
        target_type="media_asset",
        target_id=str(new_asset.id),
        campus_key=new_asset.campus_key,
        metadata={"replaces_media_id": str(old_asset.id), **_media_audit(new_asset)},
    )
    await db.commit()
    await db.refresh(new_asset, attribute_names=["variants", "usages"])
    return await _asset_out(db, request, new_asset)


@router.get("/{media_id}/file")
async def get_media_file(
    media_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> Response:
    asset = await _get_owned_asset(db, current_user, media_id)
    await _release_db(db)
    storage = service.get_storage(request.app.state.settings)
    return await _file_response(storage, request, asset, {"Cache-Control": "private, no-store"})


@router.get("/{media_id}/variants/{variant}")
async def get_media_variant(
    media_id: uuid.UUID,
    variant: VariantName,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db_session),
) -> Response:
    """素材庫列表、選圖器用的縮圖與影片 poster（規格 L139）。權限同原檔。
    衍生檔一旦產生就不會變（替換素材是新的 id），可以讓瀏覽器私有快取。"""
    asset = await _get_owned_asset(db, current_user, media_id)
    await _release_db(db)
    storage = service.get_storage(request.app.state.settings)
    return await _file_response(
        storage, request, _variant(asset, variant), {"Cache-Control": "private, max-age=86400"}
    )


async def _admin_can_preview(db: AsyncSession, session_token: str | None, asset: MediaAsset) -> bool:
    if session_token is None:
        return False
    session = await get_session_by_token(db, session_token)
    if session is None:
        return False
    result = await db.execute(
        select(User).options(selectinload(User.campus_scopes)).where(User.id == session.user_id)
    )
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        return False
    try:
        require_scope(
            user, "media.read", campus_keys=[asset.campus_key] if asset.campus_key else None
        )
    except (CapabilityDenied, ScopeDenied):
        return False
    return True


async def _public_asset(
    db: AsyncSession, media_id: uuid.UUID, session_token: str | None
) -> tuple[MediaAsset, dict[str, str]]:
    """公開讀檔的權限（原檔與衍生檔共用）：目前線上 release 有引用的 ready
    素材給所有人並允許長快取；其餘只給有權限的後台 session（草稿預覽），
    不給共用快取。回傳 (素材, 快取標頭)，都不符合時 404。"""
    result = await db.execute(
        select(MediaAsset).options(selectinload(MediaAsset.variants)).where(MediaAsset.id == media_id)
    )
    asset = result.scalar_one_or_none()
    if asset is None or asset.status != MediaStatus.READY or asset.deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個素材")
    if media_id in await service.current_release_media_ids(db):
        return asset, {"Cache-Control": "public, max-age=31536000, immutable"}
    if await _admin_can_preview(db, session_token, asset):
        return asset, {"Cache-Control": "private, no-store"}
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="找不到這個素材")


@public_router.get("/{media_id}/file")
async def get_public_media_file(
    media_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db_session),
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> Response:
    asset, headers = await _public_asset(db, media_id, session_token)
    await _release_db(db)
    storage = service.get_storage(request.app.state.settings)
    # content_type 來自實際解碼結果（jpeg/png/webp/mp4，另有舊的 gif），
    # _file_response 仍明確關掉瀏覽器的 MIME 嗅探。
    return await _file_response(storage, request, asset, headers)


@public_router.get("/{media_id}/variants/{variant}")
async def get_public_media_variant(
    media_id: uuid.UUID,
    variant: VariantName,
    request: Request,
    db: AsyncSession = Depends(get_db_session),
    session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
) -> Response:
    """官網的縮圖、大圖（srcset）與影片 poster；誰拿得到跟原檔完全相同。"""
    asset, headers = await _public_asset(db, media_id, session_token)
    await _release_db(db)
    storage = service.get_storage(request.app.state.settings)
    return await _file_response(storage, request, _variant(asset, variant), headers)

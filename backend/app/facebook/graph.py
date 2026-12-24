"""Meta Graph API 的最小用法：換 Page token、讀粉專貼文與粉專連結的 Instagram 貼文、下載貼文照片與影片、
讀粉專即時表單的名單、讀廣告帳號各活動的花費。

token 只放在 Authorization header 送給 graph.facebook.com，不放網址（httpx 的 INFO 紀錄會印完整
網址，2026-11-10 本機實測曾因此把 token 寫進 log），也不寫進任何例外訊息：
GraphError 只帶 HTTP 狀態與 Meta 的錯誤代碼（docs/specs/2026-10-28-facebook-news-sync-design.md §4）。
Instagram 與即時表單名單都用同一把 Page token（docs/specs/2026-11-12-external-integrations-design.md §2、
docs/specs/2026-11-26-meta-lead-inbox-design.md）。"""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from app.config import Settings

GRAPH_HOST = "graph.facebook.com"
# 不帶任何帳號或信箱（外部請求不帶使用者身分）。
USER_AGENT = "Mozilla/5.0 (compatible; ivy-website-facebook-sync/1.0)"
# attachments 只為了影片貼文（含 Reel）的影片檔網址；這種貼文的 full_picture 是影片的某一格。
POST_FIELDS = "id,message,created_time,permalink_url,full_picture,attachments{media_type,media{source}}"
POST_LIMIT = 25
# Instagram：照片貼文的 media_url 是照片；影片（含 Reels）的 media_url 是影片檔、thumbnail_url 是封面；
# 相簿（CAROUSEL_ALBUM）取 children 裡第一張圖片。
INSTAGRAM_MEDIA_FIELDS = (
    "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,"
    "children{media_type,media_url,thumbnail_url}"
)
# 缺少權限時 Graph 回的錯誤代碼：10＝權限被拒、200＝缺少需要的權限（例如 instagram_basic）。
PERMISSION_ERROR_CODES = (10, 200)
# Instagram 的帳號與貼文 ID 是純數字；ID 會放進網址路徑，格式不對就當沒有。
_INSTAGRAM_ID = re.compile(r"[0-9A-Za-z_-]{1,40}")
# Graph 回應很小；超過就當異常，不整包讀進記憶體。
_MAX_JSON_BYTES = 2 * 1024 * 1024
_TIMEOUT = httpx.Timeout(20.0, connect=10.0)


class GraphError(Exception):
    """對外只說得出「哪一步、HTTP 幾號、Meta 錯誤代碼」。"""

    def __init__(self, step: str, *, status: int | None = None, code: int | None = None, reason: str | None = None):
        self.step = step
        self.status = status
        self.code = code
        self.reason = reason
        details = [
            *([f"HTTP {status}"] if status is not None else []),
            *([f"code {code}"] if code is not None else []),
            *([reason] if reason else []),
        ]
        super().__init__(f"{step}（{'、'.join(details)}）" if details else step)


class DownloadError(Exception):
    """下載貼文照片或影片失敗；code 是 FACEBOOK_PICTURE_* 或 FACEBOOK_VIDEO_*（Instagram 貼文也用這組），
    結尾是 UNTRUSTED（不是 Meta 的 CDN）、EXPIRED（連結過期，重新同步就好）、UNSUPPORTED（格式不收）、
    TOO_LARGE（超過上限）或 FAILED（其他，可重試）。"""

    def __init__(self, code: str, message: str):
        self.code = code
        self.message = message
        super().__init__(message)


@dataclass(frozen=True)
class GraphPost:
    post_id: str
    message: str | None
    posted_at: datetime
    permalink_url: str | None
    picture_url: str | None
    video_url: str | None = None
    # 貼文來自哪裡（facebook_page_posts.source）；Instagram 的 post_id 另外加 ig_ 前綴。
    source: str = "facebook"


async def _require_https(request: httpx.Request) -> None:
    if request.url.scheme != "https":
        raise httpx.UnsupportedProtocol("只允許 https")


def new_client(transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    # 不跟隨轉址：Graph 不會轉址，照片若被轉到別的主機也不跟（見 is_meta_cdn）。
    return httpx.AsyncClient(
        timeout=_TIMEOUT,
        headers={"User-Agent": USER_AGENT},
        follow_redirects=False,
        event_hooks={"request": [_require_https]},
        transport=transport,
    )


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _proof_params(settings: Settings, token: str) -> dict[str, str]:
    """appsecret_proof 是 token 的 HMAC，推不回 token，可以放網址。"""
    if not settings.facebook_app_secret:
        return {}
    return {"appsecret_proof": hmac.new(settings.facebook_app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()}


async def _get_json(client: httpx.AsyncClient, step: str, url: str, params: dict[str, str], token: str) -> dict:
    try:
        response = await client.get(url, params=params, headers=_auth_headers(token))
    except httpx.HTTPError as exc:
        raise GraphError(step, reason=type(exc).__name__) from None
    return _json_or_error(step, response)


async def _post_form_json(client: httpx.AsyncClient, step: str, url: str, form: dict[str, str], token: str) -> dict:
    """參數放在表單本文送出。用在參數本身就是權杖的查詢（debug_token）：放網址會被 httpx 的 INFO 紀錄印出來。
    Graph 的讀取可以用 POST 加 method=GET 送。"""
    try:
        response = await client.post(url, data={**form, "method": "GET"}, headers=_auth_headers(token))
    except httpx.HTTPError as exc:
        raise GraphError(step, reason=type(exc).__name__) from None
    return _json_or_error(step, response)


# 資料庫存不了的字：PostgreSQL 文字欄位不收 NUL、UTF-8 編不出落單的代理字元（JSON 的 \u0000、\ud83d）。
# 其他控制字元一起拿掉，只留定位、換行、歸位。
_UNSTORABLE = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]")


def _storable(value: object) -> object:
    """把整份回應裡的字串去掉資料庫存不了的字（2026-12-24）：在入口做一次，貼文、名單、活動名稱都涵蓋；
    原本一則貼文夾一個 NUL，寫入時整輪同步中斷，其他校也停住。"""
    if isinstance(value, str):
        return _UNSTORABLE.sub("", value)
    if isinstance(value, list):
        return [_storable(item) for item in value]
    if isinstance(value, dict):
        return {key: _storable(item) for key, item in value.items()}
    return value


def _json_or_error(step: str, response: httpx.Response) -> dict:
    body = response.content[:_MAX_JSON_BYTES + 1]
    if len(body) > _MAX_JSON_BYTES:
        raise GraphError(step, status=response.status_code, reason="回應過大")
    try:
        data = response.json()
    except ValueError:
        raise GraphError(step, status=response.status_code, reason="回應不是 JSON") from None
    if response.status_code != 200 or not isinstance(data, dict):
        code = None
        if isinstance(data, dict) and isinstance(data.get("error"), dict):
            raw = data["error"].get("code")
            code = raw if isinstance(raw, int) else None
        raise GraphError(step, status=response.status_code, code=code)
    return _storable(data)  # type: ignore[return-value]


def _graph_url(settings: Settings, path: str) -> str:
    return f"https://{GRAPH_HOST}/{settings.facebook_graph_version}/{path}"


async def page_token(
    client: httpx.AsyncClient, settings: Settings, page_id: str, campus_key: str | None = None
) -> str:
    """系統使用者 token 換成這個粉專的 Page token。設定的本來就是 Page token 時，
    Graph 會回同一個粉專的 token（2026-11-10 v27.0 實測）；沒回就沿用原本的。
    campus_key：這校有自己的 token（WEBSITE_FACEBOOK_<校>_ACCESS_TOKEN，2026-11-26）就用它，沒有用共用的。"""
    base = settings.facebook_token_for(campus_key)
    assert base
    data = await _get_json(
        client, "取得粉專權杖", _graph_url(settings, page_id),
        {"fields": "access_token", **_proof_params(settings, base)},
        base,
    )
    token = data.get("access_token")
    return token if isinstance(token, str) and token else base


def _parse_time(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        # Graph 的格式是 2026-10-27T08:30:00+0000。
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%S%z")
    except ValueError:
        return None


def _https_or_none(value: object, limit: int) -> str | None:
    if not isinstance(value, str) or len(value) > limit:
        return None
    parts = urlsplit(value)
    return value if parts.scheme == "https" and parts.hostname else None


def _video_source(row: dict) -> str | None:
    """影片貼文第一個影片附件的檔案網址。相簿裡夾的影片（subattachments）不取。"""
    attachments = row.get("attachments")
    items = attachments.get("data") if isinstance(attachments, dict) else None
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and item.get("media_type") == "video":
            media = item.get("media")
            return _https_or_none(media.get("source"), 4000) if isinstance(media, dict) else None
    return None


async def page_posts(client: httpx.AsyncClient, settings: Settings, page_id: str, token: str) -> list[GraphPost]:
    data = await _get_json(
        client, "讀取貼文", _graph_url(settings, f"{page_id}/published_posts"),
        {"fields": POST_FIELDS, "limit": str(POST_LIMIT), **_proof_params(settings, token)},
        token,
    )
    rows = data.get("data")
    if not isinstance(rows, list):
        raise GraphError("讀取貼文", status=200, reason="格式不對")
    posts: list[GraphPost] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        post_id, posted_at = row.get("id"), _parse_time(row.get("created_time"))
        if not isinstance(post_id, str) or not 0 < len(post_id) <= 64 or posted_at is None:
            continue
        message = row.get("message") if isinstance(row.get("message"), str) else None
        picture = _https_or_none(row.get("full_picture"), 4000)
        # 沒字也沒照片（例如只換封面）的貼文不當消息候選。
        if not (message and message.strip()) and picture is None:
            continue
        posts.append(GraphPost(
            post_id=post_id,
            message=message,
            posted_at=posted_at,
            permalink_url=_https_or_none(row.get("permalink_url"), 500),
            picture_url=picture,
            video_url=_video_source(row),
        ))
    return posts


def _first_https(*values: object) -> str | None:
    """第一個合法的 https 網址。"""
    return next((url for value in values if (url := _https_or_none(value, 4000)) is not None), None)


def _instagram_media(row: dict) -> tuple[str | None, str | None]:
    """回 (照片網址, 影片網址)。相簿只取第一張圖片（全是影片時退而用第一支影片的封面），不取相簿裡的影片。"""
    media_type = row.get("media_type")
    if media_type == "IMAGE":
        return _first_https(row.get("media_url")), None
    if media_type == "VIDEO":
        return _first_https(row.get("thumbnail_url")), _first_https(row.get("media_url"))
    if media_type == "CAROUSEL_ALBUM":
        children = row.get("children")
        items = children.get("data") if isinstance(children, dict) else None
        kids = [item for item in items if isinstance(item, dict)] if isinstance(items, list) else []
        image = next((url for kid in kids if kid.get("media_type") == "IMAGE" and (url := _first_https(kid.get("media_url")))), None)
        return image or _first_https(*(kid.get("thumbnail_url") for kid in kids)), None
    return None, None


async def instagram_account(client: httpx.AsyncClient, settings: Settings, page_id: str, token: str) -> str | None:
    """粉專連結的 Instagram 專業帳號 ID；沒連結回 None。缺權限時 Graph 回錯誤（GraphError，code 10／200）。"""
    data = await _get_json(
        client, "取得 Instagram 帳號", _graph_url(settings, page_id),
        {"fields": "instagram_business_account", **_proof_params(settings, token)}, token,
    )
    account = data.get("instagram_business_account")
    account_id = account.get("id") if isinstance(account, dict) else None
    return account_id if isinstance(account_id, str) and _INSTAGRAM_ID.fullmatch(account_id) else None


async def instagram_media(
    client: httpx.AsyncClient, settings: Settings, ig_user_id: str, token: str
) -> list[GraphPost]:
    """該 Instagram 帳號最近 25 則貼文，轉成跟粉專貼文同一個形狀（post_id 加 ig_ 前綴避免撞號）。"""
    data = await _get_json(
        client, "讀取 Instagram 貼文", _graph_url(settings, f"{ig_user_id}/media"),
        {"fields": INSTAGRAM_MEDIA_FIELDS, "limit": str(POST_LIMIT), **_proof_params(settings, token)},
        token,
    )
    rows = data.get("data")
    if not isinstance(rows, list):
        raise GraphError("讀取 Instagram 貼文", status=200, reason="格式不對")
    posts: list[GraphPost] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        media_id, posted_at = row.get("id"), _parse_time(row.get("timestamp"))
        if not isinstance(media_id, str) or not _INSTAGRAM_ID.fullmatch(media_id) or posted_at is None:
            continue
        message = row.get("caption") if isinstance(row.get("caption"), str) else None
        picture, video = _instagram_media(row)
        # 沒字也沒照片的貼文不當消息候選（跟粉專貼文同一條規則）。
        if not (message and message.strip()) and picture is None:
            continue
        posts.append(GraphPost(
            post_id=f"ig_{media_id}",
            message=message,
            posted_at=posted_at,
            permalink_url=_https_or_none(row.get("permalink"), 500),
            picture_url=picture,
            video_url=video,
            source="instagram",
        ))
    return posts


# ── 即時表單名單（docs/specs/2026-11-26-meta-lead-inbox-design.md）──────────────────────────
# token 要有 leads_retrieval（讀名單）與 pages_manage_ads（讀表單清單）。

LEADGEN_FORM_FIELDS = "id,name"
LEAD_FIELDS = "id,created_time,field_data,form_id,ad_id,campaign_id,platform,is_organic"
_PAGE_LIMIT = 100
# 表單、名單、廣告、行銷活動的 ID 都是純數字；ID 會放進網址路徑，格式不對就當沒有。
_GRAPH_ID = re.compile(r"[0-9]{1,32}")
_MAX_LEAD_FIELDS = 30
_MAX_FIELD_NAME = 200
_MAX_FIELD_ANSWER = 500


@dataclass(frozen=True)
class GraphLeadForm:
    form_id: str
    name: str | None


@dataclass(frozen=True)
class GraphLead:
    lead_id: str
    form_id: str
    created_at: datetime
    # field_data 照原順序：(欄位名稱, 回答)；多選的回答用「、」接起來。
    fields: tuple[tuple[str, str], ...]
    ad_id: str | None = None
    campaign_id: str | None = None
    platform: str | None = None
    is_organic: bool | None = None


def _graph_id(value: object) -> str | None:
    return value if isinstance(value, str) and _GRAPH_ID.fullmatch(value) else None


async def _paged_rows(
    client: httpx.AsyncClient, settings: Settings, step: str, path: str, params: dict[str, str], token: str,
    max_rows: int, after: str | None = None,
) -> tuple[list[dict], str | None]:
    """跟著 paging.cursors.after 往下讀，到沒有下一頁或讀滿 max_rows 為止；after 有給就從那一頁接著讀。
    回 (列, 還沒讀的下一頁)，讀完了第二個是 None。不用回應裡 paging.next 的完整網址：
    那個網址可能帶 token，而且會把請求送去回應指定的地方。"""
    rows: list[dict] = []
    while len(rows) < max_rows:
        page = {
            **params,
            "limit": str(min(_PAGE_LIMIT, max_rows - len(rows))),
            **({"after": after} if after else {}),
            **_proof_params(settings, token),
        }
        data = await _get_json(client, step, _graph_url(settings, path), page, token)
        batch = data.get("data")
        if not isinstance(batch, list):
            raise GraphError(step, status=200, reason="格式不對")
        rows += [row for row in batch if isinstance(row, dict)]
        paging = data.get("paging")
        cursors = paging.get("cursors") if isinstance(paging, dict) else None
        next_after = cursors.get("after") if isinstance(cursors, dict) else None
        has_next = isinstance(paging, dict) and bool(paging.get("next"))
        if not (has_next and isinstance(next_after, str) and next_after and next_after != after):
            return rows[:max_rows], None
        after = next_after
    return rows[:max_rows], after


async def leadgen_forms(client: httpx.AsyncClient, settings: Settings, page_id: str, token: str) -> list[GraphLeadForm]:
    """粉專的即時表單清單（Graph 預設回的那些；名單逐張表單讀）。"""
    rows, _ = await _paged_rows(
        client, settings, "讀取即時表單", f"{page_id}/leadgen_forms", {"fields": LEADGEN_FORM_FIELDS}, token, 500
    )
    forms: list[GraphLeadForm] = []
    for row in rows:
        form_id = _graph_id(row.get("id"))
        if form_id is None:
            continue
        name = row.get("name")
        forms.append(GraphLeadForm(form_id, name[:200] if isinstance(name, str) and name.strip() else None))
    return forms


def _field_data(raw: object) -> tuple[tuple[str, str], ...]:
    """[{"name": ..., "values": [...]}] → ((名稱, 回答), ...)；格式不對的欄位略過，長度截斷。"""
    fields: list[tuple[str, str]] = []
    for item in raw if isinstance(raw, list) else []:
        if len(fields) >= _MAX_LEAD_FIELDS:
            break
        if not isinstance(item, dict) or not isinstance(item.get("name"), str):
            continue
        values = item.get("values")
        answers = [value.strip() for value in values if isinstance(value, str) and value.strip()] if isinstance(values, list) else []
        name = item["name"].strip()[:_MAX_FIELD_NAME]
        if name:
            fields.append((name, "、".join(answers)[:_MAX_FIELD_ANSWER]))
    return tuple(fields)


async def form_leads(
    client: httpx.AsyncClient, settings: Settings, form_id: str, token: str, *, since: datetime | None, max_rows: int,
    after: str | None = None,
) -> tuple[list[GraphLead], str | None]:
    """這張表單在 since 之後收到的名單（since 是 None 就是全部，Meta 只留 90 天）。
    回 (名單, 還沒讀的下一頁)；讀滿 max_rows 還有剩時第二個有值，下一輪帶回來當 after 接著讀。"""
    params = {"fields": LEAD_FIELDS}
    if since is not None:
        params["filtering"] = json.dumps(
            [{"field": "time_created", "operator": "GREATER_THAN", "value": int(since.timestamp())}]
        )
    rows, next_page = await _paged_rows(client, settings, "讀取名單", f"{form_id}/leads", params, token, max_rows, after)
    leads: list[GraphLead] = []
    for row in rows:
        lead_id, created_at = _graph_id(row.get("id")), _parse_time(row.get("created_time"))
        if lead_id is None or created_at is None:
            continue
        platform = row.get("platform")
        is_organic = row.get("is_organic")
        leads.append(GraphLead(
            lead_id=lead_id,
            form_id=form_id,
            created_at=created_at,
            fields=_field_data(row.get("field_data")),
            ad_id=_graph_id(row.get("ad_id")),
            campaign_id=_graph_id(row.get("campaign_id")),
            platform=platform[:16] if isinstance(platform, str) and platform else None,
            is_organic=is_organic if isinstance(is_organic, bool) else None,
        ))
    return leads, next_page


# 貼文照片與影片的下載白名單：Facebook 的 fbcdn.net，Instagram 的 cdninstagram.com（有些 Instagram
# 檔案也在 fbcdn.net）。只接受這兩個網域本身與它的子網域，不認「結尾剛好一樣」的別人網域。
_META_CDN_DOMAINS = ("fbcdn.net", "cdninstagram.com")


def is_meta_cdn(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    return (
        parts.scheme == "https"
        and parts.username is None
        and any(host == domain or host.endswith(f".{domain}") for domain in _META_CDN_DOMAINS)
    )


@dataclass(frozen=True)
class _DownloadKind:
    code: str
    noun: str
    host_noun: str
    types: frozenset[str]


_PICTURE = _DownloadKind("FACEBOOK_PICTURE", "照片", "圖片", frozenset({"image/jpeg", "image/png", "image/webp"}))
_VIDEO = _DownloadKind("FACEBOOK_VIDEO", "影片", "影片", frozenset({"video/mp4"}))


async def _download(
    client: httpx.AsyncClient, url: str, max_bytes: int, kind: _DownloadKind, write: Callable[[bytes], Awaitable[object]]
) -> str:
    """把檔案逐塊交給 write，回 content-type。只收 Meta CDN（Facebook、Instagram）、不跟轉址、超過上限中止。
    網址過期時 CDN 回 403／404／410，對應 <code>_EXPIRED。"""
    if not is_meta_cdn(url):
        raise DownloadError(f"{kind.code}_UNTRUSTED", f"{kind.noun}網址不是 Facebook 或 Instagram 的{kind.host_noun}主機")
    try:
        async with client.stream("GET", url) as response:
            if response.status_code in (403, 404, 410):
                raise DownloadError(f"{kind.code}_EXPIRED", f"{kind.noun}連結已過期，請先按「立即同步」再試一次")
            if response.status_code != 200:
                raise DownloadError(f"{kind.code}_FAILED", f"下載{kind.noun}失敗（HTTP {response.status_code}）")
            content_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
            if content_type not in kind.types:
                raise DownloadError(f"{kind.code}_UNSUPPORTED", f"{kind.noun}格式不支援")
            size = 0
            async for chunk in response.aiter_bytes():
                size += len(chunk)
                if size > max_bytes:
                    raise DownloadError(f"{kind.code}_TOO_LARGE", f"{kind.noun}超過上傳上限")
                await write(chunk)
    except httpx.HTTPError as exc:
        raise DownloadError(f"{kind.code}_FAILED", f"下載{kind.noun}失敗（{type(exc).__name__}）") from None
    return content_type


async def download_picture(client: httpx.AsyncClient, url: str, max_bytes: int) -> tuple[bytes, str]:
    """下載貼文照片，回 (內容, content-type)。"""
    chunks: list[bytes] = []

    async def keep(chunk: bytes) -> None:
        chunks.append(chunk)

    content_type = await _download(client, url, max_bytes, _PICTURE, keep)
    return b"".join(chunks), content_type


async def download_video(client: httpx.AsyncClient, url: str, max_bytes: int, target: Path) -> None:
    """下載貼文影片（mp4）寫進 target，不整份進記憶體；失敗時 target 的內容不能用，呼叫端負責刪檔。"""
    with target.open("wb") as out:

        async def write(chunk: bytes) -> None:
            await asyncio.to_thread(out.write, chunk)

        await _download(client, url, max_bytes, _VIDEO, write)


# ── 廣告活動的花費（docs/specs/2026-11-29-meta-ad-campaigns-design.md）────────────────────────────
# 用另一把權杖（settings.meta_ads_access_token，用戶或系統用戶權杖、要有 ads_read）；粉專權杖讀不到這些。

AD_ACCOUNT_FIELDS = "name,currency,timezone_name"
AD_CAMPAIGN_FIELDS = "id,name,objective,effective_status,start_time,stop_time,created_time"
AD_INSIGHT_FIELDS = "campaign_id,campaign_name,spend,impressions,inline_link_clicks,actions"
# 名單型廣告（即時表單）的名單數在 actions 裡；兩個都有時取前面那個（Meta 上收到的名單），
# 後面的 lead 是所有名單事件的總和（含網站像素回報的）。
_LEAD_ACTION_TYPES = ("onsite_conversion.lead_grouped", "lead")
_MAX_CAMPAIGNS = 1000
_MAX_INSIGHT_ROWS = 20000
_MAX_SPEND = Decimal("100000000")


@dataclass(frozen=True)
class GraphTokenInfo:
    # USER、SYSTEM_USER、PAGE…
    kind: str | None
    # None＝不會到期（系統用戶權杖）。
    expires_at: datetime | None
    data_access_expires_at: datetime | None
    scopes: tuple[str, ...]


@dataclass(frozen=True)
class GraphAdAccount:
    account_id: str
    name: str | None
    currency: str | None
    timezone_name: str | None


@dataclass(frozen=True)
class GraphAdCampaign:
    campaign_id: str
    name: str
    objective: str | None = None
    status: str | None = None
    start_time: datetime | None = None
    stop_time: datetime | None = None
    created_time: datetime | None = None


@dataclass(frozen=True)
class GraphAdInsight:
    """一個活動一天的數字；day 是廣告帳號時區的日期。"""

    campaign_id: str
    campaign_name: str | None
    day: date
    spend: Decimal
    impressions: int
    link_clicks: int
    leads: int


def _epoch(value: object) -> datetime | None:
    return datetime.fromtimestamp(value, tz=timezone.utc) if isinstance(value, int) and value > 0 else None


def _text(value: object, limit: int) -> str | None:
    return value.strip()[:limit] if isinstance(value, str) and value.strip() else None


def _count(value: object) -> int:
    """Graph 的數字多半是字串（"1234"）；不是非負整數就當 0。"""
    try:
        number = int(str(value))
    except (TypeError, ValueError):
        return 0
    return number if 0 <= number < 2**31 else 0


def _money(value: object) -> Decimal:
    try:
        amount = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return Decimal(0)
    return amount.quantize(Decimal("0.01")) if amount.is_finite() and 0 <= amount <= _MAX_SPEND else Decimal(0)


def _lead_actions(raw: object) -> int:
    values: dict[str, int] = {}
    for item in raw if isinstance(raw, list) else []:
        if isinstance(item, dict) and item.get("action_type") in _LEAD_ACTION_TYPES:
            values[item["action_type"]] = _count(item.get("value"))
    return next((values[kind] for kind in _LEAD_ACTION_TYPES if kind in values), 0)


async def token_info(
    client: httpx.AsyncClient, settings: Settings, token: str, *, caller: str | None = None
) -> GraphTokenInfo:
    """這把權杖的類型、到期時間與權限（debug_token）。input_token 就是權杖，不能放網址。
    caller：用哪一把去查，沒給就用權杖自己查自己。Meta 文件只接受 App 權杖或同一個 App 開發者的用戶權杖當 caller，
    沒有提到粉專權杖，所以查粉專權杖時要盡量給一把用戶權杖（facebook/sync.py access_expiries）。"""
    asker = caller or token
    data = await _post_form_json(
        client, "檢查權杖", _graph_url(settings, "debug_token"),
        {"input_token": token, **_proof_params(settings, asker)}, asker,
    )
    info = data.get("data")
    if not isinstance(info, dict):
        raise GraphError("檢查權杖", status=200, reason="格式不對")
    scopes = info.get("scopes")
    return GraphTokenInfo(
        kind=_text(info.get("type"), 32),
        expires_at=_epoch(info.get("expires_at")),
        data_access_expires_at=_epoch(info.get("data_access_expires_at")),
        scopes=tuple(scope for scope in scopes if isinstance(scope, str)) if isinstance(scopes, list) else (),
    )


async def ad_account(client: httpx.AsyncClient, settings: Settings, account_id: str, token: str) -> GraphAdAccount:
    data = await _get_json(
        client, "讀取廣告帳號", _graph_url(settings, f"act_{account_id}"),
        {"fields": AD_ACCOUNT_FIELDS, **_proof_params(settings, token)}, token,
    )
    return GraphAdAccount(
        account_id=account_id,
        name=_text(data.get("name"), 200),
        currency=_text(data.get("currency"), 8),
        timezone_name=_text(data.get("timezone_name"), 64),
    )


async def ad_campaigns(client: httpx.AsyncClient, settings: Settings, account_id: str, token: str) -> list[GraphAdCampaign]:
    """這個廣告帳號的行銷活動（Graph 預設回的那些：不含已刪除、已封存）。"""
    rows, _ = await _paged_rows(
        client, settings, "讀取廣告活動", f"act_{account_id}/campaigns", {"fields": AD_CAMPAIGN_FIELDS}, token, _MAX_CAMPAIGNS
    )
    campaigns: list[GraphAdCampaign] = []
    for row in rows:
        campaign_id = _graph_id(row.get("id"))
        if campaign_id is None:
            continue
        campaigns.append(GraphAdCampaign(
            campaign_id=campaign_id,
            name=_text(row.get("name"), 300) or campaign_id,
            objective=_text(row.get("objective"), 64),
            status=_text(row.get("effective_status"), 32),
            start_time=_parse_time(row.get("start_time")),
            stop_time=_parse_time(row.get("stop_time")),
            created_time=_parse_time(row.get("created_time")),
        ))
    return campaigns


async def campaign_insights(
    client: httpx.AsyncClient, settings: Settings, account_id: str, token: str, *, since: date, until: date
) -> list[GraphAdInsight]:
    """since～until（含頭尾，廣告帳號時區）每個活動每天的花費、曝光、連結點擊、名單數；沒投放的日子沒有列。"""
    params = {
        "level": "campaign",
        "time_increment": "1",
        "time_range": json.dumps({"since": since.isoformat(), "until": until.isoformat()}),
        "fields": AD_INSIGHT_FIELDS,
    }
    rows, _ = await _paged_rows(
        client, settings, "讀取廣告花費", f"act_{account_id}/insights", params, token, _MAX_INSIGHT_ROWS
    )
    insights: list[GraphAdInsight] = []
    for row in rows:
        campaign_id = _graph_id(row.get("campaign_id"))
        try:
            day = date.fromisoformat(row.get("date_start")) if isinstance(row.get("date_start"), str) else None
        except ValueError:
            day = None
        if campaign_id is None or day is None:
            continue
        insights.append(GraphAdInsight(
            campaign_id=campaign_id,
            campaign_name=_text(row.get("campaign_name"), 300),
            day=day,
            spend=_money(row.get("spend")),
            impressions=_count(row.get("impressions")),
            link_clicks=_count(row.get("inline_link_clicks")),
            leads=_lead_actions(row.get("actions")),
        ))
    return insights

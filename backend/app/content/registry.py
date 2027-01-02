from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field, replace
from typing import Callable

from pydantic import BaseModel

from app.common.contact_phone import checked_contact_phone
from app.content.page_schemas import AboutPagePayload, CurriculumPagePayload, EnvironmentPagePayload
from app.content.schemas import (
    AdmissionContentPayload,
    BookingContentPayload,
    CampusNewsPayload,
    CampusProfilePayload,
    CampusTourPayload,
    DayExperiencePayload,
    HomeAboutPayload,
    HomeCampusBoardPayload,
    HomeHeroPayload,
    HomeNewsPayload,
    PAGE_SEO_KEYS,
    PRIVACY_POLICY_PENDING_MARKER,
    PRIVACY_SAMPLE_MARKER,
    PrivacyPolicyPayload,
    SiteFooterPayload,
    SiteMetaPayload,
    is_scheduled_visible,
)


@dataclass(frozen=True)
class MediaRef:
    """內容裡一處素材引用：素材 id、欄位路徑（例如 `articles[2].body[0].image`）
    與那一項的標題（消息標題、場景名稱），給素材庫的「用在哪裡」與批次替換用。
    `kind` 是這個版位要的素材種類（image／video），存檔時檢查；None＝不檢查
    （2026-09-25 以前的圖片欄位）。`clip` 是影片只播其中一段時的
    （開始秒數, 結束秒數或 None），存檔時對照影片長度檢查。"""

    media_id: uuid.UUID
    path: str
    label: str | None = None
    kind: str | None = None
    clip: tuple[float, float | None] | None = None


def _media_ref(value: object, path: str, label: object = None) -> MediaRef | None:
    """`image` 欄位同時相容兩種值：舊的 fixture 素材代號字串（例如
    "campus"，不是有效 UUID，直接略過）與素材庫的媒體 UUID。只有後者
    需要建立 MediaUsage 引用保護。"""
    try:
        media_id = uuid.UUID(str(value))
    except (ValueError, AttributeError):
        return None
    return MediaRef(media_id, path, str(label) if label else None)


def _refs(candidates: list[MediaRef | None]) -> list[MediaRef]:
    return [ref for ref in candidates if ref is not None]


def _extract_campus_tour_media_refs(payload: dict) -> list[MediaRef]:
    return _refs(
        [
            _media_ref(scene.get("image", ""), f"scenes[{i}].image", scene.get("name"))
            for i, scene in enumerate(payload.get("scenes", []) or [])
            if isinstance(scene, dict)
        ]
    )


def _extract_news_media_refs(payload: dict) -> list[MediaRef]:
    """消息封面，加上結構化內文裡的圖片與影片區塊（home_news、campus_news 共用）。
    影片區塊只能放影片（kind=video）；圖片區塊沿用舊規則不檢查種類。"""
    refs: list[MediaRef | None] = []
    for i, article in enumerate(payload.get("articles", []) or []):
        if not isinstance(article, dict):
            continue
        title = article.get("title")
        refs.append(_media_ref(article.get("image", ""), f"articles[{i}].image", title))
        for j, block in enumerate(article.get("body", []) or []):
            if not isinstance(block, dict):
                continue
            if block.get("type") == "image":
                refs.append(_media_ref(block.get("image", ""), f"articles[{i}].body[{j}].image", title))
            elif block.get("type") == "video":
                ref = _media_ref(block.get("video", ""), f"articles[{i}].body[{j}].video", title)
                refs.append(replace(ref, kind="video") if ref else None)
    return _refs(refs)


def _extract_site_meta_media_refs(payload: dict) -> list[MediaRef]:
    """全站分享圖，加上各頁（page_seo）自己的分享圖。各頁的分享圖只能是圖片
    （kind=image）；路徑像 `page_seo.about.share_image`，批次替換的 set_at_path
    直接改那個字串。已發布的舊版本沒有 page_seo，也可能是壞掉的值，一律略過。"""
    share = payload.get("share_image") or ""
    refs: list[MediaRef | None] = [_media_ref(share, "share_image")] if share else []
    page_seo = payload.get("page_seo")
    if isinstance(page_seo, dict):
        for key in PAGE_SEO_KEYS:
            entry = page_seo.get(key)
            image = entry.get("share_image") if isinstance(entry, dict) else None
            ref = _media_ref(image, f"page_seo.{key}.share_image") if image else None
            refs.append(replace(ref, kind="image") if ref else None)
    return _refs(refs)


def _slot_ref(payload: dict, field_name: str, kind: str, prefix: str = "", label: object = None) -> MediaRef | None:
    """素材版位（MediaSlotPayload）的引用，路徑指到 `…media_id`，批次替換才能
    直接改那個字串。"""
    slot = payload.get(field_name)
    if not isinstance(slot, dict):
        return None
    ref = _media_ref(slot.get("media_id"), f"{prefix}{field_name}.media_id", label)
    return MediaRef(ref.media_id, ref.path, ref.label, kind) if ref else None


def _extract_home_hero_media_refs(payload: dict) -> list[MediaRef]:
    return _refs(
        [
            _slot_ref(payload, "video_desktop", "video"),
            _slot_ref(payload, "video_mobile", "video"),
            _slot_ref(payload, "poster", "image"),
            _slot_ref(payload, "fallback_image", "image"),
        ]
    )


def _extract_home_about_media_refs(payload: dict) -> list[MediaRef]:
    return _refs([_slot_ref(payload, "photo", "image")])


def _extract_day_media_refs(payload: dict) -> list[MediaRef]:
    refs = [
        _slot_ref(payload, "film_desktop", "video"),
        _slot_ref(payload, "film_mobile", "video"),
        _slot_ref(payload, "film_poster", "image"),
    ]
    for i, moment in enumerate(payload.get("moments", []) or []):
        if isinstance(moment, dict):
            refs.append(_slot_ref(moment, "photo", "image", f"moments[{i}].", moment.get("title")))
    return _refs(refs)


def _extract_campus_profile_media_refs(payload: dict) -> list[MediaRef]:
    refs = [
        _slot_ref(payload, "cover", "image"),
        _slot_ref(payload, "line_art", "image"),
        _slot_ref(payload, "line_art_colour", "image"),
    ]
    # 家長分享影片的自訂封面（路徑像 `testimonials[1].poster.media_id`）。
    for i, item in enumerate(payload.get("testimonials") or []):
        if isinstance(item, dict):
            refs.append(_slot_ref(item, "poster", "image", f"testimonials[{i}].", item.get("speaker")))
    return _refs(refs)


def _extract_home_news_media_refs(payload: dict) -> list[MediaRef]:
    refs: list[MediaRef | None] = list(_extract_news_media_refs(payload))
    for i, film in enumerate(payload.get("films") or []):
        if isinstance(film, dict):
            prefix = f"films[{i}]."
            video = _slot_ref(film, "video", "video", prefix, film.get("title"))
            if video is not None:
                end = film.get("end")
                video = replace(video, clip=(float(film.get("start") or 0), None if end is None else float(end)))
            refs.append(video)
            refs.append(_slot_ref(film, "poster", "image", prefix, film.get("title")))
    return _refs(refs)


def _list_slot_refs(payload: dict, list_name: str, label_key: str) -> list[MediaRef | None]:
    """清單每一項的 photo 版位（整頁內容用），路徑像 `directions[2].photo.media_id`。"""
    items = payload.get(list_name)
    if not isinstance(items, list):
        return []
    return [
        _slot_ref(item, "photo", "image", prefix=f"{list_name}[{index}].", label=item.get(label_key))
        for index, item in enumerate(items)
        if isinstance(item, dict)
    ]


def _extract_about_page_media_refs(payload: dict) -> list[MediaRef]:
    return _refs([_slot_ref(payload, name, "image") for name in ("hero_photo", "hero_back_photo", "hope_photo")])


def _extract_environment_page_media_refs(payload: dict) -> list[MediaRef]:
    feature = payload.get("feature")
    return _refs(
        [
            _slot_ref(payload, "hero_photo", "image"),
            _slot_ref(payload, "care_photo", "image"),
            # 主打區的照片路徑像 `feature.photo.media_id`
            _slot_ref(feature, "photo", "image", "feature.", feature.get("title")) if isinstance(feature, dict) else None,
            *_list_slot_refs(payload, "care_items", "title"),
            *_list_slot_refs(payload, "spaces", "title"),
        ]
    )


def _extract_curriculum_page_media_refs(payload: dict) -> list[MediaRef]:
    return _refs(
        [
            _slot_ref(payload, "hero_photo", "image"),
            _slot_ref(payload, "years_photo", "image"),
            *_list_slot_refs(payload, "directions", "title"),
            *_list_slot_refs(payload, "gallery", "label"),
            *_list_slot_refs(payload, "daily", "title"),
        ]
    )


_PATH_TOKEN = re.compile(r"([A-Za-z_][A-Za-z0-9_]*)|\[(\d+)\]")


def set_at_path(payload: dict, path: str, value: object) -> None:
    """把 `articles[2].body[0].image` 這種路徑指到的欄位改成 value（原地修改）。
    路徑只來自 extract_media_refs，格式固定；對不上時丟 KeyError／IndexError。"""
    tokens: list[str | int] = []
    for part in path.split("."):
        for name, index in _PATH_TOKEN.findall(part):
            tokens.append(name if name else int(index))
    target: object = payload
    for token in tokens[:-1]:
        target = target[token]  # type: ignore[index]
    target[tokens[-1]] = value  # type: ignore[index]


def _booking_publish_blocker(payload: dict) -> str | None:
    """隱私說明還留著後台帶入的示意文字時不能發布（正式條款由園方提供）。

    2026-10-02 起官網預約不用勾選同意，同意條款文字不再顯示，也不再檢查
    （2026-10-08 欄位本身拿掉，見 BookingContentPayload）。"""
    if blank := _booking_cta_blocker(payload):
        return blank
    texts = [payload.get("privacy_title", "")]
    for section in payload.get("privacy_sections", []):
        texts += [section.get("heading", ""), section.get("body", "")]
    if any(PRIVACY_SAMPLE_MARKER in (text or "") for text in texts):
        return f"隱私說明還有「{PRIVACY_SAMPLE_MARKER}」草稿文字，請換成園方提供的正式內容再發布"
    return None


def _privacy_policy_publish_blocker(payload: dict) -> str | None:
    """政策還留著「【待確認」或沒填最後更新日期時不能發布（正式內容由園方補完）。"""
    texts = [payload.get("title", "")]
    for section in payload.get("sections", []):
        texts += [section.get("heading", ""), section.get("body", "")]
    pending = sum((text or "").count(PRIVACY_POLICY_PENDING_MARKER) for text in texts)
    if pending:
        return f"還有 {pending} 處「【待確認】」要補完才能發布"
    if not payload.get("updated_on"):
        return "請填最後更新日期再發布"
    return None


_SCHEDULE_KEYS = ("show_from", "show_until")


def _visible_entries(entries: list[dict], today: str) -> list[dict]:
    # 排程日期是後台用的，官網不需要，也不必讓訪客看到「幾號會上架」。
    return [
        {k: v for k, v in entry.items() if k not in _SCHEDULE_KEYS}
        for entry in entries
        if is_scheduled_visible(entry, today)
    ]


def _public_news(payload: dict, today: str) -> dict:
    """只把今天該顯示的消息與活動交給官網；尚未上架或已過下架日的留在
    後台，發布紀錄裡的原始 payload 不動（home_news、campus_news 共用）。"""
    return {
        **payload,
        "articles": _visible_entries(payload.get("articles", []), today),
        "events": _visible_entries(payload.get("events", []), today),
    }


def _public_home_hero(payload: dict, today: str) -> dict:
    # 2026-09-23 拿掉首屏按鈕：舊版本裡的按鈕文字不再輸出。
    return {k: v for k, v in payload.items() if k != "cta_label"}


def _public_without_retired(model: type[BaseModel]) -> Callable[[dict, str], dict]:
    """剔除 payload 模型裡標了 exclude=True 的已拿掉欄位（schema 為舊版本可讀才留著）。
    新存的版本 model_dump 已不帶它們，但線上已發布的舊版本可能還有，公開輸出不能外洩。"""
    retired = frozenset(name for name, info in model.model_fields.items() if info.exclude)

    def view(payload: dict, today: str) -> dict:
        return {k: v for k, v in payload.items() if k not in retired}

    return view


_PAGE_SEO_EMPTY = {"title": "", "description": "", "share_image": "", "share_image_alt": ""}
_without_retired_site_meta = _public_without_retired(SiteMetaPayload)


def _public_site_meta(payload: dict, today: str) -> dict:
    """公開輸出的全站設定：把退役的入學頁標題／描述補進 page_seo.admission 再剔除
    舊欄位，官網只讀 page_seo。page_seo.admission 的標題或描述已經有值就用新的，
    只補空的那一個；已發布的版本本身不動（沒有 migration）。"""
    view = _without_retired_site_meta(payload, today)
    legacy = {
        name: payload.get(f"admission_{name}")
        for name in ("title", "description")
        if str(payload.get(f"admission_{name}") or "").strip()
    }
    if not legacy:
        return view
    page_seo = view.get("page_seo")
    page_seo = dict(page_seo) if isinstance(page_seo, dict) else {}
    admission = page_seo.get("admission")
    admission = {**_PAGE_SEO_EMPTY, **admission} if isinstance(admission, dict) else dict(_PAGE_SEO_EMPTY)
    for name, value in legacy.items():
        if not str(admission.get(name) or "").strip():
            admission[name] = value
    page_seo["admission"] = admission
    return {**view, "page_seo": page_seo}


def _require_filled(fields: tuple[tuple[str, str], ...], where: str) -> Callable[[dict], str | None]:
    """官網直接拿來顯示、沒有內建文字可退的欄位：存草稿照常放行，空白時只擋發布。"""

    def blocker(payload: dict) -> str | None:
        blank = [label for key, label in fields if not str(payload.get(key) or "").strip()]
        return f"{'、'.join(blank)}不能空白，{where}，請填寫後再發布" if blank else None

    return blocker


_booking_cta_blocker = _require_filled((("cta_label", "預約按鈕（中文）"),), "官網每一頁的預約按鈕會沒有文字")


_CAMPUS_PROFILE_REQUIRED = (("name", "校名"), ("district", "行政區"), ("address", "地址"), ("phone", "參觀專線"))


def _campus_profile_publish_blocker(payload: dict) -> str | None:
    """校名、行政區、地址、參觀專線清空後，官網的五校卡、分校頁和預約頁會出現空白
    （行政區空白時留下懸空的「·」，2026-12-24 補上）。
    存草稿照常放行，只擋發布（排程到期、還原也走同一個檢查）。"""
    blank = [label for key, label in _CAMPUS_PROFILE_REQUIRED if not str(payload.get(key) or "").strip()]
    if blank:
        return f"{'、'.join(blank)}不能空白，官網的五校卡、分校頁和預約頁會出現空白，請填寫後再發布"
    return None


def _campus_tour_publish_blocker(payload: dict) -> str | None:
    """場景沒選照片（後台「新增場景」帶的是空字串）時不能發布：官網環境頁會把空的
    image 接成 `/assets/.webp`，正式站破圖。同五校介紹，存草稿照常放行（先取名再選照片），
    只擋發布；排程到期、核准、還原並發布也走同一個檢查（publish_jobs.check_publishable）。"""
    scenes = payload.get("scenes")
    if not isinstance(scenes, list):
        return None
    missing = []
    for index, scene in enumerate(scenes, start=1):
        if not isinstance(scene, dict) or str(scene.get("image") or "").strip():
            continue
        name = str(scene.get("name") or "").strip()
        missing.append(f"第 {index} 個場景「{name}」" if name else f"第 {index} 個場景")
    if missing:
        return f"{'、'.join(missing)}還沒選照片，官網環境頁會出現破圖，請選好照片再發布"
    return None


class FieldProblem(ValueError):
    """存檔時某個欄位不合格；路由回 422，格式和欄位驗證相同。"""

    def __init__(self, field_name: str, message: str) -> None:
        self.field_name = field_name
        super().__init__(message)


def _check_campus_phone(payload: dict, previous: dict | None) -> dict:
    stored = (previous or {}).get("phone")
    try:
        return {**payload, "phone": checked_contact_phone(payload["phone"], stored)}
    except ValueError as exc:
        raise FieldProblem("phone", str(exc)) from exc


@dataclass(frozen=True)
class ContentKindConfig:
    payload_model: type[BaseModel]
    # True：跨校共用內容，只有 super_admin 能編，分校不能改共用內容。
    # False：該 kind 需要搭配 campus_key，一般 campus scope 規則套用。
    shared_only: bool
    # True：雖然各校各一份（要搭配 campus_key），但由總部管理——編輯、發布、
    # 讀取與通知都比照共用內容（can_edit_shared_content／can_publish_shared_content），
    # 分校帳號不能改。2026-10-05 起校園探索（官網環境頁「五所校園」）由總部帳號直接控制。
    hq_managed: bool = False
    # 從 payload dict 抓出引用了哪些素材庫媒體（含欄位路徑），供同步
    # MediaUsage、刪除保護與批次替換（沒有引用媒體庫的 kind 用預設的
    # 「永遠沒有引用」，不必特別處理）。
    extract_media_refs: Callable[[dict], list[MediaRef]] = field(default=lambda payload: [])
    # 存草稿前的伺服器端調整（新 payload, 上一版 payload 或 None）→ 新 payload。
    before_save: Callable[[dict, dict | None], dict] = field(default=lambda payload, previous: payload)
    # 編輯存檔時只針對「這次改到」的欄位做的檢查（新 payload, 上一版 payload 或 None）→ 新 payload；不合格丟
    # FieldProblem。還原舊版不走這裡：舊資料要能原樣還原。
    check_edit: Callable[[dict, dict | None], dict] = field(default=lambda payload, previous: payload)
    # 發布前檢查；回傳字串代表不能發布的原因。
    publish_blocker: Callable[[dict], str | None] = field(default=lambda payload: None)
    # 公開 API 輸出前的過濾（例如依上下架日期），參數是 payload 與台北
    # 時間的今天（YYYY-MM-DD）。預設原樣輸出。
    public_view: Callable[[dict, str], dict] = field(default=lambda payload, today: payload)
    # 欄位規則版本，存進每一版 revision（ContentRevision.schema_version）。只加
    # 有預設值的欄位不必調；改名、刪欄位、收緊規則讓舊資料過不了驗證時才加一，
    # 並在發布與還原時處理舊版本。2026-09-25 以前存的版本一律記為 1。
    schema_version: int = 1

    def extract_media_ids(self, payload: dict) -> list[uuid.UUID]:
        return [ref.media_id for ref in self.extract_media_refs(payload)]


CONTENT_KIND_REGISTRY: dict[str, ContentKindConfig] = {
    "home_about": ContentKindConfig(
        HomeAboutPayload,
        shared_only=True,
        extract_media_refs=_extract_home_about_media_refs,
        publish_blocker=_require_filled((("title", "標題"),), "首頁「關於常春藤」會沒有標題"),
    ),
    "home_hero": ContentKindConfig(
        HomeHeroPayload,
        shared_only=True,
        extract_media_refs=_extract_home_hero_media_refs,
        public_view=_public_home_hero,
    ),
    "site_footer": ContentKindConfig(SiteFooterPayload, shared_only=True),
    "site_meta": ContentKindConfig(
        SiteMetaPayload,
        shared_only=True,
        extract_media_refs=_extract_site_meta_media_refs,
        publish_blocker=_require_filled(
            (("title", "網站標題"), ("description", "網站描述")), "首頁在搜尋結果與分享連結上會沒有標題或說明"
        ),
        public_view=_public_site_meta,
    ),
    "home_campus_board": ContentKindConfig(
        HomeCampusBoardPayload,
        shared_only=True,
        publish_blocker=_require_filled((("section_title", "標題"),), "首頁五校區塊會沒有標題"),
    ),
    "booking_content": ContentKindConfig(
        BookingContentPayload,
        shared_only=True,
        publish_blocker=_booking_publish_blocker,
        public_view=_public_without_retired(BookingContentPayload),
    ),
    "privacy_policy": ContentKindConfig(
        PrivacyPolicyPayload, shared_only=True, publish_blocker=_privacy_policy_publish_blocker
    ),
    "day_experience": ContentKindConfig(
        DayExperiencePayload, shared_only=True, extract_media_refs=_extract_day_media_refs
    ),
    # 2：2026-09-25 起消息與活動的校區改成 scope＋campus_keys（舊版的 campus
    # 文字在驗證時換算，見 schemas._ScopedEntry），並加上內文、推薦與活動時間。
    "home_news": ContentKindConfig(
        HomeNewsPayload,
        shared_only=True,
        extract_media_refs=_extract_home_news_media_refs,
        public_view=_public_news,
        schema_version=2,
    ),
    "admission_content": ContentKindConfig(AdmissionContentPayload, shared_only=True),
    # 特色教學頁（2026-10 開放後台編輯）：文字與照片，章節數量與版面固定（page_schemas.py）。
    "curriculum_page": ContentKindConfig(
        CurriculumPagePayload, shared_only=True, extract_media_refs=_extract_curriculum_page_media_refs
    ),
    # 關於常春藤頁（2026-10 開放後台編輯）：立體書的章節與五站固定。
    "about_page": ContentKindConfig(
        AboutPagePayload, shared_only=True, extract_media_refs=_extract_about_page_media_refs
    ),
    # 常春藤環境頁前三章（2026-10-12 開放後台編輯）：保育、校園環境、餐點三章的文字與照片，
    # 項目數與便條位置固定（page_schemas.py）；第四章場景讀各校 campus_tour。
    "environment_page": ContentKindConfig(
        EnvironmentPagePayload, shared_only=True, extract_media_refs=_extract_environment_page_media_refs
    ),
    # 以下需要搭配 campus_key，每校各自一份，不是共用內容。
    "campus_profile": ContentKindConfig(
        CampusProfilePayload,
        shared_only=False,
        extract_media_refs=_extract_campus_profile_media_refs,
        check_edit=_check_campus_phone,
        publish_blocker=_campus_profile_publish_blocker,
        public_view=_public_without_retired(CampusProfilePayload),
    ),
    # 各校自己的消息與活動（分校人員只編本校），官網和 home_news 合併顯示。
    "campus_news": ContentKindConfig(
        CampusNewsPayload,
        shared_only=False,
        extract_media_refs=_extract_news_media_refs,
        public_view=_public_news,
    ),
    "campus_tour": ContentKindConfig(
        CampusTourPayload,
        shared_only=False,
        hq_managed=True,
        extract_media_refs=_extract_campus_tour_media_refs,
        publish_blocker=_campus_tour_publish_blocker,
    ),
}


def schema_version_of(kind: str) -> int:
    config = CONTENT_KIND_REGISTRY.get(kind)
    return config.schema_version if config is not None else 1


HQ_MANAGED_KINDS: frozenset[str] = frozenset(kind for kind, config in CONTENT_KIND_REGISTRY.items() if config.hq_managed)


def managed_as_shared(kind: str, campus_key: str | None) -> bool:
    """這項內容的權限比照共用內容：共用內容本身，或總部管理的各校內容（hq_managed）。"""
    return campus_key is None or kind in HQ_MANAGED_KINDS

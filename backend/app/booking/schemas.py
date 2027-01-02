from __future__ import annotations

import re
import unicodedata
import uuid
from datetime import date, datetime, time
from typing import Annotated, Literal

from pydantic import (
    AfterValidator,
    BeforeValidator,
    BaseModel,
    EmailStr,
    Field,
    StringConstraints,
    ValidationInfo,
    computed_field,
    field_validator,
    model_validator,
)

from app.booking import expected_start as start_rules
from app.booking import status_groups
from app.booking.models import BookingMode
from app.booking.parent_policy import (
    DEFAULT_CHANGE_DEADLINE_HOURS,
    MAX_CHANGE_DEADLINE_HOURS,
    MIN_CHANGE_DEADLINE_HOURS,
    parent_change_deadline,
    parent_change_open,
)
from app.common.dates import InputDate
from app.common.timezones import today_local

# 2026-10-03 起官網只問追蹤看不到的管道：friends_family、nearby、online、other；2026-10-05
# 照園方紙本加 sibling（哥哥姊姊讀過或正在讀）、flyer（傳單／DM）。順序同官網表單。
# facebook／google_reviews／parent_community 是舊選項，照收（更新前快取的舊頁面）也照樣顯示舊案件。
ReferralSource = Literal[
    "friends_family", "sibling", "nearby", "flyer", "online", "other", "facebook", "google_reviews", "parent_community"
]
_REFERRAL_SOURCE_ORDER = (
    "friends_family", "sibling", "nearby", "flyer", "online", "other", "facebook", "google_reviews", "parent_community"
)

_PHONE_PATTERN = re.compile(r"09[0-9]{8}")
# 全形數字（U+FF10–FF19）與加號轉半形。刻意不用 NFKC：它還會把圈圈數字、上標數字也當成數字收進來，
# 只想補輸入法切到全形時打出的數字。web/app/utils/visit-form.ts 的 normalizeVisitPhone 是同一張對照。
_FULLWIDTH_DIGITS = {**{ord("０") + i: str(i) for i in range(10)}, ord("＋"): "+"}
# 規格 190：「先移除空格與連字號」。含全形空白與各種破折號變體；2026-12-31 起再去掉括號、點與隱形的方向字元，
# 家長從通訊錄、訊息貼過來的 (0912)345-678、0912.345.678 都要能通過。
_PHONE_STRIP_RE = re.compile(
    r"[\s\-\u2010-\u2015\u2212\uFF0D\u3000().\uFF08\uFF09\uFF0E\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]"
)
# 帶國碼的手機（+886 912…、00886 0912…）換回 09 開頭。
_PHONE_COUNTRY_RE = re.compile(r"(?:\+|00)?8860?9")

# 規格 190 的固定選項。API 只存代碼；中文是顯示用，後台與官網各自對照。
AgeCode = Literal["unknown", "under_2", "2-3", "3-4", "4-5", "5-6"]
ContactTimeCode = Literal["flexible", "weekday_morning", "weekday_afternoon", "other"]
AGE_LABELS: dict[str, str] = {
    "unknown": "尚未確定",
    "under_2": "2 歲以下",
    "2-3": "2–3 歲",
    "3-4": "3–4 歲",
    "4-5": "4–5 歲",
    "5-6": "5–6 歲",
}
CONTACT_TIME_LABELS: dict[str, str] = {
    "flexible": "時間彈性",
    "weekday_morning": "平日上午",
    "weekday_afternoon": "平日下午",
    "other": "其他，另行確認",
}
_DASHES_RE = re.compile(r"[-\u2010-\u2015\u2212\uFF0D]")


def _label_to_code(value, labels: dict[str, str]):
    """舊版官網送的是中文標籤（已快取的頁面、還沒更新的分頁仍可能送），
    收到時換成代碼再驗證；認不得的值交給 Literal 回 422。破折號寫法不一，
    比對前統一。"""
    if not isinstance(value, str):
        return value
    cleaned = value.strip()
    if cleaned == "":
        return None
    if cleaned in labels:
        return cleaned
    normalized = _DASHES_RE.sub("-", cleaned).replace(" ", "")
    for code, label in labels.items():
        if normalized == _DASHES_RE.sub("-", label).replace(" ", ""):
            return code
    return cleaned


VisitSource = Literal["web", "phone", "line", "walk_in", "external"]
ManualVisitSource = Literal["phone", "line", "walk_in", "external"]


def normalize_phone(value: str) -> str:
    # 回傳正規化後的值：validator 的回傳值就是實際落庫的內容，這樣
    # DB 裡一律是乾淨的 10 碼，後台搜尋與匯出才不會被空格分岔。
    normalized = _PHONE_STRIP_RE.sub("", value.translate(_FULLWIDTH_DIGITS))
    if country := _PHONE_COUNTRY_RE.match(normalized):
        normalized = "09" + normalized[country.end():]
    # fullmatch 而不是 match：`$` 會允許結尾多一個換行，
    # "0912345678\n" 原本可以通過驗證。
    if not _PHONE_PATTERN.fullmatch(normalized):
        raise ValueError("手機號碼格式錯誤，需為 09 開頭的 10 碼數字")
    return normalized


def _half_width_email(value):
    """輸入法在全形狀態打的 Email（ａｂｃ＠…）轉半形再驗證（2026-12-24）：原本照收全形、回「預約成功」，信卻永遠
    寄不到。Email 的字母、數字、＠、點都要轉，所以用 NFKC；本來就是半形的值不會變。"""
    return unicodedata.normalize("NFKC", value).strip() if isinstance(value, str) and not value.isascii() else value


def _ascii_mailbox(value: str) -> str:
    # EmailStr 接受 @ 前面放中文等字元的國際化信箱，寄信服務送不出去：寧可請家長重填，也不要收下寄不到的。
    if not value.rpartition("@")[0].isascii():
        raise ValueError("Email 的 @ 前面只能用英文、數字與符號")
    return value


# web/app/utils/visit-form.ts 的 normalizeVisitEmail 是同一個規則。
ContactEmail = Annotated[EmailStr, BeforeValidator(_half_width_email), AfterValidator(_ascii_mailbox)]


# 孩子生日的下限：今天（台北）往前 18 年。幼兒園 2–6 歲、課後班到國小，18 年很寬鬆，
# 只擋 1900-01-01、打錯年份這類明顯的錯誤。web/app/utils/visit-form.ts 的 earliestChildBirthdate 是同一個規則。
CHILD_BIRTHDATE_MAX_YEARS = 18


def earliest_child_birthdate(today: date) -> date:
    year = today.year - CHILD_BIRTHDATE_MAX_YEARS
    try:
        return today.replace(year=year)
    except ValueError:  # 今天是 2/29、18 年前沒有 2/29：下限落在 2/28
        return date(year, 2, 28)


def check_child_birthdate(value: date | None) -> date | None:
    """四個入口（官網送單、後台補登、家長改資料、後台改家長資料）共用：不能晚於今天，也不能早於 18 年前。"""
    if value is None:
        return value
    today = today_local()
    if value > today:
        raise ValueError("寶貝出生日期不能晚於今天")
    if value < earliest_child_birthdate(today):
        raise ValueError("請確認寶貝的出生日期，年份看起來不太對")
    return value


# 自由文字不收控制字元（換行、歸位、TAB 除外）。PostgreSQL 的 text 不收 NUL，
# 原本會一路打到 INSERT 才炸成 500，錯誤紀錄還帶出整筆送單的綁定參數；
# 其他控制字元沒有正當用途，一併擋在 schema，回 422。
_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def has_control_chars(value: str) -> bool:
    return _CONTROL_CHARS_RE.search(value) is not None


def _reject_control_chars(value):
    if isinstance(value, str) and has_control_chars(value):
        raise ValueError("內容含有不允許的控制字元")
    return value


_ALLOWED_LINK_SCHEMES = ("https://", "http://")
_INVISIBLE_RE = re.compile(r"[\x00-\x20\x7f\u00ad\u200b-\u200f\u2028\u2029\ufeff]")


def _validate_public_link(value: str | None) -> str | None:
    """line_url／external_url 會原封不動變成官網 CTA 的 href，只檢查非空
    等於讓管理端可以直接種一個 javascript: 連結到公開站。比對前先清掉
    不可見字元，避免 `java<TAB>script:` 這種寫法繞過。"""
    if value is None:
        return value
    candidate = _INVISIBLE_RE.sub("", value)
    if candidate == "":
        return value
    if not candidate.lower().startswith(_ALLOWED_LINK_SCHEMES):
        raise ValueError("連結必須以 https:// 或 http:// 開頭")
    return value


class BookingConfigOut(BaseModel):
    campus_key: str
    mode: BookingMode
    version: int
    line_url: str | None
    phone: str | None
    external_url: str | None
    message: str | None
    # 家長線上取消／改期最晚到參觀前幾小時（規格 238）。
    parent_change_deadline_hours: int
    # 部署有設定寄信時，家長會收到確認信；官網與後台據此決定要不要講「已寄到信箱」。
    parent_email_enabled: bool = False

    model_config = {"from_attributes": True}


class BookingConfigUpdateRequest(BaseModel):
    expected_version: int
    mode: BookingMode
    # 長度對齊 models.py 的欄位定義：沒有上限的話，後台貼一段稍長的暫停
    # 說明就會在 INSERT 時撞 varchar 長度，變成 500「更新失敗」。
    line_url: Annotated[str | None, Field(max_length=500), AfterValidator(_reject_control_chars)] = None
    phone: Annotated[str | None, Field(max_length=32), AfterValidator(_reject_control_chars)] = None
    external_url: Annotated[str | None, Field(max_length=500), AfterValidator(_reject_control_chars)] = None
    message: Annotated[str | None, Field(max_length=500), AfterValidator(_reject_control_chars)] = None
    # 省略＝維持原設定（沒有這個欄位的舊版後台存檔時不會把它改回預設）。
    parent_change_deadline_hours: int | None = Field(
        default=None, ge=MIN_CHANGE_DEADLINE_HOURS, le=MAX_CHANGE_DEADLINE_HOURS
    )

    @field_validator("line_url", "external_url")
    @classmethod
    def _links_safe(cls, value: str | None) -> str | None:
        return _validate_public_link(value)


class BookingReadinessReason(BaseModel):
    """某個預約方式還不能啟用的原因。code 是固定代碼，message 是給園方看的中文。"""

    code: str
    message: str


class BookingImpactOut(BaseModel):
    """切換預約方式前給園方看的影響範圍。切換不會修改既有案件，這些案件
    照常在「參觀案件」處理；數字只是讓人知道還有多少要繼續跟進。"""

    # 還沒結案的案件（已確認）＝ 下面兩種的合計。
    open_requests: int
    # 已確認、時段還沒開始：家長會照原時間來。
    upcoming_confirmed: int
    # 已確認、參觀時間已過，還沒改成完成或未到場（2026-09-26 起）。
    past_confirmed: int
    # 官網目前可以預約的場次（與公開查詢同一個判斷：開放中、在開放區間、還有名額）。
    bookable_slots: int
    weekly_rules: int


class UnsetHolidayOut(BaseModel):
    date: date
    name: str


class HolidayCheckOut(BaseModel):
    """開放期間（今天到最遠開放天數）內，國定假日設成休假了沒。

    系統不另存辦公日曆，只知道各校匯入過的：unset 是別校已匯入、這校還沒設休假的日子；
    years_not_imported 是這校完全沒匯入過的年度，那幾年有哪些假日要先匯入才知道。"""

    date_from: date
    date_to: date
    unset: list[UnsetHolidayOut]
    years_not_imported: list[int]


class BookingRecipientOut(BaseModel):
    """會收到新預約通知的帳號。"""

    email: str
    display_name: str | None
    # 管全部校區的總管理者。名單裡全是這種帳號，代表這校自己沒有人會收到。
    all_campuses: bool


class BookingReadinessOut(BaseModel):
    """各預約方式要讀資料才知道的啟用條件（場次或規則）與影響範圍。
    連結、電話、暫停說明這類表單欄位由後台畫面即時判斷；存檔時後端會把全部
    條件再驗一次，不符回 400 BOOKING_MODE_NOT_READY。"""

    campus_key: str
    current_mode: BookingMode
    blockers: dict[BookingMode, list[BookingReadinessReason]]
    impact: BookingImpactOut
    holidays: HolidayCheckOut | None = None
    # 只給能改預約設定的人看；其他人是 None。
    notify_recipients: list[BookingRecipientOut] | None = None


class PrivacySectionOut(BaseModel):
    heading: str
    body: str


class PrivacyNoticeOut(BaseModel):
    title: str
    sections: list[PrivacySectionOut]


class PublicBookingConfigOut(BaseModel):
    """公開端點只回前端 resolveBookingAction 需要的欄位，不外洩管理用資訊。"""

    campus_key: str
    mode: BookingMode
    version: int
    line_url: str | None
    phone: str | None
    external_url: str | None
    message: str | None
    parent_email_enabled: bool = False
    # 這校有開家長 LINE 通知（2026-11-16）：預約完成頁據此顯示「用 LINE 接收通知」。
    line_notify_enabled: bool = False
    # 這校開了 LINE 通知型訊息（2026-11-25）：沒留 Email 的家長會用手機號碼在 LINE 收到通知，官網在手機欄位下說明。
    line_pnp_enabled: bool = False
    # 部署有設 LIFF、這校又有開家長 LINE 通知（2026-11-28）：在 LINE App 裡預約會直接綁定 LINE 通知。
    line_liff_enabled: bool = False
    # 家長線上改時間或取消最晚到參觀前幾小時（2026-12-24）：最短提前時間可以設得比它短，那種場次約好的當下就
    # 不能線上改了，官網送出前與結果頁要改寫「請來電」。
    parent_change_deadline_hours: int = DEFAULT_CHANGE_DEADLINE_HOURS
    # 2026-10-02 起官網預約不用勾選同意，不再回同意文字與版本。
    # 預約文案發布中的隱私／個資使用說明；沒有正式說明時為 None，官網不顯示入口。
    privacy_notice: PrivacyNoticeOut | None = None
    # Cloudflare Turnstile 的 site key。部署有設定 Turnstile 時才有值，官網
    # 據此顯示驗證元件並在送單時帶 turnstile_token；None＝不需要驗證。
    turnstile_site_key: str | None = None

    model_config = {"from_attributes": True}


class _VisitRequestFields(BaseModel):
    """官網表單與後台補登共用的家長／孩子欄位與驗證規則。"""

    campus_key: str
    parent_name: str = Field(min_length=1, max_length=64)
    phone: str
    # 新欄位保持選填，既有前端與舊的重試請求不必補資料才能送出。
    child_name: str | None = Field(default=None, min_length=1, max_length=64)
    child_birthdate: date | None = None
    email: ContactEmail | None = Field(default=None, max_length=254)
    referral_sources: list[ReferralSource] = Field(default_factory=list, max_length=len(_REFERRAL_SOURCE_ORDER))
    age: AgeCode | None = None
    preferred_time: ContactTimeCode | None = None
    # 規格 L192：問題最多 500 字（官網表單與補登都是）。DB 欄位仍是 1000，
    # 以前收過的長問題照常讀得出來。
    questions: str | None = Field(default=None, max_length=500)
    # 規格 L194：參觀人數 1–10，選填。2026-10-03 起官網表單不問，只剩後台補登與舊案件會有。
    party_size: int | None = Field(default=None, ge=1, le=10)
    # 2026-10-15 預計入學時間（選填）：asap、unsure 或「民國學年-學期」（app/booking/expected_start.py）。
    # 這裡只驗格式；官網送單另驗範圍（VisitRequestCreate），後台補登可以填過去的學期（規格 X8）。
    expected_start: str | None = Field(default=None, max_length=8)
    # 2026-10-02 業主裁定官網預約與後台補登都不用勾選同意：不送就是 False。
    # 更新前快取的舊頁面、舊版後台仍會送 True，照實記下勾選時間。
    consent_given: bool = False

    @field_validator("campus_key", "parent_name", "child_name", "questions")
    @classmethod
    def _no_control_chars(cls, value):
        return _reject_control_chars(value)

    @field_validator("age", mode="before")
    @classmethod
    def _age_code(cls, value):
        return _label_to_code(value, AGE_LABELS)

    @field_validator("preferred_time", mode="before")
    @classmethod
    def _time_code(cls, value):
        return _label_to_code(value, CONTACT_TIME_LABELS)

    @field_validator("parent_name")
    @classmethod
    def _parent_name_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("請填寫家長稱呼")
        # 舊欄位保留原值，避免改寫已成立案件的冪等 payload hash。
        return value

    @field_validator("child_name", mode="before")
    @classmethod
    def _normalize_child_name(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("child_birthdate")
    @classmethod
    def _birthdate_in_range(cls, value: date | None) -> date | None:
        return check_child_birthdate(value)

    @field_validator("referral_sources")
    @classmethod
    def _unique_referral_sources(cls, value: list[ReferralSource]) -> list[ReferralSource]:
        # 多選是集合；固定順序也讓相同選項的重試不因點選順序不同而衝突。
        return [source for source in _REFERRAL_SOURCE_ORDER if source in value]

    @field_validator("phone")
    @classmethod
    def _validate_phone(cls, value: str) -> str:
        return normalize_phone(value)

    @field_validator("expected_start")
    @classmethod
    def _expected_start_format(cls, value: str | None) -> str | None:
        # 選填欄位明確送 null 也會進來（取消選取後送出）；parse 不收 None，要先放行。
        if value is not None:
            start_rules.parse(value)
        return value


class VisitRequestCreate(_VisitRequestFields):
    # 2026-09-30 起官網只剩自選場次：場次必填。Email 在 2026-09-30～11-13 也必填，
    # 2026-11-13 業主裁定改回選填（沿用父類別的 EmailStr | None）：沒填就不寄確認信，
    # 修改連結照樣顯示在預約完成頁（回應的 manage_path）。
    slot_id: uuid.UUID
    config_version: int
    # party_size（繼承）：2026-10-03 起官網表單不再問參觀人數，維持選填只為了
    # 更新前快取的舊頁面仍會帶這個欄位；有帶照樣驗 1–10 並存起來。
    # 更新前快取的舊頁面仍會送 consent_revision_id：照收但不比對版本（2026-10-02 起
    # 不用勾選同意；revision 不算進 idempotency 的 payload hash，見 service._canonical_payload）。
    consent_revision_id: uuid.UUID | None = None
    # Cloudflare Turnstile 的一次性 token（公開預約設定有 turnstile_site_key
    # 時必帶）。不是家長填的內容，不算進 payload hash。
    turnstile_token: str | None = Field(default=None, max_length=2048)
    # LIFF（2026-11-28，docs/specs/2026-11-28-line-apis-design.md §7）：家長在 LINE App 裡開預約頁時帶來的 ID token。
    # 驗得過、這校又有開家長 LINE 通知，預約當下就綁到這個 LINE；驗不過只是不綁。不是家長填的內容，不算進 payload hash。
    line_id_token: str | None = Field(default=None, max_length=4096)

    @field_validator("email", mode="before")
    @classmethod
    def _blank_email_is_none(cls, value):
        # 選填欄位留白：官網不帶這個欄位，但其他呼叫端可能送空字串，不能回「Email 格式錯誤」。
        if isinstance(value, str) and not value.strip():
            return None
        return value

    @field_validator("expected_start")
    @classmethod
    def _expected_start_public_range(cls, value: str | None) -> str | None:
        # 官網只列今天之後的學期（規格 X7）；格式由父類別先驗。
        if value is not None:
            start_rules.validate_public(value, today_local())
        return value


class VisitRequestManualCreate(_VisitRequestFields):
    """後台人工補登（規格 6.2）：家長打電話、傳 LINE、直接到園或從外部
    預約網站來的需求，由園方人員登錄。不受官網預約模式限制——暫停線上
    收件時仍要能記下打電話來的家長。2026-10-02 起不用再勾「已向家長說明並取得
    同意」（舊版後台送的 consent_given=True 照實記下）。"""

    source: ManualVisitSource
    # 必填：補登一律直接排入場次，走與一般確認相同的容量檢查。
    slot_id: uuid.UUID
    # 選填：第一筆聯絡紀錄（例如「家長來電，想週六參觀」）。
    note: str | None = Field(default=None, max_length=1000)
    # 結案後重新預約時指回舊案；跨校關聯只有總管理者可以做。
    related_request_id: uuid.UUID | None = None
    # 從後台「廣告名單」轉成案件（2026-11-26，docs/specs/2026-11-26-meta-lead-inbox-design.md）：
    # 同一個交易把名單標成已轉案件，案件的網站來源寫廣告／Meta、ad_click_ids 寫 Meta 名單編號。
    meta_lead_id: uuid.UUID | None = None

    @field_validator("note")
    @classmethod
    def _note_no_control_chars(cls, value: str | None) -> str | None:
        return _reject_control_chars(value)


class VisitStaffOut(BaseModel):
    """處理參觀案件的後台人員：有 booking.handle 的總管理者、分校管理者與
    櫃台。campus_keys 為空代表總管理者，可處理任何校區。"""

    id: uuid.UUID
    email: str
    # 同事看到的名字；沒填時為 null，畫面改用 Email。
    display_name: str | None = None
    role: str
    campus_keys: list[str]
    is_active: bool


class CalendarVisitOut(BaseModel):
    """月曆格子裡的一位家長：只放接待當天需要的欄位，完整資料點進案件看。"""

    id: uuid.UUID
    status: str
    parent_name: str
    child_name: str | None
    phone: str
    source: str
    party_size: int | None = None


class CalendarSlotOut(BaseModel):
    id: uuid.UUID
    campus_key: str
    slot_date: date
    start_time: time
    end_time: time
    capacity: int
    closed: bool
    version: int
    closed_source: str | None = None
    booked_count: int
    visits: list[CalendarVisitOut]


class VisitLineNotifyOut(BaseModel):
    """這筆預約已經綁了 LINE 通知（2026-11-28：在 LINE App 裡預約時送單當下就綁）。"""

    linked: bool = True
    # 這個 LINE 是不是官方帳號的好友：不是好友 LINE 送不到通知，結果頁要提醒加好友。查不到為 None。
    friend: bool | None = None
    account_name: str | None = None
    add_friend_url: str | None = None


class VisitRequestOut(BaseModel):
    receipt_id: uuid.UUID
    status: str
    created_at: datetime
    # 家長的修改連結（站內路徑，含 #token=）。已取消／已結案或連結已撤銷時為 None。
    manage_path: str | None = None
    # 有綁 LINE 通知才有（見 VisitLineNotifyOut）；結果頁據此直接顯示「已用 LINE 接收通知」。
    line_notify: VisitLineNotifyOut | None = None


class VisitSlotOut(BaseModel):
    id: uuid.UUID
    campus_key: str
    slot_date: date
    start_time: time
    end_time: time
    capacity: int
    closed: bool
    # manual＝園方手動關閉、exception＝休假日關閉；開放中或舊資料為 None。
    closed_source: str | None = None
    booked_count: int
    version: int

    model_config = {"from_attributes": True}


class PublicVisitSlotOut(BaseModel):
    """公開端點只回可用性，不回誰訂走了名額。"""

    id: uuid.UUID
    slot_date: date
    start_time: time
    end_time: time
    remaining: int


class VisitSlotCreateRequest(BaseModel):
    slot_date: InputDate
    start_time: time
    end_time: time
    capacity: int = Field(gt=0, le=200)

    @field_validator("end_time")
    @classmethod
    def _end_after_start(cls, value: time, info) -> time:
        start = info.data.get("start_time")
        if start is not None and value <= start:
            raise ValueError("結束時間必須晚於開始時間")
        return value


class VisitSlotUpdateRequest(BaseModel):
    capacity: int | None = Field(default=None, ge=0, le=200)
    closed: bool | None = None
    # 畫面載入時時段的 version；不符回 409 SLOT_VERSION_CONFLICT。
    expected_version: int = Field(ge=1)


class VisitSlotBriefOut(BaseModel):
    """案件上要顯示的「參觀時間」。容量與已預約數是時段管理頁的事，
    這裡只回日期與起訖；後台明細與列表都直接顯示這一份，不必再打一次
    /admin/slots 去換算家長約在哪一天。"""

    id: uuid.UUID
    slot_date: date
    start_time: time
    end_time: time

    model_config = {"from_attributes": True}


class VisitRequestDetailOut(BaseModel):
    id: uuid.UUID
    campus_key: str
    status: str
    # web＝官網表單；phone／line／walk_in／external＝後台人工補登。
    source: str = "web"
    created_by: uuid.UUID | None = None
    parent_name: str
    phone: str
    child_name: str | None = None
    child_birthdate: date | None = None
    email: str | None = None
    referral_sources: list[ReferralSource] = Field(default_factory=list)
    age: str | None
    preferred_time: str | None
    questions: str | None
    # 參觀人數；舊案件與沒問到人數的補登為 None（畫面顯示「未填」）。
    party_size: int | None = None
    # 預計入學時間（2026-10-15）；舊案件與沒選的為 None。
    expected_start: str | None = None
    # 網站來源（2026-11-16，booking/attribution.py）：官網送單時第一方 cookie 記下的「第一次進站」與
    # 「預約前最後一次不是直接進站」。來源是第一方統計的代碼，活動代碼是 utm_campaign；沒有就是 None。
    first_touch_source: str | None = None
    first_touch_campaign: str | None = None
    first_touch_on: date | None = None
    last_touch_source: str | None = None
    last_touch_campaign: str | None = None
    last_touch_on: date | None = None
    # 廣告平台（2026-11-16，docs/specs/2026-11-16-ad-roi-design.md）：來源是 ads 時才可能有值。
    first_touch_ad_platform: str | None = None
    last_touch_ad_platform: str | None = None
    # 排除標記（2026-10-15）：測試或重複的案件；列表不回說明（計畫裁定 P12）。
    excluded_at: datetime | None = None
    exclude_reason: str | None = None
    exclude_note: str | None = None
    # 同意紀錄（規格 L196）：官網送單記錄家長看到的同意說明版本與伺服器接受
    # 時間；補登由人員代勾，沒有版本。
    consent_given: bool = True
    consent_revision_id: uuid.UUID | None = None
    consent_accepted_at: datetime | None = None
    slot_id: uuid.UUID | None
    # 已取消的舊案可能沒有場次（None）。序列化會讀 VisitRequest.slot
    # relationship，取這個 schema 的查詢一律要 selectinload，否則 async
    # 下會踩到 lazy load。
    slot: VisitSlotBriefOut | None = None
    # 案件列表的顯示與排序輔助，只有 GET /admin/visit-requests 會填。有場次＝場次日期；
    # 沒有場次、已完成（提早到場釋出了場次）＝標記到場當天（台北日期）；其餘 None。
    visited_on: date | None = None
    # 招生資料填過沒有（2026-12-22，booking/admissions_filled.py），只有案件列表與明細會填：true＝招生訪視
    # 有帶參觀老師或來源分類、false＝有招生訪視但兩欄都空；沒有招生訪視、招生沒開或看不到招生的人是 None。
    admissions_filled: bool | None = None
    confirmed_at: datetime | None
    cancelled_at: datetime | None
    cancel_reason: str | None = None
    follow_up_at: datetime | None
    # 家長在 LINE 參觀提醒按「會準時到」的時間（2026-11-25）；回覆時的場次就是目前場次才有值。
    parent_attendance_confirmed_at: datetime | None = None
    source: VisitSource = "web"
    created_by: uuid.UUID | None = None
    related_request_id: uuid.UUID | None = None
    created_at: datetime
    # 可編輯欄位（下次聯絡時間）的樂觀鎖版本。
    version: int

    model_config = {"from_attributes": True}

    @computed_field  # type: ignore[prop-decorator]
    @property
    def display_status(self) -> str:
        """upcoming／past／cancelled，後台列表與明細用這個分組顯示。"""
        slot = self.slot
        return status_groups.display_status(
            self.status, slot.slot_date if slot else None, slot.start_time if slot else None
        )


class VisitViewCountsOut(BaseModel):
    """接待頁籤的數字（2026-10-06 方向 B）：接下來寫全部件數；時間已過只寫還沒標記到場的
    （＝總覽「參觀時間過了，還沒標記到場」、pending_kinds.awaiting_attendance）。已到場、已取消不寫數字。"""

    upcoming: int
    past_unmarked: int


class ParentRescheduleRequest(BaseModel):
    visit_request_id: uuid.UUID
    slot_id: uuid.UUID


# 家長改資料時不能清空的欄位，與清空時的錯誤訊息。
_PARENT_REQUIRED_MESSAGES = {
    "parent_name": "家長稱呼不能清空",
    "phone": "手機不能清空",
    "email": "Email 不能清空",
    "child_name": "寶貝姓名不能清空",
    "party_size": "參觀人數不能清空",
}


class ParentDetailsUpdate(BaseModel):
    """家長自己修改的欄位；只送有改的欄位。必填欄位不能清空。"""

    visit_request_id: uuid.UUID
    expected_version: int
    parent_name: str | None = Field(default=None, min_length=1, max_length=64)
    phone: str | None = None
    email: ContactEmail | None = Field(default=None, max_length=254)
    child_name: str | None = Field(default=None, min_length=1, max_length=64)
    child_birthdate: date | None = None
    party_size: int | None = Field(default=None, ge=1, le=10)
    questions: str | None = Field(default=None, max_length=500)
    # 預計入學時間（2026-10-15）：家長可以改或清空（null 或空字串）；範圍同官網送單（計畫裁定 P4）。
    expected_start: str | None = Field(default=None, max_length=8)

    @field_validator("parent_name", "child_name", mode="before")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("parent_name", "child_name", "questions")
    @classmethod
    def _no_control_chars(cls, value):
        return _reject_control_chars(value)

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value) if value is not None else value

    @field_validator("child_birthdate")
    @classmethod
    def _birthdate_in_range(cls, value: date | None) -> date | None:
        return check_child_birthdate(value)

    @field_validator("expected_start", mode="before")
    @classmethod
    def _expected_start_blank(cls, value):
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("expected_start")
    @classmethod
    def _expected_start_public(cls, value: str | None) -> str | None:
        # 沒動這一題的人不會送這個欄位（changes() 只看有送的欄位），送單後跨了學期、原值已過期也不擋其他欄位。
        if value is not None:
            start_rules.validate_public(value, today_local())
        return value

    @field_validator(*_PARENT_REQUIRED_MESSAGES, mode="before")
    @classmethod
    def _required_stay_filled(cls, value, info: ValidationInfo):
        # 逐欄位回報：422 的 loc 指到被清空的那一欄（["body", "email"]），官網才能標在欄位旁。
        if value is None:
            raise ValueError(_PARENT_REQUIRED_MESSAGES[info.field_name])
        return value

    def changes(self) -> dict:
        return {
            field: getattr(self, field)
            for field in self.model_fields_set
            if field not in {"visit_request_id", "expected_version"}
        }


# 後台改家長資料時不能清空的欄位，與清空時的錯誤訊息。
_STAFF_REQUIRED_MESSAGES = {
    "parent_name": "家長稱呼不能清空",
    "phone": "手機不能清空",
}


class AdminDetailsUpdate(BaseModel):
    """後台人員修改家長資料（2026-10-12 規格 3.1）；只送有改的欄位，只收這六欄
    （2026-10-15 加預計入學時間；人數與想了解的事是家長自己的表達，後台不改；多送的欄位 422）。

    驗證沿用家長端 ParentDetailsUpdate，差異：Email、孩子姓名、孩子生日可以清空
    （送 null 或空字串；補登本來就允許沒有 Email），稱呼與手機不可以。預計入學時間也可以清空。
    expected_version 是案件的 details_version，和家長端共用。"""

    model_config = {"extra": "forbid"}

    expected_version: int = Field(ge=1)
    parent_name: str | None = Field(default=None, min_length=1, max_length=64)
    phone: str | None = None
    email: ContactEmail | None = Field(default=None, max_length=254)
    child_name: str | None = Field(default=None, max_length=64)
    child_birthdate: date | None = None
    # 預計入學時間（2026-10-15 規格 X5、X8）：格式正確即可（可以填過去的學期）；空字串或 null 是清空。
    expected_start: str | None = Field(default=None, max_length=8)

    @field_validator("parent_name", "child_name", mode="before")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("email", "child_name", "child_birthdate", "expected_start", mode="before")
    @classmethod
    def _blank_means_cleared(cls, value):
        # 空字串（含只有空白）和 null 一樣是清空，存成 NULL。
        return None if isinstance(value, str) and not value.strip() else value

    @field_validator("parent_name", "child_name")
    @classmethod
    def _no_control_chars(cls, value):
        return _reject_control_chars(value)

    @field_validator("phone")
    @classmethod
    def _phone(cls, value: str | None) -> str | None:
        return normalize_phone(value) if value is not None else value

    @field_validator("child_birthdate")
    @classmethod
    def _birthdate_in_range(cls, value: date | None) -> date | None:
        return check_child_birthdate(value)

    @field_validator("expected_start")
    @classmethod
    def _expected_start_format(cls, value: str | None) -> str | None:
        if value is not None:
            start_rules.parse(value)
        return value

    @field_validator(*_STAFF_REQUIRED_MESSAGES, mode="before")
    @classmethod
    def _required_stay_filled(cls, value, info: ValidationInfo):
        # 逐欄位回報：422 的 loc 指到被清空的那一欄（["body", "phone"]）。
        if value is None:
            raise ValueError(_STAFF_REQUIRED_MESSAGES[info.field_name])
        return value

    def changes(self) -> dict:
        """請求裡有送的欄位與值（不含 expected_version）；清空的欄位值是 None。"""
        return {field: getattr(self, field) for field in self.model_fields_set if field != "expected_version"}


class RememberedVisitOut(BaseModel):
    """這台裝置記住的預約（2026-11-16 規格 §3）：預約頁上方提示列只要這些。刻意不回姓名、電話、
    Email——共用裝置的其他人看到的也只有日期、場次與校區；要看資料得按「修改或取消」換 session。"""

    campus_key: str
    campus_name: str
    slot_date: date
    start_time: time
    end_time: time
    # 那天園方休假或停課：提示列改請家長改時間或取消（同家長管理頁的 day_closed）。
    day_closed: bool = False
    # 還在線上修改期限內；過了期限提示列改成「查看預約」並附該校電話。
    can_modify: bool = True
    campus_phone: str | None = None


class ParentVisitRequestOut(BaseModel):
    """家長端（憑修改連結）看到的案件。刻意不沿用 VisitRequestDetailOut：那是後台用的，
    含聯絡紀錄、來源等內部欄位。家長自己填的資料（稱呼、完整手機、Email、
    孩子姓名與生日、人數、提問、預計入學時間）要能在這裡修改，所以照原樣回傳（規格 3.3）——
    修改連結等同這份資料的鑰匙，外流時園方要能撤銷或重新產生。"""

    id: uuid.UUID
    campus_key: str
    status: str
    parent_name: str
    phone: str
    email: str | None = None
    child_name: str | None = None
    child_birthdate: date | None = None
    party_size: int | None = None
    questions: str | None = None
    expected_start: str | None = None
    # 家長改資料的樂觀鎖版本（PATCH me 帶回 expected_version）。是 details_version，
    # 不是案件的 version（那是園方下次聯絡時間的鎖）。
    version: int
    slot: VisitSlotBriefOut | None = None
    confirmed_at: datetime | None
    cancelled_at: datetime | None
    created_at: datetime
    change_deadline: datetime | None
    # 該校設定的「參觀前幾小時截止」，家長頁的說明文字用。
    change_deadline_hours: int
    can_cancel: bool
    can_reschedule: bool
    can_edit: bool = False
    # 預約的分校。停用的分校不在公開內容裡（官網沒有它的分校頁與預約頁），家長
    # 管理頁靠這三欄顯示校名、「暫停開放」與電話，不改列其他校區。校名與電話取自
    # 目前發布中的分校介紹；沒有發布過時校名用分校資料表的名稱、電話為 None。
    campus_name: str
    campus_active: bool
    campus_phone: str | None
    # 停課日（2026-10-14）：預約那天園方休假或停班停課，原本的參觀不會進行。這時沒有線上修改
    # 期限（change_deadline 為 null），家長頁改寫「請選擇新的時間，或取消」。
    day_closed: bool = False
    # 只有改資料（PATCH me）會是 True：這次改了收過修改連結的 Email 或電話，原本的連結已失效、換發了新的；
    # link_emailed 是新連結會不會寄到家長的 Email（2026-12-24）。
    link_reissued: bool = False
    link_emailed: bool = False

    @classmethod
    def from_visit_request(
        cls,
        visit_request,
        *,
        deadline_hours: int,
        campus_name: str,
        campus_active: bool,
        campus_phone: str | None,
        slots_open: bool = True,
        day_closed: bool = False,
    ) -> "ParentVisitRequestOut":
        change_open = parent_change_open(visit_request, deadline_hours, day_closed=day_closed)
        return cls(
            id=visit_request.id,
            campus_key=visit_request.campus_key,
            campus_name=campus_name,
            campus_active=campus_active,
            campus_phone=campus_phone,
            status=visit_request.status,
            parent_name=visit_request.parent_name,
            phone=visit_request.phone,
            email=visit_request.email,
            child_name=visit_request.child_name,
            child_birthdate=visit_request.child_birthdate,
            party_size=visit_request.party_size,
            questions=visit_request.questions,
            expected_start=visit_request.expected_start,
            version=visit_request.version,
            slot=(
                VisitSlotBriefOut.model_validate(visit_request.slot)
                if visit_request.slot is not None
                else None
            ),
            confirmed_at=visit_request.confirmed_at,
            cancelled_at=visit_request.cancelled_at,
            created_at=visit_request.created_at,
            change_deadline=parent_change_deadline(visit_request, deadline_hours, day_closed=day_closed),
            change_deadline_hours=deadline_hours,
            can_cancel=visit_request.status == "confirmed" and change_open,
            # 停用的分校停止公開預約（規格 3.2），公開時段也不列，不給改期；取消照常。
            # 預約方式不是自選場次（暫停、LINE、電話…）時官網沒有場次可選，也不給改期。
            can_reschedule=visit_request.status == "confirmed" and change_open and campus_active and slots_open,
            can_edit=visit_request.status == "confirmed" and change_open and campus_active,
            day_closed=day_closed,
        )


class VisitContactNoteOut(BaseModel):
    id: uuid.UUID
    note: str
    created_at: datetime
    # 誰記的：同一校多人接手時要知道找誰問。帳號刪除後為 None。
    created_by: uuid.UUID | None = None
    created_by_email: str | None = None
    created_by_display_name: str | None = None

    model_config = {"from_attributes": True}


# 人員填的原因（選填），記在案件歷程；匿名化時清掉。
ReasonText = Annotated[str | None, Field(max_length=500), AfterValidator(_reject_control_chars)]


class VisitRequestRescheduleRequest(BaseModel):
    new_slot_id: uuid.UUID
    reason: ReasonText = None


class VisitRequestCancelRequest(BaseModel):
    reason: ReasonText = None
    # 家長來電或傳訊息說不來、由同仁代為取消：取消原因記成家長，信件與統計才不會寫成園方取消。
    requested_by_parent: bool = False


VisitExcludeReason = Literal["test", "duplicate", "other"]


class VisitRequestExcludeRequest(BaseModel):
    """標記為排除（2026-10-15 規格 E3）：原因三選一；「其他」要寫說明（≤200 字）。"""

    model_config = {"extra": "forbid"}

    reason: VisitExcludeReason
    # validate_default：沒帶說明時也要跑下面的檢查，「其他」才擋得到；422 指到 note（計畫裁定 P16）。
    note: str | None = Field(default=None, max_length=200, validate_default=True)

    @field_validator("note")
    @classmethod
    def _note(cls, value: str | None, info: ValidationInfo) -> str | None:
        value = _reject_control_chars(value)
        cleaned = value.strip() if isinstance(value, str) else None
        if info.data.get("reason") == "other" and not cleaned:
            raise ValueError("選「其他」要寫說明")
        return cleaned or None


class VisitHistoryOut(BaseModel):
    """案件歷程一筆。source：staff＝後台人員（actor_email 是誰）、parent＝
    家長（官網送單或管理連結）、system＝定期工作；舊紀錄可能沒有來源。
    before／after 只含狀態、時段（slot_date、start_time、end_time）或下次聯絡
    時間（2026-10-06 以前的舊紀錄可能還有已拿掉的承辦人），不含家長個資。"""

    id: uuid.UUID
    event_type: str
    source: str | None
    actor_user_id: uuid.UUID | None
    actor_email: str | None
    actor_display_name: str | None = None
    before: dict | None
    after: dict | None
    reason: str | None
    created_at: datetime


class ParentAccessLinkOut(BaseModel):
    """目前有效的家長管理連結。案件明細只告訴後台「有沒有、什麼時候到期」，不回含
    token 的網址；要給家長時用「重新產生連結並寄出」或重寄確認信。"""

    created_at: datetime
    expires_at: datetime


class ResendConfirmationOut(BaseModel):
    """重寄確認信：已排入寄信佇列（實際寄出由定期工作處理）。"""

    queued: bool


class ParentAccessLinkCreatedOut(BaseModel):
    """manage_url 是可以直接給家長的完整網址（公開官網 origin＝
    WEBSITE_ADMIN_ORIGIN）；部署沒設定 origin 時為 None，只能用
    manage_url_fragment 自行組網址。兩者都含 token：後台只在這個回應拿得到，
    寄給家長的信由伺服器在寄件當下重算。"""

    manage_url: str | None
    manage_url_fragment: str
    expires_at: datetime
    replaced_previous: bool
    # 會寄信給家長：有 Email、場次還沒開始、而且有設定寄信（SMTP 或 Resend）。False 時園方要自行轉交連結。
    emailed: bool = False


class VisitRequestFullOut(VisitRequestDetailOut):
    """案件明細頁用：案件本身＋歷程、家長連結狀態。
    列表與各個轉換端點仍回 VisitRequestDetailOut，不必每列都查歷程。"""

    history: list[VisitHistoryOut]
    access_link: ParentAccessLinkOut | None
    # 該校的家長線上異動期限（參觀前幾小時），產生連結時要跟家長講清楚。
    parent_change_deadline_hours: int
    # consent_revision_id 是「預約文案」的第幾版，明細顯示用。
    consent_revision_version: int | None = None
    # 家長資料的樂觀鎖版本（PATCH /admin/visit-requests/{id}/details 帶回 expected_version）。
    # 是 details_version，不是上面的 version（那是下次聯絡時間的鎖）。
    details_version: int
    # 已依保存政策匿名化（visit_request.anonymized_at 有值）：資料已被換掉，後台不再開放修改。
    # 後台靠這個旗標判斷，不再比對稱呼字串。
    anonymized: bool
    # 參觀那天園方休假（含停班停課）而且還沒過，家長不能照常來（2026-12-22，parent_policy.day_closed）。
    # 只看日期與場次，不看案件狀態。
    day_closed: bool


class AdminDetailsUpdateOut(VisitRequestFullOut):
    """後台改家長資料的回應：改完的案件明細（含新的 details_version 與歷程）＋這次的結果。
    欄位清單只有欄位名；招生欄位名是招生訪視的（contact_name、phone、child_name、
    birthday、grade）。"""

    # 這次實際改變的預約欄位；送出的值和現值一樣就是空清單。
    changed_fields: list[str]
    # 一起改了的招生欄位／因為招生端另外改過而沒有跟著改的招生欄位。
    admissions_synced_fields: list[str]
    admissions_skipped_fields: list[str]
    # Email 改成新值，變更通知已排給新信箱。
    email_notified: bool
    # 原本的 Email 被改掉，舊的家長修改連結已失效（email_notified 時新連結隨信寄到新信箱，
    # 否則要給家長連結得「重新產生」）。
    access_link_reset: bool


class VisitContactNoteCreateRequest(BaseModel):
    note: str = Field(min_length=1, max_length=1000)
    # 帶時間＝改下次聯絡時間；帶 null 且有 expected_version＝「不用再追」，清掉
    # 案件上的追蹤時間；不帶（或舊版前端只送 null、沒帶版本）＝不動。
    follow_up_at: datetime | None = None
    # 有改下次聯絡時間時必填（會蓋掉案件上的值，要檢查版本）；
    # 只記一筆聯絡紀錄是新增，不會蓋掉別人的東西，可以省略。
    expected_version: int | None = Field(default=None, ge=1)

    @field_validator("note")
    @classmethod
    def _note_not_blank(cls, value: str) -> str:
        # 回傳值就是落庫的內容：前後空白不留，只有空白（含全形空格）的不收。
        value = _reject_control_chars(value).strip()
        if not value:
            raise ValueError("請填寫聯絡內容")
        return value

    @field_validator("follow_up_at")
    @classmethod
    def _follow_up_has_timezone(cls, value: datetime | None) -> datetime | None:
        # 沒有時區的時間會被當成 UTC，後台顯示差 8 小時。後台送出一律帶 +08:00，
        # 缺時區就是送錯了，直接擋下，不猜時區。
        if value is not None and value.tzinfo is None:
            raise ValueError("下次聯絡時間需要包含時區，請重新選擇時間")
        return value

    @property
    def clears_follow_up(self) -> bool:
        return (
            "follow_up_at" in self.model_fields_set
            and self.follow_up_at is None
            and self.expected_version is not None
        )

    @property
    def changes_follow_up(self) -> bool:
        return self.follow_up_at is not None or self.clears_follow_up

    @model_validator(mode="after")
    def _version_needed_for_follow_up(self) -> "VisitContactNoteCreateRequest":
        if self.follow_up_at is not None and self.expected_version is None:
            raise ValueError("設定下次聯絡時間時要帶 expected_version")
        return self


class VisitRuleIn(BaseModel):
    """0＝週一 … 6＝週日。"""

    weekday: int = Field(ge=0, le=6)
    start_time: time
    end_time: time
    slot_minutes: int = Field(ge=10, le=240)
    capacity: int = Field(gt=0, le=200)

    @field_validator("end_time")
    @classmethod
    def _end_after_start(cls, value: time, info) -> time:
        start = info.data.get("start_time")
        if start is not None and value <= start:
            raise ValueError("結束時間必須晚於開始時間")
        return value


class VisitRuleOut(VisitRuleIn):
    id: uuid.UUID

    model_config = {"from_attributes": True}


class VisitExceptionIn(BaseModel):
    exception_date: InputDate
    reason: Annotated[str | None, Field(max_length=200), AfterValidator(_reject_control_chars)] = None


class VisitExceptionOut(BaseModel):
    id: uuid.UUID
    exception_date: date
    reason: str | None

    model_config = {"from_attributes": True}


class VisitExceptionCreatedOut(VisitExceptionOut):
    closed_slots: int
    # 當天仍要來參觀的案件數；這些案件會出現在案件清單的「待人工處理」。
    affected_requests: int


class NotifiedVisitOut(BaseModel):
    """這天的停課通知已經寄給家長、預約仍是已確認的案件：取消休假後要去電說明照常參觀。"""

    id: uuid.UUID
    parent_name: str
    phone: str
    slot_date: date
    start_time: time
    end_time: time


class VisitExceptionRemovedOut(BaseModel):
    # 因這個休假日關閉、現在重新開放的時段（手動關閉的不動）。
    reopened_slots: int
    # 休假期間沒產生的場次，依每週規則補上的數量。
    created_slots: int
    # 要去電說明的家長（系統不會再寄「照常參觀」）。
    notified_visits: list[NotifiedVisitOut] = Field(default_factory=list)


class VisitScheduleSlotSyncOut(BaseModel):
    """存規則時，依規則產生、還沒被使用的未來時段跟著新規則調整的結果。"""

    # 不符合新規則、沒有任何紀錄指著而刪除的場次。
    removed: int
    # 不符合新規則、有歷史案件指著刪不掉，改成關閉（closed_source=rule）。
    closed: int
    # 之前因規則變更停用、現在又符合新規則而重新開放的場次。
    reopened: int
    # 名額還是舊規則的值（園方沒調過），改成新規則名額的場次。
    capacity_updated: int
    # 不符合新規則，但已有家長排入而維持原樣的場次。
    kept_booked: int
    # 上面那些場次在哪幾天（由近到遠、不重複；沒有就是空陣列），園方才知道要點月曆上的哪一天。
    kept_booked_dates: list[date]
    # 存檔當下依新規則補到最遠開放天數的新場次數。
    created: int = 0


class VisitScheduleOut(BaseModel):
    campus_key: str
    min_lead_hours: int
    max_advance_days: int
    rules: list[VisitRuleOut]
    exceptions: list[VisitExceptionOut]
    # 定期工作上次依規則補時段的台灣日期；還沒補過（或剛改規則）為 None。
    rules_extended_on: date | None = None
    # 規則與時間窗的樂觀鎖版本（booking_configs.schedule_version）。
    version: int
    # 只有 PUT（存規則）的回應有；GET 為 None。
    slot_sync: VisitScheduleSlotSyncOut | None = None


class VisitScheduleUpdate(BaseModel):
    # 畫面載入時的 version；不符回 409 VISIT_SCHEDULE_VERSION_CONFLICT。
    expected_version: int = Field(ge=1)
    min_lead_hours: int = Field(ge=0, le=24 * 14)
    max_advance_days: int = Field(ge=1, le=365)
    rules: list[VisitRuleIn] = Field(default_factory=list, max_length=50)


class SlotLookupBucketOut(BaseModel):
    key: Literal["within_1", "days_2_3", "days_4_7", "over_7", "none"]
    count: int


class SlotLookupSummaryOut(BaseModel):
    date_from: date
    date_to: date
    first_recorded_day: date | None
    total: int
    buckets: list[SlotLookupBucketOut]


class SlotUsageThresholdsOut(BaseModel):
    min_slots: int
    often_full_share: float
    rarely_booked_rate: float


class SlotUsageRowOut(BaseModel):
    weekday: int
    start_time: time
    end_time: time
    slot_count: int
    capacity_total: int
    booked: int
    fill_rate: float
    full_count: int
    signal: Literal["too_few", "often_full", "rarely_booked", "normal"]


class SlotUsageSlotsOut(BaseModel):
    weeks: int
    date_from: date
    date_to: date
    thresholds: SlotUsageThresholdsOut
    rows: list[SlotUsageRowOut]
    # 期間內這些場次上已標記排除的測試／重複案件（2026-10-15）；不算進已約。只數占名額的
    # （已確認、已完成、未到場）；已取消的本來就不在已約裡，不算進這個數字。
    excluded_cases: int = 0


class SlotUsageOut(BaseModel):
    campus_key: str
    booking_mode: str | None
    today: date
    lookups: SlotLookupSummaryOut
    slots: SlotUsageSlotsOut


# ---------------------------------------------------------------------------
# 國定假日匯入、停班停課（2026-10-14 規格 §2、§3）
# ---------------------------------------------------------------------------

CampusKeyList = Annotated[list[str], Field(min_length=1, max_length=5)]


def _unique_campus_keys(value: list[str]) -> list[str]:
    cleaned = [key.strip() for key in value]
    if any(not key for key in cleaned):
        raise ValueError("校區不能是空白")
    if len(set(cleaned)) != len(cleaned):
        raise ValueError("校區重複了")
    return cleaned


class HolidayOut(BaseModel):
    date: date
    name: str
    # 0＝星期一 … 6＝星期日（同 date.weekday()、visit_rules.weekday）。
    weekday: int


class HolidayCalendarOut(BaseModel):
    """解析好的辦公日曆，給後台預覽；還沒有寫入任何資料。"""

    source: Literal["open_data", "upload"]
    # 資料集上的檔名（例如「116年中華民國政府行政機關辦公日曆表」）或上傳的檔名。
    source_label: str
    years: list[int]
    holidays: list[HolidayOut]


class HolidayCalendarFetchIn(BaseModel):
    # 西元年；只收今年與明年（路由檢查）。
    year: int = Field(ge=2000, le=2100)


HolidayName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40), AfterValidator(_reject_control_chars)
]


class HolidayIn(BaseModel):
    date: InputDate
    name: HolidayName


class HolidayApplyIn(BaseModel):
    campus_keys: Annotated[CampusKeyList, AfterValidator(_unique_campus_keys)]
    holidays: Annotated[list[HolidayIn], Field(min_length=1, max_length=80)]
    # true＝只試算每校會建幾天、影響幾筆預約，不寫任何資料。
    dry_run: bool = True

    @field_validator("holidays")
    @classmethod
    def _unique_dates(cls, value: list[HolidayIn]) -> list[HolidayIn]:
        if len({h.date for h in value}) != len(value):
            raise ValueError("同一天出現兩次")
        return value


class HolidayApplyCampusOut(BaseModel):
    campus_key: str
    # 新建的休假日（dry run：會建的）。
    created: int
    # 那天已經是休假日，維持原樣。
    skipped_existing: int
    # 2026-12-31 起週末的節日也一律建休假日，固定是 0；欄位留著給舊版後台讀。
    skipped_weekend: int
    # 新休假日上已確認的預約（不會自動取消，要通知家長改約）。
    affected_requests: int
    affected_dates: list[date]


class HolidayApplyOut(BaseModel):
    dry_run: bool
    # 早於台北今天、略過的日子。
    skipped_past: int
    campuses: list[HolidayApplyCampusOut]


ClosureReason = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60), AfterValidator(_reject_control_chars)
]


class VisitClosureIn(BaseModel):
    closure_date: InputDate
    campus_keys: Annotated[CampusKeyList, AfterValidator(_unique_campus_keys)]
    # 會寫進給家長的停課通知，例如「颱風停班停課」。
    reason: ClosureReason
    # 有 Email 的家長寄停課通知（附修改連結）；正式站沒設寄信時不寄。
    notify_parents: bool = True
    dry_run: bool = True


class VisitClosureCampusOut(BaseModel):
    campus_key: str
    already_closed: bool
    closed_slots: int
    confirmed_requests: int
    with_email: int
    notified: int
    already_notified: int
    no_email: int
    # 沒有 Email、但停課通知會走 LINE 的（2026-11-16）。
    with_line: int = 0


class VisitClosureOut(BaseModel):
    dry_run: bool
    closure_date: date
    # 正式站有沒有設寄信；沒有時不會寄停課通知，家長要靠櫃台來電。
    parent_email_enabled: bool
    campuses: list[VisitClosureCampusOut]

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import date
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.notifications import vapid

Environment = Literal["development", "test", "production"]

# 既有園務系統資料庫，官網一律不得連線。
_FORBIDDEN_DB_NAMES = {"ivymanagement"}

# 一看就是範例或佔位的 session secret 字眼（.env.example 的值就是公開的）。
# production 用這種值等於任何人都能簽出 OAuth 握手 cookie、算出限流 HMAC key。
_PLACEHOLDER_SECRET_MARKERS = ("change-me", "changeme", "change_me", "example", "placeholder")


# 可以設 LINE 官方帳號的鍵：main＝園方群組推播用的帳號（WEBSITE_LINE_MESSAGING_*），hq＝總部／品牌帳號
# （WEBSITE_LINE_HQ_*，2026-11-25 通知型訊息用，docs/specs/2026-11-25-line-notification-messages-research.md），
# 其餘是五校各自的帳號（WEBSITE_LINE_<校>_*，2026-11-16 docs/specs/2026-11-16-line-integrations-design.md §2）。
# 順序＝後台顯示順序。main 與 hq 每校都能選來發家長通知；校區帳號只能用在自己那校。
LINE_MAIN_ACCOUNT = "main"
LINE_HQ_ACCOUNT = "hq"
LINE_SHARED_ACCOUNT_KEYS = (LINE_MAIN_ACCOUNT, LINE_HQ_ACCOUNT)
LINE_CAMPUS_ACCOUNT_KEYS = ("yihua", "minghua", "chongde", "international", "renwu")
# 有自己 webhook 網址（/line/webhook/<鍵>）、只處理一對一事件的帳號。
LINE_ONE_TO_ONE_ACCOUNT_KEYS = (LINE_HQ_ACCOUNT, *LINE_CAMPUS_ACCOUNT_KEYS)
LINE_ACCOUNT_KEYS = (LINE_MAIN_ACCOUNT, *LINE_ONE_TO_ONE_ACCOUNT_KEYS)
# LIFF ID：channel ID（數字）-英數（2026-11-28）。
LINE_LIFF_ID_RE = re.compile(r"[0-9]{6,20}-[A-Za-z0-9]{4,32}")


@dataclass(frozen=True, repr=False)
class LineAccountCredentials:
    """一個 LINE 官方帳號的 Messaging API 金鑰。repr 不印金鑰。"""

    key: str
    channel_secret: str
    access_token: str

    def __repr__(self) -> str:
        return f"LineAccountCredentials({self.key})"


@dataclass(frozen=True, repr=False)
class GoogleServiceAccount:
    """服務帳戶金鑰 JSON 裡用得到的三個欄位。repr 刻意不印任何內容（私鑰）。"""

    client_email: str
    private_key: str
    private_key_id: str | None = None

    def __repr__(self) -> str:
        return "GoogleServiceAccount(…)"


@dataclass(frozen=True, repr=False)
class OAuthClient:
    """OAuth 用戶端（ID＋密鑰）與一把 refresh token。repr 不印任何內容。"""

    client_id: str
    client_secret: str
    refresh_token: str

    def __repr__(self) -> str:
        return "OAuthClient(…)"

    @property
    def fingerprint(self) -> str:
        """換了任何一個值就換一份快取；只留雜湊，記憶體裡的快取鍵也不放 refresh token 本身。"""
        raw = f"{self.client_id}\n{self.client_secret}\n{self.refresh_token}".encode()
        return hashlib.sha256(raw).hexdigest()


def parse_google_service_account(raw: str) -> GoogleServiceAccount | None:
    """合法就回欄位，任何不合就回 None；呼叫端自己決定訊息，這裡不帶輸入內容。"""
    try:
        data = json.loads(raw)
    except ValueError:
        return None
    if not isinstance(data, dict):
        return None
    email, key, key_id = data.get("client_email"), data.get("private_key"), data.get("private_key_id")
    if not isinstance(email, str) or "@" not in email or not email.strip():
        return None
    if not isinstance(key, str) or not re.search(r"-----BEGIN [A-Z ]*PRIVATE KEY-----", key):
        return None
    return GoogleServiceAccount(email.strip(), key, key_id if isinstance(key_id, str) and key_id else None)


_SEARCH_CONSOLE_PROPERTY = re.compile(r"sc-domain:[A-Za-z0-9.-]+|https?://[^\s/]+(/\S*)?")


class Settings(BaseSettings):
    """官網後台設定。所有欄位一律來自環境變數，不寫死秘密或預設密碼。"""

    model_config = SettingsConfigDict(env_prefix="WEBSITE_", extra="ignore", hide_input_in_errors=True)

    environment: Environment = "development"
    database_url: str
    test_database_url: str | None = None
    media_root: str = "./var/media"
    # 素材存哪裡：local＝media_root（Railway volume，api 只能單一實例）；
    # s3＝S3 相容物件儲存（Cloudflare R2、AWS S3…），見 deploy/README.md。
    media_storage: Literal["local", "s3"] = "local"
    s3_bucket: str | None = None
    s3_endpoint_url: str | None = None
    s3_region: str | None = None
    s3_access_key_id: str | None = None
    s3_secret_access_key: str | None = Field(default=None, repr=False)
    s3_prefix: str = ""
    session_secret: str
    enable_fixture: bool = False
    admin_origin: str | None = None
    # 網域移轉過渡期（2026-11-11，docs/website-admin/migration-checklist.md）：除了 admin_origin，
    # 這些 origin 送來的寫入也接受 Origin 檢查（逗號分隔，例如正式網域接通後把 Railway 暫用網址放這裡）。
    # 信件、LINE、重設密碼連結與 OAuth 同源檢查仍只用 admin_origin。
    admin_extra_origins: str | None = None
    # 官網的 origin（2026-11-12，後台搬到獨立子網域時才需要設，例如 https://www.ivykidschool.com）。
    # 家長信裡的改期與重新預約連結、後台「複製家長連結」用它；家長頁的寫入也接受這個 Origin。
    # 沒設就沿用 admin_origin（後台與官網同一個網域時兩者相同）。
    public_origin: str | None = None
    google_client_id: str | None = None
    google_client_secret: str | None = Field(default=None, repr=False)
    google_redirect_uri: str | None = None
    line_channel_id: str | None = None
    line_channel_secret: str | None = Field(default=None, repr=False)
    line_redirect_uri: str | None = None
    notification_email_sink_dir: str | None = None
    # 真實寄信（SMTP）。沒設定 smtp_host 就不會寄；開發環境繼續用 sink_dir。
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None
    smtp_security: Literal["starttls", "ssl", "none"] = "starttls"
    # 真實寄信的另一條路：Resend 的 HTTPS API（2026-11-11）。和 SMTP 只能擇一；金鑰與寄件地址要一起設。
    # 寄件地址的網域要先在 Resend 驗證過（DNS 加 DKIM／SPF 紀錄），否則每封信都會被拒。
    resend_api_key: str | None = Field(default=None, repr=False)
    resend_from: str | None = None
    # LINE 官方帳號 Messaging API（園方群組推播）。與「用 LINE 登入」是不同
    # 類型的 channel，金鑰也不同，所以另外命名。兩個都有才啟用。
    line_messaging_channel_secret: str | None = Field(default=None, repr=False)
    line_messaging_access_token: str | None = Field(default=None, repr=False)
    # 各校自己的 LINE 官方帳號（2026-11-16）：家長通知、「我的預約」、好友數。和上面的園方群組推播帳號分開設，
    # 同一校兩個都設才算有；webhook 網址是 /api/website/v1/line/webhook/<校>（後台 LINE 通知頁會列出）。
    # 沒設的校區，家長通知只能選用上面那個帳號或關閉（後台 LINE 通知頁）。
    # 總部／品牌帳號（2026-11-25）：每校都能選來發家長通知；webhook 是 /api/website/v1/line/webhook/hq。
    line_hq_channel_secret: str | None = Field(default=None, repr=False)
    line_hq_access_token: str | None = Field(default=None, repr=False)
    # LINE 已核准開通「通知型訊息（範本型）」的帳號鍵，逗號分隔（例：hq）。沒列的帳號不會呼叫通知型訊息 API
    # （沒開通時 LINE 回 403）。列了之後還要在後台 LINE 通知頁替各校打開，才會真的送。
    line_pnp_accounts: str | None = None
    line_yihua_channel_secret: str | None = Field(default=None, repr=False)
    line_yihua_access_token: str | None = Field(default=None, repr=False)
    line_minghua_channel_secret: str | None = Field(default=None, repr=False)
    line_minghua_access_token: str | None = Field(default=None, repr=False)
    line_chongde_channel_secret: str | None = Field(default=None, repr=False)
    line_chongde_access_token: str | None = Field(default=None, repr=False)
    line_international_channel_secret: str | None = Field(default=None, repr=False)
    line_international_access_token: str | None = Field(default=None, repr=False)
    line_renwu_channel_secret: str | None = Field(default=None, repr=False)
    line_renwu_access_token: str | None = Field(default=None, repr=False)
    retention_allow_real_run: bool = False
    # 招生入學模組（2026-10）。預設關閉：規格 §15 Q1（預約同意書是否涵蓋參觀後的
    # 招生聯繫、招生訪視保存幾天）裁定前，正式站不可開啟。關閉時「標記已到場」
    # 不建招生訪視，/admin/admissions/* 不掛路由（404）；保存政策的招生類別照常。
    admissions_enabled: bool = False
    # 招生區域分析的公開地理資料（高雄市門牌、幼兒園）自動同步（2026-10-08 規格 §7）。
    # 所有環境預設關閉：開了會在 API 啟動後下載並匯入約 100MB 的門牌資料，正式站要先確認
    # 資料庫空間（deploy/README.md）。只在 admissions_enabled 也開時才有作用；CLI
    # `python -m app.cli geo-sync` 不看這個開關。
    geo_auto_sync: bool = False
    # 門牌檔案網址；留空＝自動在高雄市資料開放平台找最新月份。平台改版找不到時的退路。
    geo_doorplate_url: str | None = None
    geo_kindergartens_url: str = "https://kiang.github.io/ap.ece.moe.edu.tw/preschools.json"
    # 教育部幼兒園名單（2026-10-15）：kiang 每天從全國教保資訊網爬下的高雄市 CSV。營業中以它為準
    # （preschools.json 的 is_active 不會變回 0）；抓不到或格式不對時幼兒園整輪不換版。
    geo_kindergartens_registry_url: str = "https://kiang.github.io/ap.ece.moe.edu.tw/data/%E9%AB%98%E9%9B%84%E5%B8%82.csv"
    # 托嬰名單（2026-10-14）：kiang 每天整理的衛福部社家署公開資料。
    geo_babycare_url: str = "https://kiang.github.io/ncwisweb.sfaa.gov.tw/babycare.json"
    # 教育部統計處國民小學校別資料（2026-10-20 招生潛力與市佔率）：一學年一個 CSV，{year} 換成民國學年，只收 https。
    geo_elementary_url_template: str = "https://stats.moe.gov.tw/files/detail/{year}/{year}_basec.csv"
    # 背景迴圈多久醒來檢查一次（秒）；真的下載與否由「超過 30 天沒確認過」決定。
    geo_sync_check_seconds: int = Field(default=86400, ge=300, le=7 * 86400)
    # 各校 Facebook 粉專貼文 → 後台收件匣（docs/specs/2026-10-28-facebook-news-sync-design.md）。
    # token 是 Business Manager 系統使用者的 token（pages_show_list、pages_read_engagement），
    # pages 是「校區=粉專ID」逗號分隔；兩個都設才啟用，只設一個拒絕啟動。
    facebook_access_token: str | None = Field(default=None, repr=False)
    facebook_app_secret: str | None = Field(default=None, repr=False)
    facebook_pages: str | None = None
    facebook_graph_version: str = Field(default="v27.0", pattern=r"^v\d{1,2}\.\d$")
    facebook_sync_seconds: int = Field(default=3600, ge=600, le=86400)
    # 同一把 Page token 再讀粉專連結的 Instagram 專業帳號貼文，進同一個收件匣
    # （docs/specs/2026-11-12-external-integrations-design.md §2）。預設關；要先有 Facebook 同步，
    # 而且 Page token 要有 instagram_basic（見 deploy/README.md）。
    instagram_enabled: bool = False
    # Meta 名單型廣告（即時表單）→ 後台「廣告名單」收件匣（docs/specs/2026-11-26-meta-lead-inbox-design.md）。
    # 沿用上面的 token 與粉專清單；token 要再有 leads_retrieval、pages_manage_ads。預設關，開了要先有 Facebook 同步。
    meta_leads_enabled: bool = False
    # 2026-11-26（docs/specs/2026-11-26-line-group-reports-design.md §5）：五校粉專由不同的 FB 帳號管理，
    # 一把 token 換不到別校的 Page token。各校可以另外放自己粉專的 Page token（要出自同一個 App，
    # appsecret_proof 才對得上）；沒放的校區沿用 facebook_access_token。粉專貼文與名單都吃這個設定。
    facebook_yihua_access_token: str | None = Field(default=None, repr=False)
    facebook_minghua_access_token: str | None = Field(default=None, repr=False)
    facebook_chongde_access_token: str | None = Field(default=None, repr=False)
    facebook_international_access_token: str | None = Field(default=None, repr=False)
    facebook_renwu_access_token: str | None = Field(default=None, repr=False)
    # 只拉名單的粉專清單（格式同 facebook_pages）。有設就以這份為準，沒設沿用 facebook_pages；
    # 這樣加校區拉名單時，不會連帶把那校的粉專貼文也同步進消息草稿。
    meta_leads_pages: str | None = None
    meta_leads_sync_seconds: int = Field(default=60, ge=60, le=3600)
    # 沒轉成案件的名單（新的、略過的）收到幾天後刪除。
    meta_leads_retention_days: int = Field(default=90, ge=30, le=365)
    # Meta 廣告活動的花費與成效（docs/specs/2026-11-29-meta-ad-campaigns-design.md）。粉專權杖讀不到廣告花費，
    # 所以另外一把：用戶（或系統用戶）權杖，要有 ads_read，而且看得到下面的廣告帳號。不沿用 facebook_access_token，
    # 這把到期（用戶權杖 60 天）也不影響粉專貼文與名單。帳號清單是逗號分隔的廣告帳號 ID（純數字，前面帶 act_ 也收）。
    # 兩個都設才啟用；只設一個當成沒設、不擋啟動（變數分次設的時候別人的部署不會掛掉）。
    meta_ads_access_token: str | None = Field(default=None, repr=False)
    meta_ad_accounts: str | None = None
    meta_ads_sync_seconds: int = Field(default=3600, ge=600, le=86400)
    # Google Search Console（2026-11-12，docs/specs/2026-11-12-external-integrations-design.md §3）：
    # 服務帳戶金鑰整份 JSON ＋ 資源（sc-domain:網域 或 https://網址前置）。兩個都設才啟用、只設一個拒絕啟動。
    # JSON 在啟動時驗證；任何錯誤訊息都不帶內容。
    google_sc_service_account_json: str | None = Field(default=None, repr=False)
    google_sc_property: str | None = None
    # GA4 資源編號（純數字）；與上面的服務帳戶共用，唯讀讀 Google 廣告花費（docs/specs/2026-11-16-ad-roi-design.md §6.1）。
    ga4_property_id: str | None = None
    # CrUX（Chrome 使用者體驗報告）API 金鑰（§4）：沒設就不查。查的網站是 public_origin（沒設用 admin_origin）。
    crux_api_key: str | None = Field(default=None, repr=False)
    # Google 商家檔案與 Keyword Planner（2026-11-25，docs/specs/2026-11-25-business-profile-keyword-planner-design.md）：
    # 兩者都要 Google 帳號的 OAuth 授權（商家檔案的管理員、廣告帳戶的使用者都只能是 Google 帳號），共用一組 OAuth 用戶端
    # （ID＋密鑰），各自一把 refresh token。用戶端要建在「商家檔案 API 已核准」的那個 Google Cloud 專案。
    google_api_client_id: str | None = None
    google_api_client_secret: str | None = Field(default=None, repr=False)
    # 商家檔案：管理員帳號授權（scope business.manage）的 refresh token ＋「校區=地點ID」逗號分隔（先只有義華）。
    # 兩個都設才啟用、只設一個拒絕啟動；啟用時 OAuth 用戶端也要設。
    gbp_refresh_token: str | None = Field(default=None, repr=False)
    gbp_locations: str | None = None
    # Keyword Planner：可讀廣告帳戶的 Google 帳號授權（scope adwords）的 refresh token ＋ 廣告帳戶編號，兩個都設才啟用；
    # 經管理員帳戶存取時再設 login customer id（管理員帳戶編號）。
    # 存取等級（要 Basic 以上才能用 Keyword Planner）2026-09-09 起綁在 OAuth 用戶端所屬的 Google Cloud 專案，
    # 開發者權杖 Google 已不看；只有用舊版 API 時才需要設，設了才送。
    google_ads_refresh_token: str | None = Field(default=None, repr=False)
    google_ads_customer_id: str | None = None
    google_ads_login_customer_id: str | None = None
    google_ads_developer_token: str | None = Field(default=None, repr=False)
    google_ads_api_version: str = Field(default="v26", pattern=r"^v\d{2,3}$")
    # 兩者共用的背景迴圈多久醒來一次（秒）；要不要真的向 Google 要資料由同步自己判斷（商家檔案一天一次、
    # 關鍵字一週一次，新加的關鍵字下一輪就抓）。
    google_sync_seconds: int = Field(default=3600, ge=600, le=86400)
    # 到場、預繳回傳廣告平台（2026-11-16，docs/specs/2026-11-16-cookie-features-design.md §2）：每家都是
    # 「ID＋伺服器端金鑰」兩個都設才啟用、只設一個拒絕啟動；都沒設就不記點擊識別碼、不建待送工作。
    # GA4 Measurement Protocol：評估 ID（G-XXXX）＋ API 密鑰（GA4 管理 → 資料串流 → Measurement Protocol API 密鑰）。
    ga4_measurement_id: str | None = None
    ga4_api_secret: str | None = Field(default=None, repr=False)
    # Meta Conversions API：像素 ID（純數字）＋ 存取權杖（事件管理工具 → 設定 → 轉換 API）。
    meta_pixel_id: str | None = None
    meta_capi_token: str | None = Field(default=None, repr=False)
    meta_graph_version: str = "v26.0"
    # OpenAI Conversions API：像素 ID ＋ Conversions API 金鑰（廣告管理平台 → 轉換）。
    openai_pixel_id: str | None = None
    openai_capi_key: str | None = Field(default=None, repr=False)
    # LINE 廣告 Conversion API（2026-11-16，docs/specs/2026-11-16-line-integrations-design.md §8）：LINE Tag ID（UUID，
    # 和官網的 NUXT_PUBLIC_LINE_TAG_ID 同一個）＋ LINE 企業管理平台發的 Conversion API 存取權杖。台灣帳號能不能用要在
    # 企業管理平台確認；line_capi_test 為 true 時事件帶 test_flag（LINE 後台只當測試、不算轉換），先用它驗。
    line_tag_id: str | None = None
    line_capi_token: str | None = Field(default=None, repr=False)
    line_capi_test: bool = False
    # LIFF（2026-11-28，docs/specs/2026-11-28-line-apis-design.md §7）：家長在 LINE App 裡開預約頁時，預約當下就把這筆
    # 預約綁到他的 LINE。LIFF ID 形如 1234567890-AbcdEfgh（LINE Developers 的 LIFF app 或 LINE MINI App），和官網的
    # NUXT_PUBLIC_LINE_LIFF_ID 同一個值。驗 ID token 用的 channel ID 預設取 LIFF ID「-」前面那段，不同時才另外設。
    # LIFF 所屬的 channel 要和各校官方帳號在同一個 provider（userId 依 provider 發）。
    line_liff_id: str | None = None
    line_liff_channel_id: str | None = None
    # 園務系統定期拉官網招生資料用的唯讀同步端點（2026-11-20，docs/specs/2026-11-20-ivy-management-sync-api.md）：
    # JSON 物件「校區代號 → 金鑰的 SHA-256 十六進位字串（64 個 hex）」，例 {"yihua":"<64 hex>"}。env 只放雜湊、
    # 不放金鑰明文；沒設或空物件＝功能關閉（路由不掛，404）。啟動時驗證並正規化成小寫 hex；任何錯誤訊息都不帶內容。
    ivy_sync_key_hashes: str | None = Field(default=None, repr=False)
    # API 內建定期工作（排程發布、補時段、通知、清限流計數）的間隔秒數。
    # 沒設定時 production 每 60 秒一輪，其他環境關閉；設 0 明確關閉。
    background_jobs_interval_seconds: int | None = None
    # 公開端點限流要綁訪客而非代理。Nuxt server route 會把訪客 IP 放進
    # 這個 header；API 不直接對外時才可信任，見 deploy/README.md。
    trusted_client_ip_header: str | None = "x-website-client-ip"
    # 每個校區（共用素材另算一份）素材原檔的累計上限。單檔有上限（預設
    # 圖片 15 MB、影片 150 MB），但五校共用同一顆 volume，沒有累計上限時
    # 一個校區帳號反覆上傳就能把磁碟塞滿、讓其他校區也無法上傳。
    media_quota_bytes_per_campus: int = 5 * 1024 * 1024 * 1024
    # 單檔上限（規格 L140：初始圖片 15 MB、影片 150 MB，可由部署設定調整）。
    # API 的請求本文上限由這兩個值推導（較大者＋5 MB）。web 代理的本文上限
    # 另外讀 NUXT_MEDIA_MAX_UPLOAD_MB（預設 150，web/shared/request-guard.ts），
    # 不會自動同步：調高這裡時 web 那邊要設成兩者較大的值，否則大檔先被 web 以 413 擋下。
    media_max_image_mb: int = Field(default=15, ge=1, le=100)
    media_max_video_mb: int = Field(default=150, ge=1, le=2048)
    # 刪除的素材先標記待清理，過這麼多天才由定期工作真的刪檔，期間可以復原。
    media_purge_delay_days: int = Field(default=7, ge=1, le=90)
    # 操作紀錄（audit_log_entries）的來源 IP 與 User-Agent 保留天數（2026-11-12）：超過就由定期工作清成
    # NULL，紀錄本身（誰、何時、做了什麼）照留。下限 30 天，免得誤設成很小的值，事後查不到最近的異常登入來源。
    audit_client_info_retention_days: int = Field(default=365, ge=30, le=3650)
    # 影片上傳後的 poster 與轉檔（app/media/jobs.py）：background＝交給 API 程序內的
    # 背景處理，上傳馬上回應「處理中」；inline＝在上傳請求裡做完。沒設時正式站
    # background、其他環境 inline（測試與本機開發上傳完就能用）。
    media_video_processing: Literal["inline", "background"] | None = None
    media_jobs_poll_seconds: int = Field(default=5, ge=1, le=300)
    # migration 專用連線（schema owner）。沒設定時沿用 database_url；設定後
    # 執行期的 database_url 可以改成只有 DML 權限的角色，見 deploy/README.md。
    migration_database_url: str | None = Field(default=None, repr=False)
    # 請求用主連線池（app/db.py；限流另有固定的小池）。公開送單、後台與素材讀檔
    # 共用這個池，池太小或等待太久會讓匿名併發拖垮整個 API；預設與 PR #14 寫死的
    # 10＋10、等 10 秒相同。lock／idle-in-transaction 逾時（加上固定 30 秒的
    # statement_timeout）是最後一道防線。
    db_pool_size: int = Field(default=10, ge=1, le=50)
    db_max_overflow: int = Field(default=10, ge=0, le=50)
    db_pool_timeout_seconds: int = Field(default=10, ge=1, le=60)
    db_lock_timeout_ms: int = Field(default=10_000, ge=0, le=600_000)
    db_idle_in_transaction_timeout_ms: int = Field(default=300_000, ge=0, le=3_600_000)
    # 後台 session：閒置超過這麼久就失效（另有 12 小時絕對上限）。
    session_idle_minutes: int = Field(default=120, ge=5, le=720)
    # Cloudflare Turnstile（公開預約的機器人驗證）。兩個都設定才啟用；
    # 沒設定時公開送單不要求驗證，其他防線（限流、占位上限）照常。
    turnstile_site_key: str | None = None
    turnstile_secret_key: str | None = Field(default=None, repr=False)
    # 後台手機推播（Web Push，2026-11-05）：VAPID 金鑰一對，公鑰給瀏覽器訂閱用、私鑰只在伺服器簽章。
    # 公私鑰要一起設才啟用；`python -m app.cli generate-vapid-keys` 產生。subject 沒設就沿用 admin_origin。
    vapid_public_key: str | None = None
    vapid_private_key: str | None = Field(default=None, repr=False)
    vapid_subject: str | None = None
    # 公開預約的濫用上限（全部以伺服器端計數，超過回 429）。
    booking_slot_holds_per_source_per_day: int = Field(default=5, ge=1, le=1000)
    booking_submissions_per_campus_per_hour: int = Field(default=30, ge=1, le=10_000)
    # 公開 telemetry／點擊事件的全站上限：資料照留、不清除，改用上限封住
    # 單日可以被灌進來的列數。超過時安靜丟棄（仍回 204）。
    telemetry_global_per_minute: int = Field(default=600, ge=1, le=100_000)
    telemetry_daily_cap: int = Field(default=20_000, ge=1, le=10_000_000)
    analytics_clicks_global_per_minute: int = Field(default=120, ge=1, le=100_000)
    analytics_clicks_daily_cap: int = Field(default=5_000, ge=1, le=10_000_000)
    # 後台成效統計（瀏覽與速度、內容興趣）從哪一天（台北）起算（2026-11-20）。網域 11-11 才切到新站，
    # 之前只有內部的人與自動化驗證在看；11-12 /about 上線驗證又灌進約 250 次造訪。這天以前的紀錄
    # 照留、不刪，只是不列入統計。測試設成 None（不限），免得以「今天往前 N 天」種資料的測試隨日期失效。
    analytics_stats_start: date | None = date(2026, 11, 13)

    @field_validator(
        "google_client_id", "google_client_secret", "google_redirect_uri",
        "line_channel_id", "line_channel_secret", "line_redirect_uri",
    )
    @classmethod
    def _normalize_oauth_settings(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("admin_origin", "public_origin")
    @classmethod
    def _normalize_admin_origin(cls, value: str | None) -> str | None:
        """瀏覽器送的 Origin 不帶結尾斜線；設定成 https://host/ 時逐字比對會讓後台所有
        寫入都 403「Origin 不符」，登入卻照常成功，很難查（2026-10-06 稽核）。"""
        if value is None:
            return None
        return value.strip().rstrip("/") or None

    @field_validator("admin_extra_origins")
    @classmethod
    def _normalize_admin_extra_origins(cls, value: str | None) -> str | None:
        if value is None:
            return None
        origins = []
        for raw in re.split(r"[\s,]+", value.strip()):
            if not raw:
                continue
            parts = urlsplit(raw)
            if (
                parts.scheme not in ("http", "https") or not parts.hostname
                or parts.username or parts.password
                or parts.path not in ("", "/") or parts.query or parts.fragment
            ):
                raise ValueError("WEBSITE_ADMIN_EXTRA_ORIGINS 每一項都必須是不含路徑的網址（例如 https://舊網域）")
            origins.append(raw.rstrip("/"))
        return ",".join(origins) or None

    @field_validator("geo_doorplate_url")
    @classmethod
    def _geo_doorplate_url(cls, value: str | None) -> str | None:
        value = (value or "").strip()
        if value and not value.startswith("https://"):
            raise ValueError("WEBSITE_GEO_DOORPLATE_URL 必須是 https:// 網址")
        return value or None

    @field_validator("geo_kindergartens_url")
    @classmethod
    def _geo_kindergartens_url(cls, value: str) -> str:
        value = value.strip()
        if not value.startswith("https://"):
            raise ValueError("WEBSITE_GEO_KINDERGARTENS_URL 必須是 https:// 網址")
        return value

    @field_validator("geo_kindergartens_registry_url")
    @classmethod
    def _geo_kindergartens_registry_url(cls, value: str) -> str:
        value = value.strip()
        if not value.startswith("https://"):
            raise ValueError("WEBSITE_GEO_KINDERGARTENS_REGISTRY_URL 必須是 https:// 網址")
        return value

    @field_validator("geo_babycare_url")
    @classmethod
    def _geo_babycare_url(cls, value: str) -> str:
        value = value.strip()
        if not value.startswith("https://"):
            raise ValueError("WEBSITE_GEO_BABYCARE_URL 必須是 https:// 網址")
        return value

    @field_validator("geo_elementary_url_template")
    @classmethod
    def _geo_elementary_url_template(cls, value: str) -> str:
        value = value.strip()
        if not value.startswith("https://") or "{year}" not in value:
            raise ValueError("WEBSITE_GEO_ELEMENTARY_URL_TEMPLATE 必須是含 {year} 的 https:// 網址")
        return value

    @field_validator("background_jobs_interval_seconds")
    @classmethod
    def _sane_background_interval(cls, value: int | None) -> int | None:
        if value is not None and value != 0 and not 10 <= value <= 3600:
            raise ValueError("WEBSITE_BACKGROUND_JOBS_INTERVAL_SECONDS 必須是 0（關閉）或 10–3600 秒")
        return value

    @field_validator(
        "line_messaging_channel_secret", "line_messaging_access_token",
        "line_hq_channel_secret", "line_hq_access_token", "line_pnp_accounts",
        "line_yihua_channel_secret", "line_yihua_access_token",
        "line_minghua_channel_secret", "line_minghua_access_token",
        "line_chongde_channel_secret", "line_chongde_access_token",
        "line_international_channel_secret", "line_international_access_token",
        "line_renwu_channel_secret", "line_renwu_access_token",
        "turnstile_site_key", "turnstile_secret_key", "migration_database_url",
        "vapid_public_key", "vapid_private_key", "vapid_subject",
        "facebook_access_token", "facebook_app_secret",
        "facebook_yihua_access_token", "facebook_minghua_access_token", "facebook_chongde_access_token",
        "facebook_international_access_token", "facebook_renwu_access_token",
        "google_sc_service_account_json", "google_sc_property", "crux_api_key", "ga4_property_id",
        "ga4_measurement_id", "ga4_api_secret", "meta_pixel_id", "meta_capi_token", "meta_ads_access_token",
        "openai_pixel_id", "openai_capi_key", "line_tag_id", "line_capi_token",
        "line_liff_id", "line_liff_channel_id",
        "google_api_client_id", "google_api_client_secret", "gbp_refresh_token", "gbp_locations",
        "google_ads_developer_token", "google_ads_refresh_token", "google_ads_customer_id", "google_ads_login_customer_id",
    )
    @classmethod
    def _normalize_line_messaging(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("google_sc_service_account_json")
    @classmethod
    def _check_service_account_json(cls, value: str | None) -> str | None:
        # 訊息不帶輸入內容（私鑰）；hide_input_in_errors 也已開。
        if value is not None and parse_google_service_account(value) is None:
            raise ValueError(
                "WEBSITE_GOOGLE_SC_SERVICE_ACCOUNT_JSON 必須是服務帳戶金鑰的 JSON，"
                "要有 client_email 與 private_key"
            )
        return value

    @field_validator("google_sc_property")
    @classmethod
    def _check_search_console_property(cls, value: str | None) -> str | None:
        if value is not None and _SEARCH_CONSOLE_PROPERTY.fullmatch(value) is None:
            raise ValueError("WEBSITE_GOOGLE_SC_PROPERTY 格式是 sc-domain:網域（例 sc-domain:example.com）或 https:// 網址")
        return value

    @field_validator("ga4_property_id")
    @classmethod
    def _check_ga4_property_id(cls, value: str | None) -> str | None:
        if value is not None and re.fullmatch(r"[0-9]{6,12}", value) is None:
            raise ValueError("WEBSITE_GA4_PROPERTY_ID 應為 GA4 資源編號（純數字）")
        return value

    @field_validator("gbp_locations")
    @classmethod
    def _parse_gbp_locations(cls, value: str | None) -> str | None:
        """正規化成「key=id,key=id」：校區要是已知校區，地點 ID 全數字（也收 locations/<ID> 的寫法），同一校不能出現兩次。"""
        if value is None:
            return None
        from app.campuses.models import CAMPUS_KEYS  # 延後匯入，理由同 _parse_ivy_sync_key_hashes

        pairs: dict[str, str] = {}
        for raw in value.split(","):
            raw = raw.strip()
            if not raw:
                continue
            match = re.fullmatch(r"([a-z]+)\s*=\s*(?:locations/)?(\d{5,32})", raw)
            if match is None:
                raise ValueError("WEBSITE_GBP_LOCATIONS 格式是「校區=地點ID」逗號分隔，例 yihua=12345678901234567890")
            key, location_id = match.groups()
            if key not in CAMPUS_KEYS:
                raise ValueError("WEBSITE_GBP_LOCATIONS 含有不認得的校區代號")
            if key in pairs:
                raise ValueError(f"WEBSITE_GBP_LOCATIONS 的 {key} 出現兩次")
            pairs[key] = location_id
        return ",".join(f"{k}={v}" for k, v in pairs.items()) or None

    @field_validator("google_ads_customer_id", "google_ads_login_customer_id")
    @classmethod
    def _normalize_google_ads_customer(cls, value: str | None) -> str | None:
        """Google Ads 介面上寫成 582-345-1021；API 要不含連字號的 10 碼。"""
        if value is None:
            return None
        digits = value.replace("-", "").replace(" ", "")
        if re.fullmatch(r"[0-9]{10}", digits) is None:
            raise ValueError("Google Ads 帳戶編號應為 10 碼數字（可寫成 123-456-7890）")
        return digits

    @field_validator("ivy_sync_key_hashes", mode="before")
    @classmethod
    def _parse_ivy_sync_key_hashes(cls, value: object) -> str | None:
        """正規化成排序過的緊湊 JSON（hex 一律小寫）；空白、空物件視為未設定。
        校區必須是已知校區、值必須是 64 個 hex。訊息一律不帶輸入內容（那是金鑰的雜湊）。"""
        if value is None:
            return None
        if isinstance(value, str):
            if not value.strip():
                return None
            try:
                value = json.loads(value)
            except ValueError:
                raise ValueError("WEBSITE_IVY_SYNC_KEY_HASHES 必須是 JSON 物件（校區代號 → SHA-256 十六進位字串）") from None
        if not isinstance(value, dict):
            raise ValueError("WEBSITE_IVY_SYNC_KEY_HASHES 必須是 JSON 物件（校區代號 → SHA-256 十六進位字串）")
        if not value:
            return None
        # 延後匯入：app.campuses.models 經 app.db 匯入本模組，頂層匯入會循環。
        from app.campuses.models import CAMPUS_KEYS

        normalized: dict[str, str] = {}
        for campus, digest in value.items():
            if campus not in CAMPUS_KEYS:
                raise ValueError("WEBSITE_IVY_SYNC_KEY_HASHES 含有不認得的校區代號")
            if not isinstance(digest, str) or re.fullmatch(r"[0-9a-fA-F]{64}", digest) is None:
                raise ValueError(f"WEBSITE_IVY_SYNC_KEY_HASHES 的 {campus} 必須是 64 個十六進位字元（金鑰的 SHA-256）")
            normalized[campus] = digest.lower()
        return json.dumps(normalized, sort_keys=True, separators=(",", ":"))

    @field_validator("facebook_pages", "meta_leads_pages")
    @classmethod
    def _parse_facebook_pages(cls, value: str | None, info) -> str | None:
        """正規化成「key=id,key=id」；校區代號小寫英文、粉專 ID 全數字，同一校不能出現兩次。"""
        if value is None or not value.strip():
            return None
        name = f"WEBSITE_{info.field_name.upper()}"
        pairs: dict[str, str] = {}
        for raw in value.split(","):
            raw = raw.strip()
            if not raw:
                continue
            match = re.fullmatch(r"([a-z][a-z0-9_-]{0,31})\s*=\s*(\d{5,32})", raw)
            if match is None:
                raise ValueError(f"{name} 格式是「校區=粉專ID」逗號分隔，例 yihua=1234567890")
            key, page_id = match.groups()
            if key in pairs:
                raise ValueError(f"{name} 的 {key} 出現兩次")
            pairs[key] = page_id
        return ",".join(f"{k}={v}" for k, v in pairs.items()) or None

    @field_validator("meta_ad_accounts")
    @classmethod
    def _parse_meta_ad_accounts(cls, value: str | None) -> str | None:
        """正規化成「id,id」：廣告帳號 ID 全數字（前面的 act_ 拿掉），重複的只留一個。"""
        if value is None or not value.strip():
            return None
        accounts: list[str] = []
        for raw in value.split(","):
            raw = raw.strip().removeprefix("act_")
            if not raw:
                continue
            if re.fullmatch(r"\d{5,32}", raw) is None:
                raise ValueError("WEBSITE_META_AD_ACCOUNTS 格式是廣告帳號 ID 逗號分隔，例 1234567890123456")
            if raw not in accounts:
                accounts.append(raw)
        return ",".join(accounts) or None

    @field_validator("s3_bucket", "s3_endpoint_url", "s3_region", "s3_access_key_id", "s3_secret_access_key")
    @classmethod
    def _normalize_s3(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip() or None

    @field_validator("s3_prefix")
    @classmethod
    def _normalize_s3_prefix(cls, value: str) -> str:
        value = value.strip().strip("/")
        if not value:
            return ""
        if not re.fullmatch(r"[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*", value) or ".." in value:
            raise ValueError("WEBSITE_S3_PREFIX 只能是英數、.、_、- 組成的路徑")
        return f"{value}/"

    def media_max_bytes(self, kind: str) -> int:
        """kind 是 "image" 或 "video"。"""
        megabytes = self.media_max_video_mb if kind == "video" else self.media_max_image_mb
        return megabytes * 1024 * 1024

    @property
    def media_upload_body_limit(self) -> int:
        """素材上傳請求本文上限：最大單檔再加 multipart 欄位與邊界的餘裕。"""
        return max(self.media_max_bytes("image"), self.media_max_bytes("video")) + 5 * 1024 * 1024

    @property
    def allowed_origins(self) -> frozenset[str]:
        """後台與家長頁寫入時接受的 Origin：admin_origin 加上過渡期的 admin_extra_origins。"""
        extras = (self.admin_extra_origins or "").split(",")
        return frozenset(o for o in (self.admin_origin, *extras) if o)

    def origin_allowed(self, origin: str | None) -> bool:
        """沒設 admin_origin（開發、測試）或請求沒帶 Origin 時不擋，與原本逐字比對 admin_origin 的語意相同。"""
        if not self.admin_origin or origin is None:
            return True
        return origin in self.allowed_origins

    @property
    def parent_origin(self) -> str | None:
        """家長看得到的連結用的官網 origin：public_origin，沒設就是 admin_origin。"""
        return self.public_origin or self.admin_origin

    def parent_origin_allowed(self, origin: str | None) -> bool:
        """家長頁（改期連結）寫入時的 Origin 檢查：後台接受的那些，再加上官網的 public_origin。
        後台搬到獨立子網域後，家長頁仍在官網主機上，Origin 是官網。"""
        if self.origin_allowed(origin):
            return True
        return bool(self.public_origin) and origin == self.public_origin

    @property
    def s3_configured(self) -> bool:
        return bool(self.s3_bucket and self.s3_access_key_id and self.s3_secret_access_key)

    @property
    def real_email_enabled(self) -> bool:
        """有沒有設定真實寄信（SMTP 或 Resend）。家長信、重設密碼連結寄不寄得出去都看這個；
        本機 sink 資料夾不算（那只是把信寫成檔案）。"""
        return bool(self.smtp_host or self.resend_api_key)

    @property
    def line_messaging_enabled(self) -> bool:
        return bool(self.line_messaging_channel_secret and self.line_messaging_access_token)

    def _line_pair(self, key: str) -> tuple[str | None, str | None]:
        if key == LINE_MAIN_ACCOUNT:
            return self.line_messaging_channel_secret, self.line_messaging_access_token
        return getattr(self, f"line_{key}_channel_secret"), getattr(self, f"line_{key}_access_token")

    @property
    def line_accounts(self) -> dict[str, LineAccountCredentials]:
        """設好的 LINE 官方帳號（main＝園方群組推播用的那個），依 LINE_ACCOUNT_KEYS 的順序。"""
        accounts: dict[str, LineAccountCredentials] = {}
        for key in LINE_ACCOUNT_KEYS:
            secret, token = self._line_pair(key)
            if secret and token:
                accounts[key] = LineAccountCredentials(key, secret, token)
        return accounts

    @property
    def line_liff_client_id(self) -> str | None:
        """驗 LIFF ID token 用的 channel ID；沒設 LIFF 回 None。"""
        if not self.line_liff_id:
            return None
        return self.line_liff_channel_id or self.line_liff_id.split("-", 1)[0]

    @property
    def line_liff_url(self) -> str | None:
        """在 LINE 裡開 LIFF app 的網址（後面可以接路徑）；沒設 LIFF 回 None。"""
        return f"https://liff.line.me/{self.line_liff_id}" if self.line_liff_id else None

    @property
    def line_pnp_account_keys(self) -> frozenset[str]:
        """WEBSITE_LINE_PNP_ACCOUNTS 列的帳號鍵（LINE 已開通通知型訊息）。"""
        raw = self.line_pnp_accounts or ""
        return frozenset(part.strip().lower() for part in raw.split(",") if part.strip())

    @property
    def background_jobs_interval(self) -> int:
        """0 代表不在 API 程序內跑定期工作。本機開發與測試預設關閉，避免
        背景自己動資料；正式站預設開啟，因為沒有另外的排程在呼叫 CLI。"""
        if self.background_jobs_interval_seconds is not None:
            return self.background_jobs_interval_seconds
        return 60 if self.environment == "production" else 0

    @property
    def media_video_processing_mode(self) -> Literal["inline", "background"]:
        if self.media_video_processing is not None:
            return self.media_video_processing
        return "background" if self.environment == "production" else "inline"

    @property
    def facebook_enabled(self) -> bool:
        return bool(self.facebook_access_token and self.facebook_pages)

    @property
    def search_console_enabled(self) -> bool:
        return bool(self.google_sc_service_account_json and self.google_sc_property)

    @property
    def ga4_ads_enabled(self) -> bool:
        return bool(self.google_sc_service_account_json and self.ga4_property_id)

    @property
    def google_sc_service_account(self) -> GoogleServiceAccount | None:
        """啟動時已驗證過格式；沒設定回 None。"""
        if not self.google_sc_service_account_json:
            return None
        return parse_google_service_account(self.google_sc_service_account_json)

    @property
    def gbp_enabled(self) -> bool:
        """商家檔案同步：refresh token、地點、OAuth 用戶端都有（model_validator 保證前兩個有就有第三個）。"""
        return bool(self.gbp_refresh_token and self.gbp_locations and self.google_api_client_id)

    @property
    def gbp_oauth(self) -> OAuthClient | None:
        if not self.gbp_enabled:
            return None
        assert self.google_api_client_id and self.google_api_client_secret and self.gbp_refresh_token
        return OAuthClient(self.google_api_client_id, self.google_api_client_secret, self.gbp_refresh_token)

    @property
    def google_ads_oauth(self) -> OAuthClient | None:
        if not self.google_ads_enabled:
            return None
        assert self.google_api_client_id and self.google_api_client_secret and self.google_ads_refresh_token
        return OAuthClient(self.google_api_client_id, self.google_api_client_secret, self.google_ads_refresh_token)

    @property
    def gbp_location_ids(self) -> dict[str, str]:
        """校區 → 地點 ID（格式已在 _parse_gbp_locations 驗過）。"""
        if not self.gbp_locations:
            return {}
        return dict(pair.split("=", 1) for pair in self.gbp_locations.split(","))

    @property
    def google_ads_enabled(self) -> bool:
        return bool(self.google_ads_refresh_token and self.google_ads_customer_id and self.google_api_client_id)

    @property
    def crux_enabled(self) -> bool:
        return bool(self.crux_api_key)

    @property
    def ad_conversion_platforms(self) -> tuple[str, ...]:
        """設定了伺服器端金鑰、要回傳到場與預繳的平台（順序固定：ga4、meta、openai、line）。"""
        enabled = {
            "ga4": bool(self.ga4_measurement_id and self.ga4_api_secret),
            "meta": bool(self.meta_pixel_id and self.meta_capi_token),
            "openai": bool(self.openai_pixel_id and self.openai_capi_key),
            "line": bool(self.line_tag_id and self.line_capi_token),
        }
        return tuple(platform for platform, on in enabled.items() if on)

    @property
    def crux_origin(self) -> str | None:
        """CrUX 查哪個網站：家長看得到的官網 origin（public_origin，沒設就是 admin_origin）；都沒設回 None。"""
        return self.parent_origin

    @property
    def instagram_sync_enabled(self) -> bool:
        """開關開著而且 Facebook 同步也啟用（model_validator 保證兩者同時成立）。"""
        return self.instagram_enabled and self.facebook_enabled

    @property
    def meta_leads_sync_enabled(self) -> bool:
        """開關開著而且 Facebook 同步也啟用（model_validator 保證兩者同時成立）。"""
        return self.meta_leads_enabled and self.facebook_enabled

    @property
    def meta_ad_account_ids(self) -> list[str]:
        """要抓花費的廣告帳號 ID（格式已在 _parse_meta_ad_accounts 驗過）。"""
        return self.meta_ad_accounts.split(",") if self.meta_ad_accounts else []

    @property
    def meta_ads_enabled(self) -> bool:
        """權杖與廣告帳號都設了才抓 Meta 廣告花費。"""
        return bool(self.meta_ads_access_token and self.meta_ad_accounts)

    @property
    def facebook_page_ids(self) -> dict[str, str]:
        """校區 → 粉專 ID（格式已在 _parse_facebook_pages 驗過）。"""
        if not self.facebook_pages:
            return {}
        return dict(pair.split("=", 1) for pair in self.facebook_pages.split(","))

    @property
    def meta_leads_page_ids(self) -> dict[str, str]:
        """拉名單的校區 → 粉專 ID：有設 meta_leads_pages 用它，沒設沿用 facebook_pages。"""
        if not self.meta_leads_pages:
            return self.facebook_page_ids
        return dict(pair.split("=", 1) for pair in self.meta_leads_pages.split(","))

    def facebook_token_for(self, campus_key: str | None) -> str | None:
        """這校粉專要用的 token：有放這校自己的就用，沒有沿用共用的那把。"""
        own = getattr(self, f"facebook_{campus_key}_access_token", None) if campus_key else None
        return own or self.facebook_access_token

    @property
    def ivy_sync_hashes(self) -> dict[str, str]:
        """校區 → 金鑰的 SHA-256（小寫 hex；格式已在 _parse_ivy_sync_key_hashes 驗過）。"""
        if not self.ivy_sync_key_hashes:
            return {}
        return dict(json.loads(self.ivy_sync_key_hashes))

    @property
    def ivy_sync_enabled(self) -> bool:
        """園務同步端點有沒有開：至少一個校區設了金鑰雜湊。"""
        return bool(self.ivy_sync_hashes)

    @property
    def turnstile_enabled(self) -> bool:
        return bool(self.turnstile_site_key and self.turnstile_secret_key)

    @property
    def web_push_enabled(self) -> bool:
        return bool(self.vapid_public_key and self.vapid_private_key)

    @property
    def web_push_subject(self) -> str | None:
        """VAPID JWT 的 sub：明確設定的優先，否則沿用後台網址（推播服務出問題時用它聯絡我們）。"""
        subject = self.vapid_subject or self.admin_origin
        return vapid.normalize_subject(subject) if subject else None

    def active_migration_database_url(self) -> str:
        """alembic 用的連線：test 環境一律用測試庫；其他環境優先用 migration 專用連線。"""
        if self.environment == "test":
            return self.active_database_url()
        return self.migration_database_url or self.database_url

    @property
    def google_oauth_enabled(self) -> bool:
        return bool(self.google_client_id and self.google_client_secret and self.google_redirect_uri)

    @property
    def line_oauth_enabled(self) -> bool:
        return bool(self.line_channel_id and self.line_channel_secret and self.line_redirect_uri)

    @field_validator("database_url", "test_database_url", "migration_database_url")
    @classmethod
    def _reject_shared_business_database(cls, value: str | None) -> str | None:
        if value is None:
            return value
        lowered = value.lower()
        for forbidden in _FORBIDDEN_DB_NAMES:
            if forbidden in lowered:
                raise ValueError(
                    "官網必須使用獨立資料庫，偵測到連線字串指向既有園務系統資料庫"
                )
        return value

    @field_validator("session_secret")
    @classmethod
    def _reject_weak_secret(cls, value: str) -> str:
        if not value or len(value) < 16:
            raise ValueError("WEBSITE_SESSION_SECRET 未設定或長度不足，拒絕啟動")
        return value

    @model_validator(mode="after")
    def _validate_environment_rules(self) -> "Settings":
        self._check_oauth_provider(
            "Google", "google", "CLIENT_ID、CLIENT_SECRET",
            (self.google_client_id, self.google_client_secret), self.google_redirect_uri,
        )
        self._check_oauth_provider(
            "LINE", "line", "CHANNEL_ID、CHANNEL_SECRET",
            (self.line_channel_id, self.line_channel_secret), self.line_redirect_uri,
        )
        if self.environment == "test":
            if not self.test_database_url:
                raise ValueError("test 環境必須明確設定 WEBSITE_TEST_DATABASE_URL")
            if "test" not in self.test_database_url.lower():
                raise ValueError(
                    "WEBSITE_TEST_DATABASE_URL 必須是明確標示的測試資料庫，"
                    "不得指向開發或正式資料庫"
                )
        if self.environment == "production" and self.enable_fixture:
            raise ValueError("production 環境禁止啟用 fixture 模式")
        s3_fields = (self.s3_bucket, self.s3_access_key_id, self.s3_secret_access_key)
        if any(s3_fields) and not all(s3_fields):
            raise ValueError("S3 必須同時設定 WEBSITE_S3_BUCKET、WEBSITE_S3_ACCESS_KEY_ID 與 WEBSITE_S3_SECRET_ACCESS_KEY")
        if self.media_storage == "s3" and not self.s3_configured:
            raise ValueError("WEBSITE_MEDIA_STORAGE=s3 需要設定 S3 bucket 與金鑰")
        if self.s3_endpoint_url:
            endpoint = urlsplit(self.s3_endpoint_url)
            if not endpoint.hostname or endpoint.username or endpoint.password or endpoint.path not in ("", "/"):
                raise ValueError("WEBSITE_S3_ENDPOINT_URL 必須是不含帳密與路徑的網址")
            if self.environment == "production" and endpoint.scheme != "https":
                raise ValueError("production 環境的 WEBSITE_S3_ENDPOINT_URL 必須使用 HTTPS")
        if self.geo_auto_sync and self.db_pool_size < 2 and self.db_max_overflow < 1:
            # 公開資料同步（app/admissions/geo/sync.py）整段期間用一條專用連線握 advisory lock；
            # 連線池只有一條又不能溢出時，那條就是全部，同步期間所有請求都借不到連線。
            raise ValueError(
                "WEBSITE_GEO_AUTO_SYNC 開啟時，連線池要能多借一條給同步用："
                "WEBSITE_DB_POOL_SIZE 至少 2，或 WEBSITE_DB_MAX_OVERFLOW 至少 1"
            )
        if bool(self.facebook_access_token) != bool(self.facebook_pages):
            raise ValueError("Facebook 粉專同步必須同時設定 WEBSITE_FACEBOOK_ACCESS_TOKEN 與 WEBSITE_FACEBOOK_PAGES")
        if bool(self.google_sc_service_account_json) != bool(self.google_sc_property):
            raise ValueError(
                "Search Console 必須同時設定 WEBSITE_GOOGLE_SC_SERVICE_ACCOUNT_JSON 與 WEBSITE_GOOGLE_SC_PROPERTY"
            )
        if bool(self.google_api_client_id) != bool(self.google_api_client_secret):
            raise ValueError(
                "Google API 的 OAuth 用戶端必須同時設定 WEBSITE_GOOGLE_API_CLIENT_ID 與 WEBSITE_GOOGLE_API_CLIENT_SECRET"
            )
        if bool(self.gbp_refresh_token) != bool(self.gbp_locations):
            raise ValueError("Google 商家檔案必須同時設定 WEBSITE_GBP_REFRESH_TOKEN 與 WEBSITE_GBP_LOCATIONS")
        if self.gbp_refresh_token and not self.google_api_client_id:
            raise ValueError(
                "Google 商家檔案要搭配 OAuth 用戶端：請設定 WEBSITE_GOOGLE_API_CLIENT_ID 與 WEBSITE_GOOGLE_API_CLIENT_SECRET"
            )
        ads = (self.google_ads_refresh_token, self.google_ads_customer_id)
        if any(ads) and not all(ads):
            raise ValueError("Keyword Planner 必須同時設定 WEBSITE_GOOGLE_ADS_REFRESH_TOKEN 與 WEBSITE_GOOGLE_ADS_CUSTOMER_ID")
        if all(ads) and not self.google_api_client_id:
            raise ValueError(
                "Keyword Planner 要搭配 OAuth 用戶端：請設定 WEBSITE_GOOGLE_API_CLIENT_ID 與 WEBSITE_GOOGLE_API_CLIENT_SECRET"
            )
        if (self.google_ads_login_customer_id or self.google_ads_developer_token) and not all(ads):
            raise ValueError(
                "WEBSITE_GOOGLE_ADS_LOGIN_CUSTOMER_ID、WEBSITE_GOOGLE_ADS_DEVELOPER_TOKEN 要搭配 "
                "WEBSITE_GOOGLE_ADS_REFRESH_TOKEN 與 WEBSITE_GOOGLE_ADS_CUSTOMER_ID"
            )
        if self.instagram_enabled and not self.facebook_enabled:
            raise ValueError(
                "WEBSITE_INSTAGRAM_ENABLED 要搭配 Facebook 粉專同步："
                "請同時設定 WEBSITE_FACEBOOK_ACCESS_TOKEN 與 WEBSITE_FACEBOOK_PAGES"
            )
        if self.meta_leads_enabled and not self.facebook_enabled:
            raise ValueError(
                "WEBSITE_META_LEADS_ENABLED 要搭配 Facebook 粉專同步："
                "請同時設定 WEBSITE_FACEBOOK_ACCESS_TOKEN 與 WEBSITE_FACEBOOK_PAGES"
            )
        if bool(self.turnstile_site_key) != bool(self.turnstile_secret_key):
            raise ValueError("Turnstile 必須同時設定 WEBSITE_TURNSTILE_SITE_KEY 與 WEBSITE_TURNSTILE_SECRET_KEY")
        if bool(self.line_messaging_channel_secret) != bool(self.line_messaging_access_token):
            raise ValueError(
                "LINE 推播必須同時設定 WEBSITE_LINE_MESSAGING_CHANNEL_SECRET 與 WEBSITE_LINE_MESSAGING_ACCESS_TOKEN"
            )
        for key in LINE_ONE_TO_ONE_ACCOUNT_KEYS:
            secret, token = self._line_pair(key)
            if bool(secret) != bool(token):
                env = f"WEBSITE_LINE_{key.upper()}"
                raise ValueError(f"LINE 官方帳號必須同時設定 {env}_CHANNEL_SECRET 與 {env}_ACCESS_TOKEN")
        # 通知型訊息：列的帳號要是認得的鍵、而且金鑰設好了（打錯字不默默當沒開）。
        configured = self.line_accounts
        for key in self.line_pnp_account_keys:
            if key not in LINE_ACCOUNT_KEYS:
                raise ValueError(f"WEBSITE_LINE_PNP_ACCOUNTS 有不認得的帳號鍵：{key}（可用：{', '.join(LINE_ACCOUNT_KEYS)}）")
            if key not in configured:
                raise ValueError(f"WEBSITE_LINE_PNP_ACCOUNTS 列了 {key}，但這個帳號的 Channel secret 與 access token 還沒設定")
        # LIFF：格式打錯不默默當沒開（官網前端的同名變數用同一條規則）。
        if self.line_liff_id and not LINE_LIFF_ID_RE.fullmatch(self.line_liff_id):
            raise ValueError("WEBSITE_LINE_LIFF_ID 格式不符：應該像 1234567890-AbcdEfgh")
        if self.line_liff_channel_id and (not self.line_liff_id or not self.line_liff_channel_id.isdigit()):
            raise ValueError("WEBSITE_LINE_LIFF_CHANNEL_ID 要是純數字，而且要搭配 WEBSITE_LINE_LIFF_ID")
        if bool(self.vapid_public_key) != bool(self.vapid_private_key):
            raise ValueError("手機推播必須同時設定 WEBSITE_VAPID_PUBLIC_KEY 與 WEBSITE_VAPID_PRIVATE_KEY")
        # 回傳廣告平台（2026-11-16）：ID 與金鑰成對；ID 格式和官網前端的同名變數一樣嚴格，打錯不會默默送到別的帳戶。
        for label, ident, secret, env in (
            ("GA4", self.ga4_measurement_id, self.ga4_api_secret, "WEBSITE_GA4_MEASUREMENT_ID 與 WEBSITE_GA4_API_SECRET"),
            ("Meta", self.meta_pixel_id, self.meta_capi_token, "WEBSITE_META_PIXEL_ID 與 WEBSITE_META_CAPI_TOKEN"),
            ("OpenAI", self.openai_pixel_id, self.openai_capi_key, "WEBSITE_OPENAI_PIXEL_ID 與 WEBSITE_OPENAI_CAPI_KEY"),
            ("LINE", self.line_tag_id, self.line_capi_token, "WEBSITE_LINE_TAG_ID 與 WEBSITE_LINE_CAPI_TOKEN"),
        ):
            if bool(ident) != bool(secret):
                raise ValueError(f"{label} 轉換回傳必須同時設定 {env}")
        if self.ga4_measurement_id and not re.fullmatch(r"G-[A-Z0-9]{4,20}", self.ga4_measurement_id):
            raise ValueError("WEBSITE_GA4_MEASUREMENT_ID 格式應為 G-XXXXXXXXXX")
        if self.meta_pixel_id and not re.fullmatch(r"[0-9]{5,20}", self.meta_pixel_id):
            raise ValueError("WEBSITE_META_PIXEL_ID 應為純數字")
        if self.openai_pixel_id and not re.fullmatch(r"[A-Za-z0-9_-]{8,64}", self.openai_pixel_id):
            raise ValueError("WEBSITE_OPENAI_PIXEL_ID 格式不符")
        if self.line_tag_id and not re.fullmatch(
            r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", self.line_tag_id
        ):
            raise ValueError("WEBSITE_LINE_TAG_ID 格式應為 UUID（xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx）")
        if not re.fullmatch(r"v[0-9]{2,3}\.0", self.meta_graph_version):
            raise ValueError("WEBSITE_META_GRAPH_VERSION 格式應為 v26.0 這種寫法")
        if self.vapid_subject and not vapid.valid_subject(self.vapid_subject):
            raise ValueError("WEBSITE_VAPID_SUBJECT 必須是 https:// 網址（不含路徑）或 mailto: 信箱")
        if self.vapid_public_key and self.vapid_private_key:
            # 訊息不含金鑰內容；私鑰另外 repr=False、hide_input_in_errors。
            vapid.check_configuration(self.vapid_public_key, self.vapid_private_key, self.web_push_subject)
        if self.smtp_host and not self.smtp_from:
            raise ValueError("設定 WEBSITE_SMTP_HOST 時必須一併設定 WEBSITE_SMTP_FROM")
        if bool(self.resend_api_key) != bool(self.resend_from):
            raise ValueError("Resend 寄信必須同時設定 WEBSITE_RESEND_API_KEY 與 WEBSITE_RESEND_FROM")
        if self.smtp_host and self.resend_api_key:
            raise ValueError("寄信管道只能擇一：WEBSITE_SMTP_HOST 與 WEBSITE_RESEND_API_KEY 不能同時設定")
        if self.smtp_host and self.environment == "production" and self.smtp_security == "none":
            # 通知信含員工信箱與案件編號，正式環境不走明文 SMTP。
            raise ValueError("production 環境寄信必須使用 starttls 或 ssl")
        if self.environment == "production":
            self._check_production_safety()
        return self

    def _check_production_safety(self) -> None:
        """production 的安全前提不能靠「記得設定」：admin_origin 空白時後台
        Origin 檢查與 OAuth 同源檢查會整段跳過；session secret 用公開的範例值
        等於沒有秘密。放在所有其他檢查之後，既有的錯誤訊息維持優先。
        長度下限維持 16（正式站實際長度未知，提高下限可能讓部署起不來）。"""
        origin = urlsplit(self.admin_origin or "")
        if (
            origin.scheme != "https" or not origin.hostname
            or origin.username or origin.password
            or origin.path not in ("", "/") or origin.query or origin.fragment
        ):
            raise ValueError(
                "production 必須設定 WEBSITE_ADMIN_ORIGIN，且是不含路徑的 HTTPS 網址（例如 https://後台網域）"
            )
        if any(not o.startswith("https://") for o in (self.admin_extra_origins or "").split(",") if o):
            raise ValueError("production 的 WEBSITE_ADMIN_EXTRA_ORIGINS 必須都是 HTTPS 網址")
        if self.public_origin:
            public = urlsplit(self.public_origin)
            if (
                public.scheme != "https" or not public.hostname
                or public.username or public.password
                or public.path not in ("", "/") or public.query or public.fragment
            ):
                raise ValueError("production 的 WEBSITE_PUBLIC_ORIGIN 必須是不含路徑的 HTTPS 網址（例如 https://官網網域）")
        lowered = self.session_secret.lower()
        if any(marker in lowered for marker in _PLACEHOLDER_SECRET_MARKERS):
            raise ValueError("production 的 WEBSITE_SESSION_SECRET 不能使用範例或佔位值，請改成隨機產生的秘密")

    def _check_oauth_provider(
        self, label: str, slug: str, credential_names: str,
        credentials: tuple[str | None, ...], redirect_uri: str | None,
    ) -> None:
        fields = (*credentials, redirect_uri)
        if any(fields) and not all(fields):
            raise ValueError(f"{label} OAuth 必須同時設定 {credential_names} 與 REDIRECT_URI")
        if not redirect_uri:
            return
        callback_path = f"/api/website/v1/auth/{slug}/callback"
        uri = urlsplit(redirect_uri)
        local_http = self.environment != "production" and uri.scheme == "http" and (
            uri.hostname in {"localhost", "127.0.0.1", "::1"}
            or self.environment == "test" and uri.hostname == "test"
        )
        if (
            not uri.hostname or uri.username or uri.password
            or (uri.scheme != "https" and not local_http)
            or uri.path != callback_path
            or uri.query or uri.fragment
        ):
            raise ValueError(f"{label} REDIRECT_URI 必須是公開同源 HTTPS 的 {callback_path}")
        if self.admin_origin and f"{uri.scheme}://{uri.netloc}" != self.admin_origin.rstrip("/"):
            raise ValueError(f"{label} REDIRECT_URI 必須與 WEBSITE_ADMIN_ORIGIN 同源")

    def active_database_url(self) -> str:
        if self.environment == "test":
            assert self.test_database_url is not None
            return self.test_database_url
        return self.database_url


def get_settings() -> Settings:
    """由環境變數建立設定；import 這個模組不會連真實 DB。"""
    return Settings()  # type: ignore[call-arg]

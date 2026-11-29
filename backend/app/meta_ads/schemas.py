from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel


class MetaAdAccountOut(BaseModel):
    account_id: str
    name: str | None
    currency: str | None
    last_attempt_at: datetime | None
    last_success_at: datetime | None
    # 只有步驟、HTTP 狀態與 Meta 錯誤代碼（例：讀取廣告花費（HTTP 400、code 190）＝權杖失效）。
    last_error: str | None
    # 權杖到期（null＝不會到期或還沒查到）與資料存取到期。
    token_expires_at: datetime | None
    token_data_access_expires_at: datetime | None


class MetaCampaignOut(BaseModel):
    """一個 Meta 行銷活動整檔的累計（不受月份區間影響）。"""

    campaign_id: str
    account_id: str
    name: str
    objective: str | None
    status: str | None
    active: bool
    # 期間：實際第一個投放日～最後一個投放日（廣告帳號時區）；進行中沒有 ended_on。
    started_on: date | None
    ended_on: date | None
    # Meta 排程的結束日（有設才有）；進行中的活動用它寫「預計到…」。
    scheduled_end_on: date | None
    spend: int
    impressions: int
    link_clicks: int
    # Meta 回報的名單數。
    leads: int
    # 後台自己的紀錄：這個活動的名單轉成的案件、其中已到場、已預繳（不含已排除的案件）。
    converted: int
    completed: int
    deposited: int
    cost_per_lead: int | None
    cost_per_completed: int | None
    cost_per_deposit: int | None


class MetaCampaignsOut(BaseModel):
    # 正式站有沒有設好權杖與廣告帳號（沒設就沒有這一塊，Meta 花費照舊手填）。
    configured: bool
    as_of: datetime
    accounts: list[MetaAdAccountOut]
    campaigns: list[MetaCampaignOut]

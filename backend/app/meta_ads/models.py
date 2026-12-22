from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, ForeignKey, Index, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class MetaAdAccount(Base):
    """抓花費的 Meta 廣告帳號，一個帳號一列：名稱、幣別、時區，與最近一次同步的結果
    （docs/specs/2026-11-29-meta-ad-campaigns-design.md）。last_error 只有步驟、HTTP 狀態與 Meta 錯誤代碼，
    不含權杖與回應內容。權杖的到期時間記在這裡，畫面才能在到期前提醒。"""

    __tablename__ = "meta_ad_accounts"

    account_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    currency: Mapped[str | None] = mapped_column(String(8), nullable=True)
    timezone_name: Mapped[str | None] = mapped_column(String(64), nullable=True)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(String(200), nullable=True)
    # 權杖到期（用戶權杖約 60 天；系統用戶權杖不會到期＝空）與資料存取到期。
    token_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    token_data_access_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MetaAdCampaign(Base):
    """Meta 廣告管理員裡的一個行銷活動。名稱、狀態、起訖時間都照 Meta 的，後台不能改。"""

    __tablename__ = "meta_ad_campaigns"
    __table_args__ = (Index("ix_meta_ad_campaigns_account", "account_id"),)

    campaign_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    account_id: Mapped[str] = mapped_column(
        ForeignKey("meta_ad_accounts.account_id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    objective: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Meta 的 effective_status：ACTIVE、PAUSED、ARCHIVED…；活動清單沒回（已封存）就留空。
    status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    start_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    stop_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class MetaAdCampaignDay(Base):
    """一個活動一天的花費與成果（Meta 廣告洞察報告，日期是廣告帳號的時區）。沒投放的日子沒有列。
    同步時把重抓範圍內的列整批換掉，所以 Meta 事後修正的數字會跟上。"""

    __tablename__ = "meta_ad_campaign_days"
    __table_args__ = (Index("ix_meta_ad_campaign_days_day", "day"),)

    campaign_id: Mapped[str] = mapped_column(
        ForeignKey("meta_ad_campaigns.campaign_id", ondelete="CASCADE"), primary_key=True
    )
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    # 廣告帳號幣別的金額（台幣通常是整數，但 Meta 回的是小數字串）。
    spend: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    impressions: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    link_clicks: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Meta 回報的名單數（即時表單）。
    leads: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

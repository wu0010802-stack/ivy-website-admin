"""Meta 廣告活動的讀取面（docs/specs/2026-11-29-meta-ad-campaigns-design.md §5）：每個活動整檔的花費與成果，
接上後台自己的名單 → 案件 → 到場 → 預繳；以及給「廣告成效」平台表用的每月花費。

名單數用 Meta 回報的（meta_ad_campaign_days.leads）：收件匣裡沒轉成案件的名單 90 天後會刪，數自己的列會越數越少。
轉成案件、到場、預繳是後台自己的紀錄：名單（meta_leads.campaign_id）→ 轉成的案件 → 招生訪視。"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.booking import exclusion
from app.booking.models import VisitRequest, VisitRequestStatus
from app.common.timezones import OPERATING_TZ, today_local
from app.config import Settings
from app.meta_ads.models import MetaAdAccount, MetaAdCampaign, MetaAdCampaignDay
from app.meta_leads.models import MetaLead
from app.operations.booking_outcomes_service import _deposited

ACTIVE_STATUS = "ACTIVE"
# Meta 上還開著、排程還沒結束、而且最近幾天有投放（或還沒開始投）才算進行中：排程跑完的活動在 Meta 上
# 仍是 ACTIVE，只是不再花錢（2026-11-29 實測 14 個活動裡 9 個是 ACTIVE，真的在跑的只有 1 個）；
# 今天與昨天的數字可能還沒進來，所以留幾天緩衝。
RECENT_DELIVERY_DAYS = 3
# 一次最多列幾個活動（進行中的在前，其餘照最近投放日）。
CAMPAIGN_LIMIT = 200


def whole(amount: Decimal | int | None) -> int:
    """金額四捨五入成整數（台幣不看小數）。"""
    return int(Decimal(amount or 0).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def _ratio(spend: int, denominator: int) -> int | None:
    return whole(Decimal(spend) / denominator) if denominator > 0 else None


def _local_day(value: datetime | None) -> date | None:
    return value.astimezone(OPERATING_TZ).date() if value is not None else None


@dataclass(frozen=True)
class MetaSpendState:
    """給廣告成效平台表的 Meta 花費：configured＝有設定自動抓；synced＝至少成功抓過一次。"""

    configured: bool = False
    synced: bool = False
    error: str | None = None
    # 月份（YYYY-MM）→ (花費, 連結點擊)。
    months: dict[str, tuple[int, int]] = field(default_factory=dict)


async def spend_state(db: AsyncSession, settings: Settings, months: list[str]) -> MetaSpendState:
    if not settings.meta_ads_enabled:
        return MetaSpendState()
    accounts = (await db.execute(
        select(MetaAdAccount.last_success_at, MetaAdAccount.last_error)
        .where(MetaAdAccount.account_id.in_(settings.meta_ad_account_ids))
    )).all()
    synced = any(success is not None for success, _ in accounts)
    error = next((error for _, error in accounts if error), None)
    month = func.to_char(MetaAdCampaignDay.day, "YYYY-MM")
    rows = (await db.execute(
        select(month, func.sum(MetaAdCampaignDay.spend), func.sum(MetaAdCampaignDay.link_clicks))
        .join(MetaAdCampaign, MetaAdCampaign.campaign_id == MetaAdCampaignDay.campaign_id)
        .where(MetaAdCampaign.account_id.in_(settings.meta_ad_account_ids), month.in_(months))
        .group_by(month)
    )).all()
    return MetaSpendState(
        configured=True, synced=synced, error=error,
        months={key: (whole(spend), int(clicks or 0)) for key, spend, clicks in rows},
    )


async def _funnel(db: AsyncSession, campus_keys: list[str]) -> dict[str, tuple[int, int, int]]:
    """活動編號 → (轉成案件, 到場, 預繳)。已排除（測試／重複）的案件不算。"""
    counted = and_(MetaLead.status == "converted", VisitRequest.id.is_not(None), exclusion.not_excluded())
    rows = (await db.execute(
        select(
            MetaLead.campaign_id,
            func.count().filter(counted),
            func.count().filter(counted, VisitRequest.status == VisitRequestStatus.COMPLETED.value),
            func.count().filter(counted, _deposited()),
        )
        .outerjoin(VisitRequest, VisitRequest.id == MetaLead.visit_request_id)
        .where(MetaLead.campaign_id.is_not(None), MetaLead.campus_key.in_(campus_keys))
        .group_by(MetaLead.campaign_id)
    )).all()
    return {campaign_id: (int(a), int(b), int(c)) for campaign_id, a, b, c in rows}


async def campaigns_out(db: AsyncSession, settings: Settings, campus_keys: list[str], now: datetime) -> dict:
    """回傳形狀＝MetaCampaignsOut。"""
    if not settings.meta_ads_enabled:
        return {"configured": False, "as_of": now, "accounts": [], "campaigns": []}
    account_ids = settings.meta_ad_account_ids
    accounts = {row.account_id: row for row in await db.scalars(
        select(MetaAdAccount).where(MetaAdAccount.account_id.in_(account_ids))
    )}
    totals = (
        select(
            MetaAdCampaignDay.campaign_id.label("campaign_id"),
            func.sum(MetaAdCampaignDay.spend).label("spend"),
            func.sum(MetaAdCampaignDay.impressions).label("impressions"),
            func.sum(MetaAdCampaignDay.link_clicks).label("link_clicks"),
            func.sum(MetaAdCampaignDay.leads).label("leads"),
            func.min(MetaAdCampaignDay.day).label("first_day"),
            func.max(MetaAdCampaignDay.day).label("last_day"),
        )
        .group_by(MetaAdCampaignDay.campaign_id)
        .subquery()
    )
    rows = (await db.execute(
        select(MetaAdCampaign, totals)
        .outerjoin(totals, totals.c.campaign_id == MetaAdCampaign.campaign_id)
        .where(
            MetaAdCampaign.account_id.in_(account_ids),
            # 沒有投放紀錄的只列還會跑的：Meta 上開著、排程還沒結束。草稿、建了沒開、很久以前跑完的不列。
            (totals.c.campaign_id.is_not(None))
            | ((MetaAdCampaign.status == ACTIVE_STATUS) & (MetaAdCampaign.stop_time.is_(None) | (MetaAdCampaign.stop_time > now))),
        )
        .order_by(totals.c.last_day.desc().nulls_first(), MetaAdCampaign.campaign_id.desc())
        .limit(CAMPAIGN_LIMIT)
    )).all()
    funnel = await _funnel(db, campus_keys)
    recent = today_local(now) - timedelta(days=RECENT_DELIVERY_DAYS)
    campaigns = []
    for row in rows:
        campaign: MetaAdCampaign = row[0]
        scheduled_out = campaign.stop_time is not None and campaign.stop_time <= now
        is_active = (
            campaign.status == ACTIVE_STATUS and not scheduled_out and (row.last_day is None or row.last_day >= recent)
        )
        spend = whole(row.spend)
        leads = int(row.leads or 0)
        converted, completed, deposited = funnel.get(campaign.campaign_id, (0, 0, 0))
        campaigns.append({
            "campaign_id": campaign.campaign_id,
            "account_id": campaign.account_id,
            "name": campaign.name,
            "objective": campaign.objective,
            "status": campaign.status,
            "active": is_active,
            # 期間：有投放紀錄就照實際第一天，沒有才看排程；進行中沒有結束日。
            "started_on": row.first_day or _local_day(campaign.start_time),
            "ended_on": None if is_active else (row.last_day or _local_day(campaign.stop_time)),
            "scheduled_end_on": _local_day(campaign.stop_time),
            "spend": spend,
            "impressions": int(row.impressions or 0),
            "link_clicks": int(row.link_clicks or 0),
            "leads": leads,
            "converted": converted,
            "completed": completed,
            "deposited": deposited,
            "cost_per_lead": _ratio(spend, leads),
            "cost_per_completed": _ratio(spend, completed),
            "cost_per_deposit": _ratio(spend, deposited),
        })
    # 進行中的在前；其餘照最近投放日（查詢已排好，排序是穩定的）。
    campaigns.sort(key=lambda item: not item["active"])
    return {
        "configured": True,
        "as_of": now,
        "accounts": [
            {
                "account_id": account_id,
                "name": accounts[account_id].name if account_id in accounts else None,
                "currency": accounts[account_id].currency if account_id in accounts else None,
                "last_attempt_at": accounts[account_id].last_attempt_at if account_id in accounts else None,
                "last_success_at": accounts[account_id].last_success_at if account_id in accounts else None,
                "last_error": accounts[account_id].last_error if account_id in accounts else None,
                "token_expires_at": accounts[account_id].token_expires_at if account_id in accounts else None,
                "token_data_access_expires_at": (
                    accounts[account_id].token_data_access_expires_at if account_id in accounts else None
                ),
            }
            for account_id in account_ids
        ],
        "campaigns": campaigns,
    }

"""把 Meta 廣告帳號各活動每天的花費抓進資料庫（docs/specs/2026-11-29-meta-ad-campaigns-design.md §4）。

網路請求都在交易外做完，寫入是一個帳號一個短交易。重抓範圍內的每日數字整批換掉：Meta 會在幾天內
修正花費與成果，換掉比逐列比對簡單，也不會留下 Meta 已經拿掉的列。兩個程序同時抓，後寫的蓋掉先寫的，
內容一樣，所以不加 advisory lock。一個帳號失敗不影響其他帳號。"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta

import httpx
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.common.timezones import OPERATING_TZ, now_utc, today_local
from app.config import Settings
from app.facebook import graph
from app.meta_ads.models import MetaAdAccount, MetaAdCampaign, MetaAdCampaignDay

logger = logging.getLogger("app.meta_ads.sync")

# 第一次同步往前抓多久（之前投過的活動也要有紀錄）。
FIRST_WINDOW_DAYS = 400
# 之後每次重抓最近幾天：Meta 的成果歸因最長回補 28 天。中斷過（權杖到期晚換）就從上次成功那天
# 再往前這麼多天起算（見 sync_window），補上中斷期間與中斷前還沒補齊的日子。
REFRESH_WINDOW_DAYS = 35
# 一次查詢最多涵蓋幾天；每天一列，範圍太大 Meta 會要求縮小。
CHUNK_DAYS = 90
WRITE_FAILED = "廣告花費寫進資料庫時發生錯誤"


@dataclass
class AdSyncResult:
    account_id: str
    campaigns: int = 0
    days: int = 0
    error: str | None = None


def date_chunks(since: date, until: date, size: int = CHUNK_DAYS) -> list[tuple[date, date]]:
    """[since, until] 切成每段最多 size 天（含頭尾）。"""
    chunks: list[tuple[date, date]] = []
    start = since
    while start <= until:
        end = min(start + timedelta(days=size - 1), until)
        chunks.append((start, end))
        start = end + timedelta(days=1)
    return chunks


def sync_window(until: date, last_success_at: datetime | None) -> date:
    """這次從哪天開始抓。沒成功過：往前 FIRST_WINDOW_DAYS 天。成功過：最近 REFRESH_WINDOW_DAYS 天，
    但上次成功比那更早（中斷過，2026-12-08）就從上次成功那天往前 REFRESH_WINDOW_DAYS 天起算，最多到首次的範圍。
    原本一律只抓最近 35 天：權杖晚超過 35 天才換，中間的日子永遠補不回來，花費與每案成本偏低。"""
    earliest = until - timedelta(days=FIRST_WINDOW_DAYS)
    if last_success_at is None:
        return earliest
    since = until - timedelta(days=REFRESH_WINDOW_DAYS)
    last_day = last_success_at.astimezone(OPERATING_TZ).date()
    return max(earliest, min(since, last_day - timedelta(days=REFRESH_WINDOW_DAYS)))


@dataclass
class _Fetched:
    account: graph.GraphAdAccount
    campaigns: list[graph.GraphAdCampaign]
    insights: list[graph.GraphAdInsight]


async def _fetch(
    client: httpx.AsyncClient, settings: Settings, account_id: str, token: str, since: date, until: date
) -> _Fetched:
    account = await graph.ad_account(client, settings, account_id, token)
    campaigns = await graph.ad_campaigns(client, settings, account_id, token)
    insights: list[graph.GraphAdInsight] = []
    for start, end in date_chunks(since, until):
        insights += await graph.campaign_insights(client, settings, account_id, token, since=start, until=end)
    return _Fetched(account, campaigns, insights)


async def _write(db: AsyncSession, fetched: _Fetched, since: date, now: datetime) -> tuple[int, int]:
    """活動 upsert；since 之後的每日數字整批換掉。回 (活動數, 每日列數)。"""
    account_id = fetched.account.account_id
    listed = {campaign.campaign_id: campaign for campaign in fetched.campaigns}
    # 花費裡出現、但活動清單沒回的（已封存或已刪除）：只知道編號與名稱。
    names: dict[str, str | None] = {}
    for row in fetched.insights:
        if row.campaign_id not in listed:
            names[row.campaign_id] = row.campaign_name or names.get(row.campaign_id)
    for campaign in listed.values():
        values = {
            "account_id": account_id, "name": campaign.name, "objective": campaign.objective, "status": campaign.status,
            "start_time": campaign.start_time, "stop_time": campaign.stop_time, "created_time": campaign.created_time,
            "synced_at": now,
        }
        await db.execute(
            insert(MetaAdCampaign).values(campaign_id=campaign.campaign_id, **values)
            .on_conflict_do_update(index_elements=[MetaAdCampaign.campaign_id], set_=values)
        )
    for campaign_id, name in names.items():
        # 清單沒回的活動：名稱跟著花費報表走，狀態清空（不再是進行中）；起訖時間保留之前讀到的。
        await db.execute(
            insert(MetaAdCampaign)
            .values(campaign_id=campaign_id, account_id=account_id, name=name or campaign_id, synced_at=now)
            .on_conflict_do_update(
                index_elements=[MetaAdCampaign.campaign_id],
                set_={"account_id": account_id, "status": None, "synced_at": now, **({"name": name} if name else {})},
            )
        )
    owned = select(MetaAdCampaign.campaign_id).where(MetaAdCampaign.account_id == account_id)
    await db.execute(
        delete(MetaAdCampaignDay).where(MetaAdCampaignDay.campaign_id.in_(owned), MetaAdCampaignDay.day >= since)
    )
    days = {
        (row.campaign_id, row.day): {
            "campaign_id": row.campaign_id, "day": row.day, "spend": row.spend, "impressions": row.impressions,
            "link_clicks": row.link_clicks, "leads": row.leads,
        }
        for row in fetched.insights
        if row.day >= since
    }
    if days:
        await db.execute(insert(MetaAdCampaignDay), list(days.values()))
    return len(listed) + len(names), len(days)


async def _record(
    db: AsyncSession, account_id: str, now: datetime, *, error: str | None,
    account: graph.GraphAdAccount | None, token: graph.GraphTokenInfo | None,
) -> None:
    values: dict = {"last_attempt_at": now, "last_error": error}
    if account is not None:
        values |= {"name": account.name, "currency": account.currency, "timezone_name": account.timezone_name}
    if error is None:
        values["last_success_at"] = now
    if token is not None:
        values |= {"token_expires_at": token.expires_at, "token_data_access_expires_at": token.data_access_expires_at}
    await db.execute(
        insert(MetaAdAccount).values(account_id=account_id, **values)
        .on_conflict_do_update(index_elements=[MetaAdAccount.account_id], set_=values)
    )


async def sync_ads(
    session_factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    today: date | None = None,
) -> list[AdSyncResult]:
    """抓設定裡每個廣告帳號的活動與每日花費。沒設好就什麼都不做。"""
    if not settings.meta_ads_enabled:
        return []
    token = settings.meta_ads_access_token
    assert token
    until = today or today_local()
    async with session_factory() as db:
        last_success = dict((await db.execute(select(MetaAdAccount.account_id, MetaAdAccount.last_success_at))).all())
    results: list[AdSyncResult] = []
    async with graph.new_client(transport) as client:
        info: graph.GraphTokenInfo | None = None
        try:
            info = await graph.token_info(client, settings, token)
        except graph.GraphError as exc:
            # 查不到到期時間不擋同步；權杖真的失效的話，下面讀帳號那一步會說。
            logger.warning("Meta 廣告：查不到權杖資訊：%s", exc)
        for account_id in settings.meta_ad_account_ids:
            result = AdSyncResult(account_id)
            since = sync_window(until, last_success.get(account_id))
            fetched: _Fetched | None = None
            try:
                fetched = await _fetch(client, settings, account_id, token, since, until)
            except graph.GraphError as exc:
                result.error = str(exc)[:200]
            now = now_utc()
            if fetched is not None:
                try:
                    async with session_factory() as db:
                        # 帳號列要先在（活動有外鍵）。
                        await _record(db, account_id, now, error=None, account=fetched.account, token=info)
                        campaigns, days = await _write(db, fetched, since, now)
                        await db.commit()
                    result.campaigns, result.days = campaigns, days
                except Exception:  # noqa: BLE001 - 這個帳號寫不進去不能讓其他帳號也不同步（2026-12-24）
                    logger.exception("Meta 廣告 %s 寫入失敗", account_id)
                    result.error = WRITE_FAILED
            if result.error is not None:
                async with session_factory() as db:
                    await _record(db, account_id, now, error=result.error, account=None, token=info)
                    await db.commit()
            if result.error:
                logger.warning("Meta 廣告 %s 花費讀取失敗：%s", account_id, result.error)
            results.append(result)
    return results

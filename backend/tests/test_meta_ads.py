"""Meta 廣告活動的花費與成效（docs/specs/2026-11-29-meta-ad-campaigns-design.md）：
設定、Graph API 讀取、同步（第一次、重抓範圍、失敗）、活動清單與後台自己的轉案件／到場／預繳、
廣告成效平台表的 Meta 花費改自動。Meta 一律用 httpx.MockTransport 假造。"""
from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import select, update

from app.admissions.ad_roi import CaseBucket, GoogleState, MetaState, SpendRow, compute_ad_roi
from app.admissions.models import RecruitmentVisit
from app.booking.models import VisitRequest
from app.common.timezones import today_local
from app.config import Settings
from app.facebook import graph
from app.meta_ads.models import MetaAdAccount, MetaAdCampaign, MetaAdCampaignDay
from app.meta_ads.sync import FIRST_WINDOW_DAYS, REFRESH_WINDOW_DAYS, date_chunks, sync_ads
from app.meta_leads.models import MetaLead
from app.operations.models import AuditLogEntry
from tests.admissions_helpers import complete, move_slot
from tests.conftest import create_slot

API = "/api/website/v1/admin/admissions/meta-campaigns"
ROI = "/api/website/v1/admin/admissions/ad-roi"
VISITS = "/api/website/v1/admin/visit-requests"
ADS_TOKEN = "ADS-USER-TOKEN-should-never-leak"
ACCOUNT = "1000000000000001"
LEADS_CAMPAIGN = "120210000000000001"
BOOST_CAMPAIGN = "120210000000000002"
ARCHIVED_CAMPAIGN = "120210000000000003"
TOKEN_EXPIRES = datetime(2027, 1, 28, 4, 0, tzinfo=timezone.utc)


def _insight(campaign_id: str, name: str, day: date, spend: str, *, impressions=1000, link_clicks=20, leads: int | None = None) -> dict:
    row = {
        "campaign_id": campaign_id, "campaign_name": name, "spend": spend, "impressions": str(impressions),
        "inline_link_clicks": str(link_clicks), "date_start": day.isoformat(), "date_stop": day.isoformat(),
        "actions": [{"action_type": "link_click", "value": str(link_clicks)}],
    }
    if leads is not None:
        # 兩種名單事件都回時取 Meta 上收到的那個；lead 是含網站像素的總和。
        row["actions"] += [
            {"action_type": "lead", "value": str(leads + 5)},
            {"action_type": "onsite_conversion.lead_grouped", "value": str(leads)},
        ]
    return row


class FakeAds:
    """graph.facebook.com 的廣告部分：權杖資訊、廣告帳號、活動清單、每日花費。記下每個請求。"""

    def __init__(self) -> None:
        today = today_local()
        self.today = today
        self.campaigns = [
            {
                "id": LEADS_CAMPAIGN, "name": "1219假日參觀日_名單_即時表單", "objective": "OUTCOME_LEADS",
                "effective_status": "ACTIVE", "start_time": "2026-11-27T08:00:00+0800", "created_time": "2026-11-26T20:00:00+0800",
            },
            {
                "id": BOOST_CAMPAIGN, "name": "貼文：「假日參觀來了」", "objective": "OUTCOME_ENGAGEMENT",
                "effective_status": "PAUSED", "start_time": "2026-09-10T08:00:00+0800", "stop_time": "2026-09-20T08:00:00+0800",
            },
            # 建了沒開、沒有花費的草稿：不列。
            {"id": "120210000000000009", "name": "草稿", "effective_status": "PAUSED"},
        ]
        self.insights = [
            _insight(LEADS_CAMPAIGN, "1219假日參觀日_名單_即時表單", today - timedelta(days=2), "379.4", leads=1),
            _insight(LEADS_CAMPAIGN, "1219假日參觀日_名單_即時表單", today - timedelta(days=1), "378.6", leads=1),
            _insight(BOOST_CAMPAIGN, "貼文：「假日參觀來了」", today - timedelta(days=80), "200", link_clicks=3),
            # 活動清單沒回（已封存），但花費報表裡有。
            _insight(ARCHIVED_CAMPAIGN, "舊活動", today - timedelta(days=120), "150"),
        ]
        self.fail_with: int | None = None
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        assert request.url.host == "graph.facebook.com"
        # 權杖走 Authorization header，網址裡不能有（httpx 的 INFO 紀錄會印完整網址）。
        assert "access_token" not in request.url.params
        assert ADS_TOKEN not in str(request.url)
        assert request.headers.get("authorization") == f"Bearer {ADS_TOKEN}"
        parts = request.url.path.strip("/").split("/")
        if parts[1] == "debug_token":
            # 要查的權杖放在表單本文（POST 加 method=GET），不進網址。
            form = dict(pair.split("=", 1) for pair in request.content.decode().split("&"))
            assert (request.method, form["input_token"], form["method"]) == ("POST", ADS_TOKEN, "GET")
            return httpx.Response(200, json={"data": {
                "type": "USER", "is_valid": True, "expires_at": int(TOKEN_EXPIRES.timestamp()),
                "data_access_expires_at": int((TOKEN_EXPIRES + timedelta(days=30)).timestamp()), "scopes": ["ads_read"],
            }})
        assert request.method == "GET" and parts[1] == f"act_{ACCOUNT}"
        if self.fail_with:
            return httpx.Response(self.fail_with, json={"error": {"message": f"Invalid token {ADS_TOKEN}", "code": 190}})
        if len(parts) == 2:
            return httpx.Response(200, json={"id": f"act_{ACCOUNT}", "name": "義華廣告帳號", "currency": "TWD", "timezone_name": "Asia/Taipei"})
        if parts[2] == "campaigns":
            return httpx.Response(200, json={"data": self.campaigns})
        if parts[2] == "insights":
            assert request.url.params["level"] == "campaign" and request.url.params["time_increment"] == "1"
            window = json.loads(request.url.params["time_range"])
            rows = [row for row in self.insights if window["since"] <= row["date_start"] <= window["until"]]
            return httpx.Response(200, json={"data": rows})
        return httpx.Response(404)

    def insight_windows(self) -> list[tuple[str, str]]:
        return [
            (window["since"], window["until"])
            for window in (json.loads(r.url.params["time_range"]) for r in self.requests if r.url.path.endswith("/insights"))
        ]


@pytest.fixture
def ads(app) -> FakeAds:
    fake = FakeAds()
    original = app.state.settings
    app.state.settings = original.model_copy(update={"meta_ads_access_token": ADS_TOKEN, "meta_ad_accounts": ACCOUNT})
    app.state.facebook_transport = httpx.MockTransport(fake.handler)
    yield fake
    app.state.settings = original
    app.state.facebook_transport = None


async def _sync(app, fake: FakeAds):
    return await sync_ads(app.state.session_factory, app.state.settings, transport=httpx.MockTransport(fake.handler))


async def _days(db_session) -> dict[tuple[str, date], MetaAdCampaignDay]:
    db_session.expire_all()
    return {(row.campaign_id, row.day): row for row in await db_session.scalars(select(MetaAdCampaignDay))}


# ── 設定 ──────────────────────────────────────────────


def test_settings_accounts_and_enabled(isolated_settings):
    base = isolated_settings.model_dump()
    settings = Settings(**{**base, "meta_ads_access_token": ADS_TOKEN, "meta_ad_accounts": f" act_{ACCOUNT}, 98765 ,{ACCOUNT}"})
    assert settings.meta_ad_account_ids == [ACCOUNT, "98765"]
    assert settings.meta_ads_enabled
    assert ADS_TOKEN not in repr(settings)
    # 只設一個：當成沒設，不擋啟動（變數分次設的時候別人的部署不會掛掉）。
    assert not Settings(**{**base, "meta_ads_access_token": ADS_TOKEN}).meta_ads_enabled
    assert not Settings(**{**base, "meta_ad_accounts": ACCOUNT}).meta_ads_enabled
    assert not isolated_settings.meta_ads_enabled
    with pytest.raises(ValidationError, match="WEBSITE_META_AD_ACCOUNTS"):
        Settings(**{**base, "meta_ad_accounts": "yihua=abc"})


def test_date_chunks_cover_range_without_overlap():
    chunks = date_chunks(date(2026, 1, 1), date(2026, 7, 4), 90)
    assert chunks[0] == (date(2026, 1, 1), date(2026, 3, 31))
    assert chunks[-1][1] == date(2026, 7, 4)
    assert all(later[0] == earlier[1] + timedelta(days=1) for earlier, later in zip(chunks, chunks[1:]))
    assert date_chunks(date(2026, 1, 5), date(2026, 1, 5)) == [(date(2026, 1, 5), date(2026, 1, 5))]


def test_lead_actions_prefer_on_meta_leads_and_bad_numbers_are_zero():
    assert graph._lead_actions([{"action_type": "lead", "value": "7"}, {"action_type": "onsite_conversion.lead_grouped", "value": "2"}]) == 2
    assert graph._lead_actions([{"action_type": "lead", "value": "7"}]) == 7
    assert graph._lead_actions([{"action_type": "link_click", "value": "9"}]) == 0
    assert graph._lead_actions(None) == 0
    assert graph._money("379.456") == Decimal("379.46") and graph._money("-1") == 0 and graph._money("abc") == 0
    assert graph._count("12") == 12 and graph._count("x") == 0 and graph._count(None) == 0


# ── 同步 ──────────────────────────────────────────────


async def test_first_sync_writes_account_campaigns_and_daily_rows(app, ads, db_session):
    results = await _sync(app, ads)
    assert [(r.account_id, r.error) for r in results] == [(ACCOUNT, None)]
    # 第一次往前抓 400 天，切成每段最多 90 天，頭尾相接。
    windows = ads.insight_windows()
    assert windows[0][0] == (ads.today - timedelta(days=FIRST_WINDOW_DAYS)).isoformat()
    assert windows[-1][1] == ads.today.isoformat() and len(windows) == 5

    account = await db_session.get(MetaAdAccount, ACCOUNT)
    assert (account.name, account.currency, account.timezone_name, account.last_error) == ("義華廣告帳號", "TWD", "Asia/Taipei", None)
    assert account.last_success_at is not None and account.token_expires_at == TOKEN_EXPIRES

    campaigns = {row.campaign_id: row for row in await db_session.scalars(select(MetaAdCampaign))}
    assert campaigns[LEADS_CAMPAIGN].status == "ACTIVE" and campaigns[LEADS_CAMPAIGN].objective == "OUTCOME_LEADS"
    assert campaigns[LEADS_CAMPAIGN].start_time == datetime(2026, 11, 27, 0, 0, tzinfo=timezone.utc)
    # 已封存的活動只出現在花費報表：照樣記下來，名稱取報表上的，狀態留空。
    assert (campaigns[ARCHIVED_CAMPAIGN].name, campaigns[ARCHIVED_CAMPAIGN].status) == ("舊活動", None)

    days = await _days(db_session)
    yesterday = days[(LEADS_CAMPAIGN, ads.today - timedelta(days=1))]
    assert (yesterday.spend, yesterday.impressions, yesterday.link_clicks, yesterday.leads) == (Decimal("378.60"), 1000, 20, 1)
    assert len(days) == 4


async def test_later_sync_replaces_recent_days_and_keeps_older_ones(app, ads, db_session):
    await _sync(app, ads)
    ads.requests.clear()
    # Meta 事後修正昨天的數字、前天那一列拿掉；80 天前的不在重抓範圍內。
    ads.insights = [
        _insight(LEADS_CAMPAIGN, "1219假日參觀日（改名）", ads.today - timedelta(days=1), "400", leads=3),
        _insight(LEADS_CAMPAIGN, "1219假日參觀日（改名）", ads.today, "120", leads=0),
    ]
    ads.campaigns[0]["name"] = "1219假日參觀日（改名）"
    await _sync(app, ads)
    assert ads.insight_windows() == [((ads.today - timedelta(days=REFRESH_WINDOW_DAYS)).isoformat(), ads.today.isoformat())]
    days = await _days(db_session)
    assert (LEADS_CAMPAIGN, ads.today - timedelta(days=2)) not in days
    assert (days[(LEADS_CAMPAIGN, ads.today - timedelta(days=1))].spend, days[(LEADS_CAMPAIGN, ads.today - timedelta(days=1))].leads) == (400, 3)
    assert days[(BOOST_CAMPAIGN, ads.today - timedelta(days=80))].spend == 200
    assert days[(ARCHIVED_CAMPAIGN, ads.today - timedelta(days=120))].spend == 150
    assert (await db_session.get(MetaAdCampaign, LEADS_CAMPAIGN)).name == "1219假日參觀日（改名）"


async def test_sync_failure_records_code_keeps_data_and_never_leaks_token(app, ads, db_session, caplog):
    await _sync(app, ads)
    ads.fail_with = 400
    results = await _sync(app, ads)
    assert results[0].error == "讀取廣告帳號（HTTP 400、code 190）"
    account = await db_session.get(MetaAdAccount, ACCOUNT)
    await db_session.refresh(account)
    assert account.last_error == "讀取廣告帳號（HTTP 400、code 190）" and account.last_success_at is not None
    assert account.last_attempt_at > account.last_success_at
    assert len(await _days(db_session)) == 4
    assert ADS_TOKEN not in caplog.text


async def test_sync_does_nothing_when_not_configured(app):
    assert await sync_ads(app.state.session_factory, app.state.settings) == []


# ── 活動清單與後台自己的成果 ─────────────────────────────


def _lead(campaign_id: str | None, lead_id: str, **overrides) -> MetaLead:
    now = datetime.now(timezone.utc)
    return MetaLead(**{
        "id": uuid.uuid4(), "campus_key": "yihua", "lead_id": lead_id, "form_id": "333", "form_name": "表單",
        "campaign_id": campaign_id, "platform": "fb", "is_organic": False, "created_at": now, "fetched_at": now,
        "parent_name": "王小明", "phone": "0912345678", "answers": [], **overrides,
    })


async def _convert(admin_client, db_session, lead: MetaLead, *, days_ahead: int) -> uuid.UUID:
    slot_id = await create_slot(admin_client, days_ahead=days_ahead)
    response = await admin_client.post(VISITS, headers={"Idempotency-Key": f"ads-{lead.lead_id}"}, json={
        "campus_key": "yihua", "source": "phone", "parent_name": "王小明", "phone": f"09{int(lead.lead_id) % 10**8:08d}",
        "consent_given": False, "slot_id": slot_id, "note": "Meta 名單", "meta_lead_id": str(lead.id),
    })
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


async def _arrive(admin_client, db_session, request_id: uuid.UUID) -> None:
    slot_id = (await db_session.execute(select(VisitRequest.slot_id).where(VisitRequest.id == request_id))).scalar_one()
    await move_slot(db_session, slot_id, slot_date=today_local() - timedelta(days=1))
    assert (await complete(admin_client, request_id)).status_code == 200


@pytest.mark.usefixtures("booking_consent")
async def test_campaign_list_joins_spend_with_our_own_cases(app, ads, admin_client, db_session):
    await _sync(app, ads)
    leads = [_lead(LEADS_CAMPAIGN, f"900000000000000{n}") for n in range(1, 6)]
    # 別的活動、沒有活動編號（自然流量）的名單不算進這個活動。
    others = [_lead(BOOST_CAMPAIGN, "9000000000000091"), _lead(None, "9000000000000092", is_organic=True)]
    db_session.add_all(leads + others)
    await db_session.commit()
    converted = [await _convert(admin_client, db_session, lead, days_ahead=3 + n) for n, lead in enumerate(leads[:4])]
    for request_id in converted[:3]:
        await _arrive(admin_client, db_session, request_id)
    await db_session.execute(update(RecruitmentVisit).where(RecruitmentVisit.visit_request_id == converted[0]).values(has_deposit=True))
    # 排除（測試／重複）的案件整筆不算。
    await db_session.execute(update(VisitRequest).where(VisitRequest.id == converted[2]).values(excluded_at=datetime.now(timezone.utc), exclude_reason="test"))
    await db_session.commit()

    body = (await admin_client.get(API)).json()
    assert body["configured"] is True
    assert body["accounts"][0]["currency"] == "TWD" and body["accounts"][0]["last_error"] is None
    assert body["accounts"][0]["token_expires_at"].startswith("2027-01-28")
    # 進行中的在最前面，其餘照最近投放日；沒花費的草稿不列。
    assert [row["campaign_id"] for row in body["campaigns"]] == [LEADS_CAMPAIGN, BOOST_CAMPAIGN, ARCHIVED_CAMPAIGN]
    row = body["campaigns"][0]
    assert (row["name"], row["active"], row["status"]) == ("1219假日參觀日_名單_即時表單", True, "ACTIVE")
    assert (row["spend"], row["impressions"], row["link_clicks"], row["leads"]) == (758, 2000, 40, 2)
    assert (row["converted"], row["completed"], row["deposited"]) == (3, 2, 1)
    assert (row["cost_per_lead"], row["cost_per_completed"], row["cost_per_deposit"]) == (379, 379, 758)
    assert (row["started_on"], row["ended_on"]) == ((ads.today - timedelta(days=2)).isoformat(), None)
    boost = body["campaigns"][1]
    assert (boost["active"], boost["spend"], boost["leads"], boost["converted"], boost["cost_per_lead"]) == (False, 200, 0, 0, None)
    assert boost["started_on"] == boost["ended_on"] == (ads.today - timedelta(days=80)).isoformat()
    assert boost["scheduled_end_on"] == "2026-09-20"


async def test_campaign_that_stopped_delivering_is_not_active_even_if_meta_says_so(app, ads, admin_client):
    # 排程跑完的活動在 Meta 上仍是 ACTIVE，只是不再花錢：最近沒有投放就不算進行中，期間寫到最後一個投放日。
    last = ads.today - timedelta(days=10)
    ads.insights = [_insight(LEADS_CAMPAIGN, "1219假日參觀日_名單_即時表單", last, "500", leads=4)]
    await _sync(app, ads)
    row = (await admin_client.get(API)).json()["campaigns"][0]
    assert (row["status"], row["active"], row["ended_on"]) == ("ACTIVE", False, last.isoformat())


async def test_active_campaign_past_its_schedule_is_ended_and_unlisted_without_delivery(app, ads, admin_client):
    # 排程已經結束：就算昨天還有花費（Meta 的數字晚到），也不算進行中。
    ads.campaigns[0]["stop_time"] = "2026-01-05T23:59:00+0800"
    # Meta 上開著、排程早就結束、範圍內沒有任何投放：不列。還沒到結束日的照列（還沒開始投放）。
    ads.campaigns += [
        {"id": "120210000000000007", "name": "很久以前跑完的", "effective_status": "ACTIVE", "stop_time": "2025-03-01T00:00:00+0800"},
        {"id": "120210000000000008", "name": "排好還沒開始", "effective_status": "ACTIVE", "stop_time": "2099-01-01T00:00:00+0800"},
    ]
    await _sync(app, ads)
    rows = {row["name"]: row for row in (await admin_client.get(API)).json()["campaigns"]}
    assert "很久以前跑完的" not in rows
    assert (rows["排好還沒開始"]["active"], rows["排好還沒開始"]["started_on"], rows["排好還沒開始"]["spend"]) == (True, None, 0)
    ended = rows["1219假日參觀日_名單_即時表單"]
    assert (ended["active"], ended["ended_on"], ended["scheduled_end_on"]) == (False, (ads.today - timedelta(days=1)).isoformat(), "2026-01-05")


async def test_campaign_list_when_not_configured(admin_client):
    body = (await admin_client.get(API)).json()
    assert (body["configured"], body["accounts"], body["campaigns"]) == (False, [], [])
    response = await admin_client.post(f"{API}/sync")
    assert response.status_code == 409 and response.json()["detail"]["code"] == "META_ADS_NOT_CONFIGURED"


async def test_sync_endpoint_pulls_and_audits(app, ads, admin_client, db_session):
    response = await admin_client.post(f"{API}/sync")
    assert response.status_code == 200, response.text
    assert [row["campaign_id"] for row in response.json()["campaigns"]][0] == LEADS_CAMPAIGN
    entry = (await db_session.scalars(select(AuditLogEntry).where(AuditLogEntry.action == "meta_ads.sync"))).one()
    assert (entry.target_type, entry.target_id) == ("meta_ad_account", ACCOUNT)
    # 清單回的三個（含沒花費的草稿）加上只出現在花費報表的一個。
    assert entry.metadata_json == {"meta_campaigns": 4, "sync_failed": False}
    # 失敗不回錯誤碼，寫在帳號上；稽核記失敗。
    ads.fail_with = 400
    failed = await admin_client.post(f"{API}/sync")
    assert failed.status_code == 200 and failed.json()["accounts"][0]["last_error"] == "讀取廣告帳號（HTTP 400、code 190）"
    assert ADS_TOKEN not in failed.text


async def test_campus_admin_cannot_see_spend(ads, minghua_client):
    assert (await minghua_client.get(API)).status_code == 403
    assert (await minghua_client.post(f"{API}/sync")).status_code == 403


# ── 廣告成效平台表的 Meta 列 ─────────────────────────────


def _row(result, key):
    return next(row for row in result["rows"] if row["key"] == key)


def test_meta_row_uses_synced_spend_and_ignores_manual_entries():
    buckets = [CaseBucket("meta", "yihua", "completed", True, False, 2, "2026-11"), CaseBucket("meta", "yihua", "upcoming", False, False, 2, "2026-12")]
    manual = [SpendRow("2026-11", "meta", 99999)]
    meta = MetaState(configured=True, synced=True, months={"2026-11": (758, 40), "2026-12": (1242, 60), "2026-10": (500, 9)})
    row = _row(compute_ad_roi(["2026-11", "2026-12"], buckets, manual, GoogleState(configured=False), meta), "meta")
    assert (row["spend"], row["spend_state"], row["clicks"], row["missing_months"], row["cost_partial"]) == (2000, "ok", 100, 0, False)
    assert (row["cases"], row["completed"], row["deposited"]) == (4, 2, 2)
    assert (row["cost_per_case"], row["cost_per_completed"], row["cost_per_deposit"]) == (500, 1000, 1000)


def test_meta_row_before_first_successful_sync_is_an_error_not_manual():
    meta = MetaState(configured=True, synced=False, months={})
    row = _row(compute_ad_roi(["2026-11"], [], [SpendRow("2026-11", "meta", 3000)], GoogleState(configured=False), meta), "meta")
    assert (row["spend"], row["spend_state"]) == (None, "error")


def test_meta_row_stays_manual_when_not_configured():
    result = compute_ad_roi(["2026-11"], [], [SpendRow("2026-11", "meta", 3000)], GoogleState(configured=False))
    assert (_row(result, "meta")["spend"], _row(result, "meta")["spend_state"]) == (3000, "ok")
    # 沒設定也沒手填、沒案件：照舊不列。
    assert all(row["key"] != "meta" for row in compute_ad_roi(["2026-11"], [], [], GoogleState(configured=False))["rows"])


@pytest.mark.usefixtures("booking_consent")
async def test_ad_roi_counts_cases_converted_from_meta_leads(app, ads, admin_client, db_session):
    await _sync(app, ads)
    lead = _lead(LEADS_CAMPAIGN, "9000000000000001")
    db_session.add(lead)
    await db_session.commit()
    request_id = await _convert(admin_client, db_session, lead, days_ahead=3)
    await _arrive(admin_client, db_session, request_id)
    # 一般的補登案件（不是廣告名單轉的）照舊不算。
    slot_id = await create_slot(admin_client, days_ahead=9)
    plain = await admin_client.post(VISITS, headers={"Idempotency-Key": "plain-1"}, json={
        "campus_key": "yihua", "source": "phone", "parent_name": "陳小華", "phone": "0987654321", "consent_given": False, "slot_id": slot_id,
    })
    assert plain.status_code == 201, plain.text

    month = today_local().strftime("%Y-%m")
    body = (await admin_client.get(ROI, params={"from": month, "to": month})).json()
    rows = {row["key"]: row for row in body["rows"]}
    assert (rows["meta"]["cases"], rows["meta"]["completed"], rows["meta"]["spend_state"]) == (1, 1, "ok")
    # 這個月的花費（測試資料的兩天可能跨月，所以對資料庫自己加總）。
    expected = sum(
        (row.spend for row in (await _days(db_session)).values() if row.day.strftime("%Y-%m") == month), Decimal(0),
    )  # 每月 1 日還沒有當月的花費，起始值要是 Decimal
    assert rows["meta"]["spend"] == int(expected.quantize(Decimal(1)))
    assert sum(row["cases"] for row in body["rows"]) == 1

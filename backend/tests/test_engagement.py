"""內容興趣統計：公開寫入規則、同一次瀏覽的更新、保存期限與後台彙總。"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, text

from app.common.timezones import OPERATING_TZ, today_local
from app.operations import engagement_service
from app.operations.models import ENGAGEMENT_RETENTION_DAYS, EngagementVisit
from tests.analytics_fixtures import add_case, taipei

URL = "/api/website/v1/public/engagement"
ADMIN_URL = "/api/website/v1/admin/analytics/engagement"


def _visit(**overrides) -> dict:
    return {
        "event": "engagement", "id": str(uuid.uuid4()), "session": str(uuid.uuid4()), "page": "home",
        "campus": None, "device": "mobile", "source": "direct", "active_ms": 20_000, "scroll": 60,
        "sections": {}, "actions": {}, **overrides,
    }


@pytest.mark.asyncio
async def test_same_visit_keeps_latest_and_cannot_be_overwritten_by_another_session(public_client, db_session):
    first = _visit(active_ms=5_000, scroll=30, sections={"hero": 4_000})
    assert (await public_client.post(URL, json=first)).status_code == 204
    later = {**first, "active_ms": 42_000, "scroll": 80, "sections": {"hero": 6_000, "day": 30_000}, "actions": {"polaroid_morning": 2}}
    assert (await public_client.post(URL, json=later)).status_code == 204
    # 晚到的舊回報不能把數字改小；別的造訪拿同一個 id 也蓋不掉。
    assert (await public_client.post(URL, json={**later, "active_ms": 1_000, "scroll": 10})).status_code == 204
    assert (await public_client.post(URL, json={**later, "session": str(uuid.uuid4()), "active_ms": 900_000})).status_code == 204
    rows = (await db_session.execute(select(EngagementVisit))).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert (row.active_ms, row.scroll_pct, row.campus_key, row.item, row.day) == (42_000, 80, "", "", today_local())
    assert row.sections == {"hero": 6_000, "day": 30_000}
    assert row.actions == {"polaroid_morning": 2}


@pytest.mark.asyncio
@pytest.mark.parametrize("body", [
    _visit(page="home", campus="yihua"),
    _visit(page="about", item="garden"),
    _visit(page="news", item="../etc"),
    _visit(source="https://example.com"),
    _visit(active_ms=-1),
    _visit(active_ms=1_800_001),
    _visit(scroll=101),
    _visit(sections={"Hero": 1000}),
    _visit(sections={"hero": -5}),
    _visit(sections={f"s{i}": 1 for i in range(25)}),
    _visit(actions={"faq": 0}),
    _visit(actions={"faq": 100}),
    _visit(session="not-a-uuid"),
    _visit(seq=0),
    _visit(seq=501),
    _visit(campaign="Spring Sale"),
    _visit(campaign="x" * 33),
    _visit(campaign="a:b"),
    _visit(rev=0),
    _visit(page="news", item="a/b"),
    _visit(ip="1.2.3.4"),
    _visit(referrer="https://www.facebook.com/"),
])
async def test_rejects_malformed_or_extra_fields(public_client, body):
    assert (await public_client.post(URL, json=body)).status_code == 422


@pytest.mark.asyncio
async def test_old_visits_are_purged(public_client, db_session):
    await public_client.post(URL, json=_visit(active_ms=1_111))
    old_day = today_local() - timedelta(days=ENGAGEMENT_RETENTION_DAYS + 1)
    await db_session.execute(text("UPDATE engagement_visits SET day = :day"), {"day": old_day})
    await db_session.commit()
    engagement_service._last_purge = None
    await public_client.post(URL, json=_visit(active_ms=2_222))
    assert (await db_session.execute(select(EngagementVisit.active_ms))).scalars().all() == [2_222]


@pytest.mark.asyncio
async def test_admin_summary(admin_client, minghua_client, public_client):
    empty = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    assert empty["totals"] == {
        "visits": 0, "sessions": 0, "booked_sessions": 0, "booked_rate": None,
        "median_active_ms": 0, "median_session_ms": 0, "pages_per_session": None, "mobile_sessions": 0,
    }
    assert empty["pages"] == empty["sections"] == empty["conversion"] == []

    booker, reader, bouncer = (str(uuid.uuid4()) for _ in range(3))
    visits = [
        # 從 Facebook 來、看了孩子的一天、最後送出預約的造訪。
        _visit(session=booker, source="facebook", active_ms=60_000, scroll=90,
               sections={"hero": 5_000, "day": 40_000}, actions={"polaroid_morning": 2, "polaroid_lunch": 1}),
        _visit(session=booker, source="facebook", page="admission", active_ms=30_000, scroll=70,
               sections={"faq": 20_000}, actions={"faq_fee": 1}),
        _visit(session=booker, source="facebook", page="visit", campus="yihua", active_ms=90_000, scroll=100,
               actions={"booking_done": 1}),
        # 只看消息、沒有預約的造訪；一篇讀完、一篇沒讀完。
        _visit(session=reader, source="search", page="news", item="garden", device="desktop", active_ms=50_000,
               scroll=100, actions={"read_end": 1}),
        _visit(session=reader, source="search", page="news", item="garden-2", device="desktop", active_ms=8_000, scroll=20),
        _visit(session=reader, source="search", device="desktop", active_ms=12_000, scroll=40, sections={"hero": 9_000, "day": 2_000}),
        # 進首頁 3 秒就走。
        _visit(session=bouncer, active_ms=3_000, scroll=10, sections={"hero": 500}),
    ]
    for body in visits:
        assert (await public_client.post(URL, json=body)).status_code == 204

    # 成效統計 2026-11-29 起只給總管理者（analytics.site）。
    assert (await minghua_client.get(f"{ADMIN_URL}?days=7")).status_code == 403
    response = await admin_client.get(f"{ADMIN_URL}?days=7")
    assert response.status_code == 200
    body = response.json()
    assert body["totals"] == {
        "visits": 7, "sessions": 3, "booked_sessions": 1, "booked_rate": 0.3333,
        "median_active_ms": 30_000, "median_session_ms": 70_000, "pages_per_session": 2.33, "mobile_sessions": 2,
    }
    home = body["pages"][0]
    assert home == {"page": "home", "campus_key": None, "visits": 3, "previous_visits": 0, "median_active_ms": 12_000,
                    "bounce_rate": 0.3333, "median_scroll_pct": 40}
    assert {"page": "visit", "campus_key": "yihua", "visits": 1, "previous_visits": 0, "median_active_ms": 90_000,
            "bounce_rate": 0.0, "median_scroll_pct": 100} in body["pages"]

    sections = {(row["page"], row["key"]): row for row in body["sections"]}
    # 首頁 3 次瀏覽：hero 兩次停滿 1 秒（0.5 秒那次不算），孩子的一天兩次。
    assert sections[("home", "hero")] == {"page": "home", "key": "hero", "reached": 2, "visits": 3, "reach_rate": 0.6667, "median_ms": 7_000}
    assert sections[("home", "day")]["median_ms"] == 21_000
    assert sections[("admission", "faq")]["reach_rate"] == 1.0

    actions = {(row["page"], row["key"]): row for row in body["actions"]}
    assert actions[("home", "polaroid_morning")] == {"page": "home", "key": "polaroid_morning", "label": None, "visits": 1, "total": 2}
    # 預約成功與讀完是內部標記，不列在互動表。
    assert not any(key in ("booking_done", "read_end") for _, key in actions)

    assert body["news"] == [
        {"id": "garden", "title": None, "visits": 1, "previous_visits": 0, "median_active_ms": 50_000, "read_rate": 1.0},
        {"id": "garden-2", "title": None, "visits": 1, "previous_visits": 0, "median_active_ms": 8_000, "read_rate": 0.0},
    ]
    assert body["sources"] == [
        {"source": "direct", "sessions": 1, "booked_sessions": 0, "booked_rate": 0.0, "phone_sessions": 0, "line_sessions": 0},
        {"source": "facebook", "sessions": 1, "booked_sessions": 1, "booked_rate": 1.0, "phone_sessions": 0, "line_sessions": 0},
        {"source": "search", "sessions": 1, "booked_sessions": 0, "booked_rate": 0.0, "phone_sessions": 0, "line_sessions": 0},
    ]

    conversion = {(row["kind"], row["page"], row["key"]): row for row in body["conversion"]}
    assert conversion[("page", "home", None)] == {"kind": "page", "page": "home", "key": None, "sessions": 3, "booked_sessions": 1, "booked_rate": 0.3333}
    # 孩子的一天要停滿 3 秒才算看過：只有送出預約的那個造訪。
    assert conversion[("section", "home", "day")]["sessions"] == 1
    assert conversion[("section", "home", "day")]["booked_rate"] == 1.0
    assert conversion[("page", "news", None)]["booked_rate"] == 0.0
    assert not any(page == "visit" for _, page, _ in conversion)

    assert (await admin_client.get(f"{ADMIN_URL}?days=3")).status_code == 422
    assert (await public_client.get(ADMIN_URL)).status_code == 401


@pytest.mark.asyncio
async def test_booking_form_steps_classes_and_campuses(admin_client, minghua_client, public_client, db_session):
    """第二輪：預約表單卡在哪一步、入學試算的班別、各校興趣對照實際預約。"""
    from datetime import datetime, timezone

    from sqlalchemy import update

    from app.booking.models import VisitRequest
    from app.common.timezones import now_utc
    from app.operations.models import AnalyticsEvent, AnalyticsEventType
    from tests.conftest import legacy_request

    done, stuck, no_slots, chooser = (str(uuid.uuid4()) for _ in range(4))
    visits = [
        _visit(session=done, seq=1, actions={"campus_yihua": 2, "map_yihua": 1, "campus_renwu": 1}),
        _visit(session=done, seq=2, page="admission", actions={"class_small": 1, "class_big": 1}),
        _visit(session=done, seq=3, page="visit", campus="yihua",
               actions={"form_date": 1, "form_slot": 1, "form_contact": 1, "form_submit": 2, "form_invalid": 1, "booking_done": 1}),
        # 選了日期和場次就離開。
        # 同一頁查了兩個都是小班的孩子：算兩次（PR #70 審查）。
        _visit(session=stuck, seq=1, page="admission", actions={"class_small": 2}),
        _visit(session=stuck, seq=2, page="visit", campus="yihua", actions={"form_date": 1, "form_slot": 1}),
        # 進到仁武校預約頁，看到沒有場次。
        _visit(session=no_slots, seq=1, page="visit", campus="renwu", actions={"form_no_slots": 1}),
        # 只到選校那一步。
        _visit(session=chooser, seq=1, page="visit"),
        # 沒進預約頁的造訪不算進表單統計；別頁亂送的表單代碼也不算。
        _visit(actions={"form_submit": 1, "class_big": 1, "campus_taipei": 1}),
    ]
    for body in visits:
        assert (await public_client.post(URL, json=body)).status_code == 204
    # 實際預約＝官網送出、沒被排除的案件（2026-11-20 起同招生統計的口徑，不再讀成效事件）：
    # 義華兩筆官網案件算；標成測試排除的、後台補登（電話）的不算。取消的仍是送出過的預約，照算。
    await legacy_request(db_session, campus_key="yihua", status="confirmed")
    await legacy_request(db_session, campus_key="yihua", status="cancelled")
    excluded = await legacy_request(db_session, campus_key="yihua", status="confirmed")
    await legacy_request(db_session, campus_key="yihua", status="confirmed", source="phone")
    await legacy_request(db_session, campus_key="minghua", status="confirmed")
    await db_session.execute(
        update(VisitRequest).where(VisitRequest.id == uuid.UUID(excluded))
        .values(excluded_at=datetime.now(timezone.utc), exclude_reason="test")
    )
    # 只有成效事件、沒有案件的（例如 11-13 清掉案件後留下的事件）不算。
    db_session.add_all([
        AnalyticsEvent(event_type=AnalyticsEventType.REQUEST_CREATED, campus_key="renwu", created_at=now_utc()),
        AnalyticsEvent(event_type=AnalyticsEventType.VISIT_CANCELLED, campus_key="renwu", created_at=now_utc()),
    ])
    await db_session.commit()

    body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    form = body["booking_form"]
    assert (form["sessions"], form["no_slots_sessions"], form["invalid_sessions"]) == (4, 1, 1)
    assert [(step["key"], step["sessions"]) for step in form["steps"]] == [
        ("visit", 4), ("campus", 3), ("form_date", 2), ("form_slot", 2), ("form_contact", 1), ("form_submit", 1), ("booking_done", 1),
    ]
    assert form["steps"][1]["rate"] == 0.75

    assert body["classes"] == [
        {"key": "class_young", "visits": 0}, {"key": "class_toddler", "visits": 0}, {"key": "class_small", "visits": 3},
        {"key": "class_middle", "visits": 0}, {"key": "class_big", "visits": 1}, {"key": "class_school", "visits": 0},
    ]
    # 表單進度與試算班別有自己的統計，不列在互動表。
    assert not any(row["key"].startswith(("form_", "class_")) for row in body["actions"])

    campuses = {row["campus_key"]: row for row in body["campuses"]}
    assert campuses["yihua"] == {"campus_key": "yihua", "tab_visits": 1, "map_visits": 1, "visit_sessions": 2, "bookings": 2}
    assert campuses["renwu"] == {"campus_key": "renwu", "tab_visits": 1, "map_visits": 0, "visit_sessions": 1, "bookings": 0}
    assert campuses["minghua"]["bookings"] == 1
    assert list(campuses) == ["yihua", "minghua", "chongde", "international", "renwu"]

    # 成效統計 2026-11-29 起只給總管理者（analytics.site）。
    assert (await minghua_client.get(f"{ADMIN_URL}?days=7")).status_code == 403


@pytest.mark.asyncio
async def test_journey_campaigns_device_and_trend(admin_client, public_client, db_session):
    """第二輪：進站頁／離開頁／瀏覽順序、活動代碼、只看手機或電腦、每日與上一期。"""
    a, b, c, legacy = (str(uuid.uuid4()) for _ in range(4))
    visits = [
        _visit(session=a, seq=1, source="facebook", campaign="open-day"),
        _visit(session=a, seq=2, source="facebook", campaign="open-day", page="admission"),
        _visit(session=a, seq=3, source="facebook", campaign="open-day", page="visit", campus="yihua", actions={"booking_done": 1}),
        _visit(session=b, seq=1, source="facebook", campaign="open-day"),
        _visit(session=b, seq=2, source="facebook", campaign="open-day", page="admission"),
        _visit(session=c, seq=1, source="line", campaign="line-oct", page="news", item="garden", device="desktop"),
        # 還開著舊版頁面的瀏覽器不帶順序與活動代碼：照樣算瀏覽，但不進順序統計。
        _visit(session=legacy, page="about", device="desktop"),
    ]
    for body in visits:
        assert (await public_client.post(URL, json=body)).status_code == 204
    # 上一期的資料：7 天期間的上一期是往前 7～13 天。
    old = _visit(page="about")
    await public_client.post(URL, json=old)
    await db_session.execute(
        text("UPDATE engagement_visits SET day = :day WHERE id = :id"),
        {"day": today_local() - timedelta(days=9), "id": old["id"]},
    )
    await db_session.commit()

    body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    journey = body["journey"]
    assert journey["sessions"] == 3
    assert journey["entries"] == [
        {"page": "home", "sessions": 2, "rate": 0.6667}, {"page": "news", "sessions": 1, "rate": 0.3333},
    ]
    assert journey["exits"] == [
        {"page": "admission", "sessions": 1, "rate": 0.3333}, {"page": "news", "sessions": 1, "rate": 0.3333},
        {"page": "visit", "sessions": 1, "rate": 0.3333},
    ]
    assert {"pages": ["home", "admission", "visit"], "sessions": 1, "rate": 0.3333} in journey["paths"]
    assert {"pages": ["home", "admission"], "sessions": 1, "rate": 0.3333} in journey["paths"]

    assert body["campaigns"] == [
        {"campaign": "open-day", "source": "facebook", "sessions": 2, "booked_sessions": 1, "booked_rate": 0.5, "phone_sessions": 0, "line_sessions": 0},
        {"campaign": "line-oct", "source": "line", "sessions": 1, "booked_sessions": 0, "booked_rate": 0.0, "phone_sessions": 0, "line_sessions": 0},
    ]

    assert len(body["daily"]) == 7
    assert body["daily"][-1] == {"day": today_local().isoformat(), "visits": 7, "sessions": 4, "bookings": 0}
    assert body["previous"] == {
        "visits": 1, "sessions": 1, "booked_sessions": 0, "booked_rate": 0.0, "median_session_ms": 20_000, "pages_per_session": 1.0,
        "bookings": 0,
    }
    about = next(row for row in body["pages"] if row["page"] == "about")
    assert (about["visits"], about["previous_visits"]) == (1, 1)
    assert body["totals"]["mobile_sessions"] == 2
    assert sum(row["visits"] for row in body["hours"]) == 7
    assert all(1 <= row["weekday"] <= 7 and 0 <= row["hour"] <= 23 for row in body["hours"])

    desktop = (await admin_client.get(f"{ADMIN_URL}?days=7&device=desktop")).json()
    assert desktop["device"] == "desktop"
    assert (desktop["totals"]["visits"], desktop["totals"]["sessions"]) == (2, 2)
    assert [row["page"] for row in desktop["pages"]] == ["about", "news"]
    assert desktop["campaigns"] == [{"campaign": "line-oct", "source": "line", "sessions": 1, "booked_sessions": 0, "booked_rate": 0.0, "phone_sessions": 0, "line_sessions": 0}]
    assert (await admin_client.get(f"{ADMIN_URL}?days=7&device=tablet")).status_code == 422
    # 紀錄只留 90 天：選 90 天沒有完整的上一期。
    ninety = (await admin_client.get(f"{ADMIN_URL}?days=90")).json()
    assert ninety["previous"] is None and ninety["pages"][0]["previous_visits"] is None


@pytest.mark.asyncio
async def test_home_stories_resolve_titles_from_published_news(admin_client, public_client, db_session):
    from app.content import service as content_service
    from app.operations import engagement_service as service

    async def fake_content(db):
        return {"news": {"garden": "小小園丁"}, "event": {"visit": "秋季校園開放日"}, "film": {}}

    original = service._news_content
    service._news_content = fake_content
    try:
        await public_client.post(URL, json=_visit(actions={"sn_garden": 1, "se_visit": 1, "sn_forged": 1, "sf_x": 1}))
        await public_client.post(URL, json=_visit(actions={"sn_garden": 2}))
        # 別頁送來的不算首頁點開的消息。
        await public_client.post(URL, json=_visit(page="about", actions={"sn_garden": 1}))
        body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    finally:
        service._news_content = original
    assert body["stories"] == [
        {"kind": "news", "id": "garden", "title": "小小園丁", "visits": 2},
        {"kind": "event", "id": "visit", "title": "秋季校園開放日", "visits": 1},
    ]
    assert not any(row["key"].startswith(("sn_", "se_", "sf_")) for row in body["actions"])
    assert content_service is not None


@pytest.mark.asyncio
async def test_late_stale_report_does_not_overwrite_newer_maps(public_client, db_session):
    """#69 審查：回報不保證照順序到。帶序號的，晚到的舊回報不能把預約成功、讀到文末蓋掉。"""
    base = _visit(page="visit", campus="yihua")
    newer = {**base, "rev": 3, "active_ms": 50_000, "sections": {"form": 9_000}, "actions": {"form_submit": 1, "booking_done": 1}}
    older = {**base, "rev": 2, "active_ms": 60_000, "scroll": 90, "sections": {"form": 4_000}, "actions": {"form_submit": 1}}
    for body in (newer, older):
        assert (await public_client.post(URL, json=body)).status_code == 204
    row = (await db_session.execute(select(EngagementVisit))).scalar_one()
    # 停留與捲動照舊取大的；區塊與互動留序號新的那一筆。
    assert (row.active_ms, row.scroll_pct, row.rev) == (60_000, 90, 3)
    assert row.sections == {"form": 9_000}
    assert row.actions == {"form_submit": 1, "booking_done": 1}
    # 序號更新的照常蓋；沒帶序號的舊版頁面照舊以後到的為準。
    assert (await public_client.post(URL, json={**base, "rev": 4, "actions": {"form_submit": 2, "booking_done": 1}})).status_code == 204
    await db_session.refresh(row)
    assert (row.rev, row.actions) == (4, {"form_submit": 2, "booking_done": 1})
    assert (await public_client.post(URL, json={**base, "actions": {"form_date": 1}})).status_code == 204
    await db_session.refresh(row)
    assert (row.rev, row.actions) == (4, {"form_date": 1})


@pytest.mark.asyncio
async def test_campus_news_ids_are_counted_and_titled(admin_client, public_client):
    """#69 審查：各校消息的代號帶校區前綴（yihua:open-day），單篇消息與首頁分篇都要算得到、對得到標題。"""
    from app.operations import engagement_service as service

    async def fake_payload(db, kind, campus_key):
        if kind == "home_news":
            return {"articles": [{"id": "garden", "title": "小小園丁"}], "events": [], "films": []}
        if kind == "campus_news" and campus_key == "yihua":
            return {"articles": [{"id": "open-day", "title": "義華開放日"}], "events": [{"id": "fair", "title": "園遊會"}]}
        return None

    original = service.content_service.published_payload
    service.content_service.published_payload = fake_payload
    try:
        await public_client.post(URL, json=_visit(page="news", item="yihua:open-day", actions={"read_end": 1}))
        await public_client.post(URL, json=_visit(actions={"sn_yihua:open-day": 1, "se_yihua:fair": 1, "sn_minghua:open-day": 1}))
        body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    finally:
        service.content_service.published_payload = original
    assert body["news"] == [
        {"id": "yihua:open-day", "title": "義華開放日", "visits": 1, "previous_visits": 0, "median_active_ms": 20_000, "read_rate": 1.0},
    ]
    assert body["stories"] == [
        {"kind": "event", "id": "yihua:fair", "title": "園遊會", "visits": 1},
        {"kind": "news", "id": "yihua:open-day", "title": "義華開放日", "visits": 1},
    ]


@pytest.mark.asyncio
async def test_polaroid_actions_carry_published_card_labels(admin_client, public_client):
    """11-12 QA：後台新增的拍立得代號是 moment-<時間戳>，互動表要帶發布中的卡片名稱，不能露出代號。"""
    from app.operations import engagement_service as service

    async def fake_payload(db, kind, campus_key):
        if kind == "day_experience":
            return {"moments": [{"key": "hello", "label": "早安入園"}, {"key": "moment-1793877225050", "label": "戶外寫生"}]}
        return None

    original = service.content_service.published_payload
    service.content_service.published_payload = fake_payload
    try:
        await public_client.post(URL, json=_visit(actions={"polaroid_moment-1793877225050": 1, "polaroid_gone": 1, "campus_yihua": 1}))
        body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    finally:
        service.content_service.published_payload = original
    labels = {row["key"]: row["label"] for row in body["actions"]}
    # 下架的卡、非拍立得的互動沒有名稱，後台照舊用內建對照。
    assert labels == {"polaroid_moment-1793877225050": "戶外寫生", "polaroid_gone": None, "campus_yihua": None}


@pytest.mark.asyncio
async def test_campus_destinations_follow_contacted_school_and_action_order(admin_client, minghua_client, public_client, db_session):
    from app.operations.models import (
        ENGAGEMENT_BOOKED_ACTION, ENGAGEMENT_CAMPUS_TRACKING, ENGAGEMENT_CONTACT_AFTER_EMPTY,
        ENGAGEMENT_FORM_AVAILABLE, ENGAGEMENT_FORM_NO_SLOTS,
    )

    # 舊版也有「沒有場次」「預約成功」，但沒有完整去向；不能拿來補成 0 或混進新版比較。
    assert (await public_client.post(URL, json=_visit(
        page="visit", campus="renwu", actions={"booking_done": 1, "form_no_slots": 1}
    ))).status_code == 204
    legacy = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()["campus_destinations"]
    assert legacy == {"tracked_visits": 0, "first_day": None, "rows": []}

    a, b, c, d = [str(uuid.uuid4()) for _ in range(4)]

    def visit(session, seq, campus, *actions, device="mobile"):
        return _visit(
            session=session, seq=seq, page="visit" if campus else "home", campus=campus,
            device=device, actions=dict.fromkeys((ENGAGEMENT_CAMPUS_TRACKING, *actions), 1),
        )

    older = visit(d, 1, "renwu", ENGAGEMENT_FORM_NO_SLOTS)
    events = [
        # 同次造訪先看義華無場次，在另一頁先後點兩校；再進義華看到有場次、完成線上預約。
        visit(a, 3, "yihua", ENGAGEMENT_FORM_AVAILABLE, ENGAGEMENT_BOOKED_ACTION),
        visit(a, 2, None, "contact_phone_yihua", "contact_line_renwu"),
        visit(a, 1, "yihua", ENGAGEMENT_FORM_NO_SLOTS),
        visit(a, 4, "yihua", ENGAGEMENT_FORM_AVAILABLE, "contact_phone_yihua"),
        # 聯絡明華在先，不算無場次後聯絡；同頁先打電話再看到無場次也不算。
        visit(b, 1, None, "contact_phone_minghua"),
        visit(b, 2, "minghua", ENGAGEMENT_FORM_NO_SLOTS, "contact_phone_minghua"),
        # 同一頁先看無場次再點兩種聯絡，合計一次；別的校區未曾看到無場次。
        visit(c, 1, "minghua", ENGAGEMENT_FORM_NO_SLOTS, ENGAGEMENT_CONTACT_AFTER_EMPTY,
              "contact_phone_minghua", "contact_line_minghua", "contact_line_chongde", device="desktop"),
        # 超出期間的無場次不能把本期的聯絡也算成「先無場次」，即使是同次造訪。
        older, visit(d, 2, None, "contact_phone_renwu"),
    ]
    for event in events:
        assert (await public_client.post(URL, json=event)).status_code == 204
    await db_session.execute(text("UPDATE engagement_visits SET day = :day WHERE id = :id"), {
        "day": today_local() - timedelta(days=10), "id": uuid.UUID(older["id"]),
    })
    await db_session.commit()

    # 成效統計 2026-11-29 起只給總管理者（analytics.site）。
    assert (await minghua_client.get(f"{ADMIN_URL}?days=7")).status_code == 403
    body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    report = body["campus_destinations"]
    assert report["tracked_visits"] == len(events) - 1
    assert report["first_day"] == today_local().isoformat()
    rows = {row["campus_key"]: row for row in report["rows"]}
    assert list(rows) == ["yihua", "minghua", "chongde", "international", "renwu"]
    full = rows
    assert full["yihua"] == {"campus_key": "yihua", "available": 1, "empty": 1, "phone": 1, "line": 0,
                             "booked": 1, "contact_after_empty": 1}
    assert full["minghua"] == {"campus_key": "minghua", "available": 0, "empty": 2, "phone": 2, "line": 1,
                               "booked": 0, "contact_after_empty": 1}
    assert {key: value for key, value in rows["yihua"].items() if key != "booked"} == {
        key: value for key, value in full["yihua"].items() if key != "booked"
    }
    assert rows["chongde"]["line"] == 1 and rows["chongde"]["contact_after_empty"] == 0
    assert rows["renwu"]["line"] == rows["renwu"]["phone"] == 1 and rows["renwu"]["contact_after_empty"] == 0
    assert full["international"]["booked"] == rows["international"]["empty"] == 0
    assert not body["actions"]

    mobile = (await admin_client.get(f"{ADMIN_URL}?days=7&device=mobile")).json()["campus_destinations"]
    assert mobile["tracked_visits"] == report["tracked_visits"] - 1
    assert next(row for row in mobile["rows"] if row["campus_key"] == "minghua")["contact_after_empty"] == 0
    desktop = (await admin_client.get(f"{ADMIN_URL}?days=7&device=desktop")).json()["campus_destinations"]
    assert desktop["tracked_visits"] == 1


@pytest.mark.asyncio
async def test_returning_compares_distinct_visits_and_unknowns(admin_client, public_client):
    first = _visit(returning=False, actions={"campus_yihua": 2})
    repeat = _visit(page="visit", campus="yihua", returning=True, actions={"contact_phone_yihua": 1})
    for payload in (first, repeat, {**repeat, "id": str(uuid.uuid4())}, _visit(device="desktop")):
        assert (await public_client.post(URL, json=payload)).status_code == 204
    response = await admin_client.get(ADMIN_URL)
    assert response.status_code == 200, response.text
    assert response.json()["cohorts"] == [
        {"returning": False, "sessions": 1, "campus_sessions": 1, "contact_sessions": 0, "visit_sessions": 0},
        {"returning": True, "sessions": 1, "campus_sessions": 1, "contact_sessions": 1, "visit_sessions": 1},
        {"returning": None, "sessions": 1, "campus_sessions": 0, "contact_sessions": 0, "visit_sessions": 0},
    ]
    mobile = await admin_client.get(ADMIN_URL, params={"device": "mobile"})
    assert mobile.json()["cohorts"][-1]["sessions"] == 0


def _stored_visit(day, *, session=None, page="home", device="mobile", source="direct", actions=None) -> EngagementVisit:
    from app.common.timezones import now_utc

    return EngagementVisit(
        id=uuid.uuid4(), session_id=session or uuid.uuid4(), day=day, page=page, campus_key="", item="", device=device,
        source=source, active_ms=20_000, scroll_pct=50, sections={}, actions=actions or {}, updated_at=now_utc(), seq=1,
    )


@pytest.mark.asyncio
async def test_stats_start_trims_the_period_and_drops_the_comparison(db_session):
    """2026-11-20：起算日（設定 analytics_stats_start）以前的造訪不列入；期間被截短時不跟上一期比。"""
    today = today_local()
    db_session.add_all([
        _stored_visit(today - timedelta(days=10), source="direct"),
        _stored_visit(today - timedelta(days=3), source="direct"),
        _stored_visit(today - timedelta(days=1), source="search", actions={"booking_done": 1}),
        _stored_visit(today, source="line"),
    ])
    await db_session.commit()

    summary = await engagement_service.get_engagement_summary(db_session, 7, stats_start=today - timedelta(days=1))
    assert summary["since"] == (today - timedelta(days=1)).isoformat()
    assert [row["day"] for row in summary["daily"]] == [(today - timedelta(days=1)).isoformat(), today.isoformat()]
    assert (summary["totals"]["sessions"], summary["totals"]["booked_sessions"]) == (2, 1)
    assert sorted(row["source"] for row in summary["sources"]) == ["line", "search"]
    assert summary["previous"] is None
    assert all(row["previous_visits"] is None for row in summary["pages"])

    # 起算日還沒到（時鐘早於它）就不限；沒設起算日照舊。
    later = await engagement_service.get_engagement_summary(db_session, 7, stats_start=today + timedelta(days=1))
    assert later["totals"]["sessions"] == 3 and len(later["daily"]) == 7
    assert (await engagement_service.get_engagement_summary(db_session, 7))["totals"]["sessions"] == 3


@pytest.mark.asyncio
async def test_previous_period_only_when_it_is_entirely_after_stats_start(db_session):
    today = today_local()
    db_session.add_all([_stored_visit(today - timedelta(days=9)), _stored_visit(today)])
    await db_session.commit()

    # 這一期 today-6…today、上一期 today-13…today-7：上一期整段在起算日之後才比。
    whole = await engagement_service.get_engagement_summary(db_session, 7, stats_start=today - timedelta(days=13))
    assert whole["previous"] is not None and whole["previous"]["sessions"] == 1
    partial = await engagement_service.get_engagement_summary(db_session, 7, stats_start=today - timedelta(days=12))
    assert partial["since"] == (today - timedelta(days=6)).isoformat() and len(partial["daily"]) == 7
    assert partial["previous"] is None


@pytest.mark.asyncio
async def test_previous_period_stops_at_the_same_time_of_day(db_session, monkeypatch):
    """2026-12-23：今天還沒過完，上一期的最後一天也只算到同一個時刻。拿整天去比，早上看一定是「比上一期少」。"""
    now = datetime(2026, 12, 23, 1, 30, tzinfo=timezone.utc)  # 台北 09:30
    monkeypatch.setattr(engagement_service, "now_utc", lambda: now)
    week_ago = now - timedelta(days=7)
    for offset in (timedelta(hours=-1), timedelta(hours=3), timedelta(days=-2, hours=5)):
        visit = _stored_visit((week_ago + offset).astimezone(OPERATING_TZ).date())
        visit.updated_at = week_ago + offset
        db_session.add(visit)
    for sent in (week_ago - timedelta(hours=1), week_ago + timedelta(hours=3), now - timedelta(days=9), now - timedelta(minutes=5)):
        await add_case(db_session, created_at=sent)
    await db_session.commit()

    summary = await engagement_service.get_engagement_summary(db_session, 7, booking_campuses=frozenset({"yihua"}))
    # 上週三 08:30 與上週一那兩次算、上週三 12:30 那次不算；預約同一個切點。
    assert summary["previous"]["sessions"] == 2
    assert next((row["previous_visits"] for row in summary["pages"]), None) is None  # 這一期沒有瀏覽，沒有列可比
    assert summary["previous"]["bookings"] == 2
    # 這一期：上週三 12:30 已經是一週前那天、不在近 7 天裡，只有剛剛那一筆。
    assert summary["daily"][-1] == {"day": "2026-12-23", "visits": 0, "sessions": 0, "bookings": 1}
    assert sum(row["bookings"] for row in summary["daily"]) == 1


@pytest.mark.asyncio
async def test_daily_bookings_follow_the_same_rules_as_the_campus_counts(admin_client, db_session):
    """每天的實際預約：官網送出、沒被排除，用台北的日期歸日；每天加起來等於各校加起來。"""
    today = today_local()
    await add_case(db_session, created_at=taipei(today, 0, 5))
    await add_case(db_session, campus_key="minghua", created_at=taipei(today - timedelta(days=1), 23, 55))
    await add_case(db_session, created_at=taipei(today - timedelta(days=1), 9), source="phone")
    excluded = await add_case(db_session, created_at=taipei(today - timedelta(days=1), 10))
    await db_session.execute(
        text("UPDATE visit_requests SET excluded_at = now(), exclude_reason = 'test' WHERE id = :id"), {"id": excluded}
    )
    await db_session.commit()

    body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    assert [row["bookings"] for row in body["daily"]] == [0, 0, 0, 0, 0, 1, 1]
    assert sum(row["bookings"] for row in body["daily"]) == sum(row["bookings"] for row in body["campuses"]) == 2
    # 裝置只篩造訪：案件不分裝置，數字不變。
    mobile = (await admin_client.get(f"{ADMIN_URL}?days=7&device=mobile")).json()
    assert [row["bookings"] for row in mobile["daily"]] == [0, 0, 0, 0, 0, 1, 1]
    # 沒有任何一校的招生統計權限：每日與上一期都不給預約數。
    hidden = await engagement_service.get_engagement_summary(db_session, 7)
    assert {row["bookings"] for row in hidden["daily"]} == {None} and hidden["previous"]["bookings"] is None


@pytest.mark.asyncio
async def test_admin_route_uses_the_configured_stats_start(app, admin_client, db_session):
    today = today_local()
    db_session.add_all([_stored_visit(today - timedelta(days=5)), _stored_visit(today)])
    await db_session.commit()
    app.state.settings = app.state.settings.model_copy(update={"analytics_stats_start": today - timedelta(days=2)})

    body = (await admin_client.get(f"{ADMIN_URL}?days=28")).json()
    assert body["since"] == (today - timedelta(days=2)).isoformat()
    assert len(body["daily"]) == 3 and body["totals"]["sessions"] == 1


@pytest.mark.asyncio
async def test_sources_and_campaigns_count_contact_clicks(public_client, admin_client):
    """廣告帶來的家長在只能來電或傳 LINE 的學校按了聯絡方式：來源表與活動代碼表要看得到，而且不算預約。"""
    phone, line, neither = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    for session, actions in (
        (phone, {"contact_phone_minghua": 2}), (phone, {"contact_phone_renwu": 1}),
        (line, {"contact_line_renwu": 1}), (neither, {}),
    ):
        body = _visit(session=session, source="ads", page="visit", campus="minghua", actions=actions, campaign="ig-minghua")
        assert (await public_client.post(URL, json=body)).status_code == 204

    body = (await admin_client.get(f"{ADMIN_URL}?days=7")).json()
    counts = {"sessions": 3, "booked_sessions": 0, "booked_rate": 0.0, "phone_sessions": 1, "line_sessions": 1}
    assert body["sources"] == [{"source": "ads", **counts}]
    assert body["campaigns"] == [{"campaign": "ig-minghua", "source": "ads", **counts}]

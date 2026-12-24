"""2026-12-24 全站稽核第二輪（後台內容、帳號、通知、總覽）的回歸測試。

並行的測試用同步點安排交錯（真 Postgres、獨立的 API 請求），不靠隨機撞出來。"""

import asyncio
import copy
import json
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import func, select, text

from app.auth import service as auth_service
from app.auth.models import Role, User
from app.common.timezones import today_local
from app.content import service
from app.content.models import ContentRevision, ReleaseSource
from app.content.page_schemas import AboutPagePayload
from app.notifications.models import LineGroup
from app.notifications.service import campus_display_name
from tests.conftest import _create_user, _logged_in_client, create_slot, set_booking_mode
from tests.slot_helpers import move_slot_to_day
from tests.test_about_page_content import _base
from tests.test_line_notifications import GROUP, _event, _super_admin, _webhook, fake_line, line_app  # noqa: F401

API = "/api/website/v1/admin"
NEWS = f"{API}/content-items/campus_news"
Q = "?campus_key=yihua"


def _news(title: str = "參觀要預約嗎？") -> dict:
    return {"events": [{"id": "event-1", "date": "2026-11-01", "title": title, "description": "請先來電。"}]}


async def _save(client, version: int) -> str:
    resp = await client.post(f"{NEWS}/revisions{Q}", json={"expected_version": version, "payload": _news(f"第 {version + 1} 版")})
    assert resp.status_code == 201, resp.text
    return resp.json()["latest_revision"]["id"]


async def _until_blocked(app, task) -> None:
    """等到資料庫裡有連線卡在鎖上；請求若先結束，代表它沒有上鎖。"""
    for _ in range(200):
        async with app.state.engine.connect() as conn:
            if await conn.scalar(text(
                "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"
            )):
                return
        assert not task.done(), f"沒有卡在鎖上就結束了：{task.result().status_code} {task.result().text}"
        await asyncio.sleep(0.05)
    raise AssertionError("等不到卡鎖的連線，測不到交錯")


async def _interleave(app, first, reached: asyncio.Event, resume: asyncio.Event, second):
    """first 停在同步點、second 卡在它的鎖上之後，才讓 first 繼續。"""
    tasks = [asyncio.create_task(first)]
    try:
        await asyncio.wait_for(reached.wait(), 5)
        tasks.append(asyncio.create_task(second))
        await _until_blocked(app, tasks[1])
        resume.set()
        return await asyncio.wait_for(asyncio.gather(*tasks), 20)
    finally:
        resume.set()
        for task in tasks:
            if not task.done():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def _pause_first_call(monkeypatch, name: str, *, before: bool):
    """service.<name> 第一次被呼叫時停住（before：執行前停；否則執行後停）。"""
    reached, resume = asyncio.Event(), asyncio.Event()
    original = getattr(service, name)
    calls = 0

    async def paused(*args, **kwargs):
        nonlocal calls
        calls += 1
        first = calls == 1
        if first and before:
            reached.set()
            await asyncio.wait_for(resume.wait(), 15)
        result = await original(*args, **kwargs)
        if first and not before:
            reached.set()
            await asyncio.wait_for(resume.wait(), 15)
        return result

    monkeypatch.setattr(service, name, paused)
    return reached, resume


async def _status(db_session, revision_id: str) -> str:
    return await db_session.scalar(select(ContentRevision.review_status).where(ContentRevision.id == uuid.UUID(revision_id)))


# --- BUG-088：送審先上鎖 ------------------------------------------------------------


@pytest.mark.asyncio
async def test_submit_waits_for_publish_and_does_not_mark_live_revision_pending(app, admin_client, editor_client, db_session, monkeypatch):
    revision_id = await _save(editor_client, 0)
    reached, resume = _pause_first_call(monkeypatch, "_get_or_create_site_state", before=False)
    published, submitted = await _interleave(
        app,
        admin_client.post(f"{NEWS}/publish{Q}", json={"revision_id": revision_id}), reached, resume,
        editor_client.post(f"{NEWS}/submit{Q}", json={"revision_id": revision_id}),
    )
    assert published.status_code == 200, published.text
    assert submitted.status_code == 409 and submitted.json()["detail"]["code"] == "INVALID_TRANSITION", submitted.text
    assert await _status(db_session, revision_id) != "pending_review"


@pytest.mark.asyncio
async def test_submit_waits_for_new_draft_and_rejects_old_version(app, admin_client, editor_client, db_session, monkeypatch):
    revision_id = await _save(editor_client, 0)
    reached, resume = _pause_first_call(monkeypatch, "supersede_pending_reviews", before=True)
    saved, submitted = await _interleave(
        app,
        admin_client.post(f"{NEWS}/revisions{Q}", json={"expected_version": 1, "payload": _news("新的一版")}), reached, resume,
        editor_client.post(f"{NEWS}/submit{Q}", json={"revision_id": revision_id}),
    )
    assert saved.status_code == 201, saved.text
    assert submitted.status_code == 409 and submitted.json()["detail"]["code"] == "CONTENT_VERSION_CONFLICT", submitted.text
    assert await _status(db_session, revision_id) != "pending_review"


# --- BUG-098（內容這一組）：核准、發布對存草稿不能死結 -----------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize("action", ["review", "publish"])
async def test_approve_or_publish_while_saving_draft_does_not_deadlock(
    app, admin_client, editor_client, db_session, monkeypatch, caplog, action
):
    """舊的順序：核准先鎖版本、寫發布紀錄時才等內容項；存草稿鎖著內容項、接著要改那個待審版 → 互等。"""
    revision_id = await _save(editor_client, 0)
    assert (await editor_client.post(f"{NEWS}/submit{Q}", json={"revision_id": revision_id})).status_code == 200
    reached, resume = _pause_first_call(monkeypatch, "supersede_pending_reviews", before=True)
    body = {"revision_id": revision_id, **({"decision": "approve"} if action == "review" else {})}
    saved, decided = await _interleave(
        app,
        editor_client.post(f"{NEWS}/revisions{Q}", json={"expected_version": 1, "payload": _news("新的一版")}), reached, resume,
        admin_client.post(f"{NEWS}/{action}{Q}", json=body),
    )
    assert "deadlock detected" not in caplog.text.lower()
    assert saved.status_code == 201, saved.text
    # 存草稿先完成：待審的那一版已被取代，核准要重看；直接發布指定的舊版照舊可以。
    assert decided.status_code == (409 if action == "review" else 200), decided.text


# --- BUG-089：分校帳號的發布紀錄補滿一頁 -------------------------------------------------


@pytest.mark.asyncio
async def test_release_page_fills_past_releases_of_other_campuses(app, db_session, admin_client):
    async def publish(campus_key: str, times: int) -> None:
        item = await service.get_or_create_content_item(db_session, "campus_news", campus_key)
        for _ in range(times):
            await db_session.refresh(item)
            revision = await service.create_revision(db_session, item, _news(), item.latest_version, None)
            await service.publish_revision(db_session, item, revision, None, source=ReleaseSource.PUBLISH)
            await db_session.commit()

    await publish("yihua", 3)
    await publish("minghua", 7)
    await _create_user(db_session, "yihua-admin@ivy.example", "yihua-admin-password-123", Role.CAMPUS_ADMIN, ["yihua"])
    client = await _logged_in_client(app, "yihua-admin@ivy.example", "yihua-admin-password-123")
    try:
        page = (await client.get(f"{API}/releases", params={"limit": 2})).json()
        assert [c["revision_version"] for r in page["items"] for c in r["changes"]] == [3, 2]
        assert page["next_before"] is not None
        rest = (await client.get(f"{API}/releases", params={"limit": 2, "before": page["next_before"]})).json()
        assert [c["revision_version"] for r in rest["items"] for c in r["changes"]] == [1]
        assert rest["next_before"] is None
    finally:
        await client.aclose()


# --- BUG-055：總覽「還可約」和官網同一個判斷 ----------------------------------------------


@pytest.mark.asyncio
async def test_dashboard_open_seats_skip_slots_parents_cannot_book(admin_client, db_session):
    started = await create_slot(admin_client, days_ahead=1, start_time="00:00:00", end_time="00:30:00", capacity=3)
    await move_slot_to_day(db_session, started, today_local())
    # 明天凌晨離現在不到 24 小時（預設最短提前時數）：官網不給約。
    await create_slot(admin_client, days_ahead=1, start_time="00:00:00", end_time="00:30:00", capacity=4)
    await create_slot(admin_client, days_ahead=3, capacity=2)
    assert (await set_booking_mode(admin_client, "yihua", mode="slots")).status_code == 200
    week = {row["campus_key"]: row for row in (await admin_client.get(f"{API}/dashboard")).json()["week_campuses"]}
    assert week["yihua"]["open"] == 2


# --- BUG-091：第一次建立同一筆資料時撞在一起 -----------------------------------------------


@pytest.mark.asyncio
async def test_concurrent_create_user_returns_409(admin_client, db_session, monkeypatch):
    # 兩個請求都過了 Email 查詢才一起往下寫。
    barrier = asyncio.Barrier(2)
    original = auth_service.hash_password_async

    async def together(password):
        hashed = await original(password)
        await asyncio.wait_for(barrier.wait(), 10)
        return hashed

    monkeypatch.setattr(auth_service, "hash_password_async", together)
    body = {
        "email": "same@ivy.example", "display_name": "同仁", "password": "same-password-12345",
        "role": "campus_admin", "campus_keys": ["yihua"],
    }
    first, second = await asyncio.gather(*(admin_client.post(f"{API}/users", json=body) for _ in range(2)))
    assert sorted((first.status_code, second.status_code)) == [201, 409], (first.text, second.text)
    assert await db_session.scalar(select(func.count()).select_from(User).where(User.email == "same@ivy.example")) == 1


@pytest.mark.asyncio
async def test_new_line_group_join_and_code_at_the_same_time(line_app, monkeypatch):  # noqa: F811
    client = await _super_admin(line_app)
    code = (await client.post(f"{API}/line/verification-codes")).json()["code"]
    await client.aclose()
    # 別的請求剛把群組寫進去、還沒 commit：webhook 先查時看不到，寫入時才撞到。
    async with line_app.state.session_factory() as other:
        now = datetime.now(timezone.utc)
        other.add(LineGroup(target_id=GROUP, source_type="group", first_seen_at=now, last_seen_at=now))
        await other.flush()
        said = _event("message", message={"type": "text", "id": "v", "text": code})
        webhook = asyncio.create_task(_webhook(line_app, [said]))
        await _until_blocked(line_app, webhook)
        await other.commit()
    response = await asyncio.wait_for(webhook, 10)
    assert response.status_code == 200, response.text
    async with line_app.state.session_factory() as db:
        assert (await db.get(LineGroup, GROUP)).verified_at is not None


# --- BUG-081：通知用後台發布的校名 ------------------------------------------------------


@pytest.mark.asyncio
async def test_notification_campus_name_follows_published_profile(db_session):
    assert await campus_display_name(db_session, "yihua") == "義華校"
    item = await service.get_or_create_content_item(db_session, "campus_profile", "yihua")
    revision = await service.create_revision(db_session, item, {"name": "義華總校", "phone": "07-000-0000"}, 0, None)
    assert await campus_display_name(db_session, "yihua") == "義華校"  # 草稿不算
    await service.publish_revision(db_session, item, revision, None)
    await db_session.commit()
    assert await campus_display_name(db_session, "yihua") == "義華總校"


# --- BUG-052：官網拿掉的「結尾：五所校園」不再必填，舊值照原樣存 -----------------------------


def test_about_outro_is_optional_and_kept():
    payload = _base()
    assert AboutPagePayload.model_validate(payload).outro_title == "五所校園"
    blank = {**copy.deepcopy(payload), "outro_title": "", "outro_text": ""}
    assert AboutPagePayload.model_validate(blank).outro_text == ""
    for key in ("outro_title", "outro_text"):
        payload.pop(key)
    # 官網的內容檢查要求這兩欄是字串：沒帶也要輸出空字串。
    dumped = json.loads(AboutPagePayload.model_validate(payload).model_dump_json())
    assert (dumped["outro_title"], dumped["outro_text"]) == ("", "")

"""2026-12-24 全站稽核第二輪：招生統計、外部同步與通知。每一條都有對應的 BUG 編號，Meta、Google、LINE 一律用假的。"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import select, text, update
from sqlalchemy.exc import DBAPIError

from app.ad_conversions import service as ad_conversions
from app.ad_conversions.models import AdConversionJob
from app.admissions.geo.address import strip_county
from app.booking import closure_service, schedule_service
from app.booking.models import OutboxMessage, VisitRequestEvent
from app.common.timezones import OPERATING_TZ, today_local
from app.content import service as content_service
from app.facebook.models import FacebookPagePost, FacebookPageSync
from app.facebook.sync import sync_pages
from app.insights.business_profile import sync_business_profile
from app.insights.google_token import RefreshTokenAuth
from app.insights.models import GbpDailyMetric, GoogleSyncStatus
from app.meta_leads import sync as lead_sync
from app.meta_leads.models import MetaLeadSync
from app.meta_leads.sync import notify_new_leads, sync_leads
from app.notifications import line_group_reports as reports
from app.notifications.line import LineMessagingClient
from app.notifications.models import LineCampusTarget, LineGroup, LineGroupSetting
from tests.admissions_helpers import ADMISSIONS, create_record
from tests.conftest import book_slot
from tests.google_data_helpers import FakeGoogleData, settings_with
from tests.google_helpers import search_row
from tests.roster_helpers import ROSTER, patch_student
from tests.test_cookie_features_20261116 import _job_for
from tests.test_meta_leads import (  # noqa: F401 —— meta 是 fixture
    GROUP, YIHUA_PAGE, _bind_group, _lead, _leads, _settings, meta,
)
from tests.test_search_console import _get, google  # noqa: F401 —— google 是 fixture

BACKEND = Path(__file__).resolve().parents[1]
API = "/api/website/v1"


# ── 廣告名單：一張表單讀不到、一輪讀不完（BUG-106、BUG-115）──────────────


class FakeForms:
    """一個粉專、好幾張表單；每頁 100 筆、新的在前，after 是下一頁的起點。"""

    def __init__(self, forms: dict[str, list[dict]]) -> None:
        self.forms = forms
        self.fail: dict[str, int] = {}
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        parts = request.url.path.strip("/").split("/")
        if len(parts) == 2:
            return httpx.Response(200, json={"access_token": "PAGE", "id": parts[1]})
        if parts[2] == "leadgen_forms":
            data = [{"id": form_id, "name": f"表單{form_id}"} for form_id in self.forms] if parts[1] == YIHUA_PAGE else []
            return httpx.Response(200, json={"data": data})
        form_id = parts[1]
        if form_id in self.fail:
            return httpx.Response(self.fail[form_id], json={"error": {"message": "x", "code": 100}})
        since = json.loads(request.url.params["filtering"])[0]["value"]
        rows = sorted(
            (row for row in self.forms[form_id] if datetime.fromisoformat(row["created_time"]).timestamp() > since),
            key=lambda row: row["created_time"], reverse=True,
        )
        start, limit = int(request.url.params.get("after", 0)), int(request.url.params["limit"])
        body: dict = {"data": rows[start:start + limit]}
        if start + limit < len(rows):
            body["paging"] = {"cursors": {"after": str(start + limit)}, "next": "https://graph.facebook.com/next"}
        return httpx.Response(200, json=body)


async def _sync_forms(app, fake: FakeForms, campus_keys=("yihua",)):
    return await sync_leads(
        app.state.session_factory, _settings(app.state.settings), campus_keys=list(campus_keys),
        transport=httpx.MockTransport(fake.handler),
    )


async def _sync_row(db_session, campus_key: str = "yihua") -> MetaLeadSync:
    db_session.expire_all()
    return await db_session.get(MetaLeadSync, campus_key)


async def test_one_unreadable_form_does_not_block_the_others(app, db_session):
    now = datetime.now(timezone.utc)
    fake = FakeForms({"101": [_lead("1", now - timedelta(hours=1))], "102": [_lead("2", now - timedelta(hours=2))]})
    fake.fail["102"] = 400
    [result] = await _sync_forms(app, fake)
    assert (result.count, result.error) == (1, None)
    row = await _sync_row(db_session)
    assert row.last_error.startswith("表單「表單102」讀不到") and "HTTP 400" in row.last_error
    # 部分成功：成功時間＝嘗試時間；整校的 cursor 不推進，讀不到的那張才不會漏。
    assert row.last_success_at == row.last_attempt_at and row.last_count == 1 and row.cursor_at is None

    del fake.fail["102"]
    [result] = await _sync_forms(app, fake)
    assert (result.count, result.note) == (1, None)
    row = await _sync_row(db_session)
    assert row.form_cursors is None and row.last_error is None
    assert row.cursor_at == max(lead.created_at for lead in await _leads(db_session))


async def test_every_form_unreadable_is_a_failed_sync(app, db_session):
    fake = FakeForms({"101": [], "102": []})
    fake.fail = {"101": 500, "102": 500}
    [result] = await _sync_forms(app, fake)
    assert result.error == "讀取名單（HTTP 500、code 100）"
    row = await _sync_row(db_session)
    assert row.last_success_at is None and row.last_error == result.error


@pytest.fixture
def small_rounds(monkeypatch):
    monkeypatch.setattr(lead_sync, "MAX_LEADS_PER_CAMPUS", 150)


def _many(count: int, now: datetime) -> list[dict]:
    return [_lead(str(5000 + i), now - timedelta(hours=1, minutes=2 * i)) for i in range(count)]


async def test_a_long_backlog_is_read_over_several_rounds(app, db_session, small_rounds):
    now = datetime.now(timezone.utc)
    fake = FakeForms({"101": _many(320, now), "102": [_lead("9", now - timedelta(hours=3))]})
    [first] = await _sync_forms(app, fake)
    assert first.count == 150 and "下一輪接著讀" in first.note
    row = await _sync_row(db_session)
    assert row.cursor_at is None and row.form_cursors["101"]["after"] == "150"
    # 讀到一半時又進來一筆新的：讀完這一批之後的下一輪要收得到。
    fake.forms["101"].append(_lead("7777", now - timedelta(minutes=1)))
    assert (await _sync_forms(app, fake))[0].count >= 149
    await _sync_forms(app, fake)
    await _sync_forms(app, fake)
    assert {lead.lead_id for lead in await _leads(db_session)} == {str(5000 + i) for i in range(320)} | {"9", "7777"}
    row = await _sync_row(db_session)
    assert row.form_cursors is None and row.last_error is None and row.cursor_at is not None


async def test_an_expired_page_starts_the_form_over(app, db_session, small_rounds):
    now = datetime.now(timezone.utc)
    fake = FakeForms({"101": _many(200, now)})
    await _sync_forms(app, fake)
    fake.fail["101"] = 400  # 接續的那一頁過期；只有這一張表單，所以整校算失敗。
    assert (await _sync_forms(app, fake))[0].error is not None
    assert (await _sync_row(db_session)).form_cursors["101"]["after"] is None
    del fake.fail["101"]
    await _sync_forms(app, fake)
    await _sync_forms(app, fake)
    assert len(await _leads(db_session)) == 200


# ── 廣告名單 LINE 通知：每個群組各記送達（BUG-104）────────────────


async def test_group_that_got_the_card_is_not_told_again(app, db_session):
    hq = "C" + "b" * 32
    now = datetime.now(timezone.utc)
    await _bind_group(db_session)
    db_session.add(LineGroup(target_id=hq, source_type="group", name="總部", first_seen_at=now, last_seen_at=now))
    await db_session.flush()
    db_session.add(LineGroupSetting(target_id=hq, is_hq=True, updated_at=now))
    await db_session.commit()
    fake = FakeForms({"101": []})
    broken = {hq}
    got: list[tuple[str, str]] = []

    def line_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        if body["to"] in broken:
            return httpx.Response(400, json={"message": "x"})
        got.append((body["to"], re.search(r"有 (\d+) 筆", body["messages"][0]["altText"]).group(1)))
        return httpx.Response(200, json={})

    async def round_(new_lead: str | None) -> None:
        if new_lead:
            fake.forms["101"].append(_lead(new_lead, datetime.now(timezone.utc) - timedelta(minutes=5)))
        await _sync_forms(app, fake)
        async with app.state.session_factory() as db:
            async with LineMessagingClient("T", transport=httpx.MockTransport(line_handler)) as line:
                await notify_new_leads(db, app.state.settings, line_client=line)

    for new_lead in ("1", None, "2", None, "3"):
        await round_(new_lead)
    assert got == [(GROUP, "1")] * 3
    assert all(lead.notified_at is None for lead in await _leads(db_session))
    broken.clear()
    await round_(None)
    assert got[3:] == [(hq, "3")]  # 恢復後補一則，只補沒收到的群組
    assert all(lead.notified_at is not None for lead in await _leads(db_session))


# ── 外部同步：寫不進資料庫的內容（BUG-107）─────────────────────


def _pages_handler(message: str):
    def handler(request: httpx.Request) -> httpx.Response:
        parts = request.url.path.strip("/").split("/")
        if len(parts) == 2:
            return httpx.Response(200, json={"access_token": "PAGE", "id": parts[1]})
        text_ = message if parts[1] == YIHUA_PAGE else "正常的貼文"
        body = {"data": [{"id": f"{parts[1]}_1", "created_time": "2026-10-26T17:30:00+0000", "message": text_}]}
        # 照 Graph 的寫法跳脫成 \\uXXXX，半個代理字元才送得出來。
        return httpx.Response(200, content=json.dumps(body).encode(), headers={"content-type": "application/json"})

    return handler


async def _sync_pages(app, message: str):
    return await sync_pages(
        app.state.session_factory, _settings(app.state.settings), transport=httpx.MockTransport(_pages_handler(message))
    )


async def test_unstorable_characters_are_dropped_before_writing(app, db_session):
    results = await _sync_pages(app, "開學\x00了\ud83d\n第二行 😀")
    assert [r.error for r in results] == [None, None]
    messages = dict((await db_session.execute(select(FacebookPagePost.campus_key, FacebookPagePost.message))).all())
    assert messages == {"yihua": "開學了\n第二行 😀", "minghua": "正常的貼文"}


async def test_write_failure_of_one_campus_does_not_stop_the_others(app, db_session, monkeypatch):
    from app.facebook import graph

    monkeypatch.setattr(graph, "_storable", lambda value: value)  # 模擬還有別種寫不進去的內容
    results = await _sync_pages(app, "壞\x00的")
    assert {r.campus_key: r.error for r in results} == {"yihua": "貼文寫進資料庫時發生錯誤", "minghua": None}
    rows = {row.campus_key: row for row in await db_session.scalars(select(FacebookPageSync))}
    assert rows["yihua"].last_error and rows["yihua"].last_success_at is None and rows["minghua"].last_error is None


async def test_lead_write_failure_of_one_campus_is_recorded(app, db_session, monkeypatch):
    now = datetime.now(timezone.utc)
    original = lead_sync._write_leads

    async def write(db, campus_key, *args, **kwargs):
        if campus_key == "yihua":
            await db.execute(text("SELECT 1/0"))
        return await original(db, campus_key, *args, **kwargs)

    monkeypatch.setattr(lead_sync, "_write_leads", write)
    fake = FakeForms({"101": [_lead("1", now - timedelta(hours=1))]})
    results = await _sync_forms(app, fake, ("yihua", "minghua"))
    assert [(r.campus_key, r.error) for r in results] == [("yihua", lead_sync.WRITE_FAILED), ("minghua", None)]
    assert (await _sync_row(db_session)).last_error == lead_sync.WRITE_FAILED
    assert (await _sync_row(db_session, "minghua")).last_success_at is not None


# ── 回傳廣告平台（BUG-107、BUG-108）──────────────────────────


@pytest_asyncio.fixture
async def conversions(app, admin_client, public_client, booking_consent):
    await book_slot(admin_client, public_client)
    original = app.state.settings
    app.state.settings = original.model_copy(update={
        "meta_pixel_id": "111", "meta_capi_token": "t", "meta_graph_version": "v27.0",
    })
    yield
    app.state.settings = original


async def _process(app, handler, now: datetime) -> dict[str, int]:
    async with app.state.session_factory() as db:
        return await ad_conversions.process_due(db, app.state.settings, transport=httpx.MockTransport(handler), now=now)


async def test_conversion_retries_five_times_up_to_six_hours(app, db_session, conversions):
    job = await _job_for(app, db_session, "meta", {"fbp": "fb.1.1.1"})
    job_id, start = job.id, job.next_attempt_at
    sent_at: list[int] = []
    current = start
    for _ in range(10):
        await _process(app, lambda request: httpx.Response(503), current)
        sent_at.append(int((current - start).total_seconds() // 60))
        db_session.expire_all()
        row = await db_session.get(AdConversionJob, job_id)
        if row.status != "pending":
            break
        current = row.next_attempt_at
    assert row.status == "failed" and sent_at == [0, 1, 6, 36, 156, 516]


async def test_nul_in_the_error_body_is_storable(app, db_session, conversions):
    job = await _job_for(app, db_session, "meta", {"fbp": "fb.1.1.1"})
    job_id = job.id
    counts = await _process(app, lambda request: httpx.Response(400, content=b"bad\x00body"), job.next_attempt_at)
    assert counts["failed"] == 1
    db_session.expire_all()
    assert (await db_session.get(AdConversionJob, job_id)).last_error == "HTTP 400: bad body"


async def test_a_broken_conversion_does_not_block_the_next_one(app, db_session, conversions, monkeypatch):
    first = await _job_for(app, db_session, "meta", {"fbp": "fb.1.1.1"})
    second = AdConversionJob(
        id=uuid.uuid4(), visit_request_id=first.visit_request_id, event="deposit_paid", platform="meta", status="pending",
        occurred_at=first.occurred_at, attempts=0, next_attempt_at=first.next_attempt_at + timedelta(seconds=1),
        created_at=first.created_at,
    )
    first_id, second_id, due = first.id, second.id, second.next_attempt_at
    db_session.add(second)
    await db_session.commit()
    original = ad_conversions._process_one

    async def process(db, client, job, *args):
        if job.id == first_id:
            await db.execute(text("SELECT 1/0"))
        return await original(db, client, job, *args)

    monkeypatch.setattr(ad_conversions, "_process_one", process)
    counts = await _process(app, lambda request: httpx.Response(200), due)
    assert (counts["retried"], counts["sent"]) == (1, 1)
    db_session.expire_all()
    broken = await db_session.get(AdConversionJob, first_id)
    assert (broken.status, broken.attempts, broken.last_error) == ("pending", 1, ad_conversions.INTERNAL_ERROR)
    assert (await db_session.get(AdConversionJob, second_id)).status == "sent"


# ── 停課（BUG-098、BUG-102）────────────────────────────────


async def test_reason_fixed_before_sending_reaches_the_parent(app, admin_client, public_client, booking_consent, db_session):
    app.state.settings.smtp_host = "smtp.example.invalid"
    app.state.settings.smtp_from = "noreply@ivy.example"
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    day = booked["slot_date"]

    async def close(reason: str) -> dict:
        response = await admin_client.post(f"{API}/admin/visit-closures", json={
            "closure_date": day, "campus_keys": ["yihua"], "reason": reason, "notify_parents": True, "dry_run": False,
        })
        assert response.status_code == 200, response.text
        return response.json()["campuses"][0]

    async def reopen() -> None:
        schedule = (await admin_client.get(f"{API}/admin/visit-schedule/yihua")).json()
        [exception] = [row for row in schedule["exceptions"] if row["exception_date"] == day]
        assert (await admin_client.delete(f"{API}/admin/visit-schedule/yihua/exceptions/{exception['id']}")).status_code < 300

    async def message() -> OutboxMessage:
        db_session.expire_all()
        return (await db_session.scalars(select(OutboxMessage).where(OutboxMessage.kind == "parent_visit_day_closed"))).one()

    assert (await close("颱風亭課"))["notified"] == 1
    created_at = (await message()).created_at
    await reopen()
    assert (await close("颱風停課"))["already_notified"] == 1
    fixed = await message()
    assert fixed.payload["reason"] == "颱風停課" and fixed.created_at == created_at and fixed.status == "pending"

    # 試寄過一次、正在等重試的不改內容：同一把防重複鍵換了內容不會真的再送。
    await db_session.execute(update(OutboxMessage).where(OutboxMessage.id == fixed.id).values(attempts=1))
    await db_session.commit()
    await close("第三種寫法")
    assert (await message()).payload["reason"] == "颱風停課"


async def test_line_only_closure_locks_bookings_before_slots(
    app, admin_client, public_client, booking_consent, db_session, monkeypatch
):
    """改期先鎖預約、再鎖場次；只用 LINE 通知的停課也要同一個順序，不然會互鎖成死結。"""
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    original = schedule_service.add_exception
    locked: list[bool] = []

    async def add_exception(*args, **kwargs):
        async with app.state.session_factory() as other:
            try:
                await other.execute(
                    text("SELECT id FROM visit_requests WHERE id = :id FOR UPDATE NOWAIT"), {"id": uuid.UUID(booked["receipt_id"])}
                )
                locked.append(False)
            except DBAPIError:
                locked.append(True)
        return await original(*args, **kwargs)

    monkeypatch.setattr(schedule_service, "add_exception", add_exception)
    actor = await db_session.scalar(text("SELECT id FROM users LIMIT 1"))
    async with app.state.session_factory() as db:
        await closure_service.close_day(
            db, "yihua", date.fromisoformat(booked["slot_date"]), "停課", actor_id=actor, notify=False, notify_line=True,
            secret=app.state.settings.session_secret, dry_run=False, email_enabled=False,
        )
        await db.rollback()
    assert locked == [True]


# ── 週報與校名（BUG-103、BUG-081）───────────────────────────


async def test_early_visit_counts_on_the_day_it_happened(app, admin_client, public_client, booking_consent, db_session):
    booked = await book_slot(admin_client, public_client, days_ahead=20)
    response = await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/complete-early")
    assert response.status_code == 200, response.text
    came = datetime.combine(today_local() - timedelta(days=7), datetime.min.time(), OPERATING_TZ) + timedelta(hours=10)
    await db_session.execute(
        update(VisitRequestEvent)
        .where(VisitRequestEvent.visit_request_id == uuid.UUID(booked["receipt_id"]), VisitRequestEvent.event_type == "completed")
        .values(created_at=came)
    )
    await db_session.commit()
    async with app.state.session_factory() as db:
        assert (await reports.visited_counts(db, ["yihua"], came.date(), came.date()))["yihua"] == {"completed": 1, "no_show": 0}
        assert (await reports.visited_counts(db, ["yihua"], today_local(), today_local()))["yihua"]["completed"] == 0


async def test_group_reports_use_the_published_campus_name(app, monkeypatch):
    async def published(db, kind, key):
        return {"name": "義華總校"} if (kind, key) == ("campus_profile", "yihua") else None

    monkeypatch.setattr(content_service, "published_payload", published)
    async with app.state.session_factory() as db:
        names = await reports.campus_names(db)
    assert names["yihua"] == "義華總校" and names["minghua"] == "明華校"


# ── 電話搜尋、地址、預繳日期（BUG-105、BUG-112、BUG-111）─────────────


async def test_phone_search_matches_every_way_of_writing_the_number(admin_client):
    from app.common.search_header import SEARCH_HEADER
    from urllib.parse import quote

    for name, phone in (("甲", "0987654321"), ("乙", "+886987654321"), ("丙", "０９８７６５４３２１"), ("丁", "+886 (0)987-654-321"),
                        ("戊", "0911222333")):
        await create_record(admin_client, child_name=name, phone=phone)

    for term in ("0987654321", "+886987654321", "886987654321", "０９８７－６５４－３２１", "987654321"):
        found = await admin_client.get(
            f"{ADMISSIONS}/records?campus_key=yihua&page=1&page_size=50", headers={SEARCH_HEADER: quote(json.dumps({"q": term}))}
        )
        assert found.status_code == 200, found.text
        assert {row["child_name"] for row in found.json()} == {"甲", "乙", "丙", "丁"}, term


@pytest.mark.parametrize("raw", ["高雄市807三民區義華路68號", "高雄市80778三民區義華路68號", "高雄市(807)三民區義華路68號"])
def test_postal_code_after_the_city_is_removed(raw):
    assert strip_county(raw) == ("三民區義華路68號", False)


def test_digits_after_the_city_stay_when_no_district_follows():
    assert strip_county("高雄市100巷5號") == ("100巷5號", False)


async def test_planned_entry_cannot_be_before_the_deposit(admin_client):
    url = f"{ROSTER}/students?campus_key=yihua"
    pending = {"grade": "小班", "target_school_year": 115, "target_semester": 1, "deposit_date": "2026-12-10"}
    body = {"school_year": 115, "names": ["測試甲"], "pending": {**pending, "planned_entry_date": "2026-08-05"}}
    refused = await admin_client.post(url, json=body)
    assert refused.status_code == 422 and refused.json()["detail"]["code"] == "ROSTER_TARGET_TERM_INVALID"
    body["pending"]["planned_entry_date"] = "2026-12-20"
    created = await admin_client.post(url, json=body)
    assert created.status_code == 201, created.text
    student = created.json()["students"][0]
    # 只改預繳日期，也要和已經存著的預定入園日對得上。
    moved = await patch_student(admin_client, student, deposit_date="2026-12-25")
    assert moved.status_code == 422, moved.text
    # 有預定入園日時學期跟著日期走，不能改成互相矛盾的。
    assert (await patch_student(admin_client, student, target_semester=2)).status_code == 422
    cleared = await patch_student(admin_client, student, planned_entry_date=None, target_semester=2)
    assert cleared.status_code == 200 and cleared.json()["target_semester"] == 2


# ── Search Console 頁面合併（BUG-110）──────────────────────────


async def test_same_page_on_different_urls_is_one_row(google, admin_client):  # noqa: F811
    google.fake.rows["page"] = [
        search_row(["https://www.ivykidschool.com/"], 20, 100, 0.2, 2.0),
        search_row(["https://ivykidschool.com/"], 5, 80, 0.0625, 5.0),
        search_row(["https://www.ivykidschool.com/about"], 3, 60, 0.05, 4.0),
        search_row(["http://www.ivykidschool.com/"], 1, 20, 0.05, 10.0),
        search_row(["https://www.ivykidschool.com/about#story"], 1, 40, 0.025, 7.0),
    ]
    pages = (await _get(admin_client))["pages"]
    assert [(p["page"], p["clicks"], p["impressions"], p["ctr"], p["position"]) for p in pages] == [
        ("/", 26, 200, 0.13, 4.0), ("/about", 4, 100, 0.04, 5.2),
    ]


# ── 商家檔案字詞（BUG-138；情境取自稽核的 main/scripts/test_gbp_keywords.py）──────────

NOV_25 = datetime(2026, 11, 25, 2, 0, tzinfo=timezone.utc)
DEC_2 = datetime(2026, 12, 2, 2, 0, tzinfo=timezone.utc)


@pytest.fixture
def gbp(app):
    original = app.state.settings
    app.state.settings = settings_with(original)
    yield FakeGoogleData(
        daily={(date(2026, 11, day), "CALL_CLICKS"): 2 for day in range(1, 25)} | {(date(2026, 12, 1), "CALL_CLICKS"): 7},
        history_from=date(2026, 9, 1),
        keywords={date(2026, 10, 1): [("常春藤 幼兒園", 42, None), ("三民區 幼兒園", 30, None)], date(2026, 9, 1): [("常春藤", 5, None)]},
    )
    app.state.settings = original


async def _sync_gbp(app, handler, now: datetime):
    [result] = await sync_business_profile(
        app.state.session_factory, app.state.settings, RefreshTokenAuth(), transport=httpx.MockTransport(handler), now=now
    )
    return result


async def _gbp_location(admin_client) -> dict:
    [location] = (await admin_client.get(f"{API}/admin/business-profile")).json()["locations"]
    return location


async def test_month_without_keywords_keeps_showing_the_previous_one(app, admin_client, gbp):
    await _sync_gbp(app, gbp.handler, NOV_25)
    await _sync_gbp(app, gbp.handler, DEC_2)  # 11 月回 200、沒有字詞
    location = await _gbp_location(admin_client)
    assert (location["keywords_month"], location["keyword_total"], location["last_day"]) == ("2026-10", 2, "2026-12-01")


async def test_refused_keyword_month_does_not_stop_daily_numbers(app, admin_client, db_session, gbp):
    await _sync_gbp(app, gbp.handler, NOV_25)

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("monthlyRange.startMonth.month") == "11":
            return httpx.Response(400, json={"error": {"code": 400}})
        return await gbp.handler(request)

    result = await _sync_gbp(app, handler, DEC_2)
    assert result.outcome == "synced"
    location = await _gbp_location(admin_client)
    assert (location["last_day"], location["keywords_month"], location["failed"]) == ("2026-12-01", "2026-10", False)
    assert await db_session.scalar(select(GbpDailyMetric.value).where(
        GbpDailyMetric.day == date(2026, 12, 1), GbpDailyMetric.metric == "calls"
    )) == 7
    assert "2026-11" in (await db_session.get(GoogleSyncStatus, "gbp:yihua")).last_error
    # 隔天 Google 算好了：再要一次就補上。
    gbp.keywords[date(2026, 11, 1)] = [("仁武 幼兒園", 9, None)]
    await _sync_gbp(app, gbp.handler, DEC_2 + timedelta(days=1))
    assert (await _gbp_location(admin_client))["keywords_month"] == "2026-11"


# ── migration 工具（BUG-116）───────────────────────────────


def test_alembic_env_registers_every_table():
    """只照 env.py 的匯入，資料表要收齊；少一個模組，autogenerate 就會產出刪除那幾張表的指令。
    test_schema_drift 經 app.main 匯入全部模型，看不出 env.py 漏了誰，所以另開一個乾淨的程序比。"""
    env = (BACKEND / "migrations" / "env.py").read_text(encoding="utf-8")
    imports = "\n".join(re.findall(r"^from app\..*$", env, re.MULTILINE))
    script = f"{imports}\nimport json\nprint(json.dumps(sorted(Base.metadata.tables)))"
    output = subprocess.run([sys.executable, "-c", script], cwd=BACKEND, capture_output=True, text=True, check=True).stdout
    declared = {
        name for path in (BACKEND / "app").rglob("*models.py")
        for name in re.findall(r'__tablename__ = "(\w+)"', path.read_text(encoding="utf-8"))
    }
    assert declared - set(json.loads(output.splitlines()[-1])) == set()

"""2026-12-31 全站檢查：預約後端、內容驗證、匯出與影片尺寸的修正。"""

from __future__ import annotations

import csv
import io
import shutil
import subprocess
import uuid
from datetime import date, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select

from app.booking import holidays
from app.booking.models import BookingConfig, OutboxMessage, VisitRequest
from app.common.contact_phone import normalize_contact_phone
from app.common.timezones import today_local
from app.content import service as content_service
from app.content.models import ContentItem, ContentRevision
from app.content.registry import CONTENT_KIND_REGISTRY
from app.media.models import MediaKind, VariantKind
from app.media.processing import probe_video
from app.media.service import display_size
from app.operations.models import ErrorGroup
from tests.conftest import book_slot, create_slot, legacy_request, set_booking_mode, start_visit_slot
from tests.test_visit_closure import _close, _enable_smtp, _run_outbox

API = "/api/website/v1"
pytestmark = pytest.mark.usefixtures("booking_consent")


# ---- 公開端點收到不合理的輸入 ----


def _visit_body(**over) -> dict:
    return {
        "campus_key": "yihua", "config_version": 1, "slot_id": str(uuid.uuid4()), "parent_name": "陳媽媽",
        "phone": "0912345678", **over,
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("day", ["9999-12-31", "0001-01-01"])
async def test_extreme_dates_are_rejected(public_client, admin_client, db_session, day):
    public = await public_client.get(f"{API}/public/slots?campus_key=yihua&date_from={day}&date_to={day}")
    assert public.status_code == 422, public.text
    for path in (
        f"admin/slots?campus_key=yihua&date_from={day}&date_to={day}",
        f"admin/visit-requests?created_from={day}&created_to={day}",
        f"admin/analytics/funnel?campus_key=yihua&from={day}&to={day}",
        f"admin/audit-log?created_from={day}&created_to={day}",
    ):
        response = await admin_client.get(f"{API}/{path}")
        assert response.status_code == 422, (path, response.text)
    slot = await admin_client.post(
        f"{API}/admin/slots?campus_key=yihua",
        json={"slot_date": day, "start_time": "00:00:00", "end_time": "01:00:00", "capacity": 1},
    )
    assert slot.status_code == 422, slot.text
    assert await db_session.scalar(select(func.count()).select_from(ErrorGroup)) == 0


@pytest.mark.asyncio
async def test_unusable_json_is_rejected_before_the_route(public_client, db_session):
    lone = "\\ud800"
    deep = "[" * 900 + "]" * 900
    cases = [
        ("/public/visit-manage/exchange", '{"token": "%s%s"}' % (lone, "a" * 42)),
        ("/public/visit-requests", '{"campus_key": "%sa", "config_version": 1, "slot_id": "%s", "parent_name": "陳", "phone": "0912345678"}' % (lone, uuid.uuid4())),
        ("/public/visit-requests", '{"campus_key": "yihua", "%s": 1}' % lone),
        ("/public/visit-requests", deep),
        ("/auth/login", '{"email": %s, "password": "x"}' % deep),
    ]
    for path, body in cases:
        response = await public_client.post(
            f"{API}{path}", content=body.encode(),
            headers={"content-type": "application/json", "x-ivy-parent": "1", "Idempotency-Key": str(uuid.uuid4())},
        )
        assert response.status_code == 422, (path, body[:60], response.text[:200])
        assert all({"loc", "msg", "type"} <= set(item) for item in response.json()["detail"])
    assert await db_session.scalar(select(func.count()).select_from(ErrorGroup)) == 0


@pytest.mark.asyncio
async def test_emoji_in_json_is_still_accepted(public_client):
    # 成對的 surrogate（表情符號）是正常文字：要走到後面的檢查，不能在這裡被擋。
    body = '{"campus_key": "nowhere", "config_version": 1, "slot_id": "%s", "parent_name": "陳\\ud83d\\ude00", "phone": "0912345678"}' % uuid.uuid4()
    response = await public_client.post(
        f"{API}/public/visit-requests", content=body.encode(),
        headers={"content-type": "application/json", "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 404, response.text


# ---- 換預約方式時的說明 ----


async def _config(client, campus="yihua") -> dict:
    return (await client.get(f"{API}/admin/booking-config/{campus}")).json()


async def _patch(client, campus="yihua", **body):
    current = await _config(client, campus)
    keep = {key: current[key] for key in ("line_url", "phone", "external_url", "message")}
    return await client.patch(
        f"{API}/admin/booking-config/{campus}", json={"expected_version": current["version"], "mode": current["mode"], **keep, **body}
    )


@pytest.mark.asyncio
async def test_unchanged_message_is_dropped_when_slots_opens(admin_client, public_client):
    await create_slot(admin_client, "yihua")
    notice = "線上預約即將開放，歡迎來電洽詢。"
    assert (await _patch(admin_client, mode="paused", message=notice)).status_code == 200

    opened = await _patch(admin_client, mode="slots")

    assert opened.status_code == 200, opened.text
    assert opened.json()["message"] is None
    assert (await public_client.get(f"{API}/public/booking-config/yihua")).json()["message"] is None
    # 這次有改寫的說明照存；之後不換方式的存檔也不會動到它。
    await _patch(admin_client, mode="paused", message=notice)
    assert (await _patch(admin_client, mode="slots", message="請由側門進入。")).json()["message"] == "請由側門進入。"
    assert (await _patch(admin_client, phone="07-375-7081")).json()["message"] == "請由側門進入。"


@pytest.mark.asyncio
async def test_slots_message_is_not_reused_as_pause_message(admin_client):
    await create_slot(admin_client, "yihua")
    assert (await _patch(admin_client, mode="slots", message="請由側門進入。")).status_code == 200

    stale = await _patch(admin_client, mode="paused")
    assert stale.status_code == 400
    assert stale.json()["detail"]["reasons"][0]["code"] == "PAUSED_MESSAGE_REQUIRED"
    assert (await _config(admin_client))["mode"] == "slots"

    # 改成電話洽詢不需要說明：舊的直接拿掉。
    phone = await _patch(admin_client, mode="phone", phone="07-375-7081")
    assert phone.status_code == 200 and phone.json()["message"] is None


# ---- 開放前檢查 ----


@pytest.mark.asyncio
async def test_open_period_lists_unset_holidays(admin_client, db_session):
    today = today_local()
    first, second = today + timedelta(days=10), today + timedelta(days=11)
    far = today + timedelta(days=200)
    applied = await admin_client.post(
        f"{API}/admin/holiday-calendar/apply",
        json={
            "campus_keys": ["yihua"], "dry_run": False,
            "holidays": [{"date": day.isoformat(), "name": name} for day, name in ((first, "春節"), (second, "補假"), (far, "中秋節"))],
        },
    )
    assert applied.status_code == 200, applied.text
    # 明華自己在其中一天設了休假（原因不同也算已處理）。
    await admin_client.post(f"{API}/admin/visit-schedule/minghua/exceptions", json={"exception_date": second.isoformat(), "reason": "校慶"})

    body = (await admin_client.get(f"{API}/admin/booking-config/minghua/readiness")).json()["holidays"]
    assert body["unset"] == [{"date": first.isoformat(), "name": "春節"}]
    assert body["date_from"] == today.isoformat() and body["date_to"] == (today + timedelta(days=60)).isoformat()
    own = (await admin_client.get(f"{API}/admin/booking-config/yihua/readiness")).json()["holidays"]
    assert own["unset"] == []


@pytest.mark.asyncio
async def test_years_without_imported_calendar(admin_client, db_session):
    async def missing(campus: str, today: date) -> list[int]:
        return (await holidays.check_open_period(db_session, campus, today=today, max_advance_days=60))["years_not_imported"]

    year = today_local().year + 1
    assert await missing("yihua", date(year, 1, 1)) == [year]
    assert await missing("yihua", date(year, 12, 1)) == [year, year + 1]
    # 聖誕節行憲紀念日過後，今年已經沒有國定假日要匯入。
    assert await missing("yihua", date(year, 12, 26)) == [year + 1]
    await admin_client.post(
        f"{API}/admin/holiday-calendar/apply",
        json={"campus_keys": ["yihua"], "dry_run": False, "holidays": [{"date": f"{year}-10-10", "name": "國慶日"}]},
    )
    assert await missing("yihua", date(year, 12, 1)) == [year + 1]
    assert await missing("minghua", date(year, 12, 1)) == [year, year + 1]


@pytest.mark.asyncio
async def test_readiness_tells_who_gets_notified(admin_client, minghua_client):
    yihua = (await admin_client.get(f"{API}/admin/booking-config/yihua/readiness")).json()["notify_recipients"]
    assert yihua and all(row["all_campuses"] for row in yihua)
    minghua = (await admin_client.get(f"{API}/admin/booking-config/minghua/readiness")).json()["notify_recipients"]
    assert [row["all_campuses"] for row in minghua].count(False) == 1


# ---- 對外電話 ----


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("07-375-7081", "07-375-7081"),
        ("０７－３７５－７０８１", "07-375-7081"),
        ("（07）375-7081", "(07)375-7081"),
        ("0912345678", "0912345678"),
        ("+886 7 375 7081", "+886 7 375 7081"),
        ("0800-000-123", "0800-000-123"),
        ("07-375-7081轉12", "07-375-7081 轉 12"),
        ("07-375-7081 分機１２", "07-375-7081 轉 12"),
        ("07-375-7081#12", "07-375-7081 轉 12"),
        ("07-375-7081 轉分機 12", "07-375-7081 轉 12"),
        ("07-375-7081 ext. 12", "07-375-7081 轉 12"),
        ("\u202d07-375-7081\u202c", "07-375-7081"),
    ],
)
def test_contact_phone_is_normalized(raw, expected):
    assert normalize_contact_phone(raw) == expected
    assert normalize_contact_phone(expected) == expected


@pytest.mark.parametrize("raw", ["請洽園所", "375-7081", "07-375", "07-375-7081 或 07-375-7082", "07-375-7081 轉", "轉 12", "1234567890", "+886-07-375-7081", "0\u0667-375-7081"])
def test_contact_phone_rejects_undialable_values(raw):
    with pytest.raises(ValueError):
        normalize_contact_phone(raw)


@pytest.mark.asyncio
async def test_booking_phone_is_checked_only_when_changed(admin_client, db_session):
    saved = await _patch(admin_client, mode="phone", phone="０７－３７５－７０８１ 分機 12")
    assert saved.status_code == 200 and saved.json()["phone"] == "07-375-7081 轉 12"
    bad = await _patch(admin_client, phone="請洽園所")
    assert bad.status_code == 422
    assert bad.json()["detail"][0]["loc"] == ["body", "phone"]
    # 剛好填滿欄位長度的號碼，分機改寫後會超過：要回 422，不能到存檔才失敗。
    long = await _patch(admin_client, phone="07 - 375 - 7081 . . . . . . #123")
    assert long.status_code == 422, long.text

    # 檢查上線前就存著的號碼：讀得出來，也不擋同一頁的其他欄位。
    config = (await db_session.execute(select(BookingConfig).where(BookingConfig.campus_key == "yihua"))).scalar_one()
    config.phone = "請洽園所"
    await db_session.commit()
    other = await _patch(admin_client, message="平日 9 點到 17 點")
    assert other.status_code == 200, other.text
    assert other.json()["phone"] == "請洽園所"


PROFILE = {"name": "仁武校", "district": "仁武區", "address": "高雄市仁武區", "phone": "07-375-7081", "facebook": "", "line": ""}


async def _save(client, kind: str, version: int, payload: dict, campus: str | None = None):
    query = f"?campus_key={campus}" if campus else ""
    return await client.post(f"{API}/admin/content-items/{kind}/revisions{query}", json={"expected_version": version, "payload": payload})


@pytest.mark.asyncio
async def test_campus_profile_phone_is_checked_only_when_changed(admin_client, db_session):
    item = await content_service.get_or_create_content_item(db_session, "campus_profile", "renwu")
    old = await content_service.create_revision(db_session, item, {**PROFILE, "phone": "請洽園所"}, 0, None)
    old_id = old.id
    await db_session.commit()

    other = await _save(admin_client, "campus_profile", 1, {**PROFILE, "phone": "請洽園所", "district": "仁武"}, "renwu")
    assert other.status_code == 201, other.text
    bad = await _save(admin_client, "campus_profile", 2, {**PROFILE, "phone": "請先傳 LINE"}, "renwu")
    assert bad.status_code == 422
    assert bad.json()["detail"][0]["loc"] == ["phone"]
    good = await _save(admin_client, "campus_profile", 2, {**PROFILE, "phone": "０７－３７５－７０８１#12"}, "renwu")
    assert good.status_code == 201, good.text
    assert good.json()["latest_revision"]["payload"]["phone"] == "07-375-7081 轉 12"
    # 還原舊版要能原樣還原。
    restored = await admin_client.post(
        f"{API}/admin/content-items/campus_profile/revisions/{old_id}/restore?campus_key=renwu", json={"expected_version": 3, "publish": False}
    )
    assert restored.status_code == 201, restored.text
    assert restored.json()["latest_revision"]["payload"]["phone"] == "請洽園所"


# ---- 官網沒有內建文字可退的欄位 ----


@pytest.mark.parametrize(
    "kind, field, label",
    [
        ("booking_content", "cta_label", "預約按鈕（中文）"),
        ("site_meta", "title", "網站標題"),
        ("site_meta", "description", "網站描述"),
        ("home_about", "title", "標題"),
        ("home_campus_board", "section_title", "標題"),
    ],
)
def test_required_fields_block_publishing_when_blank(kind, field, label):
    filled = {"cta_label": "預約參觀", "title": "常春藤幼兒園", "description": "說明", "section_title": "五所校園"}
    blocker = CONTENT_KIND_REGISTRY[kind].publish_blocker
    assert blocker(filled) is None
    for blank in ("", "  ", None):
        assert label in blocker({**filled, field: blank})


@pytest.mark.asyncio
async def test_blank_booking_button_can_be_drafted_but_not_published(admin_client):
    current = (await admin_client.get(f"{API}/admin/content-items/booking_content")).json()
    draft = await _save(admin_client, "booking_content", current["latest_version"], {"cta_label": " ", "cta_label_en": "Book a Visit"})
    assert draft.status_code == 201, draft.text
    published = await admin_client.post(
        f"{API}/admin/content-items/booking_content/publish", json={"revision_id": draft.json()["latest_revision"]["id"]}
    )
    assert published.status_code == 409, published.text
    assert "預約按鈕（中文）" in published.json()["detail"]["message"]


# ---- 手機直拍影片 ----


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="需要 ffmpeg")
@pytest.mark.parametrize("rotation, expected", [(90, (64, 112)), (270, (64, 112)), (180, (112, 64)), (None, (112, 64))])
def test_probe_video_reports_displayed_size(tmp_path, rotation, expected):
    source, turned = tmp_path / "source.mp4", tmp_path / "turned.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=green:s=112x64:d=0.4:r=10", "-pix_fmt", "yuv420p", str(source)], check=True
    )
    if rotation is None:
        turned = source
    else:
        subprocess.run(
            ["ffmpeg", "-v", "error", "-display_rotation", str(rotation), "-i", str(source), "-c", "copy", str(turned)], check=True
        )
    probe = probe_video(turned)
    assert (probe.width, probe.height) == expected


def test_existing_portrait_videos_use_the_transcoded_orientation():
    def asset(kind, width, height, *variants):
        return SimpleNamespace(
            kind=kind, width=width, height=height,
            variants=[SimpleNamespace(kind=k, width=w, height=h) for k, w, h in variants],
        )

    assert display_size(asset(MediaKind.VIDEO, 1280, 720, (VariantKind.VIDEO_MOBILE, 720, 1280))) == (720, 1280)
    assert display_size(asset(MediaKind.VIDEO, 1280, 720, (VariantKind.VIDEO_DESKTOP, 1280, 720))) == (1280, 720)
    assert display_size(asset(MediaKind.VIDEO, 1280, 720, (VariantKind.POSTER, 270, 480))) == (720, 1280)
    assert display_size(asset(MediaKind.VIDEO, 1280, 720, (VariantKind.POSTER, 480, 270))) == (1280, 720)
    assert display_size(asset(MediaKind.VIDEO, 1280, 720)) == (1280, 720)
    assert display_size(asset(MediaKind.IMAGE, 1280, 720)) == (1280, 720)


# ---- 家長要求取消、停課取消、匯出 ----


@pytest.mark.asyncio
async def test_cancel_requested_by_parent(app, admin_client, public_client, db_session, recording_mail_adapter):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    response = await admin_client.post(
        f"{API}/admin/visit-requests/{booked['receipt_id']}/cancel", json={"reason": "家長來電說不來", "requested_by_parent": True}
    )
    assert response.status_code == 200, response.text
    assert response.json()["cancel_reason"] == "parent"
    await _run_outbox(db_session, app, recording_mail_adapter)
    mails = [str(mail) for mail in recording_mail_adapter.sent]
    assert any("已取消" in mail for mail in mails) and not any("園方已取消" in mail for mail in mails)
    funnel = (await admin_client.get(f"{API}/admin/analytics/funnel?campus_key=yihua")).json()
    assert funnel["cancelled_by_reason"].get("parent") == 1 and not funnel["cancelled_by_reason"].get("staff")

    # 沒帶這個欄位的舊版後台照舊算園方取消。
    other = await legacy_request(db_session, campus_key="yihua", status="confirmed")
    default = await admin_client.post(f"{API}/admin/visit-requests/{other}/cancel", json={"reason": "場地整修"})
    assert default.json()["cancel_reason"] == "staff"


@pytest.mark.asyncio
async def test_cancelling_a_started_visit_sends_no_parent_mail(app, admin_client, public_client, db_session):
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    await start_visit_slot(db_session, booked["receipt_id"])
    assert (await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/cancel", json={})).status_code == 200
    kinds = set((await db_session.execute(select(OutboxMessage.kind))).scalars())
    assert "visit_request_cancelled" in kinds and "parent_visit_cancelled" not in kinds


@pytest.mark.asyncio
async def test_removing_a_closure_lists_parents_already_notified(
    app, admin_client, minghua_client, public_client, db_session, recording_mail_adapter
):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    await _close(admin_client, booked["slot_date"])
    schedule = (await admin_client.get(f"{API}/admin/visit-schedule/yihua")).json()
    path = f"{API}/admin/visit-schedule/yihua/exceptions/{schedule['exceptions'][0]['id']}"

    # 信還排著、沒寄出：取消休假後不會寄，不用聯絡。
    assert (await admin_client.get(f"{path}/notified-visits")).json() == []
    await _run_outbox(db_session, app, recording_mail_adapter)

    preview = await admin_client.get(f"{path}/notified-visits")
    assert preview.status_code == 200, preview.text
    [row] = preview.json()
    visit = await db_session.get(VisitRequest, uuid.UUID(booked["receipt_id"]))
    assert row["id"] == booked["receipt_id"] and row["slot_date"] == booked["slot_date"]
    assert (row["parent_name"], row["phone"]) == (visit.parent_name, visit.phone)
    assert row["start_time"] < row["end_time"]
    # 別校的人看不到家長資料。
    assert (await minghua_client.get(f"{path}/notified-visits")).status_code == 404

    removed = await admin_client.delete(path)
    assert removed.status_code == 200, removed.text
    assert removed.json()["notified_visits"] == [row]
    assert (await admin_client.get(f"{path}/notified-visits")).status_code == 404


@pytest.mark.asyncio
async def test_removing_a_closure_also_lists_parents_told_by_another_mail(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    """停課時沒有另外排停課通知，但還排著的預約成功信寄出時會改寫成停課內容：這位家長也要去電。"""
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    created = await admin_client.post(
        f"{API}/admin/visit-schedule/yihua/exceptions", json={"exception_date": booked["slot_date"], "reason": "颱風"}
    )
    assert created.status_code in (200, 201), created.text
    path = f"{API}/admin/visit-schedule/yihua/exceptions/{created.json()['id']}/notified-visits"
    assert (await admin_client.get(path)).json() == []
    await _run_outbox(db_session, app, recording_mail_adapter)
    assert [row["id"] for row in (await admin_client.get(path)).json()] == [booked["receipt_id"]]


@pytest.mark.asyncio
async def test_removing_a_closure_ignores_mail_sent_before_it(
    app, admin_client, public_client, db_session, recording_mail_adapter
):
    _enable_smtp(app)
    booked = await book_slot(admin_client, public_client, days_ahead=3)
    await _run_outbox(db_session, app, recording_mail_adapter)
    created = await admin_client.post(
        f"{API}/admin/visit-schedule/yihua/exceptions", json={"exception_date": booked["slot_date"], "reason": "颱風"}
    )
    path = f"{API}/admin/visit-schedule/yihua/exceptions/{created.json()['id']}/notified-visits"
    assert (await admin_client.get(path)).json() == []


@pytest.mark.asyncio
async def test_export_marks_unconfirmed_attendance(admin_client, public_client, db_session):
    past = await book_slot(admin_client, public_client, days_ahead=3)
    await start_visit_slot(db_session, past["receipt_id"])
    export = await admin_client.get(f"{API}/admin/visit-requests/export")
    assert export.status_code == 200, export.text
    [row] = csv.DictReader(io.StringIO(export.content.decode("utf-8-sig")))
    assert row["狀態"] == "還沒標記到場"

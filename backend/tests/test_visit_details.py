from __future__ import annotations

import csv
import hashlib
import io
import json
import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.booking.models import OutboxMessage, VisitRequest
from app.booking.schemas import VisitRequestCreate
from app.booking.service import _legacy_payload_hash
from app.common.timezones import today_local
from app.operations import audit_service, retention_service
from app.operations.models import RetentionRunTrigger
from tests.conftest import book_slot, create_slot, legacy_request, set_booking_mode


# 預約表單要有已發布的同意文字（啟用 slots、官網送單）。
pytestmark = pytest.mark.usefixtures("booking_consent")

_DETAIL_FIELDS = {"child_name", "child_birthdate", "email", "referral_sources"}
# 送單一定要選場次、留 Email（2026-09-30）；純 schema 測試也要帶，否則會因缺欄位假綠。
_SLOT_ID = "6f1c7e0a-3b52-4c8e-9a41-0d2c5e7f8a19"


def _payload(version=1, **changes):
    return {
        "campus_key": "yihua",
        "config_version": version,
        "slot_id": _SLOT_ID,
        "email": "parent@example.com",
        "parent_name": "陳媽媽",
        "phone": "0912345678",
        "age": "3-4",
        "preferred_time": "平日上午",
        "questions": "想了解課程安排",
        "consent_given": True,
        **changes,
    }


async def _create_details(admin_client, public_client, key="visit-details-01", **changes):
    """官網家長選場次送出一筆帶孩子資料的預約；回傳（案件 id, 送出的內容）。"""
    fields = {
        "child_name": "陳小樹",
        "child_birthdate": "2022-06-18",
        "email": "parent@example.org",
        "referral_sources": ["google_reviews", "facebook", "facebook"],
        "age": "3-4",
        "preferred_time": "平日上午",
        "questions": "想了解課程安排",
        **changes,
    }
    booked = await book_slot(admin_client, public_client, idempotency_key=key, **fields)
    version = (await admin_client.get("/api/website/v1/admin/booking-config/yihua")).json()["version"]
    body = {
        "campus_key": "yihua",
        "config_version": version,
        "slot_id": booked["slot_id"],
        "parent_name": "陳媽媽",
        "phone": "0912345678",
        "consent_given": True,
        **fields,
    }
    return booked["receipt_id"], body


def test_new_optional_defaults_preserve_legacy_payload_hash():
    # 與送單路由相同：同意說明版本與 Turnstile token 另外傳，不在 payload 裡。
    body = VisitRequestCreate.model_validate(_payload()).model_dump(
        mode="json", exclude={"campus_key", "config_version", "consent_revision_id", "turnstile_token"}
    )
    # 參觀人數（2026-09-25）也是之後才加的選填欄位，空值不能改變舊 hash。Email 有填才進 hash
    # （2026-11-13 起選填，這裡的 payload 有填）；孩子姓名、生日、得知管道與人數沒填時仍不進 hash。
    # 預計入學時間（2026-10-15）也是之後才加的選填欄位：沒選時不進 hash，舊頁面與重送的 hash 不變。
    optional_when_empty = (_DETAIL_FIELDS - {"email"}) | {"party_size", "expected_start"}
    legacy_body = {key: value for key, value in body.items() if key not in optional_when_empty}
    assert legacy_body["email"] == "parent@example.com"
    # 更新前存的 hash 用的是官網送來的中文標籤；現在欄位存代碼，hash 仍要一樣。
    assert body["preferred_time"] == "weekday_morning"
    legacy_body["preferred_time"] = "平日上午"
    legacy_hash = hashlib.sha256(
        json.dumps(legacy_body, sort_keys=True, ensure_ascii=True).encode("utf-8")
    ).hexdigest()
    assert _legacy_payload_hash(body) == legacy_hash
    assert body["referral_sources"] == []  # hashing must not mutate submitted data
    assert _legacy_payload_hash({**body, "child_name": "小樹"}) != legacy_hash
    assert _legacy_payload_hash({**body, "email": "other@example.com"}) != legacy_hash
    # 人數是家長填的內容：同一把 key 改了人數就是不同的送單。
    assert _legacy_payload_hash({**body, "party_size": 3}) != _legacy_payload_hash({**body, "party_size": 2})
    # 選了就是家長填的內容：同一把 key 改了選擇就是不同的送單。
    assert _legacy_payload_hash({**body, "expected_start": "asap"}) != legacy_hash
    # 同意說明版本不是家長填的資料，不影響 hash。
    assert _legacy_payload_hash({**body, "consent_revision_id": "x"}) == legacy_hash


def test_details_normalize_names_email_and_referral_order():
    payload = VisitRequestCreate.model_validate(_payload(
        child_name="  陳小樹  ",
        child_birthdate="2022-06-18",
        email="parent@EXAMPLE.ORG",
        referral_sources=["facebook", "online", "flyer", "friends_family", "nearby", "sibling", "facebook"],
    ))
    assert payload.child_name == "陳小樹"
    assert payload.child_birthdate == date(2022, 6, 18)
    assert payload.email == "parent@example.org"
    # 依表單順序（2026-10-05 加了兄姊、傳單），舊選項（更新前的頁面）照收、排在後面。
    assert payload.referral_sources == ["friends_family", "sibling", "nearby", "flyer", "online", "facebook"]


@pytest.mark.parametrize("changes", [
    {"child_name": " \t\u3000"},
    {"child_name": "樹" * 65},
    {"parent_name": " \t\u3000"},
    {"child_birthdate": "2022-02-30"},
    # 「明天」要在執行當下才算：寫死在 parametrize 會在收集測試時就算好，CI 跑到一半
    # 跨過台北午夜時「明天」變成今天而不報錯（2026-09-26 run 36157022816 發生過）。
    {"child_birthdate": lambda: (today_local() + timedelta(days=1)).isoformat()},
    {"email": "parent@"},
    {"referral_sources": ["untrusted_source"]},
    {"referral_sources": ["facebook"] * 10},
    {"referral_sources": "facebook"},
])
def test_invalid_details_are_rejected(changes):
    changes = {key: value() if callable(value) else value for key, value in changes.items()}
    with pytest.raises(ValidationError):
        VisitRequestCreate.model_validate(_payload(**changes))


@pytest.mark.parametrize("email", ["", "  ", None])
def test_email_can_be_left_empty(email):
    # 2026-11-13 起官網預約的 Email 選填：不帶、null、空白都當成沒填（存 None）。
    assert VisitRequestCreate.model_validate(_payload(email=email)).email is None
    without_key = _payload()
    without_key.pop("email")
    assert VisitRequestCreate.model_validate(without_key).email is None


def test_birthdate_uses_taipei_today_at_utc_day_boundary(monkeypatch):
    monkeypatch.setattr(
        "app.common.timezones.now_utc",
        lambda: datetime(2026, 9, 21, 16, 30, tzinfo=timezone.utc),
    )
    today = VisitRequestCreate.model_validate(_payload(child_birthdate="2026-09-22"))
    assert today.child_birthdate == date(2026, 9, 22)
    with pytest.raises(ValidationError):
        VisitRequestCreate.model_validate(_payload(child_birthdate="2026-09-23"))


@pytest.mark.asyncio
async def test_new_details_roundtrip_stays_private_and_within_campus(
    admin_client, public_client, minghua_client, db_session
):
    receipt_id, _ = await _create_details(admin_client, public_client)
    detail = await admin_client.get(f"/api/website/v1/admin/visit-requests/{receipt_id}")
    assert detail.status_code == 200, detail.text
    expected = {
        "child_name": "陳小樹", "child_birthdate": "2022-06-18",
        "email": "parent@example.org", "referral_sources": ["facebook", "google_reviews"],
    }
    assert {key: detail.json()[key] for key in _DETAIL_FIELDS} == expected
    assert detail.json()["questions"] == "想了解課程安排"
    assert detail.json()["status"] == "confirmed"

    stored = await db_session.get(VisitRequest, uuid.UUID(receipt_id))
    assert stored.child_birthdate == date(2022, 6, 18)
    assert stored.referral_sources == ["facebook", "google_reviews"]

    for query in ("小樹", "PARENT@EXAMPLE.ORG"):
        own = await admin_client.get("/api/website/v1/admin/visit-requests", params={"q": query})
        assert own.status_code == 200, own.text
        assert [row["id"] for row in own.json()] == [receipt_id]
        other = await minghua_client.get("/api/website/v1/admin/visit-requests", params={"q": query})
        assert other.json() == []
    assert (await minghua_client.get(
        f"/api/website/v1/admin/visit-requests/{receipt_id}"
    )).status_code == 404

    link = await admin_client.post(f"/api/website/v1/admin/visit-requests/{receipt_id}/access-link")
    assert link.status_code == 200, link.text
    token = link.json()["manage_url_fragment"].split("token=")[1]
    exchange = await public_client.post(
        "/api/website/v1/public/visit-manage/exchange", json={"token": token}
    )
    assert exchange.status_code == 200, exchange.text
    # 2026-09-30 起家長從修改連結可以改自己填的資料，所以看得到自己的 Email、孩子姓名與生日；
    # 得知管道是園方統計用的，家長端一律不回。
    assert "referral_sources" not in exchange.json()
    parent_view = await public_client.get("/api/website/v1/public/visit-manage/me")
    assert "referral_sources" not in parent_view.json()
    assert {key: parent_view.json()[key] for key in ("child_name", "child_birthdate", "email")} == {
        "child_name": "陳小樹", "child_birthdate": "2022-06-18", "email": "parent@example.org",
    }

    messages = (await db_session.execute(select(OutboxMessage))).scalars().all()
    # 送單（園方新預約通知、家長成立信）加上後台重發修改連結的家長信；不管哪一種，
    # payload 都只有校區與案件 id，不帶任何個資。家長自己觸發的另帶 by_parent（2026-11-26，通知型訊息每日上限用）。
    assert sorted(message.kind for message in messages) == [
        "parent_visit_booked", "parent_visit_changed", "visit_request_created",
    ]
    by_kind = {message.kind: message.payload for message in messages}
    assert by_kind["parent_visit_booked"] == {"campus_key": "yihua", "receipt_id": receipt_id, "by_parent": True}
    # 已變更信另帶「改了什麼」（2027-01-01）：換了連結、當時的場次 id，同樣不是個資。
    visit = await db_session.get(VisitRequest, uuid.UUID(receipt_id))
    assert by_kind["parent_visit_changed"] == {
        "campus_key": "yihua", "receipt_id": receipt_id, "new_link": True, "slot_id": str(visit.slot_id),
    }
    assert by_kind["visit_request_created"] == {"campus_key": "yihua", "receipt_id": receipt_id}


@pytest.mark.asyncio
async def test_details_replay_deduplicates_sources_but_rejects_changed_child(admin_client, public_client):
    receipt_id, body = await _create_details(admin_client, public_client, key="details-replay")
    headers = {"Idempotency-Key": "details-replay"}
    replay = await public_client.post(
        "/api/website/v1/public/visit-requests",
        json={**body, "referral_sources": ["facebook", "google_reviews"]}, headers=headers,
    )
    assert replay.status_code == 200, replay.text
    assert replay.json()["receipt_id"] == receipt_id
    changed = await public_client.post(
        "/api/website/v1/public/visit-requests",
        json={**body, "child_name": "另一個孩子"}, headers=headers,
    )
    assert changed.status_code == 409
    assert changed.json()["detail"]["code"] == "IDEMPOTENCY_CONFLICT"


@pytest.mark.asyncio
async def test_csv_includes_details_and_slot_with_formula_protection(admin_client, public_client):
    receipt_id, _ = await _create_details(
        admin_client, public_client, child_name="=1+1", email="+parent@example.org"
    )
    slot_date = f"{today_local() + timedelta(days=3):%Y/%m/%d}"  # book_slot 預設的場次日期
    exported = await admin_client.get("/api/website/v1/admin/visit-requests/export?campus_key=yihua")
    assert exported.status_code == 200, exported.text
    rows = list(csv.DictReader(io.StringIO(exported.content.decode("utf-8-sig"))))
    assert len(rows) == 1
    assert rows[0]["孩子姓名"] == "'=1+1"
    assert rows[0]["孩子生日"] == "2022/06/18"
    assert rows[0]["Email"] == "'+parent@example.org"
    assert rows[0]["得知管道"] == "Facebook、Google 評論"
    assert rows[0]["參觀日期"] == slot_date
    assert rows[0]["開始"] == "10:00"
    assert rows[0]["結束"] == "11:00"


@pytest.mark.asyncio
async def test_retention_clears_new_details_and_audit_rejects_personal_fields(
    admin_client, public_client, db_session
):
    receipt_id, _ = await _create_details(admin_client, public_client)
    stored = await db_session.get(VisitRequest, uuid.UUID(receipt_id))
    stored.status = "cancelled"
    stored.created_at = datetime.now(timezone.utc) - timedelta(days=400)
    await db_session.commit()

    days = {"cancelled_days": 365, "completed_days": 365, "open_overdue_days": 365}
    found = await retention_service.find_candidates(db_session, days)
    assert [str(v.id) for v in found["cancelled"]] == [receipt_id]
    assert stored.child_name == "陳小樹"
    await retention_service.run_sweep(db_session, days, trigger=RetentionRunTrigger.MANUAL)
    await db_session.commit()
    await db_session.refresh(stored)
    assert stored.child_name is None
    assert stored.child_birthdate is None
    assert stored.email is None
    assert stored.referral_sources == []
    assert stored.questions is None
    assert stored.status == "cancelled"
    assert stored.anonymized_at is not None

    entry = await audit_service.log_action(
        db_session, actor_user_id=None, action="test.details", target_type="visit_request",
        target_id=receipt_id, metadata={
            "row_count": 1, "child_name": "陳小樹", "child_birthdate": "2022-06-18",
            "email": "parent@example.org", "referral_sources": ["facebook"],
        },
    )
    assert entry.metadata_json == {"row_count": 1}


async def _confirmed_last_slot(admin_client, db_session):
    """已確認案件占著只有一組名額的場次（直接寫進資料庫，不經過公開送單）。"""
    slot_id = await create_slot(admin_client, "yihua", days_ahead=3, capacity=1)
    config = await set_booking_mode(admin_client, "yihua", mode="slots")
    assert config.status_code == 200, config.text
    slot = {"id": slot_id, "slot_date": (today_local() + timedelta(days=3)).isoformat()}
    receipt_id = await legacy_request(db_session, status="confirmed", slot_id=slot_id)
    body = _payload(config.json()["version"], slot_id=slot_id)
    return receipt_id, slot, body


@pytest.mark.asyncio
async def test_confirmed_case_holds_the_last_slot_and_manual_confirm_is_gone(admin_client, public_client, db_session):
    receipt_id, slot, body = await _confirmed_last_slot(admin_client, db_session)
    other_body = {**body, "parent_name": "林爸爸", "phone": "0922345678"}

    full = await public_client.post(
        "/api/website/v1/public/visit-requests", json=other_body,
        headers={"Idempotency-Key": "confirmed-last-other"},
    )
    assert full.status_code == 409
    assert full.json()["detail"]["code"] == "SLOT_FULL"
    slots = await admin_client.get("/api/website/v1/admin/slots", params={
        "campus_key": "yihua", "date_from": slot["slot_date"], "date_to": slot["slot_date"],
    })
    assert slots.json()[0]["booked_count"] == 1

    # 人工確認端點已退場；案件明細也沒有占位期限欄位。
    retired = await admin_client.post(
        f"/api/website/v1/admin/visit-requests/{receipt_id}/confirm", json={"slot_id": slot["id"]}
    )
    assert retired.status_code in (404, 405)
    detail = await admin_client.get(f"/api/website/v1/admin/visit-requests/{receipt_id}")
    assert detail.json()["status"] == "confirmed"
    assert "hold_expires_at" not in detail.json()


@pytest.mark.asyncio
async def test_reschedule_into_another_familys_full_slot_is_rejected(admin_client, public_client, db_session):
    receipt_id, own_slot, body = await _confirmed_last_slot(admin_client, db_session)
    other_slot = await admin_client.post(
        "/api/website/v1/admin/slots?campus_key=yihua",
        json={"slot_date": own_slot["slot_date"], "start_time": "14:00:00", "end_time": "15:00:00", "capacity": 1},
    )
    assert other_slot.status_code == 201, other_slot.text
    other = await public_client.post(
        "/api/website/v1/public/visit-requests",
        json={**body, "slot_id": other_slot.json()["id"], "phone": "0922345678"},
        headers={"Idempotency-Key": "pending-different-other"},
    )
    assert other.status_code == 201, other.text
    assert other.json()["status"] == "confirmed"

    changed = await admin_client.post(
        f"/api/website/v1/admin/visit-requests/{receipt_id}/reschedule",
        json={"new_slot_id": other_slot.json()["id"]},
    )

    assert changed.status_code == 409
    assert changed.json()["detail"]["code"] == "SLOT_FULL"
    detail = await admin_client.get(f"/api/website/v1/admin/visit-requests/{receipt_id}")
    assert detail.json()["status"] == "confirmed"
    assert detail.json()["slot_id"] == own_slot["id"]


def test_hold_expiry_sweep_is_gone():
    """占位逾期掃描已整個刪除；確認時段的名額不會因為時間到而被釋放。"""
    from app.booking import workflow_service

    assert not hasattr(workflow_service, "expire_holds")
    assert not hasattr(workflow_service, "confirm_with_slot")

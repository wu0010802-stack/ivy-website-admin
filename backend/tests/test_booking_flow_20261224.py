"""第二輪稽核的預約流程（2026-12-24）：額滿其實是自己那筆、家長改期／改電話的重複預約、換 Email 後的新連結、
全形 Email、場次開始後的家長信，以及兩組取鎖順序相反的死結（真 PostgreSQL、固定交錯，不 mock）。"""

from __future__ import annotations

import asyncio
import uuid
from datetime import timedelta

import httpx
import pytest
from sqlalchemy import func, select

from app.admissions import funnel, records
from app.admissions.models import RecruitmentVisit
from app.ad_conversions.models import AdConversionJob
from app.booking import access_service, workflow_service
from app.booking.models import OutboxMessage, VisitRequest, VisitRequestStatus
from app.common.timezones import today_local
from app.booking.schemas import AdminDetailsUpdate, ParentDetailsUpdate, VisitRequestCreate
from tests.admissions_helpers import complete, started_booking
from tests.conftest import book_slot, create_slot, legacy_request, open_manage, set_booking_mode
from tests.slot_helpers import move_slot_to_day
from tests.test_booking_stale_reads import _wait_until_blocked

pytestmark = pytest.mark.usefixtures("booking_consent")

API = "/api/website/v1"
SUBMIT = f"{API}/public/visit-requests"
MANAGE = f"{API}/public/visit-manage"


async def _occupying(db_session, slot_id: str) -> int:
    return await db_session.scalar(
        select(func.count()).select_from(VisitRequest).where(
            VisitRequest.slot_id == uuid.UUID(slot_id), VisitRequest.status == VisitRequestStatus.CONFIRMED.value
        )
    )


async def _slots_version(admin_client) -> int:
    return (await set_booking_mode(admin_client, "yihua", mode="slots")).json()["version"]


def _body(version: int, slot_id: str, **changes) -> dict:
    return {
        "campus_key": "yihua", "config_version": version, "slot_id": slot_id,
        "parent_name": "陳媽媽", "phone": "0912345678", **changes,
    }


# --- 額滿的那一格就是自己的（BUG-068）---


@pytest.mark.asyncio
async def test_last_seat_taken_by_the_same_phone_says_already_booked_not_full(admin_client, public_client, db_session):
    slot_id = await create_slot(admin_client, capacity=1)
    version = await _slots_version(admin_client)
    first = await public_client.post(SUBMIT, json=_body(version, slot_id), headers={"Idempotency-Key": "self-full-1"})
    assert first.status_code == 201, first.text

    again = await public_client.post(SUBMIT, json=_body(version, slot_id), headers={"Idempotency-Key": "self-full-2"})
    assert (again.status_code, again.json()["detail"]["code"]) == (409, "ALREADY_BOOKED")
    other = await public_client.post(
        SUBMIT, json=_body(version, slot_id, phone="0922333444"), headers={"Idempotency-Key": "self-full-3"}
    )
    assert (other.status_code, other.json()["detail"]["code"]) == (409, "SLOT_FULL")
    assert await _occupying(db_session, slot_id) == 1


@pytest.mark.asyncio
async def test_full_slot_does_not_reveal_who_booked_before_the_bot_check(app, admin_client, public_client):
    """額滿改到鎖內才分辨，但沒過機器人驗證的人，占用的手機與沒占用的手機要看到一樣的回應。"""
    slot_id = await create_slot(admin_client, capacity=1)
    version = await _slots_version(admin_client)
    booked = await public_client.post(SUBMIT, json=_body(version, slot_id), headers={"Idempotency-Key": "probe-1"})
    assert booked.status_code == 201, booked.text
    app.state.settings.turnstile_site_key, app.state.settings.turnstile_secret_key = "site-key", "secret-key"
    app.state.turnstile_transport = httpx.MockTransport(lambda request: httpx.Response(200, json={"success": False}))

    responses = [
        await public_client.post(
            SUBMIT, json=_body(version, slot_id, phone=phone, turnstile_token="x"), headers={"Idempotency-Key": key}
        )
        for phone, key in (("0912345678", "probe-2"), ("0922333444", "probe-3"))
    ]
    assert {(r.status_code, r.json()["detail"]["code"]) for r in responses} == {(400, "BOT_CHECK_FAILED")}


@pytest.mark.asyncio
async def test_closed_slot_is_still_rejected_before_the_bot_check(app, admin_client, public_client):
    slot_id = await create_slot(admin_client, capacity=1)
    version = await _slots_version(admin_client)
    closed = await admin_client.patch(f"{API}/admin/slots/{slot_id}", json={"closed": True, "expected_version": 1})
    assert closed.status_code == 200, closed.text
    app.state.settings.turnstile_site_key, app.state.settings.turnstile_secret_key = "site-key", "secret-key"
    response = await public_client.post(SUBMIT, json=_body(version, slot_id), headers={"Idempotency-Key": "closed-1"})
    assert (response.status_code, response.json()["detail"]["code"]) == (409, "SLOT_CLOSED")


# --- 家長自己改期、改電話也只能有一筆（BUG-076）---


@pytest.mark.asyncio
async def test_parent_cannot_reschedule_onto_their_own_other_booking(admin_client, public_client, db_session):
    first = await book_slot(admin_client, public_client, days_ahead=3, idempotency_key="dup-move-a")
    second = await book_slot(admin_client, public_client, days_ahead=4, idempotency_key="dup-move-b")
    await open_manage(public_client, first["manage_path"])

    moved = await public_client.post(
        f"{MANAGE}/reschedule", json={"visit_request_id": first["receipt_id"], "slot_id": second["slot_id"]}
    )
    assert (moved.status_code, moved.json()["detail"]["code"]) == (409, "ALREADY_BOOKED")
    assert await _occupying(db_session, first["slot_id"]) == 1
    assert await _occupying(db_session, second["slot_id"]) == 1

    # 園方改期維持不擋（後台只提示）。
    staff = await admin_client.post(
        f"{API}/admin/visit-requests/{first['receipt_id']}/reschedule", json={"new_slot_id": second["slot_id"]}
    )
    assert staff.status_code == 200, staff.text


@pytest.mark.asyncio
async def test_parent_cannot_change_the_phone_to_one_already_in_the_slot(admin_client, public_client, db_session):
    booked = await book_slot(admin_client, public_client, capacity=3, idempotency_key="dup-phone")
    await legacy_request(db_session, status="confirmed", slot_id=uuid.UUID(booked["slot_id"]), phone="0922333444")
    await open_manage(public_client, booked["manage_path"])

    async def change(phone: str):
        return await public_client.patch(
            f"{MANAGE}/me", json={"visit_request_id": booked["receipt_id"], "expected_version": 1, "phone": phone}
        )

    refused = await change("0922333444")
    assert (refused.status_code, refused.json()["detail"]["code"]) == (409, "ALREADY_BOOKED")
    assert (await public_client.get(f"{MANAGE}/me")).json()["phone"] == "0912345678"
    assert (await change("0933444555")).status_code == 200


@pytest.mark.asyncio
async def test_phone_change_and_a_new_booking_racing_for_the_same_phone_leave_one(
    app, admin_client, public_client, second_public_client, db_session
):
    """改電話的交易還沒 commit 時，用那支新手機送同一場：送單要等場次鎖，等到後看得到對方。"""
    booked = await book_slot(admin_client, public_client, capacity=3, idempotency_key="race-phone-a")
    version = (await admin_client.get(f"{API}/admin/booking-config/yihua")).json()["version"]
    async with app.state.session_factory() as other:
        visit = await other.get(VisitRequest, uuid.UUID(booked["receipt_id"]))
        await workflow_service.update_details_by_parent(other, visit, {"phone": "0922333444"}, expected_version=1)
        submit = asyncio.create_task(second_public_client.post(
            SUBMIT, json=_body(version, booked["slot_id"], phone="0922333444"), headers={"Idempotency-Key": "race-phone-b"}
        ))
        await _wait_until_blocked(app, submit)
        await other.commit()
    response = await submit
    assert (response.status_code, response.json()["detail"]["code"]) == (409, "ALREADY_BOOKED")
    assert await _occupying(db_session, booked["slot_id"]) == 1


# --- 換 Email 後的新連結（BUG-071）---


@pytest.mark.asyncio
async def test_changing_the_email_tells_the_parent_and_renews_the_remembered_link(app, admin_client, public_client):
    app.state.settings.smtp_host, app.state.settings.smtp_from = "smtp.example.invalid", "noreply@ivy.example"
    booked = await book_slot(admin_client, public_client, email="old@example.com", idempotency_key="reissue-1")
    await open_manage(public_client, booked["manage_path"])

    async def change(version: int, **changes) -> dict:
        response = await public_client.patch(
            f"{MANAGE}/me", json={"visit_request_id": booked["receipt_id"], "expected_version": version, **changes}
        )
        assert response.status_code == 200, response.text
        return response.json()

    renamed = await change(1, parent_name="陳爸爸")
    assert (renamed["link_reissued"], renamed["link_emailed"]) == (False, False)
    moved = await change(2, email="new@example.com")
    assert (moved["link_reissued"], moved["link_emailed"]) == (True, True)
    remembered = await public_client.get(f"{API}/public/visit-remembered")
    assert remembered.status_code == 200, "這台裝置記住的連結要換成新的"
    assert (await public_client.post(f"{API}/public/visit-remembered/open")).status_code == 200


@pytest.mark.asyncio
async def test_a_device_that_did_not_remember_the_visit_is_not_given_the_new_link(
    admin_client, public_client, second_public_client
):
    booked = await book_slot(admin_client, public_client, email="old@example.com", idempotency_key="reissue-2")
    await open_manage(second_public_client, booked["manage_path"])
    response = await second_public_client.patch(
        f"{MANAGE}/me", json={"visit_request_id": booked["receipt_id"], "expected_version": 1, "email": "new@example.com"}
    )
    assert response.status_code == 200, response.text
    assert response.json()["link_reissued"] is True
    assert "visit_remember" not in response.headers.get("set-cookie", "")


# --- 全形 Email（BUG-077）---


@pytest.mark.parametrize("model, base", [
    (VisitRequestCreate, _body(1, str(uuid.uuid4()))),
    (ParentDetailsUpdate, {"visit_request_id": str(uuid.uuid4()), "expected_version": 1}),
    (AdminDetailsUpdate, {"expected_version": 1}),
])
def test_full_width_email_is_converted_and_non_ascii_mailbox_is_refused(model, base):
    assert model.model_validate({**base, "email": "ａｂｃ＠ｅｘａｍｐｌｅ．ｃｏｍ"}).email == "abc@example.com"
    assert model.model_validate({**base, "email": "Parent@example.com"}).email == "Parent@example.com"
    with pytest.raises(ValueError) as caught:
        model.model_validate({**base, "email": "家長@example.com"})
    assert caught.value.errors()[0]["loc"] == ("email",)


# --- 修改期限（BUG-069）---


@pytest.mark.asyncio
async def test_public_config_tells_the_change_deadline(admin_client, public_client):
    before = await public_client.get(f"{API}/public/booking-config/yihua")
    assert before.json()["parent_change_deadline_hours"] == 24
    await set_booking_mode(admin_client, "yihua", mode="slots", parent_change_deadline_hours=6)
    after = await public_client.get(f"{API}/public/booking-config/yihua")
    assert after.json()["parent_change_deadline_hours"] == 6


# --- 場次開始後的家長信（BUG-101）---


@pytest.mark.asyncio
async def test_started_visit_does_not_claim_the_parent_was_mailed(app, admin_client, public_client, db_session):
    app.state.settings.smtp_host, app.state.settings.smtp_from = "smtp.example.invalid", "noreply@ivy.example"
    booked = await book_slot(admin_client, public_client, email="parent@example.com", idempotency_key="started-mail")
    await move_slot_to_day(db_session, booked["slot_id"], today_local() - timedelta(days=1))
    queued = select(func.count()).select_from(OutboxMessage).where(OutboxMessage.kind.like("parent_%"))
    before = await db_session.scalar(queued)

    link = await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/access-link")
    assert link.status_code == 200 and link.json()["emailed"] is False
    resend = await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/resend-confirmation")
    assert (resend.status_code, resend.json()["detail"]["code"]) == (409, "RESEND_NOT_AVAILABLE")
    assert "參觀時間已過" in resend.json()["detail"]["message"]
    assert await db_session.scalar(queued) == before


# --- 取鎖順序（BUG-098）---


@pytest.mark.asyncio
async def test_exchanging_the_link_does_not_deadlock_with_a_cancellation(app, admin_client, public_client):
    """取消先鎖案件、再撤銷連結。兌換在中間插進來時要排在案件鎖後面，不能先握著連結列等案件。"""
    booked = await book_slot(admin_client, public_client, idempotency_key="lock-exchange")
    token = booked["manage_path"].split("token=")[1]
    async with app.state.session_factory() as other:
        visit = await other.get(VisitRequest, uuid.UUID(booked["receipt_id"]))
        await workflow_service.lock_status(other, visit)
        exchange = asyncio.create_task(public_client.post(f"{MANAGE}/exchange", json={"token": token}))
        await _wait_until_blocked(app, exchange)
        await access_service.revoke_access_for_visit_request(other, visit.id)
        await other.commit()
    assert (await exchange).status_code == 401


@pytest.mark.asyncio
async def test_exchanges_and_staff_link_changes_at_the_same_time_all_finish(app, admin_client, public_client):
    booked = await book_slot(admin_client, public_client, idempotency_key="lock-storm")
    visit_id, path = booked["receipt_id"], booked["manage_path"]
    for _ in range(10):
        token = path.split("token=")[1]
        *exchanges, link = await asyncio.gather(
            *(public_client.post(f"{MANAGE}/exchange", json={"token": token}) for _ in range(2)),
            admin_client.post(f"{API}/admin/visit-requests/{visit_id}/access-link"),
        )
        assert link.status_code == 200, link.text
        assert {r.status_code for r in exchanges} <= {200, 401}
        path = link.json()["manage_url_fragment"]
        # 撤銷之後不能留下撤銷前那條連結換到的有效 session。
        async with app.state.session_factory() as db:
            from app.booking.access_models import ParentSession

            assert await db.scalar(
                select(func.count()).select_from(ParentSession).where(
                    ParentSession.visit_request_id == uuid.UUID(visit_id), ParentSession.revoked_at.is_(None)
                )
            ) == 0


@pytest.mark.asyncio
async def test_marking_a_deposit_does_not_deadlock_with_staff_editing_the_parent(
    app, admin_client, public_client, db_session
):
    """改家長資料鎖「案件 → 招生訪視」；標記預繳握著訪視，再新增指向案件的廣告回傳工作。"""
    visit_id = (await started_booking(admin_client, public_client, db_session, child_name="王小明"))["receipt_id"]
    await complete(admin_client, visit_id)
    db_session.expire_all()
    booking = await db_session.get(VisitRequest, uuid.UUID(visit_id))
    booking.ad_click_ids = {"fbp": "fb.1.1.1"}
    await db_session.commit()
    recruitment_id = await db_session.scalar(
        select(RecruitmentVisit.id).where(RecruitmentVisit.visit_request_id == uuid.UUID(visit_id))
    )

    async with app.state.session_factory() as other:
        recruitment = await records.get_visit_for_update(other, recruitment_id)
        edit = asyncio.create_task(admin_client.patch(
            f"{API}/admin/visit-requests/{visit_id}/details", json={"expected_version": 1, "child_name": "王大明"}
        ))
        await _wait_until_blocked(app, edit)
        await funnel.transition(
            other, recruitment, to_stage="deposited", expected_version=recruitment.version, actor_user_id=None
        )
        await other.commit()
    response = await edit
    assert response.status_code == 200, response.text
    db_session.expire_all()
    after = await db_session.get(RecruitmentVisit, recruitment_id)
    assert (after.has_deposit, after.child_name) == (True, "王大明")
    assert await db_session.scalar(select(func.count()).select_from(AdConversionJob)) == 1

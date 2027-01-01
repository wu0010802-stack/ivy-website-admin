"""這台裝置記住的預約與家長登入（2027-01-01）：停課與過期限的提示、共用裝置登出、改期後 cookie 期限。"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import select, update

from app.booking.access_models import ParentAccessToken, ParentSession
from app.booking.models import BookingConfig
from tests.conftest import book_slot, create_slot

pytestmark = pytest.mark.usefixtures("booking_consent")
API = "/api/website/v1"
REMEMBERED = f"{API}/public/visit-remembered"
MANAGE = f"{API}/public/visit-manage"
DAY = 86400


def _max_age(response, name: str) -> int | None:
    for line in response.headers.get_list("set-cookie"):
        if line.startswith(f"{name}="):
            found = re.search(r"Max-Age=(\d+)", line)
            return int(found[1]) if found else None
    return None


async def _token_seconds(db_session, receipt_id: str) -> float:
    db_session.expire_all()
    expires = await db_session.scalar(
        select(ParentAccessToken.expires_at).where(ParentAccessToken.visit_request_id == uuid.UUID(receipt_id))
    )
    return (expires - datetime.now(timezone.utc)).total_seconds()


@pytest.mark.asyncio
async def test_remembered_visit_tells_the_day_is_closed(admin_client, public_client):
    booked = await book_slot(admin_client, public_client)
    closed = await admin_client.post(
        f"{API}/admin/visit-closures",
        json={"closure_date": booked["slot_date"], "reason": "颱風停班停課", "campus_keys": ["yihua"], "dry_run": False},
    )
    assert closed.status_code == 200, closed.text
    body = (await public_client.get(REMEMBERED)).json()
    # 停課日沒有線上修改期限，仍可改時間或取消。
    assert (body["day_closed"], body["can_modify"]) == (True, True)


@pytest.mark.asyncio
async def test_remembered_visit_past_the_change_deadline(admin_client, public_client, db_session):
    await book_slot(admin_client, public_client)
    await db_session.execute(
        update(BookingConfig).where(BookingConfig.campus_key == "yihua").values(parent_change_deadline_hours=24 * 14)
    )
    await db_session.commit()
    body = (await public_client.get(REMEMBERED)).json()
    assert (body["day_closed"], body["can_modify"]) == (False, False)
    # 仍可打開查看。
    assert (await public_client.post(f"{REMEMBERED}/open")).json()["can_cancel"] is False


@pytest.mark.asyncio
async def test_dismissing_signs_out_of_the_same_visit(admin_client, public_client, db_session):
    booked = await book_slot(admin_client, public_client)
    assert (await public_client.post(f"{REMEMBERED}/open")).status_code == 200
    session_cookie = public_client.cookies.get("ivy_parent_session")
    assert (await public_client.delete(REMEMBERED)).status_code == 204
    assert public_client.cookies.get("ivy_parent_session") is None
    assert (await public_client.get(f"{MANAGE}/me")).status_code == 401
    # 撤銷在伺服器端，不只清 cookie。
    public_client.cookies.set("ivy_parent_session", session_cookie)
    assert (await public_client.get(f"{MANAGE}/me")).status_code == 401
    # 預約與修改連結不受影響。
    token = booked["manage_path"].split("token=", 1)[1]
    assert (await public_client.post(f"{MANAGE}/exchange", json={"token": token})).json()["status"] == "confirmed"


@pytest.mark.asyncio
async def test_dismissing_keeps_a_session_of_another_visit(admin_client, public_client, second_public_client):
    other = await book_slot(admin_client, second_public_client, phone="0922000111")
    await book_slot(admin_client, public_client, days_ahead=5)
    token = other["manage_path"].split("token=", 1)[1]
    assert (await public_client.post(f"{MANAGE}/exchange", json={"token": token})).status_code == 200
    assert (await public_client.delete(REMEMBERED)).status_code == 204
    assert (await public_client.get(f"{MANAGE}/me")).json()["id"] == other["receipt_id"]


@pytest.mark.asyncio
async def test_ending_the_session_clears_this_device_only(admin_client, public_client, second_public_client, db_session):
    booked = await book_slot(admin_client, public_client)
    token = booked["manage_path"].split("token=", 1)[1]
    assert (await public_client.post(f"{REMEMBERED}/open")).status_code == 200
    assert (await second_public_client.post(f"{MANAGE}/exchange", json={"token": token})).status_code == 200

    ended = await public_client.delete(f"{MANAGE}/session")
    assert ended.status_code == 204, ended.text
    assert ended.headers["cache-control"] == "private, no-store"
    assert public_client.cookies.get("ivy_parent_session") is None
    assert public_client.cookies.get("ivy_visit_remember") is None
    assert (await public_client.get(f"{MANAGE}/me")).status_code == 401
    # 另一台裝置與預約本身不受影響。
    assert (await second_public_client.get(f"{MANAGE}/me")).json()["status"] == "confirmed"
    revoked = (await db_session.execute(select(ParentSession.revoked_at))).scalars().all()
    assert sorted(value is None for value in revoked) == [False, True]


@pytest.mark.asyncio
async def test_ending_needs_the_parent_header_and_tolerates_no_session(public_client):
    assert (await public_client.delete(f"{MANAGE}/session")).status_code == 204
    assert (await public_client.delete(f"{MANAGE}/session", headers={"X-Ivy-Parent": "0"})).status_code == 403


@pytest.mark.asyncio
async def test_parent_reschedule_extends_the_remembered_cookie(admin_client, public_client, db_session):
    booked = await book_slot(admin_client, public_client)
    assert _max_age(booked["response"], "ivy_visit_remember") <= 14 * DAY
    later = await create_slot(admin_client, "yihua", days_ahead=35)
    assert (await public_client.post(f"{REMEMBERED}/open")).status_code == 200
    moved = await public_client.post(
        f"{MANAGE}/reschedule", json={"visit_request_id": booked["receipt_id"], "slot_id": later}
    )
    assert moved.status_code == 200, moved.text
    age = _max_age(moved, "ivy_visit_remember")
    assert age is not None and age > 35 * DAY
    assert abs(age - await _token_seconds(db_session, booked["receipt_id"])) < 60


@pytest.mark.asyncio
async def test_reschedule_does_not_remember_on_a_device_that_did_not(admin_client, public_client, second_public_client):
    booked = await book_slot(admin_client, public_client)
    later = await create_slot(admin_client, "yihua", days_ahead=35)
    token = booked["manage_path"].split("token=", 1)[1]
    assert (await second_public_client.post(f"{MANAGE}/exchange", json={"token": token})).status_code == 200
    moved = await second_public_client.post(
        f"{MANAGE}/reschedule", json={"visit_request_id": booked["receipt_id"], "slot_id": later}
    )
    assert moved.status_code == 200, moved.text
    assert _max_age(moved, "ivy_visit_remember") is None


@pytest.mark.asyncio
async def test_staff_reschedule_is_picked_up_on_the_next_lookup(admin_client, public_client, db_session):
    booked = await book_slot(admin_client, public_client)
    later = await create_slot(admin_client, "yihua", days_ahead=35)
    moved = await admin_client.post(f"{API}/admin/visit-requests/{booked['receipt_id']}/reschedule", json={"new_slot_id": later})
    assert moved.status_code == 200, moved.text
    found = await public_client.get(REMEMBERED)
    age = _max_age(found, "ivy_visit_remember")
    assert age is not None and abs(age - await _token_seconds(db_session, booked["receipt_id"])) < 60

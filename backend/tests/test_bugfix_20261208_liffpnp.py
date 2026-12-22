"""2026-12-08 審查：在 LINE 裡預約（LIFF）就綁定，但家長不一定加了官方帳號好友。
沒留 Email、這校又開了通知型訊息時，推給不是好友的人送不到——要改送通知型訊息。
是好友、或查不到好友狀態（LINE 逾時）照舊推 LINE；同一則通知不兩種都送。
LINE API 全部用 httpx.MockTransport 模擬，不連真的 LINE、不發真的訊息。"""

from __future__ import annotations

import hashlib
import json

import httpx
import pytest
from sqlalchemy import select

from app.notifications.models import LinePnpMessage, NotificationDelivery
from tests.conftest import book_slot
from tests.test_line_integrations_20261116 import _run_outbox
from tests.test_line_rich_menu_liff_20261128 import (
    API,
    MAIN_SECRET,
    MAIN_TOKEN,
    ORIGIN,
    OTHER_PARENT,
    PARENT,
    YIHUA_SECRET,
    YIHUA_TOKEN,
    FakeLine as LiffFakeLine,
    _liff,
)
from app.notifications import line_parent, line_rich_menus

pytestmark = pytest.mark.usefixtures("booking_consent")

PHONE = "0912345678"
PHONE_HASH = hashlib.sha256(b"+886912345678").hexdigest()


class FakeLine(LiffFakeLine):
    """再加上通知型訊息端點，以及可以讓 profile 查詢失敗。"""

    def __init__(self) -> None:
        super().__init__()
        self.pnp: list[dict] = []
        self.profile_status: int | None = None  # 設了就讓 profile 一律回這個狀態碼
        self.profile_calls = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path == "/v2/bot/message/pnp/templated/push":
            self.pnp.append({"account": self.account(request), "body": json.loads(request.content)})
            return httpx.Response(202, json={})
        if path.startswith("/v2/bot/profile/"):
            self.profile_calls += 1
            if self.profile_status is not None:
                return httpx.Response(self.profile_status, json={})
        return super().handler(request)


@pytest.fixture
def fake_line(app) -> FakeLine:
    fake = FakeLine()
    settings = app.state.settings
    settings.line_messaging_channel_secret = MAIN_SECRET
    settings.line_messaging_access_token = MAIN_TOKEN
    settings.line_yihua_channel_secret = YIHUA_SECRET
    settings.line_yihua_access_token = YIHUA_TOKEN
    settings.line_pnp_accounts = "yihua"
    settings.admin_origin = "https://admin.ivy.example"
    settings.public_origin = ORIGIN
    app.state.line_transport = fake.transport()
    line_parent.clear_bot_info_cache()
    line_rich_menus.clear_cache()
    return fake


async def _enable(admin_client, *, pnp: bool) -> None:
    response = await admin_client.put(
        f"{API}/admin/line/parent-accounts/yihua", json={"account_key": "yihua", "pnp_enabled": pnp}
    )
    assert response.status_code == 200, response.text


async def _book_in_line(app, fake_line, admin_client, public_client, user: str) -> dict:
    token = _liff(app, fake_line, user=user)
    booked = await book_slot(admin_client, public_client, email=None, phone=PHONE, line_id_token=token)
    assert booked["response"].status_code == 201
    assert booked["response"].json()["line_notify"]["linked"] is True
    return booked


def _pushes_to(fake_line: FakeLine, user: str) -> list[dict]:
    return [push for push in fake_line.pushes if push["body"]["to"] == user]


async def test_linked_non_friend_without_email_gets_pnp_instead_of_push(
    app, fake_line, admin_client, public_client, db_session
):
    await _enable(admin_client, pnp=True)
    booked = await _book_in_line(app, fake_line, admin_client, public_client, OTHER_PARENT)  # 沒加好友
    result = await _run_outbox(app, db_session)
    assert result["failed"] == 0
    assert not _pushes_to(fake_line, OTHER_PARENT)
    assert len(fake_line.pnp) == 1 and fake_line.pnp[0]["body"]["to"] == PHONE_HASH
    assert fake_line.pnp[0]["account"] == "yihua"
    deliveries = (await db_session.scalars(select(NotificationDelivery.recipient_key))).all()
    assert f"pnp:{booked['receipt_id']}" in deliveries
    assert f"parent:{booked['receipt_id']}" not in deliveries


async def test_linked_friend_still_gets_the_card_not_pnp(app, fake_line, admin_client, public_client, db_session):
    await _enable(admin_client, pnp=True)
    await _book_in_line(app, fake_line, admin_client, public_client, PARENT)  # 已是好友
    await _run_outbox(app, db_session)
    assert len(_pushes_to(fake_line, PARENT)) == 1
    assert not fake_line.pnp
    assert await db_session.scalar(select(LinePnpMessage)) is None


async def test_unknown_friend_status_keeps_pushing_line(app, fake_line, admin_client, public_client, db_session):
    await _enable(admin_client, pnp=True)
    await _book_in_line(app, fake_line, admin_client, public_client, OTHER_PARENT)
    fake_line.profile_status = 500  # LINE 那邊出狀況，查不到是不是好友
    await _run_outbox(app, db_session)
    assert len(_pushes_to(fake_line, OTHER_PARENT)) == 1
    assert not fake_line.pnp


async def test_campus_without_pnp_keeps_pushing_and_skips_the_friend_lookup(
    app, fake_line, admin_client, public_client, db_session
):
    await _enable(admin_client, pnp=False)
    await _book_in_line(app, fake_line, admin_client, public_client, OTHER_PARENT)
    calls_before = fake_line.profile_calls
    await _run_outbox(app, db_session)
    assert len(_pushes_to(fake_line, OTHER_PARENT)) == 1
    assert not fake_line.pnp
    assert fake_line.profile_calls == calls_before  # 沒有別的管道可退，就不必多查一次

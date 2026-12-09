"""2026-12-08 審查：圖文選單。
1. 選「不使用」時 LINE 那邊刪不掉或取消預設失敗，原本照樣清資料庫、後台顯示成功，選單其實還掛在 LINE 上。
2. 從「所有好友」改成「只給已預約」時取消預設失敗，原本照樣存成新模式，舊的預設選單還是所有好友看到的那一個。
3. 統計：剛建好、LINE 還沒彙整（404）被快取 6 小時，隔天早上打開還是「沒有數字」。
LINE API 全部用 httpx.MockTransport 模擬。"""

from __future__ import annotations

import httpx
import pytest
from sqlalchemy import select

from app.notifications import line_parent, line_rich_menus
from app.notifications.models import LineRichMenu
from app.operations.models import AuditLogEntry
from tests.test_line_rich_menu_liff_20261128 import (
    API,
    MAIN_SECRET,
    MAIN_TOKEN,
    ORIGIN,
    YIHUA_SECRET,
    YIHUA_TOKEN,
    FakeLine as LiffFakeLine,
    _put_menu,
    campus_profile,  # noqa: F401 —— fixture
)


class FakeLine(LiffFakeLine):
    def __init__(self) -> None:
        super().__init__()
        self.fail_delete_menu = False
        self.fail_clear_default = False

    def handler(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        if method == "DELETE" and path.startswith("/v2/bot/richmenu/") and self.fail_delete_menu:
            return httpx.Response(500, json={"message": "error"})
        if method == "DELETE" and path == "/v2/bot/user/all/richmenu" and self.fail_clear_default:
            return httpx.Response(500, json={"message": "error"})
        return super().handler(request)


@pytest.fixture
def fake_line(app) -> FakeLine:
    fake = FakeLine()
    settings = app.state.settings
    settings.line_messaging_channel_secret = MAIN_SECRET
    settings.line_messaging_access_token = MAIN_TOKEN
    settings.line_yihua_channel_secret = YIHUA_SECRET
    settings.line_yihua_access_token = YIHUA_TOKEN
    settings.admin_origin = "https://admin.ivy.example"
    settings.public_origin = ORIGIN
    app.state.line_transport = fake.transport()
    line_parent.clear_bot_info_cache()
    line_rich_menus.clear_cache()
    return fake


async def _audits(db_session) -> list[dict]:
    rows = await db_session.scalars(
        select(AuditLogEntry).where(AuditLogEntry.action == "line.rich_menu.update").order_by(AuditLogEntry.created_at)
    )
    return [row.metadata_json for row in rows.all()]


async def test_remove_reports_failure_and_keeps_the_row_when_line_cannot_delete(
    app, db_session, admin_client, fake_line, campus_profile  # noqa: F811
):
    assert (await _put_menu(admin_client, "all")).status_code == 200
    fake_line.fail_delete_menu = True
    response = await _put_menu(admin_client, None)
    assert response.status_code == 502 and response.json()["detail"]["code"] == "LINE_RICH_MENU_FAILED"
    db_session.expire_all()
    row = await db_session.get(LineRichMenu, "yihua")
    assert row is not None and row.mode == "all"
    assert await _audits(db_session) == [{"before": None, "after": "all"}]
    # LINE 恢復後再按一次就清乾淨（已經取消的預設、刪掉的選單 LINE 回 404 也算成功）。
    fake_line.fail_delete_menu = False
    assert (await _put_menu(admin_client, None)).status_code == 200
    db_session.expire_all()
    assert await db_session.get(LineRichMenu, "yihua") is None and fake_line.menus == {}


async def test_remove_reports_failure_when_default_cannot_be_cleared(
    app, db_session, admin_client, fake_line, campus_profile  # noqa: F811
):
    assert (await _put_menu(admin_client, "all")).status_code == 200
    fake_line.fail_clear_default = True
    assert (await _put_menu(admin_client, None)).status_code == 502
    db_session.expire_all()
    assert (await db_session.get(LineRichMenu, "yihua")).mode == "all"


async def test_switching_off_all_mode_fails_cleanly_when_default_cannot_be_cleared(
    app, db_session, admin_client, fake_line, campus_profile  # noqa: F811
):
    assert (await _put_menu(admin_client, "all")).status_code == 200
    row = await db_session.get(LineRichMenu, "yihua")
    old = {row.default_menu_id, row.booked_menu_id}
    fake_line.fail_clear_default = True
    response = await _put_menu(admin_client, "booked")
    assert response.status_code == 502 and response.json()["detail"]["code"] == "LINE_RICH_MENU_FAILED"
    db_session.expire_all()
    row = await db_session.get(LineRichMenu, "yihua")
    assert row.mode == "all" and {row.default_menu_id, row.booked_menu_id} == old
    # 這次建的新選單刪掉了，舊的兩個還在、預設沒動。
    assert set(fake_line.menus) == old and fake_line.default == {"yihua": row.default_menu_id}
    assert await _audits(db_session) == [{"before": None, "after": "all"}]


async def test_insight_does_not_cache_not_yet_aggregated(app, db_session, admin_client, fake_line, campus_profile):  # noqa: F811
    assert (await _put_menu(admin_client, "booked")).status_code == 200
    row = await db_session.get(LineRichMenu, "yihua")
    url = f"{API}/admin/line/accounts/yihua/rich-menu/insight"
    first = (await admin_client.get(url)).json()
    assert first["menus"][0]["available"] is False  # LINE 還沒彙整（404）
    fake_line.summaries[row.booked_menu_id] = {
        "richMenuId": row.booked_menu_id,
        "impression": {"metrics": {"count": 50, "uniqueUsers": 21}},
        "clicks": [],
    }
    second = (await admin_client.get(url)).json()
    assert second["menus"][0]["available"] is True and second["menus"][0]["impressions"] == 50

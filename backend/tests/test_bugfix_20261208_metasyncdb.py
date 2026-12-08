"""2026-12-08 bug 審查：廣告名單與 Meta 活動的「立即同步」等 Meta 時握著請求的 DB 連線。

和 2026-11-26 修的 Facebook 三支路由（tests/test_bugfix_20261126_facebookdb.py）同一個問題：
get_current_user 用請求的 session 查使用者，交易從那時就開著；sync_leads／sync_ads 又向同一個池子
借連線。Meta 慢的時候（每個請求 20 秒逾時，名單要 2＋表單數個請求、第一次抓花費分 5 段），
連點或重新整理就一條一條占住公開預約也在用的主池；超過 idle_in_transaction_session_timeout
連線被收掉，同步已寫入、稽核那一步卻 500。"""
from __future__ import annotations

import httpx
from sqlalchemy import select

from app.operations.models import AuditLogEntry
from tests.test_bugfix_20261126_facebookdb import _idle_in_transaction
from tests.test_meta_ads import ads  # noqa: F401 —— fixture
from tests.test_meta_leads import meta  # noqa: F401 —— fixture


class _Probe:
    def __init__(self, app, handler) -> None:
        self.app = app
        self.handler_inner = handler
        self.seen: list[tuple[int, int]] = []  # (借出連線數, idle in transaction 數)

    async def handler(self, request: httpx.Request) -> httpx.Response:
        checked_out = self.app.state.engine.sync_engine.pool.checkedout()
        self.seen.append((checked_out, await _idle_in_transaction(self.app)))
        return self.handler_inner(request)


async def test_lead_sync_now_releases_db_before_calling_meta(app, meta, admin_client, db_session):
    probe = _Probe(app, meta.handler)
    app.state.facebook_transport = httpx.MockTransport(probe.handler)
    response = await admin_client.post("/api/website/v1/admin/meta-leads/sync", json={"campus_key": "yihua"})
    assert response.status_code == 200, response.text
    assert response.json()["sync"]["last_count"] == 2
    assert probe.seen and set(probe.seen) == {(0, 0)}
    entry = (await db_session.scalars(select(AuditLogEntry).where(AuditLogEntry.action == "meta_leads.sync"))).one()
    assert entry.actor_user_id is not None and entry.metadata_json == {"new_leads": 2, "sync_failed": False}


async def test_campaign_sync_now_releases_db_before_calling_meta(app, ads, admin_client, db_session):
    probe = _Probe(app, ads.handler)
    app.state.facebook_transport = httpx.MockTransport(probe.handler)
    response = await admin_client.post("/api/website/v1/admin/admissions/meta-campaigns/sync")
    assert response.status_code == 200, response.text
    assert probe.seen and set(probe.seen) == {(0, 0)}
    entry = (await db_session.scalars(select(AuditLogEntry).where(AuditLogEntry.action == "meta_ads.sync"))).one()
    assert entry.actor_user_id is not None and entry.metadata_json["sync_failed"] is False


async def test_campus_staff_lead_sync_now_after_releasing_db(app, meta, minghua_client, db_session):
    # 分校帳號：放掉連線之後讀清單、寫稽核還要用到 campus_scopes。
    probe = _Probe(app, meta.handler)
    app.state.facebook_transport = httpx.MockTransport(probe.handler)
    response = await minghua_client.post("/api/website/v1/admin/meta-leads/sync", json={"campus_key": "minghua"})
    assert response.status_code == 200, response.text
    assert set(probe.seen) == {(0, 0)}
    denied = await minghua_client.post("/api/website/v1/admin/meta-leads/sync", json={"campus_key": "yihua"})
    assert denied.status_code in (403, 404)
    entry = (await db_session.scalars(select(AuditLogEntry).where(AuditLogEntry.action == "meta_leads.sync"))).one()
    assert entry.campus_key == "minghua"

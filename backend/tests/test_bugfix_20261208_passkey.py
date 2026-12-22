"""2026-12-08 bug 審查：Passkey 登入（2026-11-27）漏接的兩處。

- 使用者清單的「最後登入」與操作紀錄的「隱藏登入登出」只認密碼、Google、LINE 登入：只用指紋登入的人
  90 天後被標成「超過 90 天沒登入」，總管理者照提示停用就停掉一個還在用的帳號。
- 任何人用亂打的憑證編號就能寫入一筆登入失敗稽核（每個來源每 5 分鐘約 50 筆、永不刪除）；
  密碼登入刻意不替不存在的帳號寫稽核（service.record_password_failure），兩邊要一致。
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update

from app.operations.models import AuditLogEntry
from tests.test_passkey import SoftAuthenticator, _anonymous, _audits, _login, _register, _staff

API = "/api/website/v1"


@pytest.mark.asyncio
async def test_passkey_login_counts_as_last_login_and_is_routine(app, db_session):
    user, client = await _staff(app, db_session)
    device = SoftAuthenticator()
    try:
        assert (await _register(client, device)).status_code == 201
        # 上一次用密碼登入是 100 天前；之後只用指紋登入。
        long_ago = datetime.now(timezone.utc) - timedelta(days=100)
        await db_session.execute(
            update(AuditLogEntry)
            .where(AuditLogEntry.actor_user_id == user.id, AuditLogEntry.action == "user.login_password")
            .values(created_at=long_ago)
        )
        await db_session.commit()
        async with _anonymous(app) as fingerprint:
            assert (await _login(fingerprint, device)).status_code == 200
            users = {u["email"]: u for u in (await fingerprint.get(f"{API}/admin/users")).json()}
            last = datetime.fromisoformat(users[user.email]["last_login_at"])
            assert datetime.now(timezone.utc) - last < timedelta(minutes=5)

            # 「隱藏登入登出」也要藏掉指紋登入（失敗照列，那是要留意的事）。
            hidden = (await fingerprint.get(f"{API}/admin/audit-log?exclude_login=true")).json()
            assert "user.login_passkey" not in {entry["action"] for entry in hidden}
            everything = (await fingerprint.get(f"{API}/admin/audit-log")).json()
            assert "user.login_passkey" in {entry["action"] for entry in everything}
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_unknown_credential_does_not_write_audit_rows(app, db_session):
    async with _anonymous(app) as stranger:
        for _ in range(3):
            assert (await _login(stranger, SoftAuthenticator())).status_code == 401
    rows = (await db_session.execute(select(AuditLogEntry))).scalars().all()
    assert [row.action for row in rows] == []


@pytest.mark.asyncio
async def test_known_credential_failures_are_still_audited(app, db_session):
    _, client = await _staff(app, db_session)
    device = SoftAuthenticator()
    try:
        assert (await _register(client, device)).status_code == 201
    finally:
        await client.aclose()
    async with _anonymous(app) as fresh:
        assert (await _login(fresh, device, uv=False)).status_code == 401
    assert [entry.metadata_json["reason"] for entry in await _audits(db_session, "user.login_passkey_failed")] == [
        "invalid"
    ]
    # 失敗訊息不因帳號存不存在而不同（不能拿來枚舉）。
    async with _anonymous(app) as other:
        unknown = await _login(other, SoftAuthenticator())
        known = await _login(other, device, uv=False)
    assert unknown.status_code == known.status_code == 401
    assert unknown.json()["detail"] == known.json()["detail"]

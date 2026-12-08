from __future__ import annotations

import json
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal

from sqlalchemy import String, Text, and_, cast, func, or_, select, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.auth.models import User
from app.booking.models import VisitRequest
from app.common.client_info import current_client_info
from app.operations.models import AuditLogEntry

# 這些欄位絕不能出現在 metadata_json 裡（就算呼叫端不小心傳進來也擋掉），
# 避免稽核紀錄變成另一份個資外洩管道。同事的 email 與顯示名稱也不寫：
# 操作紀錄讀取時再 join users 帶出（見 list_recent），改名後舊紀錄跟著更新。
_FORBIDDEN_METADATA_KEYS = {
    "phone", "parent_name", "password", "email", "questions",
    "child_name", "child_birthdate", "referral_sources", "display_name",
}


def _mask_metadata(metadata: dict) -> dict:
    return {k: v for k, v in metadata.items() if k not in _FORBIDDEN_METADATA_KEYS}


async def log_action(
    db: AsyncSession,
    *,
    actor_user_id: uuid.UUID | None,
    action: str,
    target_type: str,
    target_id: str,
    campus_key: str | None = None,
    metadata: dict | None = None,
) -> AuditLogEntry:
    client = current_client_info()
    entry = AuditLogEntry(
        id=uuid.uuid4(),
        actor_user_id=actor_user_id,
        action=action,
        target_type=target_type,
        target_id=target_id,
        campus_key=campus_key,
        metadata_json=_mask_metadata(metadata or {}),
        created_at=datetime.now(timezone.utc),
        ip_address=client.ip_address,
        user_agent=client.user_agent,
    )
    db.add(entry)
    await db.flush()
    return entry


async def clear_client_info_before(db: AsyncSession, cutoff: datetime, *, limit: int) -> int:
    """把 cutoff 以前的操作紀錄的來源 IP 與 User-Agent 清成 NULL（2026-11-12，WEBSITE_AUDIT_CLIENT_INFO_RETENTION_DAYS）。
    紀錄本身（誰、何時、做了什麼、metadata）照留；裝置欄是讀取時由 User-Agent 推出來的，不另外存。
    一次最多 limit 筆，回傳清了幾筆；由定期工作分批呼叫（app/workers/maintenance.py）。"""
    due = (
        select(AuditLogEntry.id)
        .where(
            AuditLogEntry.created_at < cutoff,
            or_(AuditLogEntry.ip_address.is_not(None), AuditLogEntry.user_agent.is_not(None)),
        )
        .limit(limit)
    )
    result = await db.execute(
        update(AuditLogEntry)
        .where(AuditLogEntry.id.in_(due))
        .values(ip_address=None, user_agent=None)
        .execution_options(synchronize_session=False)
    )
    return result.rowcount or 0


@dataclass(frozen=True)
class AuditRow:
    """操作紀錄一筆，加上讀取當下查出來的人：誰做的（操作者）、對哪個帳號
    （target_type 為 user 時）。都不存在稽核表裡。"""

    entry: AuditLogEntry
    # 定期工作等系統動作沒有操作者；帳號刪除後 actor_user_id 也會被清成 NULL。
    actor_email: str | None
    actor_display_name: str | None
    # 被操作的帳號：顯示名稱，沒有就用 email；不是帳號或已找不到時為 None。
    target_label: str | None
    # target_type 為 visit_request 時：那筆案件現在還在不在（個資清理會刪掉
    # 案件）；其他對象為 None。後台用它決定要不要給「查看案件」連結。
    target_exists: bool | None = None


def _uuid_or_none(value: str) -> uuid.UUID | None:
    # 登入失敗等紀錄的 target_id 可能是 "unknown"。
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


# 例行的登入登出：每人每天都有，操作紀錄頁可以勾選隱藏。登入失敗與帳號
# 鎖定不算在內，那是要留意的事。使用者清單的「最後登入」也看這份：新增登入方式要加進來
# （2026-12-08：Passkey 漏了，只用指紋登入的人 90 天後被標成「超過 90 天沒登入」）。
SUCCESSFUL_LOGIN_ACTIONS = ("user.login_password", "user.login_google", "user.login_line", "user.login_passkey")
ROUTINE_LOGIN_ACTIONS = (*SUCCESSFUL_LOGIN_ACTIONS, "user.logout")

# 只有 admissions.stats（總管理者，或被授權的分校管理者）看得到的動作。這些紀錄帶校區，metadata 有在籍人數、
# 歷年註冊學期、未預繳名單筆數；分校帳號用 audit.read 看自己校的操作紀錄時要排除，
# 否則繞過 2026-10-16「招生統計只給總管理者」的裁定。
STATS_ONLY_ACTIONS = (
    "enrolled_roster.import",
    "enrolled_roster.clear",
    "enrollment_history.import",
    "recruitment_visit.export_no_deposit",
    "ad_spend.upsert",
    "ad_spend.delete",
)

# 只有 notifications.manage（總管理者）看得到的設定：metadata 帶 LINE 群組 ID，設定頁本身限總管理者，
# 分校帳號看自己校的操作紀錄時也要排除（2026-11-11 資安稽核）。
NOTIFICATION_SETTINGS_ACTIONS = ("line.campus_target.update",)

# LINE 群組按鈕的紀錄（2026-11-17，notifications/line_group_actions.py）：帶校區，分校帳號看自己校的紀錄時
# 照樣列出（看得到「LINE 群組標記了到場」），但 metadata 的群組 ID 與按的人的 LINE userId 同上只給
# notifications.manage：回傳時拿掉（visible_metadata），搜尋時這幾種紀錄也只比對 LINE_GROUP_SEARCH_KEYS，
# 分校帳號不能用搜尋猜群組 ID。
LINE_GROUP_ACTIONS = (
    "line.group.visit_attend", "line.group.visit_no_show", "line.group.recruitment_field",
    # 2026-11-27：統計異常「知道了」（notifications/line_group_report_actions.py）。
    "line.group.stats_health_mute",
)
LINE_GROUP_PRIVATE_KEYS = frozenset({"group_id", "line_user_id"})
# 上面那幾種紀錄 metadata 其餘的鍵（line_group_actions、line_group_report_actions 只寫這些）；新增鍵要一起加，否則分校帳號搜不到。
LINE_GROUP_SEARCH_KEYS = ("from_status", "to_status", "field", "value", "issues", "muted_until", "line_display_name")


def visible_metadata(action: str, metadata: dict | None, *, show_line_ids: bool) -> dict:
    """操作紀錄回傳給這個查詢者的 metadata：沒有 notifications.manage 的人看 LINE 群組按鈕的紀錄時
    拿掉群組 ID 與 LINE userId，其他紀錄原樣。"""
    metadata = metadata or {}
    if show_line_ids or action not in LINE_GROUP_ACTIONS:
        return metadata
    return {key: value for key, value in metadata.items() if key not in LINE_GROUP_PRIVATE_KEYS}


def _visit_exists(entry: AuditLogEntry, existing: set[uuid.UUID]) -> bool | None:
    # 匯出這類動作的 target_id 是校區代號或 "all"，不是哪一筆案件。
    if entry.target_type != "visit_request" or (visit_id := _uuid_or_none(entry.target_id)) is None:
        return None
    return visit_id in existing


# 操作者篩選「系統」：排程發布、每天清理這類沒有操作者的紀錄。
SYSTEM_ACTOR = "system"
# 後台把一個搜尋字展開成「原字＋名稱含這個字的代碼」（2026-10-14 規格 §4），上限 30 個詞。
MAX_SEARCH_TERMS = 30


def _like_pattern(text: str) -> str:
    """使用者打的 %、_ 與反斜線是字面值（同案件搜尋）。"""
    needle = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{needle}%"


def _json_text(term: str) -> str:
    """metadata 存的是 json.dumps 預設（ensure_ascii）的文字，中文是 \\uXXXX：把搜尋字用同一種
    方式轉義後再比對原文。不轉 jsonb：只要有一筆 metadata 含 \\u0000，轉型就會失敗、整個搜尋跟著壞。"""
    return json.dumps(term)[1:-1]


def _metadata_match(term: str, *, hide_line_ids: bool):
    stored = cast(AuditLogEntry.metadata_json, Text).ilike(_like_pattern(_json_text(term)), escape="\\")
    if not hide_line_ids:
        return stored
    # LINE 群組按鈕的紀錄只比對群組 ID、userId 以外的鍵；->> 取出的是解開轉義的文字，搜尋字不用轉義。
    pattern = _like_pattern(term)
    shown = or_(
        *(AuditLogEntry.metadata_json[key].as_string().ilike(pattern, escape="\\") for key in LINE_GROUP_SEARCH_KEYS)
    )
    return or_(
        and_(AuditLogEntry.action.not_in(LINE_GROUP_ACTIONS), stored),
        and_(AuditLogEntry.action.in_(LINE_GROUP_ACTIONS), shown),
    )


def _search_condition(actor, terms: Sequence[str], *, search_ip: bool, hide_line_ids: bool = False):
    """任一個詞出現在動作、對象、校區、操作者、對象帳號、裝置、metadata（與看得到 IP 的人的 IP）就算。
    hide_line_ids：查詢者沒有 notifications.manage，LINE 群組按鈕紀錄的群組 ID 與 userId 不比對。"""
    target = aliased(User)
    entry_fields = [
        AuditLogEntry.action,
        AuditLogEntry.target_type,
        AuditLogEntry.target_id,
        AuditLogEntry.campus_key,
        AuditLogEntry.user_agent,
        actor.email,
        actor.display_name,
    ]
    if search_ip:
        entry_fields.append(AuditLogEntry.ip_address)
    conditions = []
    target_conditions = []
    for term in terms:
        pattern = _like_pattern(term)
        conditions += [field.ilike(pattern, escape="\\") for field in entry_fields]
        conditions.append(_metadata_match(term, hide_line_ids=hide_line_ids))
        target_conditions += [target.email.ilike(pattern, escape="\\"), target.display_name.ilike(pattern, escape="\\")]
    # 對哪個帳號（target_type 為 user）：對方的 email 與顯示名稱也搜得到，同畫面上的「對象」。
    target_match = (
        select(target.id)
        .where(
            AuditLogEntry.target_type == "user",
            cast(target.id, String) == AuditLogEntry.target_id,
            or_(*target_conditions),
        )
        .exists()
    )
    return or_(*conditions, target_match)


async def list_recent(
    db: AsyncSession,
    campus_key: str | None,
    limit: int = 100,
    *,
    before: tuple[datetime, uuid.UUID] | None = None,
    exclude_login: bool = False,
    since: datetime | None = None,
    until: datetime | None = None,
    actor_filter: uuid.UUID | Literal["system"] | None = None,
    terms: Sequence[str] = (),
    search_ip: bool = False,
    hide_actions: Sequence[str] = (),
    hide_line_ids: bool = False,
) -> list[AuditRow]:
    """新的在前，一次 limit 筆。before 是上一頁最後一筆的 (created_at, id)，
    傳了就接著往更早的讀；同一時間的多筆用 id 排出固定順序，不會漏也不會重複。
    since（含）、until（不含）是 UTC，路由先把台北日期換好。

    actor_filter：某個帳號，或 SYSTEM_ACTOR（沒有操作者的紀錄）。terms：任一個詞符合就列
    （比對範圍見 _search_condition）；search_ip 只給看得到 IP 的人（總部），其他人不能用搜尋猜 IP。
    hide_actions：查詢者沒有權限看的動作（見 STATS_ONLY_ACTIONS）。hide_line_ids：查詢者看不到
    LINE 群組 ID（見 LINE_GROUP_ACTIONS），搜尋不比對；回傳的 metadata 由路由用 visible_metadata 拿掉。"""
    actor = aliased(User)
    stmt = (
        select(AuditLogEntry, actor.email, actor.display_name)
        .outerjoin(actor, actor.id == AuditLogEntry.actor_user_id)
        .order_by(AuditLogEntry.created_at.desc(), AuditLogEntry.id.desc())
        .limit(limit)
    )
    if campus_key:
        stmt = stmt.where(AuditLogEntry.campus_key == campus_key)
    if actor_filter == SYSTEM_ACTOR:
        stmt = stmt.where(AuditLogEntry.actor_user_id.is_(None))
    elif actor_filter is not None:
        stmt = stmt.where(AuditLogEntry.actor_user_id == actor_filter)
    if terms:
        stmt = stmt.where(_search_condition(actor, terms, search_ip=search_ip, hide_line_ids=hide_line_ids))
    if before is not None:
        stmt = stmt.where(tuple_(AuditLogEntry.created_at, AuditLogEntry.id) < tuple_(*before))
    if exclude_login:
        stmt = stmt.where(AuditLogEntry.action.not_in(ROUTINE_LOGIN_ACTIONS))
    if hide_actions:
        stmt = stmt.where(AuditLogEntry.action.not_in(hide_actions))
    if since is not None:
        stmt = stmt.where(AuditLogEntry.created_at >= since)
    if until is not None:
        stmt = stmt.where(AuditLogEntry.created_at < until)
    rows = (await db.execute(stmt)).all()

    target_ids = {
        target_id
        for entry, _, _ in rows
        if entry.target_type == "user" and (target_id := _uuid_or_none(entry.target_id)) is not None
    }
    targets: dict[uuid.UUID, str] = {}
    if target_ids:
        result = await db.execute(select(User.id, User.email, User.display_name).where(User.id.in_(target_ids)))
        targets = {user_id: display_name or email for user_id, email, display_name in result.all()}

    visit_ids = {
        target_id
        for entry, _, _ in rows
        if entry.target_type == "visit_request" and (target_id := _uuid_or_none(entry.target_id)) is not None
    }
    existing_visits: set[uuid.UUID] = set()
    if visit_ids:
        result = await db.execute(select(VisitRequest.id).where(VisitRequest.id.in_(visit_ids)))
        existing_visits = set(result.scalars())

    return [
        AuditRow(
            entry=entry,
            actor_email=actor_email,
            actor_display_name=actor_display_name,
            target_label=(
                targets.get(_uuid_or_none(entry.target_id)) if entry.target_type == "user" else None
            ),
            target_exists=_visit_exists(entry, existing_visits),
        )
        for entry, actor_email, actor_display_name in rows
    ]


@dataclass(frozen=True)
class ActorOption:
    """操作者篩選的一個選項。user_id 為 None 是「系統」（沒有操作者的紀錄）。"""

    user_id: uuid.UUID | None
    email: str | None
    display_name: str | None
    last_at: datetime


# 操作者下拉最多列幾個（最近操作的在前）。
MAX_ACTOR_OPTIONS = 200


async def list_actors(
    db: AsyncSession, campus_key: str | None, *, hide_actions: Sequence[str] = ()
) -> list[ActorOption]:
    """這個範圍內出現過的操作者（含系統），最近操作的在前。只列操作紀錄裡本來就看得到的人。"""
    last_at = func.max(AuditLogEntry.created_at).label("last_at")
    grouped = select(AuditLogEntry.actor_user_id, last_at).group_by(AuditLogEntry.actor_user_id)
    if campus_key:
        grouped = grouped.where(AuditLogEntry.campus_key == campus_key)
    if hide_actions:
        grouped = grouped.where(AuditLogEntry.action.not_in(hide_actions))
    sub = grouped.subquery()
    rows = await db.execute(
        select(sub.c.actor_user_id, User.email, User.display_name, sub.c.last_at)
        .outerjoin(User, and_(User.id == sub.c.actor_user_id))
        .order_by(sub.c.last_at.desc())
        .limit(MAX_ACTOR_OPTIONS)
    )
    return [
        ActorOption(user_id=user_id, email=email, display_name=display_name, last_at=at)
        for user_id, email, display_name, at in rows.all()
    ]

"""把各校粉專即時表單的新名單寫進收件匣、推 LINE 通知（docs/specs/2026-11-26-meta-lead-inbox-design.md §5）；
刪過期名單的 purge_expired 由 maintenance 每輪呼叫（§6，不看功能開關）。

網路請求都在交易外做完，寫入是一校一個短交易。同一筆名單（lead_id 唯一）再讀到就略過：不改狀態，
也不把轉案件時清掉的個資寫回去。兩個程序同時拉，也只是同一筆被略過一次，所以不加 advisory lock。"""

from __future__ import annotations

import logging
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta

import httpx
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.campuses.models import Campus
from app.common.timezones import now_utc
from app.config import Settings
from app.facebook import graph
from app.meta_leads.models import MetaLead, MetaLeadSync
from app.meta_leads.service import contact_fields
from app.notifications.line import LineMessagingClient, LinePushError
from app.notifications.line_flex import meta_leads_card
from app.notifications.line_group_reports import campus_names
from app.notifications.line_group_settings import targets_for

logger = logging.getLogger("app.meta_leads.sync")

# 下一輪從已讀到的最新名單時間往前重疊多久再讀（Meta 偶爾晚一點才看得到名單）；重複的靠 lead_id 略過。
OVERLAP = timedelta(minutes=10)
# 第一次拉（還沒有任何名單）往前看多久。
FIRST_WINDOW = timedelta(days=7)
# 一校一輪最多收幾筆；讀滿就記下每張表單讀到哪一頁，下一輪接著讀（_FormState）。
MAX_LEADS_PER_CAMPUS = 500
WRITE_FAILED = "名單寫進資料庫時發生錯誤"
# 兩個用途（2026-12-08 起分開判斷）：
# - 這校第一次同步成功時，Meta 建立時間早於這段的名單寫入時就記已通知（剛開功能拉到的舊名單不洗群組）。
#   之後同步中斷再恢復，補進來的名單照常通知：原本一律看 Meta 建立時間，停超過一天再恢復就整批默默記成已通知。
# - 寫進來（fetched_at）超過這段還推不出去（群組一直失敗）的，不再重試，記已通知。
NOTIFY_WINDOW = timedelta(hours=24)


@dataclass
class LeadSyncResult:
    campus_key: str
    # 這輪新收進來幾筆（已經有的不算）。
    count: int = 0
    # 整校都沒收到的原因。
    error: str | None = None
    # 收到一部分：哪張表單讀不到、或還沒讀完。
    note: str | None = None


async def _record_failure(
    db: AsyncSession, campus_key: str, page_id: str, now: datetime, error: str, form_cursors: dict | None = None
) -> None:
    values: dict = {"page_id": page_id, "last_attempt_at": now, "last_error": error}
    if form_cursors is not None:
        values["form_cursors"] = form_cursors
    await _upsert(db, campus_key, values)


async def _record_success(
    db: AsyncSession, campus_key: str, page_id: str, now: datetime, *, count: int, note: str | None,
    cursor_at: datetime | None, form_cursors: dict | None,
) -> None:
    """note：只收到一部分的說明；成功時間照記（同這一輪的嘗試時間），後台靠這點分得出部分與整校失敗。"""
    await _upsert(db, campus_key, {
        "page_id": page_id, "last_attempt_at": now, "last_error": note, "last_success_at": now, "last_count": count,
        "cursor_at": cursor_at, "form_cursors": form_cursors,
    })


async def _upsert(db: AsyncSession, campus_key: str, values: dict) -> None:
    await db.execute(
        insert(MetaLeadSync)
        .values(campus_key=campus_key, **values)
        .on_conflict_do_update(index_elements=[MetaLeadSync.campus_key], set_=values)
    )


async def _write_leads(
    db: AsyncSession,
    campus_key: str,
    leads: list[graph.GraphLead],
    form_names: dict[str, str | None],
    now: datetime,
    *,
    initial: bool,
    retention: timedelta,
) -> int:
    """新名單以欄位預設的 'new' 寫入；回傳新寫入幾筆。
    initial：這校（這張表單）第一次同步成功，比 NOTIFY_WINDOW 舊的名單寫入時就記已通知。
    收到超過保存天數的不寫（2026-12-08）：每輪從 cursor 往前重疊重讀，一定讀得到這校最新的那筆；
    保存天數比 Meta 的 90 天短時，purge_expired 刪掉之後又會被寫回成新名單。"""
    written = 0
    for lead in leads:
        if lead.created_at < now - retention:
            continue
        parent_name, phone, answers = contact_fields(lead.fields)
        result = await db.execute(
            insert(MetaLead)
            .values(
                id=uuid.uuid4(),
                campus_key=campus_key,
                lead_id=lead.lead_id,
                form_id=lead.form_id,
                form_name=form_names.get(lead.form_id),
                ad_id=lead.ad_id,
                campaign_id=lead.campaign_id,
                platform=lead.platform,
                is_organic=lead.is_organic,
                created_at=lead.created_at,
                fetched_at=now,
                parent_name=parent_name,
                phone=phone,
                answers=answers,
                notified_at=now if initial and lead.created_at < now - NOTIFY_WINDOW else None,
            )
            .on_conflict_do_nothing(index_elements=[MetaLead.lead_id])
            .returning(MetaLead.id)
        )
        if result.first() is not None:
            written += 1
    return written


async def purge_expired(db: AsyncSession, settings: Settings, *, now: datetime | None = None) -> int:
    """刪掉收到超過保存天數、沒轉成案件的名單（新的、略過的）；轉過的名單個資早已清掉，留著當紀錄。"""
    cutoff = (now or now_utc()) - timedelta(days=settings.meta_leads_retention_days)
    result = await db.execute(
        delete(MetaLead).where(MetaLead.status.in_(("new", "dismissed")), MetaLead.created_at < cutoff)
    )
    return result.rowcount or 0


@dataclass
class _FormState:
    """一張表單讀到哪（2026-12-24，#178）。只在有表單沒讀完或讀不到時存進 meta_lead_sync.form_cursors。"""

    # 這個時間以前的名單都讀過了；下一輪從這裡往前重疊 OVERLAP 再讀。
    cursor_at: datetime
    # 上一輪讀滿額度：從這一頁接著讀（Graph 的 paging.cursors.after）。None＝沒有讀到一半的。
    after: str | None = None
    # 讀到一半時已經看到的最新名單時間；讀完整張才拿來推進 cursor_at。
    newest: datetime | None = None
    # 這張表單還沒完整讀過第一次（見 _write_leads 的 initial）。
    initial: bool = False

    def dump(self) -> dict:
        return {
            "cursor_at": self.cursor_at.isoformat(), "after": self.after,
            "newest": self.newest.isoformat() if self.newest else None, "initial": self.initial,
        }

    @classmethod
    def load(cls, raw: dict) -> _FormState:
        newest = raw.get("newest")
        return cls(
            datetime.fromisoformat(raw["cursor_at"]), raw.get("after"),
            datetime.fromisoformat(newest) if newest else None, bool(raw.get("initial")),
        )


@dataclass
class _FormRead:
    form: graph.GraphLeadForm
    initial: bool
    leads: list[graph.GraphLead]


@dataclass
class _Fetched:
    reads: list[_FormRead] = field(default_factory=list)
    # 每張表單接下來要從哪裡讀；complete 時不存，改推進整校的 cursor_at。
    states: dict[str, _FormState] = field(default_factory=dict)
    # 這一輪讀到、可以推進 cursor 的最新時間。
    newest: datetime | None = None
    # 讀不到的表單：（名稱, 原因）。
    failed: list[tuple[str, str]] = field(default_factory=list)
    truncated: bool = False
    # 每一張都讀不到：整校算失敗，但各表單的進度照存（接續頁過期時要從頭讀，不能一直卡在同一頁）。
    error: str | None = None

    @property
    def complete(self) -> bool:
        return not self.failed and not self.truncated

    def dump_states(self) -> dict | None:
        return None if self.complete else {form_id: state.dump() for form_id, state in self.states.items()}


def _latest(*values: datetime | None) -> datetime | None:
    return max((value for value in values if value is not None), default=None)


async def _fetch(
    client: httpx.AsyncClient, settings: Settings, page_id: str, campus_key: str, *,
    since: datetime, states: dict[str, _FormState], initial: bool,
) -> _Fetched:
    """逐張表單讀。一張讀不到不影響其他張（2026-12-24）：讀到的照收，讀不到的那張留在原處下一輪再讀。
    拿不到粉專權杖或表單清單（丟 GraphError）、或每一張都讀不到（error），才算整校失敗。"""
    token = await graph.page_token(client, settings, page_id, campus_key)
    forms = await graph.leadgen_forms(client, settings, page_id, token)
    out = _Fetched()
    budget = MAX_LEADS_PER_CAMPUS
    first_error: graph.GraphError | None = None
    # 上一輪讀到一半的先讀完：清單前面的表單一直有新名單時，後面的也輪得到。
    for form in sorted(forms, key=lambda form: form.form_id not in states):
        state = states.get(form.form_id) or _FormState(since + OVERLAP, initial=initial)
        out.states[form.form_id] = state
        if budget <= 0:
            out.truncated = True
            continue
        try:
            leads, next_page = await graph.form_leads(
                client, settings, form.form_id, token, since=state.cursor_at - OVERLAP, max_rows=budget, after=state.after
            )
        except graph.GraphError as exc:
            first_error = first_error or exc
            out.failed.append((form.name or form.form_id, str(exc)))
            if state.after and exc.status is not None and exc.status < 500:
                # 接續的那一頁可能過期了：從這張表單的原處重讀，已收過的靠 lead_id 略過。
                state.after, state.newest = None, None
            continue
        budget -= len(leads)
        out.reads.append(_FormRead(form, state.initial, leads))
        newest = _latest(state.newest, *(lead.created_at for lead in leads))
        if next_page:
            state.after, state.newest = next_page, newest
            out.truncated = True
            continue
        state.after = state.newest = None
        state.initial = False
        if newest is not None:
            state.cursor_at = max(state.cursor_at, newest)
        out.newest = _latest(out.newest, newest, state.cursor_at if form.form_id in states else None)
    if first_error is not None and not out.reads:
        out.error = str(first_error)[:200]
    return out


def _partial_note(fetched: _Fetched) -> str | None:
    """只收到一部分時寫在 last_error 的說明。"""
    if fetched.failed:
        name, reason = fetched.failed[0]
        more = f"等 {len(fetched.failed)} 張" if len(fetched.failed) > 1 else ""
        return f"表單「{name[:60]}」{more}讀不到，其他表單照常收：{reason}"[:200]
    if fetched.truncated:
        return f"名單較多，這一輪先收 {MAX_LEADS_PER_CAMPUS} 筆，下一輪接著讀"
    return None


async def sync_leads(
    session_factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    *,
    campus_keys: list[str] | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[LeadSyncResult]:
    """拉設定裡各校粉專的新名單（campus_keys 有給就只拉那幾校）。
    一校失敗不影響其他校；設定裡不存在的校區代號略過並記警告。"""
    if not settings.meta_leads_sync_enabled:
        return []
    pages = settings.meta_leads_page_ids
    async with session_factory() as db:
        known = set(await db.scalars(select(Campus.key)))
        synced = {row.campus_key: row for row in await db.scalars(select(MetaLeadSync))}
    targets = [key for key in (campus_keys if campus_keys is not None else pages) if key in pages]
    results: list[LeadSyncResult] = []
    async with graph.new_client(transport) as client:
        for campus_key in targets:
            if campus_key not in known:
                logger.warning("Meta 名單：粉專清單裡的 %s 不是已知校區，略過", campus_key)
                continue
            page_id = pages[campus_key]
            result = LeadSyncResult(campus_key)
            row = synced.get(campus_key)
            cursor = row.cursor_at if row else None
            states = {form_id: _FormState.load(raw) for form_id, raw in ((row.form_cursors if row else None) or {}).items()}
            fetched: _Fetched | None = None
            try:
                fetched = await _fetch(
                    client, settings, page_id, campus_key,
                    since=cursor - OVERLAP if cursor else now_utc() - FIRST_WINDOW, states=states,
                    initial=row is None or row.last_success_at is None,
                )
                result.error = fetched.error
            except graph.GraphError as exc:
                result.error = str(exc)[:200]
            now = now_utc()
            if fetched is not None and result.error is None:
                try:
                    async with session_factory() as db:
                        count = 0
                        for read in fetched.reads:
                            count += await _write_leads(
                                db, campus_key, read.leads, {read.form.form_id: read.form.name}, now,
                                initial=read.initial, retention=timedelta(days=settings.meta_leads_retention_days),
                            )
                        await _record_success(
                            db, campus_key, page_id, now, count=count, note=_partial_note(fetched),
                            # 有表單沒讀完就不推進整校的 cursor：沒有自己進度的表單（與舊版程式）都從它讀起。
                            cursor_at=_latest(cursor, fetched.newest) if fetched.complete else cursor,
                            form_cursors=fetched.dump_states(),
                        )
                        await db.commit()
                    result.count, result.note = count, _partial_note(fetched)
                except Exception:  # noqa: BLE001 - 這一校寫不進去不能讓其他校也不同步（2026-12-24）
                    logger.exception("Meta 名單 %s 寫入失敗", campus_key)
                    result.error = WRITE_FAILED
            if result.error:
                # 寫入失敗的那一輪不存進度：名單沒寫進去，下一輪要從原處重讀。
                progress = fetched.dump_states() if fetched is not None and fetched.error else None
                async with session_factory() as db:
                    await _record_failure(db, campus_key, page_id, now, result.error, progress)
                    await db.commit()
                logger.warning("Meta 名單 %s 拉取失敗：%s", campus_key, result.error)
            elif result.note:
                logger.warning("Meta 名單 %s 只收到一部分：%s", campus_key, result.note)
            results.append(result)
    return results


def notification_message(campus_name: str, count: int, admin_origin: str | None, campus_key: str) -> dict:
    """推到群組的卡片（2026-11-28 起，原本是純文字＋網址）：只有校名與筆數，不放家長姓名與電話
    （群組成員不一定都該看到個資）；按鈕開後台「廣告名單」。版型在 line_flex.meta_leads_card。"""
    url = f"{admin_origin.rstrip('/')}/admin/meta-leads?campus={campus_key}&openExternalBrowser=1" if admin_origin else None
    return meta_leads_card(campus_name, count, url)


async def notify_new_leads(
    db: AsyncSession, settings: Settings, *, line_client: LineMessagingClient | None
) -> int:
    """每校每個群組一則：把還沒通知過的新名單推到該校（與總部）群組。每個群組各記收到了沒（notified_targets，
    2026-12-24，#179），全部群組都收到才記 notified_at；有群組失敗時下一輪只補那個群組，已收到的群組之後只報新進來的。
    推送成功、記錄前程式中斷時會再推一次，X-Line-Retry-Key 依名單與群組固定，LINE 會擋掉重送。
    沒設 LINE、沒綁群組、名單已不是新的、或寫進來超過 NOTIFY_WINDOW 還推不出去的，直接記已通知。
    看的是寫進來的時間（fetched_at），不是 Meta 的建立時間：同步中斷後補進來的也要報；
    剛開功能拉到的舊名單在 _write_leads 就記了已通知。回傳推出幾則。"""
    now = now_utc()
    rows = (await db.execute(
        select(MetaLead.id, MetaLead.campus_key, MetaLead.fetched_at, MetaLead.status, MetaLead.notified_targets)
        .where(MetaLead.notified_at.is_(None))
        .order_by(MetaLead.created_at)
    )).all()
    pending: dict[str, dict[uuid.UUID, list[str]]] = defaultdict(dict)
    silent: list[uuid.UUID] = []
    for lead_id, campus_key, fetched_at, status, notified in rows:
        if status == "new" and fetched_at >= now - NOTIFY_WINDOW and line_client is not None:
            pending[campus_key][lead_id] = list(notified or [])
        else:
            silent.append(lead_id)
    if silent:
        await db.execute(update(MetaLead).where(MetaLead.id.in_(silent)).values(notified_at=now))
        await db.commit()
    sent = 0
    names = await campus_names(db) if pending else {}
    for campus_key, received in pending.items():
        targets = await targets_for(db, campus_key)
        campus_name = names.get(campus_key, campus_key)
        for target in targets:
            target_id = target.target_id
            lead_ids = sorted((lead_id for lead_id, groups in received.items() if target_id not in groups), key=str)
            if not lead_ids:
                continue
            message = notification_message(campus_name, len(lead_ids), settings.admin_origin, campus_key)
            key = uuid.uuid5(uuid.NAMESPACE_URL, f"meta-leads:{target_id}:{','.join(map(str, lead_ids))}")
            try:
                await line_client.push(target_id, [message], key=key)  # type: ignore[union-attr]
            except (LinePushError, httpx.HTTPError):
                logger.warning("Meta 名單 LINE 通知失敗，下一輪再試：%s", campus_key, exc_info=True)
                continue
            sent += 1
            for lead_id in lead_ids:
                received[lead_id].append(target_id)
                await db.execute(
                    update(MetaLead).where(MetaLead.id == lead_id).values(notified_targets=received[lead_id])
                )
            await db.commit()
        wanted = {target.target_id for target in targets}
        done = [lead_id for lead_id, groups in received.items() if wanted <= set(groups)]
        if done:
            await db.execute(update(MetaLead).where(MetaLead.id.in_(done)).values(notified_at=now_utc()))
            await db.commit()
    return sent

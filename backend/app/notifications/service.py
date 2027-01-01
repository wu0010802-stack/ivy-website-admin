from __future__ import annotations

import asyncio
import logging
import re
import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.models import User
from app.auth.permissions import covers_campus, roles_with
from app.booking import access_service, exclusion
from app.booking.models import BookingConfig, BookingMode, OutboxMessage, OutboxStatus, VisitRequest, VisitRequestStatus, VisitSlot
from app.booking.outbox import (
    PARENT_EMAIL_CHANGED,
    PARENT_KINDS,
    PARENT_VISIT_BOOKED,
    PARENT_VISIT_CANCELLED,
    PARENT_VISIT_CHANGED,
    PARENT_VISIT_DAY_CLOSED,
    PARENT_VISIT_REMINDER,
    day_closed_dedupe_key,
    is_by_parent,
    without_old_email,
)
from app.booking.parent_policy import change_deadline_hours, day_closed, parent_change_deadline, parent_change_open
from app.campuses.models import Campus
from app.common.timezones import slot_start_utc, today_local
from app.content import service as content_service
from app.notifications import line as line_api
from app.notifications import line_flex, line_parent, line_parent_actions, line_pnp, reminders, web_push
from app.notifications.delivery_errors import most_retryable
from app.notifications.line_group_settings import STAFF_KINDS, targets_for
from app.notifications.email_adapter import EmailAdapter, outbox_idempotency_key, send_email
from app.notifications.parent_email import ParentEmail, build_email_changed_notice, build_parent_email, parent_notice
from app.notifications.models import (
    LineCampusTarget,
    LineGroup,
    LinePnpMessage,
    NotificationDelivery,
    NotificationInboxItem,
)

logger = logging.getLogger("app.notifications")

_KIND_LABELS = {
    # 區域分析：五校 3 公里內的園所異動與裁罰（2026-11-16，只給總管理者）。
    "area_provider_change": "附近園所異動",
    "area_penalty": "附近幼兒園裁罰",
    # 官網送單即預約成立（排了場次的才叫預約，未排的才叫「參觀需求」，和後台用語一致）。
    "visit_request_created": "新的參觀預約",
    # 後台補登排入場次。
    "visit_request_confirmed": "參觀預約已確認",
    "visit_request_cancelled": "參觀預約已取消",
    "visit_request_rescheduled": "參觀預約已改期",
    "parent_visit_booked": "家長確認信（預約成功）",
    "parent_visit_changed": "家長確認信（預約已變更）",
    "parent_visit_cancelled": "家長確認信（預約已取消）",
    # 停班停課（2026-10-14）：請家長用修改連結改約或取消。
    "parent_visit_day_closed": "家長停課通知（請改約）",
    # 參觀前 24 小時提醒家長（2026-10-15）。
    "parent_visit_reminder": "參觀提醒（家長）",
    # 家長自己改 Email 時寄到舊信箱（2026-10-22 資安稽核）。
    "parent_email_changed": "家長 Email 變更通知（寄舊信箱）",
    # 舊流程（家長送出改期申請、等園方核准，2026-10-08 刪除）留下的通知，
    # 站內通知列與寄送失敗清單重寄時仍要有標題。
    "visit_reschedule_requested": "家長申請改期（待園方核准）",
    # 規格 L268：定期工作產生的提醒（notifications/reminders.py）。
    reminders.UPCOMING_VISIT_KIND: f"即將參觀（{reminders.whole_hours(reminders.UPCOMING_VISIT_LEAD)} 小時內）",
    # 舊流程（2026-10-06 拿掉）留下的通知，寄送失敗清單重寄時仍要有標題。
    "visit_request_hold_expired": "時段占位已逾期，名額已釋放",
    "visit_request_overdue": "案件逾期未處理",
}


def notification_label(kind: str, payload: dict | None = None) -> str:
    """通知的中文標題。"""
    return _KIND_LABELS.get(kind, kind)

_HEADER_UNSAFE_RE = re.compile(r"[\r\n]")

# 超過這個時間還沒送出的訊息只寫站內通知、不再推播或寄信。自動重試最長約 10 小時
# （workers/lease_service.py），短於此，這條只會擋到積壓的舊訊息——例如定期工作第一次
# 上線、或寄信設定修好時，不該把幾天前的通知一次寄給所有人。
EXTERNAL_DELIVERY_STALE_AFTER = timedelta(hours=24)

# 會推到員工手機的通知種類（Web Push，2026-11-05）。目前只有官網新預約；要加別的種類就加在這裡，
# 並確認 push_visit_content 的內文不會多放個資。
PUSH_KINDS = frozenset({"visit_request_created"})
# 對外送出前要再看一次案件還在不在的員工通知，和「拖多久才看」：平常幾秒內就送，不多查。
_BOOKED_KINDS = frozenset({"visit_request_created", "visit_request_confirmed", "visit_request_rescheduled"})
_RECHECK_BOOKING_AFTER = timedelta(minutes=15)


def _header_safe(value: str) -> str:
    """收件者與主旨進 SMTP header 之前先把換行拿掉——含換行的值可以在
    header 區段插入額外欄位（header injection）。目前的 sink adapter 不會
    真的組 header，但這個函式是給之後接真實 SMTP 用的防線。"""
    return _HEADER_UNSAFE_RE.sub(" ", value)


async def get_notification_recipients(db: AsyncSession, campus_key: str) -> list[User]:
    """依校區通知：只給目前真的還有這個校區權限、且帳號啟用中的人員。
    這裡每次都即時查詢目前的 scope，不在建立通知時就把收件人清單寫死，
    帳號被停權或改 scope 後自然收不到後續通知，不需要額外清理。

    收件人＝能處理這個校區案件的人（booking.handle，含接待人員——真正接
    新案的是櫃台），跟權限表同一個定義，不另外寫死角色。"""
    result = await db.execute(
        select(User)
        .options(selectinload(User.campus_scopes))
        .where(User.is_active.is_(True), User.role.in_(roles_with("booking.handle")))
        .order_by(User.email)
    )
    return [user for user in result.scalars() if covers_campus(user, campus_key)]


async def _already_delivered(
    db: AsyncSession, outbox_message_id: uuid.UUID, channel: str, recipient_key: str
) -> bool:
    result = await db.execute(
        select(NotificationDelivery.id).where(
            NotificationDelivery.outbox_message_id == outbox_message_id,
            NotificationDelivery.channel == channel,
            NotificationDelivery.recipient_key == recipient_key,
        )
    )
    return result.scalars().first() is not None


def _record_delivery(
    db: AsyncSession, outbox_message_id: uuid.UUID, channel: str, recipient_key: str
) -> None:
    db.add(
        NotificationDelivery(
            id=uuid.uuid4(),
            outbox_message_id=outbox_message_id,
            channel=channel,
            recipient_key=recipient_key,
            created_at=datetime.now(timezone.utc),
        )
    )


async def campus_line_target(db: AsyncSession, campus_key: str) -> str | None:
    """這個校區目前要推播的 LINE 群組；bot 已被移出的群組不算。"""
    result = await db.execute(
        select(LineGroup.target_id)
        .join(LineCampusTarget, LineCampusTarget.target_id == LineGroup.target_id)
        .where(LineCampusTarget.campus_key == campus_key, LineGroup.left_at.is_(None))
    )
    return result.scalar_one_or_none()


async def _campus_name(db: AsyncSession, campus_key: str) -> str:
    """信件、LINE 與推播用的校名：先讀已發布的「五校介紹」，和官網、家長管理頁同一個來源
    （2026-12-24；campuses.name 只在初始化時寫入，後台改校名不會動到它），沒發布過才用它。"""
    profile = await content_service.published_payload(db, "campus_profile", campus_key) or {}
    published = str(profile.get("name") or "").strip()
    if published:
        return published
    name = (await db.execute(select(Campus.name).where(Campus.key == campus_key))).scalar_one_or_none()
    return name or campus_key


campus_display_name = _campus_name


async def campus_phone(db: AsyncSession, campus_key: str) -> str | None:
    """已發布的「五校介紹」裡這校的電話；沒有就 None。"""
    profile = await content_service.published_payload(db, "campus_profile", campus_key) or {}
    return str(profile.get("phone") or "").strip() or None


def campus_map_url(profile: dict) -> str | None:
    """家長 LINE 卡片「導航到園所」的網址（2026-11-25）：後台填了驗證過的地圖網址就用它，否則用地址組 Google 地圖搜尋
    （同官網 web/app/utils/site-links.campusMapUrl）；都沒有回 None。"""
    from urllib.parse import quote

    from app.content.schemas import is_map_url

    map_url = str(profile.get("map_url") or "").strip()
    if map_url and is_map_url(map_url):
        return map_url
    address = str(profile.get("address") or "").strip()
    return f"https://www.google.com/maps/search/?api=1&query={quote(address, safe='')}" if address else None


async def _campus_active(db: AsyncSession, campus_key: str) -> bool:
    """分校是否仍開放公開預約；查不到校區列時維持原行為（當作開放）。"""
    active = (await db.execute(select(Campus.active).where(Campus.key == campus_key))).scalar_one_or_none()
    return active is not False


async def _reschedule_open(db: AsyncSession, campus_key: str) -> bool:
    """家長能不能自己在線上選場次（改期、重新預約），同 access_service.validate_parent_reschedule。"""
    config = await db.get(BookingConfig, campus_key)
    return config is not None and config.mode == BookingMode.SLOTS and await _campus_active(db, campus_key)


@dataclass(frozen=True)
class _PreviousSlot:
    """改期前的場次，只有日期時間（排通知時記在 payload 的 previous_slot，格式同 history.slot_brief）。"""

    slot_date: date
    start_time: time
    end_time: time


def _previous_slot(payload: dict, current: VisitSlot | None) -> _PreviousSlot | None:
    """舊格式的通知沒有；寄出前又改回原場次的也不算改期。"""
    previous = payload.get("previous_slot")
    if not isinstance(previous, dict) or current is None or str(previous.get("id")) == str(current.id):
        return None
    try:
        return _PreviousSlot(
            date.fromisoformat(previous["slot_date"]),
            time.fromisoformat(previous["start_time"]),
            time.fromisoformat(previous["end_time"]),
        )
    except (KeyError, TypeError, ValueError):
        return None


def admin_visit_url(
    admin_origin: str | None, receipt_id: str | None, *, external_browser: bool = False
) -> str | None:
    if not admin_origin or not receipt_id:
        return None
    url = f"{admin_origin.rstrip('/')}/admin/visit-requests/{receipt_id}"
    # LINE 內建瀏覽器擋 Google 登入：openExternalBrowser=1 是 LINE 官方參數，點開改用手機預設瀏覽器。
    return f"{url}?openExternalBrowser=1" if external_browser else url


# 家長稱呼是公開表單的自由文字（最長 64 字）。LINE 會把網址變成可點的連結，緊貼在真正
# 的後台連結旁邊推到各校員工群組（2026-10-06 稽核：可以拿來釣魚），所以推播前拿掉
# 網址與網域樣式的字串、只留前 20 字。
_URLISH_RE = re.compile(r"(?i)(?:[a-z][a-z0-9+.-]*://|www\.)\S*|[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:/\S*)?")
LINE_PARENT_NAME_MAX = 20


def line_parent_name(parent_name: str | None) -> str:
    cleaned = " ".join(_URLISH_RE.sub(" ", parent_name or "").split())
    return cleaned[:LINE_PARENT_NAME_MAX].strip()


def staff_line_message(
    label: str,
    campus_name: str,
    receipt_id: str | None,
    admin_origin: str | None,
    parent_name: str | None = None,
    *,
    slot: VisitSlot | None = None,
    kind: str = "visit_request_created",
    attend_buttons: bool = False,
    party_size: int | None = None,
    cancel_reason: str | None = None,
    previous_slot: _PreviousSlot | None = None,
) -> dict:
    """園方群組的卡片訊息（2026-11-16 起取代原本的純文字＋網址）：同樣只帶類型、校區、家長稱呼，
    多了參觀時段；後台連結做成「開啟案件」按鈕。2026-11-25 起多帶參觀人數與取消方。"""
    return line_flex.staff_card(
        label,
        campus_name,
        when=push_slot_text(slot) if slot is not None else None,
        parent_name=line_parent_name(parent_name) or None,
        receipt_id=receipt_id,
        url=admin_visit_url(admin_origin, receipt_id, external_browser=True),
        kind=kind,
        attend_buttons=attend_buttons,
        party_size=party_size,
        cancel_reason=cancel_reason,
        previous_when=push_slot_text(previous_slot) if previous_slot is not None else None,
    )


# 信件稱呼用。表單沒有性別欄位，只有家長自己寫了稱謂（王媽媽、林先生）
# 才換成「先生／小姐」，其他一律稱「家長」，不猜。
_MALE_TITLES = ("先生", "爸爸", "爸比", "把拔", "爹地")
_FEMALE_TITLES = ("小姐", "女士", "太太", "媽媽", "媽咪", "馬麻")
_COMPOUND_SURNAMES = (
    "歐陽", "司馬", "諸葛", "上官", "張簡", "范姜", "東方", "皇甫", "司徒",
    "端木", "公孫", "夏侯", "慕容", "令狐", "長孫", "宇文", "尉遲",
)
# 常見單姓（內政部姓名統計的前幾百大，2026-12-24）。不在這裡的第一個字多半是孩子的小名
# （「小安媽媽」「寶貝媽媽」「弟弟媽咪」），當成姓氏會寫出「小小姐您好」。
_SURNAMES = frozenset(
    "陳林黃張李王吳劉蔡楊許鄭謝郭洪邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾彭游詹胡施沈余盧梁趙顏柯翁魏孫戴"
    "范方宋鄧杜傅侯曹薛丁卓馬董溫唐藍蔣石古紀姚連馮歐程湯田康姜汪白鄒尤巫鐘黎涂龔嚴韓袁金童陸夏柳凃邵錢伍"
    "倪溪于譚駱熊任甘秦顧毛章史官萬俞雷粘饒張闕凌崔尹孔辛武辜陶易段龍韋葛池孟褚殷麥賀賈莫文管關向包丘梅"
    "華利裴樊房全佘左花魯安鮑郝穆塗邢蒲成谷常閻練盛鄔耿聶符申祝繆阮解柴齊牛焦路岳車翟苗單竇裘祁刁沙卜冉"
    "項應喻查晏畢季竺藺糜霍虞支昌管勞冷屈覃桑桂濮壽臧鄢尚農奚"
)
_KINSHIP_TITLES = ("爸爸", "爸比", "把拔", "爹地", "媽媽", "媽咪", "馬麻")
_WEEKDAYS = "一二三四五六日"


def parent_salutation(parent_name: str | None) -> str:
    """信件裡的家長稱呼：只用姓氏加「先生／小姐」，判斷不出來就稱「家長」。
    不放全名——信可能被轉寄或留在共用信箱，完整資料要登入後台看。
    第一個字不是常見姓氏，或「安安媽媽」這種兩個字的小名加爸媽稱謂，都當作看不出姓氏。"""
    name = (parent_name or "").strip()
    title = None
    kinship = name.endswith(_KINSHIP_TITLES)
    for suffixes, label in ((_MALE_TITLES, "先生"), (_FEMALE_TITLES, "小姐")):
        suffix = next((s for s in suffixes if name.endswith(s)), None)
        if suffix:
            name, title = name[: -len(suffix)].strip(), label
            break
    if title is None or not name or not "\u4e00" <= name[0] <= "\u9fff":
        return "家長"
    surname = next((s for s in _COMPOUND_SURNAMES if name.startswith(s)), None)
    if surname is None:
        if name[0] not in _SURNAMES or (kinship and len(name) == 2):
            return "家長"
        surname = name[0]
    return f"{surname}{title}"


def slot_text(slot: VisitSlot | _PreviousSlot) -> str:
    """2026/09/26（週六）10:00–11:00，和後台案件頁的寫法一致。"""
    day = slot.slot_date
    return (
        f"{day:%Y/%m/%d}（週{_WEEKDAYS[day.weekday()]}）"
        f"{slot.start_time:%H:%M}–{slot.end_time:%H:%M}"
    )


async def _load_visit_request(
    db: AsyncSession, receipt_id: str | None, *, share_lock: bool = False
) -> VisitRequest | None:
    """share_lock：以 FOR SHARE 讀案件列並覆蓋已載入的值。後台更正 Email、換發連結都先拿同一列的
    FOR UPDATE，所以持有共享鎖期間讀到的 Email 與「目前有效連結」是同一個世代。"""
    try:
        visit_id = uuid.UUID(str(receipt_id))
    except ValueError:
        return None
    query = select(VisitRequest).options(selectinload(VisitRequest.slot)).where(VisitRequest.id == visit_id)
    if share_lock:
        query = query.with_for_update(read=True).execution_options(populate_existing=True)
    result = await db.execute(query)
    return result.scalar_one_or_none()


async def email_content(
    db: AsyncSession,
    *,
    label: str,
    campus_key: str,
    receipt_id: str | None,
    admin_origin: str | None,
    kind: str | None = None,
    payload: dict | None = None,
) -> tuple[str, str]:
    """(主旨, 內文)。收件人都是有這校案件權限的園方人員，但信件仍只放校名、
    家長稱呼、參觀時段與後台連結，不放手機、Email 或孩子資料。內容在寄出
    當下讀案件，時段是寄信時的最新狀態；改期信另寫原時段，取消信寫是誰取消的。"""
    campus_name = await _campus_name(db, campus_key)
    visit_request = await _load_visit_request(db, receipt_id)
    anonymized = visit_request is not None and visit_request.anonymized_at is not None
    lines = [
        f"[常春藤官網] {label}",
        "",
        f"校區：{campus_name}",
        f"家長：{parent_salutation(None if visit_request is None or anonymized else visit_request.parent_name)}",
    ]
    if visit_request is not None and visit_request.slot is not None:
        previous = _previous_slot(payload or {}, visit_request.slot) if kind == "visit_request_rescheduled" else None
        if previous is not None:
            lines.append(f"原時段：{slot_text(previous)}")
        lines.append(f"{'改為' if previous is not None else '參觀時段'}：{slot_text(visit_request.slot)}")
    if visit_request is not None and kind == line_flex.CANCELLED_KIND:
        if side := line_flex.CANCEL_SIDE_LABELS.get(visit_request.cancel_reason or ""):
            lines.append(f"取消方：{side}")
    if label == line_flex.DAY_CLOSED_LABEL:
        lines.append("這天停課，這筆預約還沒有改約或取消，請聯絡家長。")
    if url := admin_visit_url(admin_origin, receipt_id):
        lines.append(f"案件：{url}")
    elif receipt_id:
        lines.append(f"案件編號：{receipt_id}")
    lines += ["", "家長的聯絡方式與孩子資料請登入後台查看，信件不附個資。"]
    return f"[常春藤官網] {campus_name}｜{label}", "\n".join(lines)


def _day_word(slot_date: date) -> str | None:
    """參觀提醒的「明天／今天」依寄出當下的台北日期（規格 R8）；其他天數不寫。"""
    return {0: "今天", 1: "明天"}.get((slot_date - today_local()).days)


async def _superseded_by_day_closed_notice(
    db: AsyncSession, outbox_message_id: uuid.UUID, visit_request_id: uuid.UUID, slot_date: date
) -> bool:
    """這封信排入之後，同一案件同一天另外排了停課通知（還沒放棄的）。"""
    own_created_at = select(OutboxMessage.created_at).where(OutboxMessage.id == outbox_message_id).scalar_subquery()
    found = await db.scalar(
        select(OutboxMessage.id)
        .where(
            OutboxMessage.dedupe_key == day_closed_dedupe_key(visit_request_id, slot_date),
            OutboxMessage.status.in_(
                (OutboxStatus.PENDING.value, OutboxStatus.LEASED.value, OutboxStatus.SENT.value)
            ),
            OutboxMessage.created_at > own_created_at,
        )
        .limit(1)
    )
    return found is not None


async def _dispatch_parent_email(
    db: AsyncSession,
    *,
    outbox_message_id: uuid.UUID,
    kind: str,
    payload: dict,
    adapter: EmailAdapter | None,
    created_at: datetime | None,
    public_origin: str | None,
    access_secret: str | None,
    line_clients: line_parent.LineClients | None = None,
) -> bool:
    """家長通知：有 Email 就寄信，綁了 LINE 通知（2026-11-16）就推到家長的 LINE，兩個都有就兩個都送。
    沒留 Email、也沒綁 LINE 的家長，這校開了通知型訊息就用電話號碼送（2026-11-25，line_pnp）。
    綁了 LINE 但不是好友（在 LINE 裡預約時就綁定，不必先加好友）、沒留 Email、這校又開了通知型訊息的，
    送出前查一次好友狀態，確定不是好友就改送通知型訊息（2026-12-08 審查）。
    回傳 False 代表不適用（沒有任何管道能送、太舊、已匿名化、預約成功／變更信寄出前案件已不是預約成立、
    參觀提醒寄出前場次已換、那天停課或案件已標記排除），runner 會標成 skipped、不重試。"""
    if adapter is None and line_clients is None:
        return False
    if created_at is not None and datetime.now(timezone.utc) - created_at > EXTERNAL_DELIVERY_STALE_AFTER:
        return False
    # 收件人與管理連結要是同一個世代（2026-10-13 審查）：先讀 Email、之後才另查「目前有效連結」，
    # 後台剛好在中間更正 Email 並換發連結時，新連結會寄回舊信箱。所以讀案件時就拿共享鎖，讀完 Email 與
    # 連結、組好信之後才放鎖再寄；寄的是舊世代的信也沒關係，更正時舊連結已一併撤銷。
    # 取消通知不含連結，不需要鎖。
    visit_request = await _load_visit_request(
        db, payload.get("receipt_id"), share_lock=kind != PARENT_VISIT_CANCELLED
    )
    if visit_request is None or visit_request.anonymized_at is not None:
        return False
    email_ok = adapter is not None and bool(visit_request.email)
    line_link = await _parent_line_link(db, visit_request, line_clients)
    # 通知型訊息只給沒留 Email 的家長（有 Email 的只收信，使用者 2026-11-25 決定）。綁了 LINE 的只在
    # 確定不是好友時才改用它（見下方送出前的好友查詢），所以這裡不看綁定、先備好。
    pnp_account: str | None = None
    pnp_phone_hash: str | None = None
    if not visit_request.email and line_clients is not None:
        pnp_phone_hash = line_api.pnp_phone_hash(visit_request.phone)
        if pnp_phone_hash is not None:
            pnp_account = await line_pnp.campus_account(db, line_clients.settings, visit_request.campus_key)
        # 家長自己觸發的（送出、改資料、改期、取消）每案每日有上限，見 line_pnp.PARENT_DAILY_CAP。
        if (
            pnp_account is not None
            and is_by_parent(payload)
            and await line_pnp.parent_daily_cap_reached(db, visit_request.id, outbox_message_id)
        ):
            logger.info("家長 LINE 通知型訊息已達每案每日上限，這則不送：outbox=%s", outbox_message_id)
            pnp_account = None
    if not email_ok and line_link is None and pnp_account is None:
        return False
    # 排隊中的「預約成功／已變更」還沒寄，案件就取消了：不能再寄一封說預約成立的信，
    # 家長只該收到「已取消」。
    if kind != PARENT_VISIT_CANCELLED and visit_request.status != VisitRequestStatus.CONFIRMED.value:
        return False
    # 寄送失敗後補寄（requeue）時場次可能早就過了：不寄一封說「預約成功／已變更」的過期信。
    slot = visit_request.slot
    started = slot is not None and slot_start_utc(slot.slot_date, slot.start_time) <= datetime.now(timezone.utc)
    if kind != PARENT_VISIT_CANCELLED and started:
        return False
    # 寄件當下那天是否停課（取消信用不到）。預約成功／已變更信在停課日改寫成停課內容（2026-10-20 稽核）：
    # 停課後家長改資料、園方重寄確認信或重新產生連結都會排這兩種信，照原文寄等於說那天照常參觀。
    closed = kind != PARENT_VISIT_CANCELLED and await day_closed(db, visit_request)
    # 停課通知寄出前：家長已經改約到別天、或園方取消了那天的休假，就不寄。
    if kind == PARENT_VISIT_DAY_CLOSED and (
        slot is None or slot.slot_date.isoformat() != payload.get("closure_date") or not closed
    ):
        return False
    # 參觀提醒（2026-10-15 規格 R6）：場次換了（改期）或那天停課（另有停課信）就不寄。
    if kind == PARENT_VISIT_REMINDER and (slot is None or str(slot.id) != str(payload.get("slot_id")) or closed):
        return False
    # 停課前就排著的預約成功／已變更信：這天有比它新的停課通知（排著或已寄），家長收那一封就好，
    # 不再多一封同樣是停課內容的信。停課之後才排的（家長改資料、重寄確認信、重新產生連結）照寄。
    if closed and kind in (PARENT_VISIT_BOOKED, PARENT_VISIT_CHANGED) and slot is not None:
        if await _superseded_by_day_closed_notice(db, outbox_message_id, visit_request.id, slot.slot_date):
            return False
    # 排除的測試／重複案件不寄參觀提醒（2026-10-15 排除規格 E8）；排入之後才排除的在這裡擋下。
    if kind == PARENT_VISIT_REMINDER and exclusion.is_excluded(visit_request):
        return False
    recipient_key = f"parent:{visit_request.id}"
    email_pending = email_ok and not await _already_delivered(db, outbox_message_id, "email", recipient_key)
    line_done = line_link is not None and await _already_delivered(db, outbox_message_id, "line", recipient_key)
    pnp_done = (line_link is not None or pnp_account is not None) and await line_pnp.already_attempted(
        db, outbox_message_id
    )
    # 同一則通知，推 LINE 與通知型訊息只送一種：推過 LINE 就不補通知型訊息，送過通知型訊息就不再推。
    line_pending = line_link is not None and not line_done and not pnp_done
    pnp_pending = pnp_account is not None and not pnp_done and not line_done
    if not email_pending and not line_pending and not pnp_pending:
        return True
    # 改期與重新預約連結指向官網（2026-11-12 起後台可能在獨立子網域，見 Settings.parent_origin）。
    origin = public_origin.rstrip("/") if public_origin else None
    deadline_hours = await change_deadline_hours(db, visit_request.campus_key)
    # 線上修改期限還沒過才附連結（提醒信 R7；2026-10-20 稽核起預約成功／已變更信也一樣：最短提前時間
    # 可以短於修改期限，送出當下期限就過了，連結點開也改不了）。停課日沒有期限。取消信不附。
    change_deadline = parent_change_deadline(visit_request, deadline_hours, day_closed=closed)
    change_open = parent_change_open(visit_request, deadline_hours, day_closed=closed)
    link_allowed = kind != PARENT_VISIT_CANCELLED and change_open
    manage_url = None
    if link_allowed and origin and access_secret:
        path = await access_service.current_manage_path(db, visit_request.id, secret=access_secret)
        manage_url = f"{origin}{path}" if path else None
    profile = await content_service.published_payload(db, "campus_profile", visit_request.campus_key) or {}
    # 分校停用或不是自選場次：不能線上選場次，改期與重新預約都請家長來電，取消信不附重新預約網址。
    can_reschedule = await _reschedule_open(db, visit_request.campus_key)
    previous = _previous_slot(payload, slot) if kind == PARENT_VISIT_CHANGED else None
    # 排入之後場次又換了（另一封改期信會說明），這封就不能寫「參觀時間不變」。
    same_slot = slot is not None and str(payload.get("slot_id")) == str(slot.id)
    mail = ParentEmail(
        kind=kind,
        campus_name=await _campus_name(db, visit_request.campus_key),
        salutation=parent_salutation(visit_request.parent_name),
        slot_date=slot.slot_date if slot else None,
        start_time=slot.start_time if slot else None,
        end_time=slot.end_time if slot else None,
        party_size=visit_request.party_size,
        campus_address=str(profile.get("address") or "").strip() or None,
        campus_phone=str(profile.get("phone") or "").strip() or None,
        campus_map_url=campus_map_url(profile),
        manage_url=manage_url,
        change_deadline=change_deadline,
        change_window_passed=not change_open,
        day_closed=closed,
        cancel_reason=visit_request.cancel_reason,
        rebook_url=f"{origin}/visit/{visit_request.campus_key}" if origin and can_reschedule else None,
        closure_reason=str(payload.get("reason") or "").strip() or None if kind == PARENT_VISIT_DAY_CLOSED else None,
        day_word=_day_word(slot.slot_date) if kind == PARENT_VISIT_REMINDER and slot else None,
        can_reschedule=can_reschedule,
        previous_date=previous.slot_date if previous else None,
        previous_start=previous.start_time if previous else None,
        previous_end=previous.end_time if previous else None,
        details_changed=kind == PARENT_VISIT_CHANGED and same_slot and payload.get("details") is True,
        new_link=kind == PARENT_VISIT_CHANGED and (same_slot or previous is not None) and payload.get("new_link") is True,
    )
    recipient = _header_safe(visit_request.email) if email_pending else None
    pnp_template = line_pnp.template_for(mail) if pnp_pending else None
    if pnp_pending and pnp_template is None:
        # 停課內容沒有合適範本：通知型訊息不送。這則通知沒有別的管道時就是不適用（skipped）。
        pnp_pending = False
        if not email_pending and not line_pending:
            return False
    visit_request_id = visit_request.id
    # 內容組好了：放掉共享鎖再送，不握著案件列鎖等 SMTP 或 LINE。
    await db.commit()
    if line_pending and pnp_pending and line_link is not None and line_clients is not None:
        # 兩種都能送＝綁了 LINE、沒留 Email、這校開了通知型訊息。推給不是好友的人送不到（2026-12-08 審查），
        # 確定不是好友（profile 404）才改送通知型訊息；是好友或查不到（逾時、LINE 出錯）照舊推 LINE。
        line_client = line_clients.get(line_link.account_key)
        assert line_client is not None  # _parent_line_link 已確認帳號有設
        if await line_client.is_friend(line_link.line_user_id) is False:
            line_pending = False
        else:
            pnp_pending = False
    # 兩個管道互不阻擋（2026-11-16 審查）：一個失敗也先把另一個送完，最後再丟一個錯誤讓整筆重試（有暫時性的就丟它，most_retryable）；
    # 送成的那個已記 delivery，重試只補沒送成的。
    failures: list[Exception] = []
    if recipient is not None:
        subject, body = build_parent_email(mail)
        try:
            await asyncio.to_thread(
                send_email,
                adapter,
                to=recipient,
                subject=_header_safe(subject),
                body=body,
                idempotency_key=outbox_idempotency_key(outbox_message_id, recipient),
            )
        except Exception as exc:  # noqa: BLE001 —— 先記下，LINE 送完再丟
            failures.append(exc)
        else:
            _record_delivery(db, outbox_message_id, "email", recipient_key)
            await db.commit()
    if line_pending and line_link is not None and line_clients is not None:
        client = line_clients.get(line_link.account_key)
        assert client is not None  # _parent_line_link 已確認帳號有設
        try:
            # 參觀提醒（不是停課內容時）多一顆「會準時到」（2026-11-25）。
            attend = (
                line_parent_actions.attendance_data(visit_request.id)
                if kind == PARENT_VISIT_REMINDER and not closed
                else None
            )
            await client.push(
                line_link.line_user_id,
                [line_flex.parent_card(parent_notice(mail), attendance_data=attend)],
                key=line_api.retry_key(outbox_message_id, line_link.line_user_id),
            )
        except (line_api.LinePushError, httpx.HTTPError) as exc:
            # 額度用完 429、金鑰失效 401、逾時：記下來，整筆重試時只補推 LINE。
            logger.warning("家長 LINE 推播失敗：outbox=%s error=%s", outbox_message_id, exc)
            failures.append(exc)
        else:
            _record_delivery(db, outbox_message_id, "line", recipient_key)
            await db.commit()
    if pnp_pending and pnp_account is not None and pnp_template is not None and pnp_phone_hash is not None:
        assert line_clients is not None
        try:
            await _send_pnp(
                db,
                line_clients,
                account_key=pnp_account,
                outbox_message_id=outbox_message_id,
                visit_request_id=visit_request_id,
                phone_hash=pnp_phone_hash,
                template_key=pnp_template,
                body=line_pnp.template_body(mail),
            )
        except line_api.PnpNotSent as exc:
            logger.warning("家長 LINE 通知型訊息沒送出，稍後重試：outbox=%s error=%s", outbox_message_id, exc)
            failures.append(exc)
    failure = most_retryable(failures)
    if failure is not None:
        raise failure
    return True


async def _send_pnp(
    db: AsyncSession,
    line_clients: line_parent.LineClients,
    *,
    account_key: str,
    outbox_message_id: uuid.UUID,
    visit_request_id: uuid.UUID,
    phone_hash: str,
    template_key: str,
    body: dict,
) -> None:
    """送一則通知型訊息。通知型訊息不支援 X-Line-Retry-Key，所以先寫 line_pnp_messages 並 commit 再呼叫 LINE：
    確定沒送出（PnpNotSent）才刪掉這列、丟出讓整筆重試；LINE 回 422（PnpRejected）記 rejected_at、不重試；
    送出後才逾時（PnpUncertain）留著這列、不重試（重送可能讓家長收到兩則、也付兩次錢）。"""
    client = line_clients.get(account_key)
    assert client is not None  # line_pnp.campus_account 已確認帳號有設
    row_id = uuid.uuid4()
    db.add(
        LinePnpMessage(
            id=row_id,
            outbox_message_id=outbox_message_id,
            visit_request_id=visit_request_id,
            account_key=account_key,
            template_key=template_key,
            attempted_at=datetime.now(timezone.utc),
        )
    )
    await db.commit()
    row = LinePnpMessage.__table__
    try:
        await client.pnp_templated_push(
            phone_hash, template_key, body, delivery_tag=line_api.pnp_delivery_tag(outbox_message_id)
        )
    except line_api.PnpNotSent:
        await db.execute(row.delete().where(row.c.id == row_id))
        await db.commit()
        raise
    except line_api.PnpRejected:
        # 這支電話沒有 LINE、拒收或不是台日泰門號：不重試，園方從案件頁看得到要改打電話。
        await db.execute(row.update().where(row.c.id == row_id).values(rejected_at=datetime.now(timezone.utc)))
        await db.commit()
        logger.info("家長 LINE 通知型訊息：這支電話收不到（422）outbox=%s", outbox_message_id)
        return
    except line_api.PnpUncertain as exc:
        logger.warning("家長 LINE 通知型訊息送出後逾時，不重送：outbox=%s error=%s", outbox_message_id, exc)
        return
    await db.execute(row.update().where(row.c.id == row_id).values(accepted_at=datetime.now(timezone.utc)))
    # 記成 line 管道（收件人 pnp:<案件>），寄送紀錄頁會顯示已推 LINE。
    _record_delivery(db, outbox_message_id, "line", f"pnp:{visit_request_id}")
    await db.commit()


async def _parent_line_link(
    db: AsyncSession, visit_request: VisitRequest, line_clients: line_parent.LineClients | None
):
    """這筆預約現在推得到的家長 LINE：有綁、沒封鎖、這校目前的家長通知帳號就是綁的那個、金鑰還在。
    後台關掉或換了帳號，舊綁定就不再推（userId 換了帳號也推不到）。"""
    if line_clients is None:
        return None
    current = await line_parent.parent_account_key(db, line_clients.settings, visit_request.campus_key)
    if current is None or not line_clients.has(current):
        return None
    return await line_parent.active_link(db, visit_request.id, current)


async def _forget_old_email(db: AsyncSession, outbox_message_id: uuid.UUID, payload: dict) -> None:
    await db.execute(
        update(OutboxMessage)
        .where(OutboxMessage.id == outbox_message_id)
        .values(payload=without_old_email(payload))
        .execution_options(synchronize_session="fetch")
    )


async def _dispatch_email_changed_notice(
    db: AsyncSession,
    *,
    outbox_message_id: uuid.UUID,
    payload: dict,
    adapter: EmailAdapter | None,
    created_at: datetime | None,
) -> bool:
    """家長改了 Email，寄一封通知到舊信箱（2026-10-22 資安稽核）。不適用（沒設定寄信、太舊、
    案件已匿名化或不在）回傳 False；寄出或略過都把舊信箱從 payload 拿掉，失敗重試才需要它。"""
    recipient_key = f"parent_old_email:{outbox_message_id}"
    # 先看寄過沒：寄出後 ack 前程序中斷、租約過期被重新認領時，payload 已經沒有舊信箱，
    # 要回 True（標 sent），不能落到下面當成不適用標 skipped。
    if await _already_delivered(db, outbox_message_id, "email", recipient_key):
        await _forget_old_email(db, outbox_message_id, payload)
        await db.commit()
        return True
    old_email = payload.get("old_email")
    visit_request = await _load_visit_request(db, payload.get("receipt_id"))
    stale = created_at is not None and datetime.now(timezone.utc) - created_at > EXTERNAL_DELIVERY_STALE_AFTER
    if (
        adapter is None
        or stale
        or not isinstance(old_email, str)
        or not old_email
        or visit_request is None
        or visit_request.anonymized_at is not None
    ):
        await _forget_old_email(db, outbox_message_id, payload)
        return False
    slot = visit_request.slot
    profile = await content_service.published_payload(db, "campus_profile", visit_request.campus_key) or {}
    subject, body = build_email_changed_notice(
        campus_name=await _campus_name(db, visit_request.campus_key),
        slot_date=slot.slot_date if slot else None,
        start_time=slot.start_time if slot else None,
        campus_phone=str(profile.get("phone") or "").strip() or None,
    )
    await db.commit()
    await asyncio.to_thread(
        send_email,
        adapter,
        to=_header_safe(old_email),
        subject=_header_safe(subject),
        body=body,
        idempotency_key=outbox_idempotency_key(outbox_message_id, old_email),
    )
    _record_delivery(db, outbox_message_id, "email", recipient_key)
    await _forget_old_email(db, outbox_message_id, payload)
    await db.commit()
    return True


def push_slot_text(slot: VisitSlot | _PreviousSlot) -> str:
    """手機通知用的場次時間：11/8（六）10:00（台北時間；場次的日期與開始時間本來就是園所當地時間）。"""
    day = slot.slot_date
    return f"{day.month}/{day.day}（{_WEEKDAYS[day.weekday()]}）{slot.start_time:%H:%M}"


async def push_visit_content(db: AsyncSession, *, kind: str, campus_key: str, payload: dict) -> dict:
    """手機通知的內容：標題、校名與參觀時間、點開要去的後台頁。**不放家長姓名、電話、Email**
    （鎖定畫面看得到）；案件已匿名化或讀不到場次就只寫校名。url 與 tag 一律用資料庫裡查到的案件 id
    組，不直接信 payload 裡的字串。"""
    campus_name = await _campus_name(db, campus_key)
    visit_request = await _load_visit_request(db, payload.get("receipt_id"))
    body = campus_name
    if visit_request is not None and visit_request.anonymized_at is None and visit_request.slot is not None:
        body = f"{campus_name}｜{push_slot_text(visit_request.slot)}"
    if visit_request is None:
        return {"title": notification_label(kind, payload), "body": body, "url": "/admin/visit-requests", "tag": f"{kind}-{campus_key}"}
    return {
        "title": notification_label(kind, payload),
        "body": body,
        "url": f"/admin/visit-requests/{visit_request.id}",
        "tag": f"visit-{visit_request.id}",
    }


async def _dispatch_push(
    db: AsyncSession,
    push: web_push.PushSender,
    *,
    outbox_message_id: uuid.UUID,
    campus_key: str,
    kind: str,
    payload: dict,
) -> None:
    """推到能處理這個校區案件的人的手機（有開啟通知的裝置）。**任何失敗都只記 warning、不丟例外**：
    手機推播不能影響站內通知、LINE、Email，也不能讓整筆 outbox 重試。至少一台裝置收到才記 delivery
    （recipient_key＝user:<id>），重試時不會再推給已經收到的人；一台都沒收到的下次重試再試。"""
    try:
        pending = [
            user
            for user in await get_notification_recipients(db, campus_key)
            if not await _already_delivered(db, outbox_message_id, "push", f"user:{user.id}")
        ]
        if not pending:
            return
        subscriptions = await web_push.subscriptions_of(db, [user.id for user in pending])
        if not subscriptions:
            return
        content = await push_visit_content(db, kind=kind, campus_key=campus_key, payload=payload)
        results = await web_push.send_all(subscriptions, content, settings=push.settings, client=push.client)
        delivered = web_push.delivered_user_ids(subscriptions, results)
        # 寫庫全部放進 savepoint：訂閱狀態（失效就刪、失敗計數）與 delivery 紀錄。撞到唯一限制
        # （兩個 worker 同時處理）或任何寫庫錯誤，只丟掉這一段，不讓整個 session 進入失敗狀態、
        # 拖累後面的 LINE 與 Email，更不會讓整筆 outbox 重試。
        async with db.begin_nested():
            await web_push.apply_results(db, subscriptions, results)
            for user in pending:
                if user.id in delivered:
                    _record_delivery(db, outbox_message_id, "push", f"user:{user.id}")
            await db.flush()
        await db.commit()
    except Exception as exc:  # noqa: BLE001 —— 任何原因都不外溢
        # 這裡刻意不 rollback：rollback 會讓 runner 手上的 OutboxMessage 實例過期，派送成功後
        # lease_service.ack() 一碰屬性就 MissingGreenlet。萬一失敗發生在 commit、session 停在失敗狀態，
        # 後面的 LINE／Email 會丟例外，由 runner 的 rollback＋refresh＋重試路徑接手（2026-11-05 審查）。
        logger.warning(
            "手機推播失敗，仍繼續其他管道：outbox=%s campus=%s error=%s",
            outbox_message_id, campus_key, type(exc).__name__,
        )


# 這幾種通知發生在「參觀當天」時，群組要 @所有人（2026-11-17）。確認、提醒不加。
MENTION_ALL_KINDS = frozenset({"visit_request_created", "visit_request_rescheduled", "visit_request_cancelled"})


async def _dispatch_line_groups(
    db: AsyncSession,
    line: line_api.LineMessagingClient,
    *,
    outbox_message_id: uuid.UUID,
    campus_key: str,
    kind: str,
    payload: dict,
    label: str,
    admin_origin: str | None,
) -> Exception | None:
    """推到這校的所有群組（校區群組＋總部群組），回傳第一個失敗（沒有就 None）。
    每個群組各自去重（recipient_key=target_id）：重試只補沒成功的群組，單一群組失敗不擋其他群組與 Email。"""
    # 即將參觀不在 `kinds` 的四種裡：只看有沒有開每日摘要（開了就由摘要取代，不逐筆推）。
    if kind == reminders.UPCOMING_VISIT_KIND:
        targets = [t for t in await targets_for(db, campus_key) if not t.digest_enabled]
    elif kind in STAFF_KINDS:
        targets = [t for t in await targets_for(db, campus_key) if kind in t.kinds]
    else:
        # 其他種類（改期申請、保留到期、逾期、區域異動等）不受 `kinds` 開關影響，照舊推給所有群組。
        targets = await targets_for(db, campus_key)
    first_error: Exception | None = None
    card: dict | None = None
    same_day = False
    campus_name = ""
    for target in targets:
        if await _already_delivered(db, outbox_message_id, "line", target.target_id):
            continue
        if card is None:
            receipt_id = payload.get("receipt_id")
            # 推播當下讀案件：家長改過稱呼就用新的，已匿名化的不帶。
            visit_request = await _load_visit_request(db, receipt_id)
            parent_name = (
                visit_request.parent_name
                if visit_request is not None and visit_request.anonymized_at is None
                else None
            )
            slot = visit_request.slot if visit_request is not None else None
            campus_name = await _campus_name(db, campus_key)
            day_is_closed = visit_request is not None and await day_closed(db, visit_request)
            card = staff_line_message(
                label,
                campus_name,
                receipt_id,
                admin_origin,
                parent_name,
                slot=slot,
                kind=kind,
                attend_buttons=(
                    visit_request is not None
                    and visit_request.status == VisitRequestStatus.CONFIRMED
                    and visit_request.slot is not None
                    and kind != "visit_request_cancelled"
                    and not day_is_closed
                ),
                party_size=visit_request.party_size if visit_request is not None else None,
                cancel_reason=visit_request.cancel_reason if visit_request is not None else None,
                previous_slot=_previous_slot(payload, slot) if kind == "visit_request_rescheduled" else None,
            )
            same_day = kind in MENTION_ALL_KINDS and slot is not None and slot.slot_date == today_local()
        messages = [card]
        if same_day and target.mention_all_same_day:
            messages.append(line_flex.mention_all_message())
        try:
            await line.push(
                target.target_id, messages, key=line_api.retry_key(outbox_message_id, target.target_id)
            )
        except (line_api.LinePushError, httpx.HTTPError) as exc:
            # LINE 失敗（月額度用完 429、token 失效 401、bot 被移出群組 400、逾時）不能擋住其他
            # 群組與 email：先處理完，最後再拋出讓整筆重試；已成功的群組由 notification_deliveries 去重。
            logger.warning(
                "LINE 推播失敗，仍繼續：outbox=%s campus=%s target=%s error=%s",
                outbox_message_id, campus_key, target.target_id, exc,
            )
            if first_error is None:
                first_error = exc
        else:
            _record_delivery(db, outbox_message_id, "line", target.target_id)
            await db.commit()
    return first_error


async def dispatch_outbox_message(
    db: AsyncSession,
    *,
    outbox_message_id: uuid.UUID,
    campus_key: str,
    kind: str,
    payload: dict,
    adapter: EmailAdapter | None,
    created_at: datetime | None = None,
    queued_at: datetime | None = None,
    line: line_api.LineMessagingClient | None = None,
    admin_origin: str | None = None,
    access_secret: str | None = None,
    push: web_push.PushSender | None = None,
    public_origin: str | None = None,
    line_clients: line_parent.LineClients | None = None,
) -> bool:
    """處理一筆 outbox 訊息：寫站內通知 → 推到員工手機（Web Push）→ 推播校區的 LINE 群組 → 寄信。
    任何一個管道或收件人失敗都讓整筆工作視為失敗，交給 worker 的重試機制
    處理，不會靜默丟失、也不假裝已送出。`line` 為 None 或這校沒有指定
    群組時略過 LINE。`push` 為 None（沒設 VAPID 金鑰）或通知種類不在 PUSH_KINDS 時略過手機推播；
    手機推播失敗只記 warning，不算失敗、不重試整筆。

    `adapter` 為 None 代表部署環境沒有設定寄信：站內通知照寫、email 這個
    管道整個略過。原本「未配置」會讓整批 outbox 停著不處理，結果後台連
    站內通知都收不到；等日後設好 SMTP，又會把累積幾個月的舊通知一次寄出。

    重試時以 notification_deliveries 逐一去重：已經成功寄出的收件人不會
    再收到第二封，站內通知也只會寫一筆——原本整筆重試會讓每一輪都多一
    則站內通知、且已收到信的人重複收信。

    `created_at` 是判斷「太舊不再推播寄信」的基準，人工重新排入的訊息由呼叫端
    傳重新排入的時間；`queued_at` 是最初排入的時間，人工重新排入也不變。定期工作產生的提醒在這裡先重新判斷是否仍然成立（改期、
    取消、已處理），不成立就什麼都不送並回傳 False，其他情況回傳 True。"""
    if kind == PARENT_EMAIL_CHANGED:
        return await _dispatch_email_changed_notice(
            db, outbox_message_id=outbox_message_id, payload=payload, adapter=adapter, created_at=created_at
        )
    if kind in PARENT_KINDS:
        return await _dispatch_parent_email(
            db,
            outbox_message_id=outbox_message_id,
            kind=kind,
            payload=payload,
            adapter=adapter,
            created_at=created_at,
            # 沒另外設官網 origin（後台與官網同一個網域）就沿用 admin_origin。
            public_origin=public_origin or admin_origin,
            access_secret=access_secret,
            line_clients=line_clients,
        )
    if kind in reminders.REMINDER_KINDS and not await reminders.still_applies(db, kind, payload):
        return False
    label = notification_label(kind, payload)
    # 停課日還沒改約的參觀：不能寫成「即將參觀」。站內通知依種類顯示固定標題，這天就不寫；
    # 後台總覽的停課待聯絡名單已列出同一筆。
    closed_reminder = kind == reminders.UPCOMING_VISIT_KIND and await _on_closed_day(db, payload)
    if closed_reminder:
        label = line_flex.DAY_CLOSED_LABEL

    if not closed_reminder and not await _already_delivered(db, outbox_message_id, "inbox", campus_key):
        db.add(
            NotificationInboxItem(
                id=uuid.uuid4(),
                campus_key=campus_key,
                kind=kind,
                payload=payload,
                created_at=datetime.now(timezone.utc),
            )
        )
        _record_delivery(db, outbox_message_id, "inbox", campus_key)
        # 立刻 commit：這是「已經發生的事實」。如果留到整筆結束才提交，
        # 後面任一收件人寄失敗導致 rollback，這則站內通知就會在下一輪
        # 重試時再寫一次。
        await db.commit()

    if created_at is not None and datetime.now(timezone.utc) - created_at > EXTERNAL_DELIVERY_STALE_AFTER:
        return True

    # 拖了很久才送的「新預約／已確認／已改期」：案件這段時間可能已經取消或參觀過，再推一則會排在「已取消」後面、
    # 看起來像又有一筆（2026-12-22，重試拉長到約 10 小時後才會遇到）。站內通知照留。
    if (
        kind in _BOOKED_KINDS
        and queued_at is not None
        and datetime.now(timezone.utc) - queued_at > _RECHECK_BOOKING_AFTER
        and not await _still_upcoming(db, payload)
    ):
        return True

    if push is not None and kind in PUSH_KINDS and push.settings.web_push_enabled:
        await _dispatch_push(
            db, push, outbox_message_id=outbox_message_id, campus_key=campus_key, kind=kind, payload=payload
        )

    line_error: Exception | None = None
    if line is not None:
        line_error = await _dispatch_line_groups(
            db,
            line,
            outbox_message_id=outbox_message_id,
            campus_key=campus_key,
            kind=kind,
            payload=payload,
            label=label,
            admin_origin=admin_origin,
        )

    email_error: Exception | None = None
    if adapter is not None:
        email_error = await _send_pending_emails(
            db,
            adapter,
            outbox_message_id=outbox_message_id,
            campus_key=campus_key,
            kind=kind,
            label=label,
            payload=payload,
            admin_origin=admin_origin,
        )
    error = most_retryable([line_error, email_error])
    if error is not None:
        raise error
    return True


async def _on_closed_day(db: AsyncSession, payload: dict) -> bool:
    visit_request = await _load_visit_request(db, payload.get("receipt_id"))
    return visit_request is not None and await day_closed(db, visit_request)


async def _still_upcoming(db: AsyncSession, payload: dict) -> bool:
    visit_request = await _load_visit_request(db, payload.get("receipt_id"))
    if visit_request is None:
        return True  # 查不到案件的舊格式通知照原本送
    slot = visit_request.slot
    started = slot is not None and slot_start_utc(slot.slot_date, slot.start_time) <= datetime.now(timezone.utc)
    return visit_request.status == VisitRequestStatus.CONFIRMED.value and not started


async def _send_pending_emails(
    db: AsyncSession,
    adapter: EmailAdapter,
    *,
    outbox_message_id: uuid.UUID,
    campus_key: str,
    kind: str,
    label: str,
    payload: dict,
    admin_origin: str | None,
) -> Exception | None:
    """寄給這校每一位收件人，回傳要回報的那個失敗（沒有就 None）。一位被拒收或逾時不擋其他人（2026-12-22）：
    原本照 Email 排序逐個寄、一失敗就中斷，重試又從同一位開始，排在後面的人到放棄為止都收不到。"""
    recipients = await get_notification_recipients(db, campus_key)
    pending = [
        user for user in recipients
        if not await _already_delivered(db, outbox_message_id, "email", user.email)
    ]
    if not pending:
        return None
    subject, body = await email_content(
        db,
        label=label,
        campus_key=campus_key,
        receipt_id=payload.get("receipt_id"),
        admin_origin=admin_origin,
        kind=kind,
        payload=payload,
    )
    errors: list[Exception] = []
    for user_id, email in [(user.id, user.email) for user in pending]:
        # SMTP 是阻塞 I/O（連線逾時 20 秒）。定期工作跑在 API 的 event loop
        # 上，直接呼叫會讓這段期間所有請求一起卡住。
        try:
            await asyncio.to_thread(
                send_email,
                adapter,
                to=_header_safe(email),
                subject=_header_safe(subject),
                body=body,
                idempotency_key=outbox_idempotency_key(outbox_message_id, email),
            )
        except Exception as exc:  # noqa: BLE001 —— 寄信伺服器的例外種類很多，任何一種都只算這一位失敗
            logger.warning(
                "通知信寄給一位收件人失敗，仍繼續其他人：outbox=%s user=%s error=%s",
                outbox_message_id, user_id, type(exc).__name__,
            )
            errors.append(exc)
            # 連兩位都逾時多半是伺服器整個沒回應：不必讓其他人也各等 20 秒，下一輪再試。
            if len([error for error in errors if isinstance(error, (TimeoutError, httpx.TimeoutException))]) >= 2:
                break
            continue
        # 寄成功才記，而且立刻 commit——信已經寄出去了，這個事實不能被
        # 後面其他收件人的失敗回滾掉，否則這個人下一輪會再收一封。
        _record_delivery(db, outbox_message_id, "email", email)
        await db.commit()
    return most_retryable(errors)

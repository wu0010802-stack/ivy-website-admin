"""寄給家長的預約確認信（純文字）。只放預約內容與修改連結，不放孩子生日、
完整電話、提問內容。"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, time

from app.booking.outbox import (
    PARENT_EMAIL_CHANGED,
    PARENT_VISIT_BOOKED,
    PARENT_VISIT_CANCELLED,
    PARENT_VISIT_CHANGED,
    PARENT_VISIT_DAY_CLOSED,
    PARENT_VISIT_REMINDER,
)
from app.common.timezones import OPERATING_TZ

_WEEKDAYS = "一二三四五六日"
_TITLES = {
    PARENT_VISIT_BOOKED: "參觀預約成功",
    PARENT_VISIT_CHANGED: "參觀預約已變更",
    PARENT_VISIT_CANCELLED: "參觀預約已取消",
    PARENT_VISIT_DAY_CLOSED: "參觀日停課，請改約時間",
    PARENT_VISIT_REMINDER: "參觀提醒",
    PARENT_EMAIL_CHANGED: "參觀預約的聯絡 Email 已變更",
}


def session_label(start: time) -> str:
    return f"{'上午場' if start.hour < 12 else '下午場'} {start:%H:%M}"


def visit_when(slot_date: date, start: time) -> str:
    return f"{slot_date:%m/%d}（{_WEEKDAYS[slot_date.weekday()]}）{session_label(start)}"


def _deadline_text(deadline: datetime) -> str:
    local = deadline.astimezone(OPERATING_TZ)
    return f"{local:%m/%d}（{_WEEKDAYS[local.weekday()]}）{local:%H:%M}"


@dataclass(frozen=True)
class ParentEmail:
    kind: str
    campus_name: str
    salutation: str
    slot_date: date | None
    start_time: time | None
    end_time: time | None
    party_size: int | None
    campus_address: str | None
    campus_phone: str | None
    manage_url: str | None
    change_deadline: datetime | None
    cancel_reason: str | None
    rebook_url: str | None
    # 停課通知的原因（園方填給家長看的，例如「颱風停班停課」）；其他種類為 None。
    closure_reason: str | None = None
    # 參觀提醒寫「明天」或「今天」（寄出當下的台北日期，規格 R8）；其他種類為 None。
    day_word: str | None = None
    # 寄件當下那天停課（parent_policy.day_closed）：預約成功／已變更信改寫成停課內容。
    day_closed: bool = False
    # 寄件當下已過線上修改期限：預約成功／已變更信不寫截止時間、請家長來電。
    change_window_passed: bool = False
    # 園所的地圖網址（後台填的地圖網址，沒填就用地址組 Google 地圖搜尋）；LINE 卡片的「導航到園所」用（2026-11-25）。
    campus_map_url: str | None = None
    # 家長能不能自己在線上改場次（該校是自選場次，同 access_service.validate_parent_reschedule）。不能就請家長
    # 來電改時間，不附重新預約網址；連結仍可改資料或取消。
    can_reschedule: bool = True
    # 「已變更」信改了什麼（booking.outbox.enqueue_parent_email 的 change）；舊格式的通知都沒有，照一般說法寫。
    previous_date: date | None = None
    previous_start: time | None = None
    previous_end: time | None = None
    details_changed: bool = False
    new_link: bool = False


@dataclass(frozen=True)
class ParentNotice:
    """家長通知的內容，Email 與 LINE 共用（2026-11-16 起家長可以改用 LINE 收，
    docs/specs/2026-11-16-line-integrations-design.md §5）。Email 照原本的純文字排版，
    LINE 排成卡片：標題、開頭、明細、一句說明加一顆按鈕。"""

    subject: str
    title: str
    intro: str
    details: list[tuple[str, str]]
    # 連結段落：note 是說明（Email 版接著放網址）、url 是按鈕要開的網址（沒有就只有說明）。
    note: str
    url: str | None
    button: str | None
    # 網址是修改連結（含 token）：Email 版加一句「請勿把這個連結轉給他人」。
    private_link: bool
    campus_phone: str | None
    # Email 版把網址接在說明同一行（取消信的重新預約網址）。
    inline_url: bool = False
    # LINE 卡片的「導航到園所」（2026-11-25）：預約成功、已變更、參觀提醒才有；取消與停課內容沒有。Email 不用。
    map_url: str | None = None


def _new_link_text(mail: ParentEmail) -> str:
    if not mail.new_link:
        return ""
    return "這是新的修改連結，先前的已失效。" if mail.manage_url else "先前的修改連結已失效。"


def _changed_wording(mail: ParentEmail) -> tuple[str, str]:
    """「已變更」信的標題與開頭：改期、只改資料、只換連結各寫各的；不知道改了什麼就用一般說法。"""
    link = _new_link_text(mail)
    if mail.previous_date and mail.previous_start:
        return "參觀時間已改", f"您的參觀時間已改，以下是最新內容。{link}"
    if mail.details_changed:
        return "參觀預約資料已更新", f"您的預約資料已更新，參觀時間不變。{link}"
    if mail.new_link:
        return "參觀預約的修改連結已更新", f"{link}參觀時間不變。"
    return _TITLES[PARENT_VISIT_CHANGED], "您的參觀預約已更新，以下是最新內容。"


def _when_with_span(day: date, start: time, end: time | None) -> str:
    return visit_when(day, start) + (f"（{start:%H:%M}–{end:%H:%M}）" if end else "")


def parent_notice(mail: ParentEmail) -> ParentNotice:
    # 「請來電 07-…」；沒有電話就「請來電洽詢」。
    call = f"請來電 {mail.campus_phone}" if mail.campus_phone else "請來電洽詢"
    short_name = mail.campus_name[:-1] if mail.campus_name.endswith("校") else mail.campus_name
    when = visit_when(mail.slot_date, mail.start_time) if mail.slot_date and mail.start_time else None
    day = f"{mail.day_word} " if mail.kind == PARENT_VISIT_REMINDER and mail.day_word else ""
    # 停課日的預約成功／已變更信（停課後家長改資料、園方重寄或換連結）不能寫成照常參觀，
    # 標題、開頭與連結段落都比照停課通知（2026-10-20 稽核）。
    closed_notice = mail.kind == PARENT_VISIT_DAY_CLOSED or (
        mail.day_closed and mail.kind in (PARENT_VISIT_BOOKED, PARENT_VISIT_CHANGED)
    )
    if closed_notice:
        title = _TITLES[PARENT_VISIT_DAY_CLOSED] if mail.can_reschedule else "參觀日停課，請來電改約"
    elif mail.kind == PARENT_VISIT_CHANGED:
        title = _changed_wording(mail)[0]
    else:
        title = _TITLES[mail.kind]
    subject = f"【常春藤{short_name}】{title}" + (f"：{day}{when}" if when else "")
    closed_text = f"常春藤{mail.campus_name}這天停課，原本約好的參觀無法進行，很抱歉。"

    if mail.kind == PARENT_VISIT_DAY_CLOSED:
        because = f"因{mail.closure_reason}，" if mail.closure_reason else ""
        intro = f"{because}{closed_text}"
    elif closed_notice and mail.kind == PARENT_VISIT_CHANGED:
        intro = f"您的參觀預約已更新。{_new_link_text(mail)}{closed_text}"
    elif closed_notice:
        intro = closed_text
    elif mail.kind == PARENT_VISIT_BOOKED:
        intro = f"您已完成常春藤{mail.campus_name}的參觀預約，期待與您見面。"
    elif mail.kind == PARENT_VISIT_CHANGED:
        intro = _changed_wording(mail)[1]
    elif mail.kind == PARENT_VISIT_REMINDER:
        intro = f"提醒您，{day}{when} 在常春藤{mail.campus_name}參觀。" if when else f"提醒您，記得到常春藤{mail.campus_name}參觀。"
    elif mail.cancel_reason == "parent":
        # 家長自己在線上取消，或來電請園方取消，都是這一句。
        intro = "已依您的要求取消這次參觀預約。"
    elif mail.cancel_reason == "staff":
        intro = "園方已取消這次參觀預約，如有疑問請來電洽詢。"
    else:
        intro = "這次參觀預約已取消。"

    details = [("校區", mail.campus_name)]
    if when:
        now_at = _when_with_span(mail.slot_date, mail.start_time, mail.end_time)
        if mail.kind == PARENT_VISIT_CHANGED and not closed_notice and mail.previous_date and mail.previous_start:
            details.append(("原本", _when_with_span(mail.previous_date, mail.previous_start, mail.previous_end)))
            details.append(("改為", now_at))
        else:
            details.append(("日期與場次", now_at))
    if mail.party_size:
        details.append(("參觀人數", f"{mail.party_size} 位"))
    if mail.campus_address:
        details.append(("地址", mail.campus_address))
    if mail.campus_phone:
        details.append(("電話", mail.campus_phone))

    url: str | None = None
    button: str | None = None
    private_link = False
    inline_url = False
    if mail.kind == PARENT_VISIT_CANCELLED:
        if mail.rebook_url and mail.can_reschedule:
            note, url, button, inline_url = "想再預約參觀，請到：", mail.rebook_url, "重新預約參觀", True
        else:
            note = "想再預約參觀，歡迎來電洽詢。"
    elif closed_notice:
        # 停課日沒有線上修改期限（parent_policy.day_closed），不寫截止時間。
        if mail.manage_url and not mail.can_reschedule:
            note = f"要改約其他時間，{call}。要取消這次預約，請開啟這個連結："
            url, button, private_link = mail.manage_url, "取消預約", True
        elif mail.manage_url:
            note, url, button, private_link = "請開啟這個連結改約其他時間，或取消這次預約：", mail.manage_url, "改約或取消", True
        else:
            note = "請來電改約其他時間，或告訴我們要取消這次預約。"
    elif mail.kind == PARENT_VISIT_REMINDER:
        # 提醒時多半已過線上修改期限（預設參觀前 24 小時）：期限內才附連結，否則請家長來電（規格 R7）。
        if mail.manage_url and mail.change_deadline and not mail.can_reschedule:
            note = f"要改時間，{call}。要修改資料或取消，請在 {_deadline_text(mail.change_deadline)} 前使用這個連結："
            url, button, private_link = mail.manage_url, "修改資料或取消", True
        elif mail.manage_url and mail.change_deadline:
            note = f"要改期或取消，請在 {_deadline_text(mail.change_deadline)} 前使用這個連結："
            url, button, private_link = mail.manage_url, "改期或取消", True
        else:
            note = f"要改期或取消，{call}。"
    elif mail.change_window_passed:
        # 最短提前時間可以短於修改期限：送出當下期限就過了，不寫已過的截止時間（2026-10-20 稽核）。
        note = f"已過線上修改期限，要改時間或取消，{call}。"
    elif mail.manage_url:
        deadline = f"（{_deadline_text(mail.change_deadline)}前可以線上修改）" if mail.change_deadline else ""
        if mail.can_reschedule:
            note, button = f"要改時間、修改資料或取消，請開啟這個連結{deadline}：", "修改或取消預約"
        else:
            note = f"要改時間，{call}。要修改資料或取消，請開啟這個連結{deadline}："
            button = "修改資料或取消"
        url, private_link = mail.manage_url, True
    else:
        # 沒有有效的修改連結（例如園方撤銷了）：完成頁與舊信上的是同一條，也不能用。
        note = f"要改時間或取消，{call}。"
    return ParentNotice(
        subject=subject,
        title=title,
        intro=intro,
        details=details,
        note=note,
        url=url,
        button=button,
        private_link=private_link,
        campus_phone=mail.campus_phone,
        inline_url=inline_url,
        map_url=(
            mail.campus_map_url
            if mail.kind in (PARENT_VISIT_BOOKED, PARENT_VISIT_CHANGED, PARENT_VISIT_REMINDER) and not closed_notice
            else None
        ),
    )


def build_parent_email(mail: ParentEmail) -> tuple[str, str]:
    notice = parent_notice(mail)
    lines = [f"{mail.salutation}您好：", "", notice.intro, ""]
    lines += [f"{label}：{value}" for label, value in notice.details]
    lines.append("")
    if notice.url and notice.inline_url:
        lines.append(f"{notice.note}{notice.url}")
    else:
        lines.append(notice.note)
    if notice.url and not notice.inline_url:
        lines.append(notice.url)
        if notice.private_link:
            lines.append("請勿把這個連結轉給他人。")
    lines += ["", "這封信由系統自動寄出，請勿直接回覆。"]
    return notice.subject, "\n".join(lines)


def build_email_changed_notice(
    *, campus_name: str, slot_date: date | None, start_time: time | None, campus_phone: str | None
) -> tuple[str, str]:
    """寄到舊信箱的 Email 變更通知（2026-10-22 資安稽核）。收件人已經不是這筆預約的聯絡人：
    不稱呼姓名（可能已被改掉）、不附修改連結、不寫新信箱，只說哪一校哪一場、不是本人就來電。"""
    short_name = campus_name[:-1] if campus_name.endswith("校") else campus_name
    when = visit_when(slot_date, start_time) if slot_date and start_time else None
    subject = f"【常春藤{short_name}】{_TITLES[PARENT_EMAIL_CHANGED]}"
    visit = f"常春藤{campus_name}{when}的參觀預約" if when else f"常春藤{campus_name}的參觀預約"
    call = f"請盡快來電 {campus_phone} 告訴我們" if campus_phone else "請盡快來電告訴我們"
    lines = [
        "您好：",
        "",
        f"您在{visit}，聯絡 Email 剛剛改成了另一個信箱。之後的通知與修改連結都會寄到新的信箱，這個信箱不會再收到。",
        "",
        f"如果這不是您本人的操作，{call}。",
        "",
        "這封信由系統自動寄出，請勿直接回覆。",
    ]
    return subject, "\n".join(lines)

"""停課日還沒改約的參觀：園方提醒、群組名單不寫成照常參觀，也不能從群組標記到場（2027-01-01 稽核）。"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update

from app.booking.models import OutboxMessage, VisitException, VisitRequest, VisitSlot
from app.common.timezones import today_local
from app.notifications import line_flex
from app.notifications import line_group_actions as actions
from app.notifications.line import LineMessagingClient
from app.notifications.models import NotificationInboxItem
from app.workers.runner import process_outbox_batch
from tests.conftest import book_slot
from tests.test_line_group_attend import (
    _case, _groups, _last, _last_texts, _ok, _postback, _postback_datas, _press, _status,
)
from tests.test_line_group_digest import _at, _carousel, _digest, _world
from tests.test_line_integrations_20261116 import fake_line as parent_fake_line  # noqa: F401
from tests.test_line_notifications import GROUP, OTHER_GROUP, TOKEN, fake_line, line_app  # noqa: F401
from tests.test_line_notifications import FakeLine as GroupLine
from tests.test_notification_retry_reminders import _route_line_to_group

LABEL = "停課，尚未改約"


async def _close_days(db, campus: str = "yihua") -> None:
    """把這校所有場次的那些天設成停課（場次關閉＋休假日）。"""
    days = set(await db.scalars(select(VisitSlot.slot_date).where(VisitSlot.campus_key == campus)))
    await db.execute(update(VisitSlot).where(VisitSlot.campus_key == campus).values(closed=True))
    for day in days:
        db.add(VisitException(
            id=uuid.uuid4(), campus_key=campus, exception_date=day, reason="颱風停班停課", created_at=datetime.now(timezone.utc)
        ))
    await db.commit()


async def test_digest_of_a_closed_day_is_rewritten_without_attend_buttons(line_app, fake_line):  # noqa: F811
    await _world(line_app, yihua=2, minghua=1)
    async with line_app.state.session_factory() as db:
        await _close_days(db)
    assert await _digest(line_app, fake_line, _at(8)) == 2
    by_group = {push["body"]["to"]: push for push in fake_line.pushes}

    own = by_group[GROUP]
    assert "今日停課，還有 2 組家長未改約" in own["body"]["messages"][0]["altText"]
    assert all(LABEL in json.dumps(bubble, ensure_ascii=False) for bubble in _carousel(own)[1:])
    assert _postback_datas(own["body"]) == []

    # 總部群組：明華照常，只有義華的標停課、沒有按鈕。
    hq = by_group[OTHER_GROUP]
    assert "今日參觀" in hq["body"]["messages"][0]["altText"]
    for bubble in _carousel(hq)[1:]:
        text = json.dumps(bubble, ensure_ascii=False)
        assert (LABEL in text) is ("義華" in text)
        assert bool(_postback_datas(bubble)) is ("明華" in text)
    assert "停課未改約" in json.dumps(_carousel(hq)[0], ensure_ascii=False)


@pytest.mark.parametrize("text", ["今天參觀", "本週參觀", "待標記"])
async def test_group_commands_mark_closed_days(app, admin_client, public_client, parent_fake_line, booking_consent, text):  # noqa: F811
    await _groups(app)
    await _case(app, admin_client, public_client)
    async with app.state.session_factory() as db:
        await _close_days(db)
    event = _postback(None) | {"type": "message", "message": {"type": "text", "id": "1", "text": text}}
    await _press(app, event)
    message = json.dumps(_last(parent_fake_line), ensure_ascii=False)
    assert LABEL in message and _postback_datas(_last(parent_fake_line)) == []
    if text == "今天參觀":
        assert "今日停課，還有 1 組家長未改約" in message


@pytest.mark.parametrize("days_ago", [0, 1])
async def test_buttons_of_old_cards_cannot_mark_a_closed_day(
    app, admin_client, public_client, parent_fake_line, booking_consent, days_ago  # noqa: F811
):
    await _groups(app)
    receipt = await _case(app, admin_client, public_client)
    async with app.state.session_factory() as db:
        await db.execute(update(VisitSlot).values(slot_date=today_local() - timedelta(days=days_ago)))
        await db.commit()
        await _close_days(db)
    for data in (
        actions.encode(actions.ATTEND_ASK, receipt),
        actions.encode(actions.NOSHOW_ASK, receipt),
        _ok(app, actions.ATTEND_OK, receipt),
        _ok(app, actions.NOSHOW_OK, receipt),
    ):
        await _press(app, _postback(data))
        assert _last_texts(parent_fake_line) == [actions.DAY_CLOSED_REPLY], data
        assert await _status(app, receipt) == "confirmed"


async def test_manually_closed_slot_without_a_holiday_can_still_be_marked(
    app, admin_client, public_client, parent_fake_line, booking_consent  # noqa: F811
):
    """只是「停止申請」、沒有設休假：參觀照常，按鈕照舊。"""
    await _groups(app)
    receipt = await _case(app, admin_client, public_client)
    async with app.state.session_factory() as db:
        await db.execute(update(VisitSlot).values(closed=True))
        await db.commit()
    await _press(app, _postback(_ok(app, actions.ATTEND_OK, receipt)))
    assert await _status(app, receipt) == "completed"


@pytest.mark.parametrize("closed", [True, False])
async def test_upcoming_reminder_of_a_closed_day(
    app, admin_client, public_client, db_session, recording_mail_adapter, booking_consent, closed
):
    booked = await book_slot(admin_client, public_client, days_ahead=1)
    await db_session.execute(update(OutboxMessage).values(status="sent"))
    now = datetime.now(timezone.utc)
    db_session.add(OutboxMessage(
        id=uuid.uuid4(), visit_request_id=uuid.UUID(booked["receipt_id"]), kind="visit_upcoming",
        payload={"campus_key": "yihua", "receipt_id": booked["receipt_id"], "slot_id": booked["slot_id"]},
        created_at=now, next_attempt_at=now,
    ))
    await db_session.commit()
    await _route_line_to_group(db_session)
    await db_session.execute(update(VisitRequest).values(party_size=2))
    await db_session.commit()
    # 預設開著每日摘要的群組不逐筆推；關掉才會收到這張卡。
    from app.notifications.line_group_settings import GROUP_KINDS
    from app.notifications.models import LineGroupSetting

    db_session.add(LineGroupSetting(target_id=GROUP, kinds=list(GROUP_KINDS), digest_enabled=False, updated_at=now))
    await db_session.commit()
    if closed:
        await _close_days(db_session)

    fake = GroupLine()
    line = LineMessagingClient(TOKEN, transport=fake.transport())
    try:
        result = await process_outbox_batch(db_session, recording_mail_adapter, limit=10, line=line, admin_origin="https://ivy.example")
    finally:
        await line.aclose()

    assert result["sent"] == 1
    (mail,) = recording_mail_adapter.sent
    card = json.dumps(fake.pushes[0]["body"], ensure_ascii=False)
    inbox = list(await db_session.scalars(select(NotificationInboxItem.kind)))
    if closed:
        assert LABEL in mail["subject"] and "即將參觀" not in mail["subject"] + mail["body"]
        assert "請聯絡家長" in mail["body"]
        assert LABEL in card and "即將參觀" not in card and _postback_datas(fake.pushes[0]["body"]) == []
        assert inbox == []
    else:
        assert "即將參觀" in mail["subject"] and "即將參觀" in card
        assert len(_postback_datas(fake.pushes[0]["body"])) == 2
        assert inbox == ["visit_upcoming"]


def test_closed_label_is_shared():
    assert line_flex.DAY_CLOSED_LABEL == LABEL

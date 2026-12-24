"""官網預約「已到場」自動建立招生訪視與補建（規格 6.1；R01；Review Focus 1、2）。
2026-10-05 拿掉「官網預約」分頁與 /admin/admissions/arrivals，補建只剩預約明細。"""

from __future__ import annotations

import csv
import io
import re
import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import event, select, update
from sqlalchemy.exc import IntegrityError

from app.admissions import academic, booking_link, constants, records
from app.admissions.models import RecruitmentEventLog, RecruitmentVisit
from app.auth import permissions
from app.auth.models import Role
from app.booking.export_labels import EXPORT_HEADERS
from app.booking.models import VisitRequest
from app.common.timezones import today_local
from app.operations.models import AuditLogEntry
from tests.admissions_helpers import (  # noqa: F401
    ADMISSIONS,
    API,
    complete,
    reception_yihua_client,
    started_booking,
)
from app.main import create_app
from tests.conftest import _logged_in_client, _test_settings, book_slot, create_slot, legacy_request, open_manage
from tests.slot_helpers import move_slot_to_day

pytestmark = pytest.mark.usefixtures("booking_consent")

LABELS_TS = Path(__file__).resolve().parents[2] / "admin" / "src" / "api" / "labels.ts"


async def _visits_for(db_session, visit_request_id) -> list[RecruitmentVisit]:
    result = await db_session.execute(
        select(RecruitmentVisit)
        .where(RecruitmentVisit.visit_request_id == uuid.UUID(str(visit_request_id)))
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def _audit(db_session, action: str) -> list[dict]:
    result = await db_session.execute(
        select(AuditLogEntry).where(AuditLogEntry.action == action).order_by(AuditLogEntry.created_at)
    )
    return [entry.metadata_json for entry in result.scalars()]


def _request(**overrides) -> SimpleNamespace:
    values = {
        "child_name": "王小明",
        "child_birthdate": date(2023, 3, 2),
        "phone": "0912345678",
        "parent_name": "王媽媽",
        "referral_sources": ["facebook", "friends_family"],
        "questions": "午睡怎麼安排？",
        "expected_start": None,
    }
    values.update(overrides)
    return SimpleNamespace(**values)


def test_fields_from_visit_request_maps_spec_fields():
    """規格 6.1 第 1 點的欄位對應。"""
    fields = booking_link.fields_from_visit_request(_request(), today=date(2026, 9, 8), slot_date=date(2026, 9, 5))
    assert fields == {
        "visit_date": date(2026, 9, 5),
        "child_name": "王小明",
        "birthday": date(2023, 3, 2),
        "grade": "小班",
        "phone": "0912345678",
        "contact_name": "王媽媽",
        "source": "Facebook、親友介紹",
        "notes": "家長想了解：午睡怎麼安排？",
        "target_school_year": 115,
        "target_semester": 1,
    }


def test_fields_from_visit_request_truncates_and_defaults():
    """Review Focus 1 的純函式部分：超長截斷、缺值用預設，不丟例外。"""
    long = booking_link.fields_from_visit_request(
        _request(
            child_name="王" * 64,
            parent_name="陳" * 64,
            referral_sources=list(booking_link.REFERRAL_SOURCE_TEXT),
            questions="問" * 1000,
        ),
        today=date(2026, 9, 8),
    )
    assert (len(long["child_name"]), len(long["contact_name"])) == (constants.LEN_CHILD_NAME, constants.LEN_CONTACT)
    every = "親友介紹、哥哥姊姊讀過或正在讀、住附近／路過看到、傳單／DM、網路上看到、其他、Facebook、Google 評論、媽媽社團"
    assert long["source"] == every[: constants.LEN_SOURCE]
    assert len(long["source"]) <= constants.LEN_SOURCE
    assert long["notes"] == booking_link.NOTES_PREFIX + "問" * 1000
    assert long["visit_date"] == date(2026, 9, 8)  # 沒有場次：確認當天
    empty = booking_link.fields_from_visit_request(
        _request(child_name=None, child_birthdate=None, referral_sources=[], questions="   "), today=date(2026, 9, 8)
    )
    assert (empty["child_name"], empty["birthday"], empty["grade"], empty["source"], empty["notes"]) == (
        constants.MISSING_CHILD_NAME, None, None, None, None,
    )
    too_young = booking_link.fields_from_visit_request(_request(child_birthdate=date(2025, 1, 1)), today=date(2026, 9, 8))
    assert too_young["grade"] is None


@pytest.mark.parametrize(
    ("today", "term", "grade"),
    [
        (date(2026, 7, 31), (114, 2), "幼幼班"),
        (date(2026, 8, 1), (115, 1), "小班"),
        (date(2027, 1, 31), (115, 1), "小班"),
        (date(2027, 2, 1), (115, 2), "小班"),
    ],
)
def test_target_term_follows_confirmation_date(today, term, grade):
    """Review Focus 2：確認到場當天的台北學期；年級依那個學年換算。"""
    fields = booking_link.fields_from_visit_request(_request(child_birthdate=date(2023, 9, 1)), today=today)
    assert (fields["target_school_year"], fields["target_semester"]) == term
    assert fields["grade"] == grade


@pytest.mark.parametrize(
    ("expected_start", "today", "slot_date", "term"),
    [
        # 選了學期：就是那個學期，不看今天與參觀日。
        ("116-1", date(2027, 2, 1), date(2027, 1, 31), (116, 1)),
        # 盡快：參觀日所在學期（參觀日 1/31 仍是上學期，今天 2/1 已是下學期）。
        ("asap", date(2027, 2, 1), date(2027, 1, 31), (115, 1)),
        ("asap", date(2027, 2, 1), date(2027, 2, 1), (115, 2)),
        # 沒填、還不確定：今天所在學期（參觀日 1/31、今天 2/1 時兩者不同）。
        (None, date(2027, 2, 1), date(2027, 1, 31), (115, 2)),
        ("unsure", date(2027, 2, 1), date(2027, 1, 31), (115, 2)),
        # 選的學期比參觀日所在學期早：用參觀日所在學期。
        ("115-1", date(2027, 2, 1), date(2027, 2, 1), (115, 2)),
        ("110-1", date(2026, 9, 8), date(2026, 9, 5), (115, 1)),
        # 選的學期剛好是參觀日所在學期：照選的。
        ("115-1", date(2027, 2, 1), date(2027, 1, 31), (115, 1)),
        # 沒有場次（舊案）：參觀日用 today。
        ("asap", date(2027, 2, 1), None, (115, 2)),
    ],
)
def test_target_term_follows_the_expected_start(expected_start, today, slot_date, term):
    """2026-10-15 規格 X4：選的學期、盡快、沒填或還不確定、選的學期比參觀日還早，四種情況的入學學期。"""
    fields = booking_link.fields_from_visit_request(
        _request(expected_start=expected_start), today=today, slot_date=slot_date
    )
    assert (fields["target_school_year"], fields["target_semester"]) == term


@pytest.mark.parametrize(
    ("birthday", "expected_start", "grade"),
    [
        # 今天 2026-12-22 是 115 學年。2023-10-01 生：115 學年幼幼班、116 學年小班。
        (date(2023, 10, 1), None, "幼幼班"),
        (date(2023, 10, 1), "asap", "幼幼班"),
        (date(2023, 10, 1), "115-2", "幼幼班"),
        (date(2023, 10, 1), "116-1", "小班"),
        (date(2023, 10, 1), "117-1", "中班"),
        # 現在還不到讀幼幼班的年紀，116 學年才讀：不能是空的。
        (date(2024, 10, 1), "116-1", "幼幼班"),
        # 選的那一年已經上小學：不強帶。
        (date(2021, 10, 1), "117-1", None),
    ],
)
def test_grade_follows_the_target_school_year(birthday, expected_start, grade):
    """2026-12-22：年級依入學那一年換算（同後台手動新增、11-14 缺額規格 §6），不是到場當天的學年。"""
    fields = booking_link.fields_from_visit_request(
        _request(child_birthdate=birthday, expected_start=expected_start),
        today=date(2026, 12, 22), slot_date=date(2026, 12, 21),
    )
    assert fields["grade"] == grade
    assert fields["grade"] == academic.grade_for_birthday(birthday, fields["target_school_year"])


def test_unrecognised_expected_start_falls_back_to_the_current_term():
    """計畫裁定 P5：建立訪視不丟資料檢查例外（標記已到場會整筆回滾）；資料庫 CHECK 已擋掉不合法值，這只是保險。"""
    fields = booking_link.fields_from_visit_request(
        _request(expected_start="soon"), today=date(2027, 2, 1), slot_date=date(2027, 1, 31)
    )
    assert (fields["target_school_year"], fields["target_semester"]) == (115, 2)


def test_referral_text_matches_admin_labels():
    """後端串來源文案用的對照，與後台 REFERRAL_SOURCE_LABELS 是同一組字。"""
    line = next(
        row for row in LABELS_TS.read_text(encoding="utf-8").splitlines()
        if row.startswith("export const REFERRAL_SOURCE_LABELS")
    )
    assert dict(re.findall(r"(\w+): '([^']+)'", line.split("=", 1)[1])) == booking_link.REFERRAL_SOURCE_TEXT


@pytest.mark.asyncio
async def test_completion_creates_exactly_one_visit_and_rebuild_returns_it(admin_client, public_client, db_session):
    """R01：標記已到場建立一筆、欄位依規格 6.1；重複標記與補建都不會多一筆；刪掉後可以再補建。"""
    booking = await started_booking(
        admin_client, public_client, db_session,
        child_name="陳小寶", child_birthdate="2022-05-02", referral_sources=["google_reviews"], questions="有沒有英文課？",
    )
    done = await complete(admin_client, booking["id"])
    assert done.status_code == 200, done.text
    [visit] = await _visits_for(db_session, booking["id"])
    slot_date = today_local() - timedelta(days=1)
    school_year, semester = academic.current_term(today_local())
    assert (visit.campus_key, visit.visit_date, visit.month, visit.seq_no) == (
        "yihua", slot_date, academic.roc_month(slot_date), "1",
    )
    assert (visit.child_name, visit.birthday, visit.contact_name, visit.phone) == (
        "陳小寶", date(2022, 5, 2), "陳媽媽", booking["phone"],
    )
    assert visit.grade == academic.grade_for_birthday(date(2022, 5, 2), school_year)
    assert (visit.source, visit.notes) == ("Google 評論", "家長想了解：有沒有英文課？")
    assert (visit.target_school_year, visit.target_semester) == (school_year, semester)
    assert (visit.has_deposit, visit.enrolled, visit.version) == (False, False, 1)
    events = (
        await db_session.execute(select(RecruitmentEventLog).where(RecruitmentEventLog.recruitment_visit_id == visit.id))
    ).scalars().all()
    assert [(e.event_type, e.from_stage, e.to_stage, e.metadata_json) for e in events] == [
        ("created", None, "visited", {"origin": "visit_request", "follow_up": "none"}),
    ]
    assert events[0].actor_user_id is not None  # 按下「標記已到場」的人

    again = await complete(admin_client, booking["id"])
    assert again.status_code == 409
    rebuilt = await admin_client.post(f"{ADMISSIONS}/from-visit-request/{booking['id']}")
    assert rebuilt.status_code == 200, rebuilt.text
    assert (rebuilt.json()["id"], rebuilt.json()["has_visit_request"]) == (str(visit.id), True)
    assert len(await _visits_for(db_session, booking["id"])) == 1

    deleted = await admin_client.delete(f"{ADMISSIONS}/records/{visit.id}?expected_version=1")
    assert deleted.status_code == 204
    recreated = await admin_client.post(f"{ADMISSIONS}/from-visit-request/{booking['id']}")
    assert recreated.status_code == 200, recreated.text
    assert recreated.json()["id"] != str(visit.id) and recreated.json()["child_name"] == "陳小寶"
    assert await _audit(db_session, "recruitment_visit.create_from_booking") == [{"created": False}, {"created": True}]
    # 「標記已到場」本身照舊只記預約的稽核。
    assert len(await _audit(db_session, "visit_request.complete")) == 1


@pytest.mark.asyncio
async def test_only_completed_and_not_anonymized_requests_can_be_rebuilt(admin_client, public_client, db_session):
    """R01：已取消、未到場、還沒確認到場的預約不產生招生訪視；已匿名化的不補建（調整第 13 條）。"""
    cancelled = await started_booking(admin_client, public_client, db_session)
    assert (await admin_client.post(f"{API}/admin/visit-requests/{cancelled['id']}/cancel")).status_code == 200
    no_show = await started_booking(admin_client, public_client, db_session)
    assert (await admin_client.post(f"{API}/admin/visit-requests/{no_show['id']}/no-show")).status_code == 200
    pending = await started_booking(admin_client, public_client, db_session)
    for booking in (cancelled, no_show, pending):
        response = await admin_client.post(f"{ADMISSIONS}/from-visit-request/{booking['id']}")
        assert response.status_code == 409, response.text
        assert response.json()["detail"]["code"] == "VISIT_REQUEST_NOT_COMPLETED"
        assert await _visits_for(db_session, booking["id"]) == []

    anonymized = await legacy_request(db_session, status="completed")
    await db_session.execute(
        update(VisitRequest).where(VisitRequest.id == uuid.UUID(anonymized)).values(anonymized_at=datetime.now(timezone.utc))
    )
    await db_session.commit()
    response = await admin_client.post(f"{ADMISSIONS}/from-visit-request/{anonymized}")
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "VISIT_REQUEST_ANONYMIZED"
    assert (await admin_client.post(f"{ADMISSIONS}/from-visit-request/{uuid.uuid4()}")).status_code == 404


@pytest.mark.asyncio
async def test_completion_never_fails_on_long_or_missing_fields(admin_client, public_client, db_session):
    """Review Focus 1：孩子姓名與家長稱呼 64 字、勾滿五個得知管道、提問 500 字；
    以及什麼都沒填。照常標記成功，招生訪視欄位截斷或用預設值。"""
    full = await started_booking(
        admin_client, public_client, db_session,
        parent_name="陳" * 64, child_name="王" * 64, child_birthdate="2023-09-01",
        referral_sources=list(booking_link.REFERRAL_SOURCE_TEXT), questions="問" * 500,
    )
    bare = await started_booking(admin_client, public_client, db_session)
    for booking in (full, bare):
        response = await complete(admin_client, booking["id"])
        assert response.status_code == 200, response.text
        assert response.json()["status"] == "completed"
    [long_visit] = await _visits_for(db_session, full["id"])
    assert (long_visit.child_name, long_visit.contact_name) == ("王" * 50, "陳" * 50)
    every = "親友介紹、哥哥姊姊讀過或正在讀、住附近／路過看到、傳單／DM、網路上看到、其他、Facebook、Google 評論、媽媽社團"
    assert long_visit.source == every[: constants.LEN_SOURCE]
    assert long_visit.notes == "家長想了解：" + "問" * 500
    [bare_visit] = await _visits_for(db_session, bare["id"])
    assert (bare_visit.child_name, bare_visit.birthday, bare_visit.grade, bare_visit.source, bare_visit.notes) == (
        constants.MISSING_CHILD_NAME, None, None, None, None,
    )
    assert bare_visit.contact_name == "陳媽媽"


@pytest.mark.asyncio
async def test_database_error_rolls_back_the_whole_completion(admin_client, public_client, db_session, monkeypatch):
    """Global Constraints：不吞例外。資料庫錯誤時整個「標記已到場」回滾，不留下
    「已到場卻沒有招生訪視」的半套狀態。"""
    booking = await started_booking(admin_client, public_client, db_session)

    async def broken(*args, **kwargs):
        raise IntegrityError("INSERT INTO recruitment_visits", {}, Exception("模擬資料庫錯誤"))

    monkeypatch.setattr(records, "create_visit", broken)
    response = await complete(admin_client, booking["id"])
    assert response.status_code == 500
    assert response.json()["detail"]["code"] == "INTERNAL_ERROR"
    status = await db_session.scalar(
        select(VisitRequest.status)
        .where(VisitRequest.id == uuid.UUID(booking["id"]))
        .execution_options(populate_existing=True)
    )
    assert status == "confirmed"
    assert await _visits_for(db_session, booking["id"]) == []


@pytest.mark.asyncio
async def test_month_follows_slot_date_not_created_at(admin_client, public_client, db_session):
    """Review Focus 2：民國月份依場次日期（台北牆上日期），不依預約建立時間。"""
    booking = await started_booking(
        admin_client, public_client, db_session, slot_date=date(2025, 12, 31), starts_at=time(23, 30)
    )
    assert (await complete(admin_client, booking["id"])).status_code == 200
    [visit] = await _visits_for(db_session, booking["id"])
    assert (visit.visit_date, visit.month) == (date(2025, 12, 31), "114.12")
    created_at = await db_session.scalar(select(VisitRequest.created_at).where(VisitRequest.id == uuid.UUID(booking["id"])))
    assert academic.roc_month(today_local(created_at)) != "114.12"
    assert (visit.target_school_year, visit.target_semester) == academic.current_term(today_local())


@pytest.mark.asyncio
async def test_rebuild_permissions(admin_client, reception_yihua_client, editor_client, minghua_client, db_session):
    """補建要 booking.read＋admissions.write；他校 404（R07）。"""
    request_id = await legacy_request(db_session, status="completed")
    assert (await editor_client.post(f"{ADMISSIONS}/from-visit-request/{request_id}")).status_code == 403
    assert (await minghua_client.post(f"{ADMISSIONS}/from-visit-request/{request_id}")).status_code == 404
    created = await reception_yihua_client.post(f"{ADMISSIONS}/from-visit-request/{request_id}")
    assert created.status_code == 200, created.text
    assert created.json()["visit_request_id"] == request_id
    assert created.json()["visit_date"] == today_local().isoformat()  # 舊案沒有場次：建立當天


@pytest.mark.asyncio
async def test_admissions_disabled_skips_visit_and_hides_endpoints(admin_client, public_client, db_session):
    """F1：招生功能開關關閉（正式站預設）時，標記已到場照常、不建招生訪視；
    /admin/admissions/* 不掛路由，一律 404。"""
    booking = await started_booking(admin_client, public_client, db_session)
    request_id = await legacy_request(db_session, status="completed")
    disabled = create_app(_test_settings().model_copy(update={"admissions_enabled": False}))
    client = await _logged_in_client(disabled, "admin@ivy.example", "super-admin-password-123")
    try:
        done = await complete(client, booking["id"])
        assert done.status_code == 200, done.text
        assert done.json()["status"] == "completed"
        assert await _visits_for(db_session, booking["id"]) == []
        for method, path in (
            ("GET", f"{ADMISSIONS}/records?campus_key=yihua"),
            ("POST", f"{ADMISSIONS}/records?campus_key=yihua"),
            ("GET", f"{ADMISSIONS}/board?campus_key=yihua"),
            ("GET", f"{ADMISSIONS}/options?campus_key=yihua"),
            ("GET", f"{ADMISSIONS}/stats?campus_key=yihua"),
            ("GET", f"{ADMISSIONS}/compare?school_year=115&semester=1"),
            ("GET", f"{ADMISSIONS}/no-deposit-records?campus_key=yihua"),
            ("GET", f"{ADMISSIONS}/records/export?campus_key=yihua"),
            ("GET", f"{ADMISSIONS}/no-deposit-records/export?campus_key=yihua"),
            ("POST", f"{ADMISSIONS}/from-visit-request/{request_id}"),
        ):
            response = await client.request(method, path, json={} if method == "POST" else None)
            assert response.status_code == 404, (method, path, response.text)
    finally:
        await client.aclose()
        await disabled.state.engine.dispose()
        await disabled.state.rate_limit_engine.dispose()
    # 之後開啟：關閉期間已到場的預約可以從預約明細補建。
    rebuilt = await admin_client.post(f"{ADMISSIONS}/from-visit-request/{booking['id']}")
    assert rebuilt.status_code == 200, rebuilt.text
    assert len(await _visits_for(db_session, booking["id"])) == 1


# ---------------------------------------------------------------- 填過招生資料沒有（2026-12-22）


async def _arrived_today(db_session, admin_client, count: int) -> list[str]:
    """今天同一場、已到場的案件（還沒有招生訪視）。API 不收已開始的場次，先建明天的再改成今天。"""
    slot_id = await create_slot(admin_client, days_ahead=1, start_time="23:00:00", end_time="23:30:00", capacity=20)
    await move_slot_to_day(db_session, slot_id, today_local())
    return [
        await legacy_request(db_session, status="completed", slot_id=slot_id, parent_name=f"家長{index}")
        for index in range(count)
    ]


async def _build_visit(client, request_id: str) -> None:
    built = await client.post(f"{ADMISSIONS}/from-visit-request/{request_id}")
    assert built.status_code == 200, built.text


async def _filled(client, request_ids: list[str]) -> dict[str, list]:
    """列表、明細、總覽三處的 admissions_filled，照 request_ids 的順序。"""
    listed = {row["id"]: row["admissions_filled"] for row in (await client.get(f"{API}/admin/visit-requests")).json()}
    today = (await client.get(f"{API}/admin/dashboard")).json()["today_visit_list"]
    board = {row["id"]: row["admissions_filled"] for row in today}
    detail = {
        request_id: (await client.get(f"{API}/admin/visit-requests/{request_id}")).json()["admissions_filled"]
        for request_id in request_ids
    }
    return {name: [rows[i] for i in request_ids] for name, rows in (("list", listed), ("detail", detail), ("today", board))}


@pytest.mark.asyncio
async def test_cases_tell_whether_the_admissions_data_is_filled(admin_client, db_session):
    """null＝沒有招生訪視、false＝有但帶參觀老師與來源分類都空、true＝填了其中一欄。"""
    ids = await _arrived_today(db_session, admin_client, 4)
    for request_id in ids[1:]:
        await _build_visit(admin_client, request_id)
    for request_id, values in ((ids[2], {"tour_guide_name": "王老師"}), (ids[3], {"source_category": "self_report"})):
        await db_session.execute(
            update(RecruitmentVisit).where(RecruitmentVisit.visit_request_id == uuid.UUID(request_id)).values(**values)
        )
    await db_session.commit()

    expected = [None, False, True, True]
    assert await _filled(admin_client, ids) == {"list": expected, "detail": expected, "today": expected}


@pytest.mark.asyncio
async def test_admissions_filled_is_hidden_without_admissions_access(
    admin_client, reception_yihua_client, db_session, monkeypatch
):
    """沒有 admissions.read、或招生功能沒開：一律 null，不能從預約案件推得出招生資料。"""
    ids = await _arrived_today(db_session, admin_client, 1)
    await _build_visit(admin_client, ids[0])
    seen = {"list": [False], "detail": [False], "today": [False]}
    hidden = {"list": [None], "detail": [None], "today": [None]}
    assert await _filled(reception_yihua_client, ids) == seen

    # 目前看得到案件的角色都有 admissions.read；模擬日後把接待拿掉。
    monkeypatch.setitem(permissions._CAPABILITY_ROLES, "admissions.read", {Role.SUPER_ADMIN})
    assert await _filled(reception_yihua_client, ids) == hidden
    assert await _filled(admin_client, ids) == seen

    disabled = create_app(_test_settings().model_copy(update={"admissions_enabled": False}))
    client = await _logged_in_client(disabled, "admin@ivy.example", "super-admin-password-123")
    try:
        assert await _filled(client, ids) == hidden
    finally:
        await client.aclose()
        await disabled.state.engine.dispose()
        await disabled.state.rate_limit_engine.dispose()


@pytest.mark.asyncio
async def test_admissions_filled_is_read_in_one_query(app, admin_client, db_session):
    """列表與總覽一次查完：案件變多，查詢次數不變。"""
    statements: list[str] = []

    def _count(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    async def measure(path: str) -> int:
        statements.clear()
        event.listen(app.state.engine.sync_engine, "before_cursor_execute", _count)
        try:
            response = await admin_client.get(f"{API}{path}")
        finally:
            event.remove(app.state.engine.sync_engine, "before_cursor_execute", _count)
        assert response.status_code == 200, response.text
        return len(statements)

    paths = ("/admin/visit-requests", "/admin/dashboard")
    for request_id in await _arrived_today(db_session, admin_client, 1):
        await _build_visit(admin_client, request_id)
    before = [await measure(path) for path in paths]
    slot_id = await db_session.scalar(select(VisitRequest.slot_id).limit(1))
    for index in range(4):
        await _build_visit(
            admin_client,
            await legacy_request(db_session, status="completed", slot_id=slot_id, parent_name=f"再來{index}"),
        )
    assert [await measure(path) for path in paths] == before


@pytest.mark.asyncio
async def test_admissions_filled_stays_out_of_the_export_and_the_parent_page(admin_client, public_client):
    booked = await book_slot(admin_client, public_client)
    exported = await admin_client.get(f"{API}/admin/visit-requests/export")
    assert exported.status_code == 200
    header = next(csv.reader(io.StringIO(exported.content.decode("utf-8-sig"))))
    assert header == list(EXPORT_HEADERS)

    await open_manage(public_client, booked["manage_path"])
    me = await public_client.get(f"{API}/public/visit-manage/me")
    assert me.status_code == 200, me.text
    assert "admissions_filled" not in me.json()

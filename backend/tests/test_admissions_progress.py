"""招生進度與它用到的口徑（2026-12-23 規格 docs/specs/2026-12-23-admissions-progress-design.md）：
管道歸類、家長現在是哪一種、近 30 天、各月、各入學學期、該聯絡的、沒填的資料，以及兩個端點的權限範圍。
姓名一律虛構。"""
from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select, update

from app.admissions import completeness, constants, progress, stats
from app.admissions.booking_link import REFERRAL_SOURCE_TEXT
from app.admissions.channels import CHANNELS, OTHER, UNFILLED, channel_of, channels_of, split_source
from app.admissions.facts import VisitFact, count_happened, load_facts, recorded_day
from app.admissions.history.models import CampusTermEnrollment
from app.admissions.models import GradeIntakeTarget, RecruitmentEventLog, RecruitmentVisit
from app.admissions.roster.models import RosterStudent, RosterTierTarget
from app.admissions.waiting import contact_state, intake_passed, intake_start, waiting_state
from app.auth.models import ADMISSIONS_STATS, Role
from app.booking.models import VisitRequest, VisitSlot
from app.common.timezones import today_local
from tests.admissions_helpers import ADMISSIONS, create_record, reception_yihua_client, transition  # noqa: F401
from tests.analytics_fixtures import add_case, add_slot
from tests.roster_helpers import seed_baseline
from tests.test_admissions_stats import add_visit
from tests.test_stats_grant import _client

# 台北 2026-12-23 12:00。
NOW = datetime(2026, 12, 23, 4, 0, tzinfo=timezone.utc)
TODAY = date(2026, 12, 23)


def fact(visit_date: date = TODAY, **fields) -> VisitFact:
    values = {
        "visit_id": uuid.uuid4(), "campus_key": "yihua", "month": f"{visit_date.year - 1911}.{visit_date.month:02d}",
        "visit_date": visit_date, "grade": None, "school_year": 116, "semester": 1, "source": None, "stage": "visited",
        "has_deposit": False, "enrolled": False, "deposit_on": None, "enrolled_on": None, "withdrawn_on": None,
        "follow_up_at": None, "last_contacted_at": None,
    }
    return VisitFact(**{**values, **fields})


def deposited(visit_date: date, deposit_on: date | None, **fields) -> VisitFact:
    return fact(visit_date, stage="deposited", has_deposit=True, deposit_on=deposit_on, **fields)


def enrolled(visit_date: date, deposit_on: date | None, enrolled_on: date | None, **fields) -> VisitFact:
    return fact(visit_date, stage="enrolled", has_deposit=True, enrolled=True, deposit_on=deposit_on, enrolled_on=enrolled_on, **fields)


def withdrawn(visit_date: date, deposit_on: date | None, withdrawn_on: date, **fields) -> VisitFact:
    return fact(visit_date, stage="withdrawn", deposit_on=deposit_on, withdrawn_on=withdrawn_on, **fields)


# ---- 管道 ----


def test_channels_are_the_booking_form_options():
    """官網預約帶過來的來源一定認得：現行六個選項各自是一個管道，2026-10-03 以前的三個選項併進去。"""
    assert [text for text in REFERRAL_SOURCE_TEXT.values() if text in CHANNELS] == list(CHANNELS)
    assert {text: channel_of(text) for text in REFERRAL_SOURCE_TEXT.values() if text not in CHANNELS} == {
        "Facebook": "網路上看到", "Google 評論": "網路上看到", "媽媽社團": "親友介紹",
    }
    for text in CHANNELS:
        assert channels_of(text) == {text: [text]}, text


@pytest.mark.parametrize(("text", "channel"), [
    ("FB", "網路上看到"), ("fb 廣告", "網路上看到"), ("臉書粉專", "網路上看到"), ("IG", "網路上看到"), ("Google 評論", "網路上看到"),
    ("GOOGLE地圖", "網路上看到"), ("官網", "網路上看到"), ("line@", "網路上看到"), ("ＦＢ", "網路上看到"),
    # 兩個縮寫用「/」、空白隔開的，拿掉標點後會黏成一個字；「FB DM」是臉書私訊，不是傳單。
    ("FB/IG", "網路上看到"), ("FB IG", "網路上看到"), ("ＬＩＮＥ／ＦＢ", "網路上看到"), ("FB DM", "網路上看到"), ("fb-dm", "網路上看到"),
    ("朋友介紹", "親友介紹"), ("同事推薦", "親友介紹"), ("鄰居", "親友介紹"), ("媽媽社團", "親友介紹"), ("LINE 群組", "親友介紹"),
    # 「介紹」優先：是別人介紹的，不是自己家的孩子在讀。
    ("哥哥同學的媽媽介紹", "親友介紹"),
    ("哥哥在本園就讀", "哥哥姊姊讀過或正在讀"), ("姐姐讀大班", "哥哥姊姊讀過或正在讀"), ("舊生", "哥哥姊姊讀過或正在讀"),
    # 只寫「讀過」「就讀中」的是自己家的；寫了是朋友、鄰居的孩子在讀，就是親友。
    ("以前讀過", "哥哥姊姊讀過或正在讀"), ("就讀中", "哥哥姊姊讀過或正在讀"), ("朋友小孩就讀", "親友介紹"), ("鄰居的孩子讀過", "親友介紹"),
    ("看到傳單", "傳單／DM"), ("DM", "傳單／DM"), ("夾報", "傳單／DM"), ("臉書看到傳單", "傳單／DM"), ("路邊發的 dm", "傳單／DM"),
    ("住附近", "住附近／路過看到"), ("路過", "住附近／路過看到"), ("看到招牌", "住附近／路過看到"),
    # 認不出來的不猜；英文縮寫要整個字才算。
    ("自己來的", OTHER), ("admin", OTHER), ("fbi", OTHER), ("林太太", OTHER),
])
def test_channel_of_free_text(text, channel):
    assert channel_of(text) == channel


def test_split_source_keeps_original_text_once():
    assert split_source("親友介紹、網路上看到") == ["親友介紹", "網路上看到"]
    assert split_source(" FB ，FB; 傳單\n路過 ") == ["FB", "傳單", "路過"]
    # 選項本身有「／」，不拆。
    assert split_source("住附近／路過看到、傳單／DM") == ["住附近／路過看到", "傳單／DM"]
    assert channels_of("FB、臉書、朋友") == {"網路上看到": ["FB", "臉書"], "親友介紹": ["朋友"]}
    for empty in (None, "", "  ", "、"):
        assert channels_of(empty) == {UNFILLED: []}


# ---- 家長現在是哪一種 ----


def test_intake_start_uses_the_wanted_term_or_the_next_august():
    assert intake_start(date(2026, 12, 1), 116, 1) == date(2027, 8, 1)
    assert intake_start(date(2026, 12, 1), 115, 2) == date(2027, 2, 1)
    assert intake_start(date(2026, 12, 1), 116, None) == date(2027, 8, 1)  # 只填學年當上學期
    assert intake_start(date(2026, 7, 31), None, None) == date(2026, 8, 1)
    assert intake_start(date(2026, 8, 1), None, None) == date(2026, 8, 1)
    assert intake_start(date(2026, 8, 2), None, None) == date(2027, 8, 1)


def test_intake_passed_counts_from_the_later_of_term_start_and_visit():
    # 115 上學期 08-01 開始：第 89 天還沒過、滿 90 天過了。
    assert not intake_passed(date(2026, 3, 1), 115, 1, date(2026, 10, 29))
    assert intake_passed(date(2026, 3, 1), 115, 1, date(2026, 10, 30))
    # 學期中才來參觀的（還不確定什麼時候入學的會記成當學期）從參觀那天算。
    assert not intake_passed(date(2026, 10, 20), 115, 1, date(2027, 1, 17))
    assert intake_passed(date(2026, 10, 20), 115, 1, date(2027, 1, 18))
    # 還沒開學的學期不會過。
    assert not intake_passed(date(2025, 1, 1), 116, 1, TODAY)


def test_waiting_state():
    old = {"visit_date": date(2026, 3, 1), "school_year": 115, "semester": 1, "today": TODAY}
    new = {"visit_date": date(2026, 12, 1), "school_year": 116, "semester": 1, "today": TODAY}
    contacted = NOW - timedelta(days=3)

    def state(when: dict, follow_up_at=None, last_contacted_at=None, given_up=False) -> str:
        return waiting_state(**when, follow_up_at=follow_up_at, last_contacted_at=last_contacted_at, given_up=given_up)

    assert state(new) == "open"
    assert state(new, None, contacted, given_up=True) == "dropped"
    assert state(new, NOW, contacted) == "open"
    # 聯絡過、沒排下次，但不是老師決定不用再追（例如預繳後又取消）：還在考慮。
    assert state(new, None, contacted) == state(old, None, contacted) == "open"
    assert state(old) == "passed"
    # 老師決定不用再追的，不因為時間過了改成「入學時間已過」：那一種是一次都沒聯絡過的。
    assert state(old, None, contacted, given_up=True) == "dropped"
    # 有人排了下次聯絡就還在追，不管入學時間過了沒。
    assert state(old, NOW) == "open"


def test_contact_state():
    def state(days_ago: int, follow_up_at: datetime | None = None) -> str:
        return contact_state(visit_date=TODAY - timedelta(days=days_ago), follow_up_at=follow_up_at, now=NOW, today=TODAY)

    assert [state(days) for days in (0, 2, 3, 40)] == ["new", "new", "never", "never"]
    assert state(40, NOW) == "due"
    assert state(40, NOW + timedelta(seconds=1)) == "scheduled"


def test_anonymized_visits_are_never_waiting_for_a_call():
    assert fact(TODAY, anonymized=True).waiting(TODAY) == "passed"
    assert fact(TODAY).waiting(TODAY) == "open"
    assert deposited(TODAY, TODAY).waiting(TODAY) is None


# ---- 純函式 ----


def test_recent_counts_what_happened_and_says_when_it_cannot_compare():
    # 近 30 天：11-24～12-23；前 30 天：10-25～11-23。
    facts = [
        fact(date(2026, 12, 23)), fact(date(2026, 11, 24)), fact(date(2026, 11, 23)), fact(date(2026, 10, 25)), fact(date(2026, 10, 24)),
        # 很久以前參觀、這個月才預繳、註冊：算在這個月收到的。
        enrolled(date(2026, 6, 1), date(2026, 12, 1), date(2026, 12, 2)),
        # 前一段收到、這一段退出。
        withdrawn(date(2026, 10, 1), date(2026, 11, 1), date(2026, 12, 20)),
        # 預繳過卻沒有紀錄時間：另外寫筆數。
        deposited(date(2026, 5, 1), None),
        fact(date(2026, 12, 24)),  # 日期打成明天：不算
    ]
    recent = progress.compute_recent(facts, TODAY)
    assert (recent["days"], recent["date_from"], recent["date_to"]) == (30, date(2026, 11, 24), TODAY)
    assert recent["visits"] == {"current": 2, "previous": 2}
    assert recent["deposits"] == {"current": 1, "previous": 1}
    assert recent["enrollments"] == {"current": 1, "previous": 0}
    assert recent["withdrawals"] == {"current": 1, "previous": 0}
    assert recent["deposits_without_date"] == 1
    assert recent["comparable"] is True
    # 剛開始記的學校：最早一筆晚於前 30 天的開頭就不能比。
    assert progress.compute_recent([fact(date(2026, 10, 26))], TODAY)["comparable"] is False
    assert progress.compute_recent([fact(date(2026, 10, 25))], TODAY)["comparable"] is True
    assert progress.compute_recent([], TODAY)["comparable"] is False


def test_months_put_everyone_in_exactly_one_status():
    facts = [
        enrolled(date(2026, 10, 5), date(2026, 10, 20), date(2026, 11, 3)),
        deposited(date(2026, 10, 6), date(2026, 12, 1)),           # 56 天後才預繳：不算 30 天內
        deposited(date(2026, 10, 7), None),                        # 沒有紀錄時間：30 天內的分子分母都不算
        withdrawn(date(2026, 10, 8), date(2026, 10, 9), date(2026, 12, 2)),
        fact(date(2026, 10, 9)),
        fact(date(2026, 10, 10), last_contacted_at=NOW, given_up=True),
        fact(date(2026, 10, 11), school_year=114, semester=2),     # 要的 114 下早就開學，但參觀還沒滿 90 天
        fact(date(2026, 9, 24), school_year=114, semester=2),      # 剛好滿 90 天、一次都沒聯絡：入學時間已過
        fact(date(2026, 12, 20)),
    ]
    months = progress.compute_months(facts, TODAY)
    # 從第一筆的月份開始，沒有人參觀的 11 月也列。
    assert [row["month"] for row in months] == ["115.09", "115.10", "115.11", "115.12"]
    september, october, november, december = months
    assert (september["visits"], september["passed"], september["early"]) == (1, 1, {"deposits": 0, "visits": 1})
    assert {key: october[key] for key in ("visits", "deposits", "enrolled", "withdrawn", "open", "dropped", "passed")} == {
        "visits": 7, "deposits": 3, "enrolled": 1, "withdrawn": 1, "open": 2, "dropped": 1, "passed": 0,
    }
    assert october["happened"] == {"deposits": 2, "enrollments": 0, "withdrawals": 0}
    assert october["early"] == {"deposits": 2, "visits": 6}  # 10-20、10-09 兩筆；分母不含沒有紀錄時間的
    assert (november["visits"], november["happened"], november["early"]) == (
        0, {"deposits": 0, "enrollments": 1, "withdrawals": 0}, None,
    )
    assert december["happened"] == {"deposits": 1, "enrollments": 0, "withdrawals": 1}
    assert december["early"] is None  # 還沒滿 30 天
    for row in months:
        assert row["visits"] == row["deposits"] + row["withdrawn"] + row["open"] + row["dropped"] + row["passed"]


def test_early_needs_everyone_past_thirty_days_and_real_dates():
    """「參觀後 30 天內就預繳」：最晚來的那位滿 30 天才寫；補登的看不出花了幾天，沒預繳的也不能留在分母。"""
    def early(facts):
        return progress.compute_months(facts, TODAY)[0]["early"]

    first, last = date(2026, 11, 3), date(2026, 11, 23)
    group = [deposited(first, date(2026, 12, 3)), deposited(first, date(2026, 12, 4)), fact(last)]  # 第 30 天、第 31 天
    assert (TODAY - last).days == 30
    assert early(group) == {"deposits": 1, "visits": 3}
    assert early([*group, fact(last + timedelta(days=1))]) is None
    late = datetime(2026, 12, 22, 4, 0, tzinfo=timezone.utc)
    assert early([*group, fact(first, created_at=late), deposited(first, None, created_at=late)]) == {"deposits": 1, "visits": 3}
    # 整個月都是補登的：沒有算得出來的，不是 0%。
    assert early([fact(first, created_at=late), deposited(first, None, created_at=late)]) is None


def test_months_show_at_most_a_year():
    facts = [fact(date(2025, 1, 5)), fact(date(2026, 1, 5)), fact(TODAY)]
    months = progress.compute_months(facts, TODAY)
    assert (len(months), months[0]["month"], months[-1]["month"]) == (12, "115.01", "115.12")
    assert progress.compute_months([], TODAY) == []


def test_terms_list_current_and_next_intake_even_when_empty():
    # 12 月是 115 上學期；下一個 8 月是 116 上學期。
    assert [(row["school_year"], row["semester"], row["ended"], row["visits"]) for row in progress.compute_terms([], TODAY)] == [
        (115, 1, False, 0), (116, 1, False, 0),
    ]
    # 編班表算得出離目標還差幾位的學期，還沒有人要也列。
    assert [(row["school_year"], row["semester"]) for row in progress.compute_terms([], TODAY, [(115, 2), (116, 1)])] == [
        (115, 1), (115, 2), (116, 1),
    ]
    facts = [
        fact(school_year=114, semester=2), fact(), fact(grade="小班"), fact(), fact(school_year=None, semester=None),
        fact(school_year=116, semester=None), deposited(TODAY, TODAY, grade="小班"),
    ]
    rows = progress.compute_terms(facts, TODAY)
    assert [(row["school_year"], row["semester"], row["ended"], row["starts_on"], row["visits"]) for row in rows] == [
        (114, 2, True, date(2026, 2, 1), 1),
        (115, 1, False, date(2026, 8, 1), 0),
        (116, 1, False, date(2027, 8, 1), 4),
        (None, None, False, None, 2),          # 沒填入學學期的（只填學年也算）放最後
    ]
    intake = rows[2]
    assert [(grade["grade"], grade["visits"], grade["deposits"]) for grade in intake["grades"]] == [
        ("幼幼班", 0, 0), ("小班", 2, 1), ("中班", 0, 0), ("大班", 0, 0), (None, 2, 0),
    ]
    assert sum(grade["visits"] for grade in intake["grades"]) == intake["visits"]
    # 沒有人沒填年級時不列那一列。
    assert [grade["grade"] for grade in rows[1]["grades"]] == list(constants.GRADES)


def test_main_term_is_the_next_august_unless_few_families_want_it():
    def term(facts):
        return progress.main_term(facts, TODAY)

    def wants(count, school_year, semester, visit_date=TODAY):
        return [fact(visit_date, school_year=school_year, semester=semester) for _ in range(count)]

    assert term([]) == (116, 1)
    # 要 2 月的 2 位、要 8 月的 1 位：有一半，還是看下一個 8 月；3 比 1 才換。
    assert term([*wants(2, 115, 2), *wants(1, 116, 1)]) == (116, 1)
    assert term([*wants(3, 115, 2), *wants(1, 116, 1)]) == (115, 2)
    # 沒有人要 8 月：最多家長要的那一個，一樣多取比較晚的。
    assert term([*wants(2, 115, 1), *wants(1, 115, 2)]) == (115, 1)
    assert term([*wants(1, 115, 1), *wants(1, 115, 2)]) == (115, 2)
    # 已經結束的學期不會是主要在招的；90 天以前參觀的不算。
    assert term([*wants(5, 114, 2), *wants(1, 115, 2)]) == (115, 2)
    assert term([*wants(3, 115, 2, date(2026, 9, 24)), *wants(1, 116, 1)]) == (116, 1)
    assert term([*wants(3, 115, 2, date(2026, 9, 25)), *wants(1, 116, 1)]) == (115, 2)


def test_contact_counts_due_and_never():
    contact = progress.compute_contact([
        fact(date(2026, 12, 1), follow_up_at=NOW - timedelta(days=4)),
        fact(date(2026, 12, 2), follow_up_at=datetime(2026, 12, 17, 17, 0, tzinfo=timezone.utc)),  # 台北 12-18 01:00
        fact(date(2026, 12, 3), follow_up_at=NOW + timedelta(days=1)),
        fact(date(2026, 12, 20)),  # 剛滿 3 天
        fact(date(2026, 12, 21)),  # 還沒滿
        fact(date(2026, 11, 1)),
        fact(date(2026, 11, 2), last_contacted_at=NOW, given_up=True),  # 不用再追
        deposited(date(2026, 11, 3), TODAY),
    ], NOW, TODAY)
    assert contact == {"total": 4, "due": 2, "due_since": date(2026, 12, 18), "never": 2, "never_since": date(2026, 11, 1)}
    assert progress.compute_contact([], NOW, TODAY) == {
        "total": 0, "due": 0, "due_since": None, "never": 0, "never_since": None,
    }


def test_channels_look_back_ninety_days_and_count_each_ticked_option():
    channels = progress.compute_channels([
        fact(source="親友介紹、FB"), deposited(date(2026, 9, 25), TODAY, source="google"), fact(date(2026, 9, 24), source="google"), fact(),
        withdrawn(TODAY, TODAY, TODAY),  # 預繳又退出的：預繳人數同其他表，不算
    ], TODAY)
    assert channels == {"days": 90, "visits": 4, "rows": [
        {"channel": "未填寫", "visits": 2, "deposits": 0},
        {"channel": "網路上看到", "visits": 2, "deposits": 1},
        {"channel": "親友介紹", "visits": 1, "deposits": 0},
    ]}


# ---- 查庫 ----


async def test_facts_use_the_last_deposit_and_taipei_days(db_session):
    twice = add_visit(db_session, visit_date=date(2026, 9, 1), has_deposit=True)
    cancelled = add_visit(db_session, visit_date=date(2026, 9, 2))
    out = add_visit(db_session, visit_date=date(2026, 9, 3), withdrawn_at=datetime(2026, 10, 1, 16, 30, tzinfo=timezone.utc))
    legacy = add_visit(db_session, visit_date=date(2026, 9, 4), has_deposit=True)
    await db_session.flush()
    for visit, at in (
        (twice, datetime(2026, 9, 5, 2, 0, tzinfo=timezone.utc)),
        (twice, datetime(2026, 9, 30, 16, 30, tzinfo=timezone.utc)),  # 台北 10-01 00:30
        (cancelled, datetime(2026, 9, 6, 2, 0, tzinfo=timezone.utc)),
        (out, datetime(2026, 9, 7, 2, 0, tzinfo=timezone.utc)),
    ):
        db_session.add(RecruitmentEventLog(
            id=uuid.uuid4(), recruitment_visit_id=visit.id, event_type="deposit_added", from_stage="visited", to_stage="deposited", created_at=at,
        ))
    await db_session.commit()

    facts = {item.visit_id: item for item in await load_facts(db_session, [RecruitmentVisit.campus_key == "yihua"])}
    assert facts[twice.id].deposit_on == date(2026, 10, 1)
    # 標了又取消的：現在沒預繳，就不是收到的預繳。
    assert (facts[cancelled.id].stage, facts[cancelled.id].deposit_on) == ("visited", None)
    assert (facts[out.id].stage, facts[out.id].deposit_on, facts[out.id].withdrawn_on) == ("withdrawn", date(2026, 9, 7), date(2026, 10, 2))
    assert facts[legacy.id].missing_deposit_time and not facts[twice.id].missing_deposit_time


def test_recorded_day_is_unknown_for_backfilled_entries():
    """補登舊訪視時一起標的預繳，紀錄的日子是補登那天，不是收到那天。"""
    entered = date(2026, 12, 1)
    assert recorded_day(entered, date(2026, 10, 31), entered) is None              # 參觀 31 天後才建檔、當天就標
    assert recorded_day(entered, date(2026, 10, 31), date(2026, 12, 2)) is None    # 隔天補標
    assert recorded_day(entered, date(2026, 10, 31), date(2026, 12, 3)) == date(2026, 12, 3)  # 之後才標：真的那天收到
    assert recorded_day(entered, date(2026, 11, 1), entered) == entered            # 30 天內建檔的不算補登
    assert recorded_day(entered, date(2026, 8, 1), date(2026, 11, 30)) == date(2026, 11, 30)  # 照單子填的註冊日，比建檔早：真的
    assert recorded_day(entered, date(2026, 10, 1), None) is None


async def test_backfilled_deposits_are_not_received_this_month(db_session):
    """今天補登一批半年前參觀、已預繳的：近 30 天「收到預繳」不會暴增，另寫有幾筆不知道日期。"""
    for days in (200, 210):
        visit = add_visit(db_session, visit_date=TODAY - timedelta(days=days), has_deposit=True, created_at=NOW)
        await db_session.flush()
        db_session.add(RecruitmentEventLog(
            id=uuid.uuid4(), recruitment_visit_id=visit.id, event_type="deposit_added", from_stage="visited", to_stage="deposited", created_at=NOW,
        ))
    await db_session.commit()
    # 一起補登的退出、註冊也一樣；註冊日照單子填的是真的。
    add_visit(db_session, visit_date=TODAY - timedelta(days=220), withdrawn_at=NOW, created_at=NOW)
    for enrolled_on in (TODAY, TODAY - timedelta(days=10)):
        add_visit(db_session, visit_date=TODAY - timedelta(days=230), has_deposit=True, enrolled=True, created_at=NOW).enrolled_on = enrolled_on
    await db_session.commit()
    recent = (await progress.query_progress(db_session, "yihua", now=NOW))["recent"]
    nothing = {"current": 0, "previous": 0}
    assert (recent["deposits"], recent["withdrawals"], recent["enrollments"]) == (nothing, nothing, {"current": 1, "previous": 0})
    # 預繳過卻不知道哪一天的：補登的兩筆、退出的那筆、已註冊的兩筆；註冊不知道哪一天的一筆。
    assert (recent["deposits_without_date"], recent["enrollments_without_date"]) == (5, 1)


async def test_given_up_is_the_last_decision(admin_client, db_session):
    """「不用再追」看最後一次的決定：從後台走一遍記錄聯絡、改下次聯絡、階段來回，每一位最後是哪一種都要對。"""
    later = (datetime.now(timezone.utc) + timedelta(days=5)).isoformat()

    async def new(name: str, **fields) -> dict:
        return await create_record(admin_client, child_name=name, visit_date=(today_local() - timedelta(days=40)).isoformat(), **fields)

    async def log(record: dict, when: str | None) -> dict:
        response = await admin_client.post(f"{ADMISSIONS}/records/{record['id']}/contact-logs", json={
            "expected_version": record["version"], "channel": "phone", "reached": False, "note": None, "next_follow_up_at": when,
        })
        assert response.status_code == 201, response.text
        return response.json()["visit"]

    async def follow_up(record: dict, **changes) -> dict:
        response = await admin_client.patch(
            f"{ADMISSIONS}/records/{record['id']}/follow-up", json={"expected_version": record["version"], **changes}
        )
        assert response.status_code == 200, response.text
        return response.json()

    await new("沒聯絡過")
    # 只換負責人不是決定。
    await follow_up(await new("只換負責人"), follow_up_owner_id=None)
    await log(await new("聯絡後不用再追"), None)
    await follow_up(await log(await new("排好後改成不用再追"), later), follow_up_at=None)
    await follow_up(await log(await new("不用再追後換負責人"), None), follow_up_owner_id=None)
    await follow_up(await log(await new("不用再追後又排"), None), follow_up_at=later)
    await log(await log(await new("不用再追後又聯絡"), None), later)
    # 預繳那時候的「不用再追」不算數：取消預繳、取消退出之後又回到還沒預繳，要重新聯絡。
    paid = await log(await transition(admin_client, await new("預繳後又取消"), "deposited"), None)
    await transition(admin_client, paid, "visited", reason="標錯了")
    left = await log(await transition(admin_client, await new("退出後又回來"), "deposited"), None)
    left = await transition(admin_client, left, "withdrawn", reason="搬家", withdraw_reason_category="搬家／距離因素")
    await transition(admin_client, left, "visited")
    # 取消預繳之後老師又決定不用再追的，照那一次的。
    paid = await transition(admin_client, await new("取消預繳後不用再追"), "deposited")
    await log(await transition(admin_client, paid, "visited", reason="標錯了"), None)
    # 同一個孩子來了兩次、第二次預繳：第一筆不用再打電話。姓名一樣、生日或校區不同的是另一個孩子。
    await new("來了兩次", birthday="2023-05-05")
    await transition(admin_client, await new("來了兩次", birthday="2023-05-05"), "deposited")
    await new("來了兩次", birthday="2023-05-06")
    await create_record(admin_client, "minghua", child_name="來了兩次", birthday="2023-05-05",
                        visit_date=(today_local() - timedelta(days=40)).isoformat())

    today, now = today_local(), datetime.now(timezone.utc)
    facts = await load_facts(db_session, [RecruitmentVisit.campus_key == "yihua"])
    names = {row.id: (row.child_name, row.birthday) for row in await db_session.scalars(select(RecruitmentVisit))}
    states: dict[str, list[tuple[str | None, str | None]]] = {}
    for item in facts:
        waiting = item.waiting(today)
        contact = contact_state(visit_date=item.visit_date, follow_up_at=item.follow_up_at, now=now, today=today) if waiting == "open" else None
        name, birthday = names[item.visit_id]
        states.setdefault(f"{name} {birthday.day}" if name == "來了兩次" else name, []).append((waiting, contact))
    calling, closed, booked = [("open", "never")], [("dropped", None)], [("open", "scheduled")]
    assert {name: sorted(found, key=str) for name, found in states.items()} == {
        "沒聯絡過": calling, "只換負責人": calling, "聯絡後不用再追": closed, "排好後改成不用再追": closed,
        "不用再追後換負責人": closed, "不用再追後又排": booked, "不用再追後又聯絡": booked,
        "預繳後又取消": calling, "退出後又回來": calling, "取消預繳後不用再追": closed,
        "來了兩次 5": [("dropped", None), (None, None)], "來了兩次 6": calling,
    }
    other = await load_facts(db_session, [RecruitmentVisit.campus_key == "minghua"])
    assert [item.waiting(today) for item in other] == ["open"]
    # 名單與招生進度是同一套：逐位一樣。
    listing = (await admin_client.get(f"{ADMISSIONS}/no-deposit-records?campus_key=yihua&page_size=100")).json()
    assert {row["id"]: (row["state"], row["contact"]) for row in listing["records"]} == {
        str(item.visit_id): (
            item.waiting(today),
            contact_state(visit_date=item.visit_date, follow_up_at=item.follow_up_at, now=now, today=today) if item.waiting(today) == "open" else None,
        )
        for item in facts if item.stage == "visited"
    }


async def test_registered_then_left_still_happened(admin_client, db_session):
    """註冊後又退出的，那個月仍收到過一筆註冊（同預繳）：註冊日退出時清掉了，看標記註冊那天。取消註冊的不算。"""
    today = today_local()

    async def registered(name: str, **fields) -> dict:
        record = await create_record(admin_client, child_name=name, visit_date=(today - timedelta(days=3)).isoformat())
        record = await transition(admin_client, record, "deposited")
        return await transition(admin_client, record, "enrolled", grade="小班", **fields)

    await transition(admin_client, await registered("註冊後退出"), "withdrawn", reason="搬家", withdraw_reason_category="搬家／距離因素")
    await transition(admin_client, await registered("取消註冊"), "deposited", reason="標錯了")
    await registered("還在", enrolled_on=(today - timedelta(days=1)).isoformat())
    tomorrow = today + timedelta(days=1)
    await registered("預定明天註冊", enrolled_on=tomorrow.isoformat())

    result = await progress.query_progress(db_session, "yihua")
    assert (result["recent"]["enrollments"]["current"], result["recent"]["withdrawals"]["current"]) == (2, 1)
    assert sum(row["happened"]["enrollments"] for row in result["months"]) == 2
    listing = await admin_client.get(f"{ADMISSIONS}/records?campus_key=yihua&recent=enrollments")
    assert {row["child_name"] for row in listing.json()} == {"註冊後退出", "還在"}
    # 註冊日填在未來的還沒發生，到那天才算進那個月。
    async def received(now: datetime) -> int:
        data = await stats.query_stats(db_session, "yihua", school_year=None, semester=None, reference_month=None, now=now)
        return sum(row["enrolled_received"] for row in data["month_grade_rows"])

    now = datetime.now(timezone.utc)
    assert (await received(now), await received(now + timedelta(days=1))) == (2, 3)


async def test_a_school_that_just_started_recording_cannot_compare(db_session):
    """才開始記的學校補登了更早的參觀：那時候的預繳不知道是哪一天收到的，前一段少不是真的少。"""
    started = NOW - timedelta(days=40)
    for days in (200, 58, 45, 20):
        visit = add_visit(db_session, visit_date=TODAY - timedelta(days=days), created_at=max(started, NOW - timedelta(days=days)))
    await db_session.commit()
    assert (await progress.query_progress(db_session, "yihua", now=NOW))["recent"]["comparable"] is False
    # 前一段開始那天（59 天前）就在記了。
    visit.created_at = NOW - timedelta(days=59)
    await db_session.commit()
    assert (await progress.query_progress(db_session, "yihua", now=NOW))["recent"]["comparable"] is True


async def test_progress_for_a_campus(db_session):
    """義華：近 30 天、學期、該聯絡、待標記、沒填的資料與去年同期一次算完；別校的一筆都不算。"""
    add_visit(db_session, visit_date=date(2026, 10, 1), target_school_year=116, grade="小班", source="FB")
    called = add_visit(db_session, visit_date=date(2026, 12, 1), target_school_year=116, grade="幼幼班", tour_guide_name="林老師")
    called.follow_up_at = NOW - timedelta(days=1)
    add_visit(db_session, visit_date=date(2026, 12, 10), target_school_year=None, target_semester=None, tour_guide_name=" ")
    add_visit(db_session, visit_date=date(2026, 1, 5), target_school_year=114, target_semester=2)
    out = add_visit(db_session, visit_date=date(2026, 12, 12), target_school_year=116, withdrawn_at=NOW - timedelta(days=1))
    out.source_category = "self_report"
    add_visit(db_session, campus_key="minghua", visit_date=date(2026, 12, 12), target_school_year=116, has_deposit=True)
    past = await add_slot(db_session)
    await db_session.execute(update(VisitSlot).where(VisitSlot.id == past).values(slot_date=date(2026, 12, 22)))
    await add_case(db_session, status="confirmed", slot_id=past)
    excluded = await add_case(db_session, status="confirmed", slot_id=past)
    await db_session.execute(update(VisitRequest).where(VisitRequest.id == excluded).values(excluded_at=NOW, exclude_reason="test"))
    for grade in constants.GRADES:
        db_session.add(CampusTermEnrollment(
            campus_key="yihua", school_year=115, semester=1, grade=grade, as_of=date(2026, 9, 15), registered=30, imported_at=NOW,
            new_visits=20, new_deposits=8, new_registered=6,
        ))
    await db_session.commit()

    result = await progress.query_progress(db_session, "yihua", now=NOW)

    assert (result["campus_key"], result["visits"], result["as_of"]) == ("yihua", 5, NOW)
    assert result["recent"]["visits"] == {"current": 3, "previous": 0}
    assert result["recent"]["withdrawals"] == {"current": 1, "previous": 0}
    assert result["main_term"] == {"school_year": 116, "semester": 1}
    # 去年同一個學期最後的數字（資料匯入的歷年註冊）。
    assert result["last_year"] == {
        "school_year": 115, "semester": 1, "as_of": date(2026, 9, 15), "visits": 80, "deposits": 32, "registered": 24,
    }
    assert [(row["school_year"], row["semester"], row["visits"], row["seats"]) for row in result["terms"]] == [
        (114, 2, 1, None), (115, 1, 0, None), (116, 1, 3, None), (None, None, 1, None),
    ]
    assert result["contact"] == {
        "total": 3, "due": 1, "due_since": date(2026, 12, 22), "never": 2, "never_since": date(2026, 10, 1),
    }
    assert result["unmarked"] == 1  # 排除的（測試）不算
    assert result["missing"] == {
        "term": 1, "grade": 2, "category": 3, "guide": 3, "reason": 2, "enroll": 0, "follow_up": 0, "withdraw_reason": 1,
    }
    assert result["roster_stale"] == 0
    assert [row["channel"] for row in result["channels"]["rows"]] == ["未填寫", "網路上看到"]


async def test_last_year_needs_every_grade(db_session):
    for grade in constants.GRADES:
        db_session.add(CampusTermEnrollment(
            campus_key="yihua", school_year=115, semester=1, grade=grade, as_of=date(2026, 9, 15), registered=30, imported_at=NOW,
            new_visits=None if grade == "大班" else 20, new_deposits=8, new_registered=6,
        ))
    await db_session.commit()
    assert (await progress.query_progress(db_session, "yihua", now=NOW))["last_year"] is None


async def test_empty_campus(db_session):
    result = await progress.query_progress(db_session, "chongde", now=NOW)
    assert (result["visits"], result["months"], result["last_year"], result["unmarked"]) == (0, [], None, 0)
    assert [(row["school_year"], row["semester"]) for row in result["terms"]] == [(115, 1), (116, 1)]
    assert result["recent"]["comparable"] is False
    assert set(result["missing"].values()) == {0}


async def test_seats_come_from_the_roster_page(admin_client, db_session):
    """離目標還差幾位和「編班與缺額」同一支算法、同一個數字；沒在用編班表的學校不寫。"""
    await seed_baseline(db_session)  # 仁武 115：下學期預估 236、116 上學期預估 200
    for grade, seats in {"大班": 60, "中班": 50, "小班": 50, "幼幼班": 60}.items():
        db_session.add(GradeIntakeTarget(
            campus_key="renwu", school_year=116, semester=1, grade=grade, target_seats=seats, created_at=NOW, updated_at=NOW,
        ))
    db_session.add(RosterTierTarget(
        campus_key="renwu", school_year=116, semester=1, base=210, boost=230, top=None, updated_at=NOW,
    ))
    await db_session.commit()

    result = await progress.query_progress(db_session, "renwu", now=NOW)
    seats = {(row["school_year"], row["semester"]): row["seats"] for row in result["terms"]}
    roster = (await admin_client.get(
        f"{ADMISSIONS}/roster", params={"campus_key": "renwu", "school_year": 115, "as_of": TODAY.isoformat()}
    )).json()["next"]
    assert seats[(116, 1)]["estimate"] == roster["rows"]["estimate_next"]["total"] == 200
    assert (seats[(116, 1)]["target"], seats[(116, 1)]["gap"]) == (220, -20) == (roster["targets"]["total"], roster["gap"]["total"])
    assert (seats[(116, 1)]["next_tier"], seats[(116, 1)]["next_tier_short"]) == ("base", 10)
    assert seats[(116, 1)]["grades"][-1] == {"grade": "大班", "estimate": 60, "target": 60, "gap": 0}
    assert seats[(115, 1)] is None  # 這學期已經開學，不是在招的
    # 2 月入學的那一列是「這學期預估」對各班目標；這一校沒設各班目標，只有預估、沒有差幾位。
    assert seats[(115, 2)]["estimate"] == 236
    assert (seats[(115, 2)]["target"], seats[(115, 2)]["gap"], seats[(115, 2)]["next_tier"]) == (None, None, None)

    campuses = await progress.query_campuses(db_session, ["yihua", "renwu"], now=NOW)
    assert campuses["term"] == {"school_year": 116, "semester": 1}
    assert [(row["campus_key"], row["seats"] and row["seats"]["gap"]) for row in campuses["rows"]] == [("yihua", None), ("renwu", -20)]

    # 少一個年級沒設目標：只寫有設的年級，不拿三個年級的目標去比四個年級的預估。
    await db_session.execute(delete(GradeIntakeTarget).where(GradeIntakeTarget.grade == "幼幼班"))
    await db_session.commit()
    result = await progress.query_progress(db_session, "renwu", now=NOW)
    partly = next(row for row in result["terms"] if row["school_year"] == 116)["seats"]
    assert (partly["estimate"], partly["target"], partly["gap"]) == (200, None, None)
    assert [grade["gap"] for grade in partly["grades"]] == [None, -11, -10, 0]


async def test_seats_need_children_in_this_years_roster(db_session):
    """這學年的編班表還沒有在籍幼生（只先排了下學年的）：不拿那幾位去對目標。"""
    await seed_baseline(db_session)
    await db_session.execute(update(RosterStudent).where(RosterStudent.status == "enrolled").values(school_year=116))
    await db_session.commit()
    result = await progress.query_progress(db_session, "renwu", now=NOW)
    assert ({row["seats"] for row in result["terms"] if row["seats"] is None}, result["roster_stale"]) == ({None}, 0)
    assert all(row["seats"] is None for row in result["terms"])


async def test_roster_reminds_of_refunds_made_on_the_board(admin_client, db_session):
    """看板退了預繳、編班表還沒處理：預估仍多算這一位（編班表頁的既有做法），所以把人數一起回。
    看板已註冊、還沒排進班的本來就該算在預估裡；入學再下一學年的、沒有年級的不在預估裡，都不提醒。"""
    await seed_baseline(db_session)
    kids = list(await db_session.scalars(
        select(RosterStudent).where(RosterStudent.campus_key == "renwu", RosterStudent.target_school_year == 116).limit(4)
    ))
    refunded, registered, later, too_young = kids
    for student, fields in (
        (refunded, {"withdrawn_at": NOW}), (registered, {"has_deposit": True, "enrolled": True}),
        (later, {"withdrawn_at": NOW}), (too_young, {"withdrawn_at": NOW}),
    ):
        visit = add_visit(db_session, campus_key="renwu", target_school_year=116, **fields)
        await db_session.flush()
        student.from_funnel, student.recruitment_visit_id = True, visit.id
    later.target_school_year = 117
    too_young.grade = None
    await db_session.commit()
    result = await progress.query_progress(db_session, "renwu", now=NOW)
    assert result["roster_stale"] == 1
    # 原本 200：入學 117 的與沒有年級的兩位不在這一欄，退了預繳的還在。
    assert next(row for row in result["terms"] if row["school_year"] == 116)["seats"]["estimate"] == 198


async def test_campuses_match_each_campus(db_session):
    add_visit(db_session, visit_date=date(2026, 12, 1), target_school_year=116, has_deposit=True)
    add_visit(db_session, visit_date=date(2026, 12, 2), target_school_year=116)
    add_visit(db_session, visit_date=date(2026, 12, 3), target_school_year=115, target_semester=2)
    add_visit(db_session, campus_key="minghua", visit_date=date(2026, 11, 2), target_school_year=116)
    await db_session.commit()
    result = await progress.query_campuses(db_session, ["yihua", "minghua", "chongde"], now=NOW)
    assert [row["campus_key"] for row in result["rows"]] == ["yihua", "minghua", "chongde"]
    for row in result["rows"]:
        own = await progress.query_progress(db_session, row["campus_key"], now=NOW)
        assert row["visits"] == own["recent"]["visits"]
        assert row["contact"] == own["contact"]["total"]
        intake = next(term for term in own["terms"] if (term["school_year"], term["semester"]) == (116, 1))
        assert row["intake"] == {key: intake[key] for key in row["intake"]}
    assert result["rows"][0]["intake"]["deposits"] == 1


# ---- 端點 ----


async def test_progress_endpoints_scope(app, admin_client, reception_yihua_client, db_session):  # noqa: F811
    yihua = await admin_client.get(f"{ADMISSIONS}/progress?campus_key=yihua")
    assert yihua.status_code == 200, yihua.text
    assert yihua.json()["visits"] == 0
    campuses = await admin_client.get(f"{ADMISSIONS}/progress/campuses")
    assert [row["campus_key"] for row in campuses.json()["rows"]] == ["yihua", "minghua", "chongde", "international", "renwu"]
    # 和招生統計同一項權限：櫃台、沒授權的分校管理者看不到。
    for path in ("progress?campus_key=yihua", "progress/campuses"):
        assert (await reception_yihua_client.get(f"{ADMISSIONS}/{path}")).status_code == 403, path
    granted = await _client(app, db_session, "progress-minghua@ivy.example", Role.CAMPUS_ADMIN, ["minghua"], [ADMISSIONS_STATS])
    try:
        assert (await granted.get(f"{ADMISSIONS}/progress?campus_key=minghua")).status_code == 200
        assert (await granted.get(f"{ADMISSIONS}/progress?campus_key=yihua")).status_code == 404
        assert [row["campus_key"] for row in (await granted.get(f"{ADMISSIONS}/progress/campuses")).json()["rows"]] == ["minghua"]
    finally:
        await granted.aclose()


async def test_no_reason_needed_when_the_child_paid_on_another_visit(admin_client, db_session):
    """同一個孩子來了兩次、第二次預繳：第一筆不用再補「未預繳原因」，不然只能替已預繳的孩子編一個原因、混進原因分佈。
    生日不同、別校的是另一個孩子；沒填生日的認不出來，照樣要補。"""
    seen, same = today_local() - timedelta(days=30), date(2023, 5, 5)
    first = add_visit(db_session, visit_date=seen, child_name="來了兩次", birthday=same)
    add_visit(db_session, visit_date=seen + timedelta(days=7), child_name="來了兩次", birthday=same, has_deposit=True)
    wanted = [
        add_visit(db_session, visit_date=seen, child_name="來了兩次", birthday=date(2023, 5, 6)),
        add_visit(db_session, visit_date=seen, child_name="來了兩次"),
        add_visit(db_session, visit_date=seen, child_name="別校預繳", birthday=same),
    ]
    add_visit(db_session, campus_key="minghua", visit_date=seen, child_name="別校預繳", birthday=same, has_deposit=True)
    await db_session.commit()
    listing = (await admin_client.get(f"{ADMISSIONS}/records?campus_key=yihua&missing=reason")).json()
    assert {row["id"] for row in listing} == {str(visit.id) for visit in wanted}
    assert str(first.id) not in {row["id"] for row in listing}
    assert (await admin_client.get(f"{ADMISSIONS}/progress?campus_key=yihua")).json()["missing"]["reason"] == len(wanted)


async def test_missing_counts_open_the_same_records(admin_client, db_session):
    """「資料沒填完」的數字點進訪視明細，看到的就是那幾筆；匿名化的不算，近半年以前的只有入學學期與註冊狀態還算。"""
    today = today_local()
    recent, old = today - timedelta(days=30), today - timedelta(days=180)
    whole = add_visit(db_session, visit_date=recent, child_name="都填了", grade="小班", tour_guide_name="林老師", no_deposit_reason="費用考量")
    whole.source_category = "self_report"
    add_visit(db_session, visit_date=recent, child_name="都沒填", target_school_year=None, target_semester=None)
    add_visit(db_session, visit_date=recent, child_name="只填學年", target_school_year=199, target_semester=None, grade="中班", tour_guide_name="林老師", has_deposit=True)
    add_visit(db_session, visit_date=today - timedelta(days=13), child_name="剛參觀", grade="中班", tour_guide_name="林老師")
    add_visit(db_session, visit_date=old, child_name="太久以前", target_school_year=None, target_semester=None)
    add_visit(db_session, visit_date=old + timedelta(days=1), child_name="剛好半年內", target_school_year=None, target_semester=None)
    gone = add_visit(db_session, visit_date=recent, child_name="已匿名", target_school_year=None, target_semester=None)
    gone.anonymized_at = datetime.now(timezone.utc)
    # 年齡還不到幼幼班的，班別空白不是漏填。
    young = add_visit(db_session, visit_date=recent, child_name="未滿兩歲", birthday=today, target_school_year=115, tour_guide_name="林老師",
                      no_deposit_reason="費用考量")
    young.source_category = "self_report"
    # 去年的學期早就開始、還掛著已預繳（只填學年的，那一整個學年都過了才算）；轉其他學期的不算。
    for name, extra in (("早該註冊", {}), ("轉學期", {"transfer_term": True}), ("註冊了", {"enrolled": True})):
        late = add_visit(db_session, visit_date=old - timedelta(days=300), child_name=name, has_deposit=True, target_school_year=113,
                         target_semester=None, **extra)
        late.source_category = "self_report"
    ages_ago = old - timedelta(days=300)
    add_visit(db_session, visit_date=ages_ago, child_name="還沒開學", has_deposit=True, target_school_year=199)
    # 已預繳、約好的聯絡時間到了；還沒預繳的在「該聯絡的」名單，不算在這裡。
    now = datetime.now(timezone.utc)
    for name, fields, when in (
        ("該問哪天來註冊", {"has_deposit": True}, now - timedelta(minutes=5)),
        ("還沒到", {"has_deposit": True}, now + timedelta(days=1)),
        ("還沒預繳", {}, now - timedelta(minutes=5)),
    ):
        add_visit(db_session, visit_date=ages_ago, child_name=name, target_school_year=199, **fields).follow_up_at = when
    add_visit(db_session, visit_date=ages_ago, child_name="退出沒選原因", target_school_year=199, withdrawn_at=now)
    for name, change in (("退出選了原因", {"withdraw_reason_category": "費用考量"}), ("退出後匿名", {"anonymized_at": now})):
        visit = add_visit(db_session, visit_date=ages_ago, child_name=name, target_school_year=199, withdrawn_at=now)
        for key, value in change.items():
            setattr(visit, key, value)
    await db_session.commit()

    missing = (await admin_client.get(f"{ADMISSIONS}/progress?campus_key=yihua")).json()["missing"]
    assert missing == {
        "term": 7, "grade": 2, "category": 4, "guide": 2, "reason": 2, "enroll": 1, "follow_up": 1, "withdraw_reason": 1,
    }
    for field in completeness.MISSING_FIELDS:
        listing = await admin_client.get(f"{ADMISSIONS}/records?campus_key=yihua&page_size=100&missing={field}")
        assert listing.status_code == 200, listing.text
        assert len(listing.json()) == missing[field], field
    names = {row["child_name"] for row in (await admin_client.get(f"{ADMISSIONS}/records?campus_key=yihua&missing=term")).json()}
    # 入學學期不限哪天參觀，和「各入學學期」裡「沒填入學學期」那一列是同一批（少了已匿名、補不了的）。
    assert names == {"都沒填", "只填學年", "剛好半年內", "太久以前", "早該註冊", "轉學期", "註冊了"}
    blank = next(row for row in (await admin_client.get(f"{ADMISSIONS}/progress?campus_key=yihua")).json()["terms"] if row["school_year"] is None)
    assert blank["visits"] == len(names) + 1
    assert (await admin_client.get(f"{ADMISSIONS}/records?campus_key=yihua&missing=phone")).status_code == 422


async def test_deposited_but_not_registered_after_the_term_starts(db_session):
    """已預繳、入學學期開始滿兩週還沒標記註冊的才列；轉學期、已退出、已匿名化的不列。"""
    for name, fields in (
        ("上學期", {}), ("下學期", {"target_semester": 2}), ("轉學期", {"transfer_term": True}), ("沒預繳", {"has_deposit": False}),
        ("已退出", {"has_deposit": False, "withdrawn_at": NOW}), ("已匿名", {}),
    ):
        visit = add_visit(db_session, child_name=name, visit_date=date(2026, 3, 1), **{"has_deposit": True, **fields})
        visit.anonymized_at = NOW if name == "已匿名" else None
    await db_session.commit()

    async def late(day: date) -> int:
        now = datetime(day.year, day.month, day.day, 4, 0, tzinfo=timezone.utc)
        return (await progress.query_progress(db_session, "yihua", now=now))["missing"]["enroll"]

    # 115 上學期 2026-08-01 開始、下學期 2027-02-01 開始。
    days = (date(2026, 8, 14), date(2026, 8, 15), date(2027, 2, 14), date(2027, 2, 15))
    assert [await late(day) for day in days] == [0, 1, 1, 2]


async def test_recent_figures_open_the_same_records(admin_client, db_session):
    """招生進度的「近 30 天」參觀、收到預繳、註冊，點進訪視明細就是那幾位；邊界與補登的算法一樣（facts.recent_condition）。"""
    today = today_local()
    now = datetime.now(timezone.utc)

    def day(back: int) -> date:
        return today - timedelta(days=back)

    def noon(back: int) -> datetime:
        return datetime(day(back).year, day(back).month, day(back).day, 4, 0, tzinfo=timezone.utc)

    def add(name: str, visited: int, *, marked: tuple[datetime, ...] = (), entered: datetime | None = None, **fields) -> RecruitmentVisit:
        visit = add_visit(db_session, visit_date=day(visited), child_name=name, created_at=entered or noon(visited), **fields)
        for at in marked:
            events.append((visit, at))
        return visit

    events: list[tuple[RecruitmentVisit, datetime]] = []
    add("今天參觀", 0)
    add("第三十天", 29)
    add("第三十一天", 30)
    add("明天才來", -1)
    add("這段收到", 60, has_deposit=True, marked=(noon(29),))
    add("上一段收到", 60, has_deposit=True, marked=(noon(30),))
    # 台北換日：台北那天的 00:30 是 UTC 前一天的 16:30。
    add("半夜標的", 60, has_deposit=True, marked=(noon(29) - timedelta(hours=11, minutes=30),))
    add("前一晚標的", 60, has_deposit=True, marked=(noon(29) - timedelta(hours=12, minutes=30),))
    add("看最後一次", 60, has_deposit=True, marked=(noon(50), noon(5)))
    add("收了又退出", 60, marked=(noon(10),), withdrawn_at=noon(3))
    add("標錯又取消", 60, marked=(noon(10),))
    add("沒有紀錄", 60, has_deposit=True)
    add("補登當天標", 200, has_deposit=True, entered=noon(5), marked=(noon(5),))
    add("補登隔天標", 200, has_deposit=True, entered=noon(5), marked=(noon(4),))
    add("補登後才標", 200, has_deposit=True, entered=noon(5), marked=(noon(3),))
    for name, enrolled_back in (("這段註冊", 29), ("上一段註冊", 30)):
        visit = add(name, 90, has_deposit=True, enrolled=True)
        visit.enrolled_on = day(enrolled_back)
    # 補登時一起標的註冊：填建檔那天的不知道是哪一天，照單子填了更早日期的是真的。
    for name, enrolled_back in (("補登當天註冊", 5), ("補登照單子填", 10)):
        add(name, 200, has_deposit=True, enrolled=True, entered=noon(5)).enrolled_on = day(enrolled_back)
    undone = add("取消註冊", 90, has_deposit=True)
    undone.enrolled_on = day(1)
    add_visit(db_session, campus_key="minghua", visit_date=today, child_name="別校", created_at=now)
    await db_session.flush()
    for visit, at in events:
        db_session.add(RecruitmentEventLog(
            id=uuid.uuid4(), recruitment_visit_id=visit.id, event_type="deposit_added", from_stage="visited", to_stage="deposited", created_at=at,
        ))
    await db_session.commit()

    recent = (await admin_client.get(f"{ADMISSIONS}/progress?campus_key=yihua")).json()["recent"]
    expected = {
        "visits": {"今天參觀", "第三十天"},
        "deposits": {"這段收到", "半夜標的", "看最後一次", "收了又退出", "補登後才標"},
        "enrollments": {"這段註冊", "補登照單子填"},
    }
    for event, names in expected.items():
        listing = await admin_client.get(f"{ADMISSIONS}/records?campus_key=yihua&page_size=100&recent={event}")
        assert listing.status_code == 200, listing.text
        assert {row["child_name"] for row in listing.json()} == names, event
        assert recent[event]["current"] == len(names), event
    assert (await admin_client.get(f"{ADMISSIONS}/records?campus_key=yihua&recent=withdrawals")).status_code == 422
    # LINE 週報、月報數的是任一段期間：每一段都和逐筆的日期一樣，沒有的校區不在結果裡。
    facts = await load_facts(db_session, [RecruitmentVisit.campus_key == "yihua"])
    for back, length in ((29, 30), (59, 30), (30, 1), (29, 1), (10, 1), (6, 7), (200, 202)):
        start, end = day(back), day(back - length + 1)
        for event, field in (("visits", "visit_date"), ("deposits", "deposit_on"), ("enrollments", "enrolled_on")):
            wanted = sum(1 for item in facts if (at := getattr(item, field)) is not None and start <= at <= end)
            assert await count_happened(db_session, ["yihua", "renwu"], event, start, end) == ({"yihua": wanted} if wanted else {}), (event, start, end)


async def test_urgent_list_matches_progress(admin_client, db_session):
    """招生進度的「該聯絡 N 位」點進名單就是那 N 位（不分入學學年學期）。"""
    today = today_local()
    for days in (2, 3, 30):
        add_visit(db_session, visit_date=today - timedelta(days=days), target_school_year=None, target_semester=None)
    due = add_visit(db_session, visit_date=today - timedelta(days=200), target_school_year=114, target_semester=1)
    due.follow_up_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    await db_session.commit()
    contact = (await admin_client.get(f"{ADMISSIONS}/progress?campus_key=yihua")).json()["contact"]
    listing = (await admin_client.get(f"{ADMISSIONS}/no-deposit-records?campus_key=yihua&state=contact")).json()
    assert (contact["total"], contact["due"], contact["never"]) == (3, 1, 2)
    assert (listing["total"], listing["states"]["due"], listing["states"]["never"]) == (3, 1, 2)
    # 剛到期的在最上面，再來是最近參觀還沒聯絡過的。
    assert [row["contact"] for row in listing["records"]] == ["due", "never", "never"]
    assert [row["visit_date"] for row in listing["records"][1:]] == [str(today - timedelta(days=days)) for days in (3, 30)]

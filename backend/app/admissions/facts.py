"""招生訪視整理成一筆一筆的「事實」（2026-12-23 規格 §3.1）：日期都換成台北日、階段先推導好。

招生進度、各月各年級統計表與未預繳名單都從這裡往下算（純函式），查庫只有這一處。
只讀：不 flush、不 commit。"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, Literal, Sequence

from sqlalchemy import ColumnElement, Date, and_, case, cast, func, not_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.admissions.funnel import derive_stage
from app.admissions.grades import grade_label
from app.admissions.models import RecruitmentContactLog, RecruitmentEventLog, RecruitmentVisit
from app.admissions.same_child import paid_on_another_visit
from app.admissions.waiting import WaitingState, waiting_state
from app.common.timezones import OPERATING_TZ, local_day_bounds_utc

# 「近 30 天」：招生進度的三個數字，與訪視明細的「近 30 天」篩選。
RECENT_DAYS = 30
RecentEvent = Literal["visits", "deposits", "enrollments"]
# 建檔比參觀晚超過這麼多天的是事後補登：建檔當時一起標的預繳，看不出是哪一天收到的。
BACKFILL_DAYS = 30
# 退回「已訪視」的歷程（to_stage 是 visited）：在那之前的「不用再追」不算數。
_REOPENED = ("deposit_removed", "withdraw_cancelled")


def recorded_day(entered_on: date, visit_date: date, day: date | None) -> date | None:
    """事後補登、而且建檔當天（或隔天）就標好的日子是「補登那天」，不是真的發生的那天：回 None。
    沒有補登，或補登之後過一陣子才標的，照原本的日子；比建檔早的是照單子填的註冊日，也是真的。"""
    if day is None or (entered_on - visit_date).days <= BACKFILL_DAYS:
        return day
    return None if 0 <= (day - entered_on).days <= 1 else day


def _taipei_date(at: ColumnElement[datetime]) -> ColumnElement[date]:
    return cast(func.timezone(OPERATING_TZ.key, at), Date)


def given_up() -> ColumnElement[bool]:
    """還沒預繳的訪視，是不是已經決定不用再追（waiting.waiting_state 的 dropped）。

    - 老師最後一次的決定是「不用再追」：記錄聯絡時沒排下次，或把排好的下次聯絡改成不用再追。
      之後又退回「已訪視」的（取消預繳、取消註冊、取消退出）不算數：那是另一個階段的決定，要重新聯絡。
    - 同一個孩子另一次參觀已經預繳（same_child.py）。

    兩段都是不跟外層連動的子查詢，整批只算一次；一筆一筆去查歷程，一萬筆訪視要多花一秒多。"""
    v, e, log, other = RecruitmentVisit, RecruitmentEventLog, RecruitmentContactLog, aliased(RecruitmentVisit)
    moved = e.event_type == "follow_up_updated"
    to, was = (e.metadata_json[key].as_string() for key in ("follow_up_at", "previous_follow_up_at"))
    events = (
        select(
            e.recruitment_visit_id.label("visit_id"),
            func.max(e.created_at).filter(moved, to.is_(None), was.is_not(None)).label("closed"),
            func.max(e.created_at).filter(or_(and_(moved, to.is_not(None)), and_(~moved, e.to_stage == "visited"))).label("reopened"),
        )
        .where(e.event_type.in_(("follow_up_updated", *_REOPENED)))
        .group_by(e.recruitment_visit_id)
        .subquery()
    )
    contacts = (
        select(
            log.recruitment_visit_id.label("visit_id"),
            func.max(log.created_at).filter(log.next_follow_up_at.is_(None)).label("closed"),
            func.max(log.created_at).filter(log.next_follow_up_at.is_not(None)).label("reopened"),
        )
        .group_by(log.recruitment_visit_id)
        .subquery()
    )
    # GREATEST 不看 NULL，全部都是 NULL 才是 NULL。
    closed, reopened = (func.greatest(events.c[name], contacts.c[name]) for name in ("closed", "reopened"))
    decided = (
        select(other.id)
        .outerjoin(events, events.c.visit_id == other.id)
        .outerjoin(contacts, contacts.c.visit_id == other.id)
        .where(other.follow_up_at.is_(None), closed.is_not(None), or_(reopened.is_(None), closed > reopened))
    )
    return and_(v.has_deposit.is_(False), v.withdrawn_at.is_(None), or_(v.id.in_(decided), paid_on_another_visit()))


def happened_condition(event: RecentEvent, start: date, end: date) -> ColumnElement[bool]:
    """[start, end]（台北日，頭尾都算）之間參觀、收到預繳、註冊的訪視。和 load_facts 的 visit_date、deposit_on、
    enrolled_on 是同一套規則（recorded_day 的 SQL 寫法），test_recent_figures_open_the_same_records 逐筆比對。"""
    v, e = RecruitmentVisit, RecruitmentEventLog

    def marked(event_type: str) -> ColumnElement[date]:
        last = select(func.max(e.created_at)).where(e.recruitment_visit_id == v.id, e.event_type == event_type)
        return _taipei_date(last.correlate(v).scalar_subquery())

    if event == "visits":
        return v.visit_date.between(start, end)
    if event == "deposits":
        happened, counted = marked("deposit_added"), or_(v.has_deposit.is_(True), v.withdrawn_at.is_not(None))
    else:
        happened = case((v.enrolled.is_(True), v.enrolled_on), else_=marked("converted"))
        counted = or_(v.enrolled.is_(True), v.withdrawn_from == "enrolled")
    entered = _taipei_date(v.created_at)
    backfilled = and_(entered - v.visit_date > BACKFILL_DAYS, (happened - entered).between(0, 1))
    return and_(counted, happened.between(start, end), not_(backfilled))


def recent_condition(event: RecentEvent, today: date) -> ColumnElement[bool]:
    """近 RECENT_DAYS 天（含今天）的：招生進度的三個數字點進訪視明細就是這幾筆。"""
    return happened_condition(event, today - timedelta(days=RECENT_DAYS - 1), today)


async def count_happened(
    db: AsyncSession, campus_keys: Sequence[str], event: RecentEvent, start: date, end: date
) -> dict[str, int]:
    """[start, end] 之間參觀、收到預繳或註冊的，每校幾筆；一筆都沒有的校區不在結果裡（LINE 週報、月報用）。"""
    v = RecruitmentVisit
    rows = await db.execute(
        select(v.campus_key, func.count()).where(v.campus_key.in_(campus_keys), happened_condition(event, start, end)).group_by(v.campus_key)
    )
    return {key: int(count) for key, count in rows.all()}


async def stages_as_of(db: AsyncSession, visit_ids: Sequence[uuid.UUID], day: date) -> dict[uuid.UUID, str]:
    """這些訪視在 day 那天（台北）結束時是哪個階段，照招生歷程還原：每次換階段都有一筆，記著換成什麼。
    那天以前沒有歷程的不在結果裡。"""
    e = RecruitmentEventLog
    rows = await db.execute(
        select(e.recruitment_visit_id, e.to_stage)
        .distinct(e.recruitment_visit_id)
        .where(e.recruitment_visit_id.in_(visit_ids), e.created_at < local_day_bounds_utc(day)[1])
        .order_by(e.recruitment_visit_id, e.created_at.desc(), e.id)
    )
    return {visit_id: stage for visit_id, stage in rows.all()}


@dataclass(frozen=True)
class VisitFact:
    visit_id: uuid.UUID
    campus_key: str
    month: str
    visit_date: date
    # 四個年級、未滿 2 歲，或 None＝沒填（grades.grade_label）。
    grade: str | None
    school_year: int | None
    semester: int | None
    source: str | None
    # funnel.derive_stage：visited／deposited／enrolled／withdrawn。
    stage: str
    has_deposit: bool
    enrolled: bool
    # 最後一筆 deposit_added 的台北日；沒預繳過、預繳過卻沒有事件、或是補登時一起標的（recorded_day）是 None。
    # 退出那天也一樣。註冊看表單上的註冊日；註冊後又退出的註冊日已經清掉，看標記註冊那天（之後退出的也算註冊過，同預繳）。
    deposit_on: date | None
    enrolled_on: date | None
    withdrawn_on: date | None
    follow_up_at: datetime | None
    last_contacted_at: datetime | None
    no_deposit_reason: str | None = None
    anonymized: bool = False
    # 已經決定不用再追（given_up()）。
    given_up: bool = False
    created_at: datetime | None = None
    transfer_term: bool = False

    @property
    def ever_deposited(self) -> bool:
        """預繳過：目前已預繳，或已退出（只有已預繳、已註冊可以退出）。"""
        return self.has_deposit or self.stage == "withdrawn"

    @property
    def missing_deposit_time(self) -> bool:
        """預繳過，但不知道是哪一天：舊資料沒有紀錄，或是事後補登的。"""
        return self.ever_deposited and self.deposit_on is None

    @property
    def missing_enroll_time(self) -> bool:
        """已註冊，但不知道是哪一天：事後補登的，註冊日填的多半是補登那天。"""
        return self.enrolled and self.enrolled_on is None

    @property
    def entered_on(self) -> date | None:
        return None if self.created_at is None else _taipei_day(self.created_at)

    @property
    def backfilled(self) -> bool:
        """事後補登的：看不出花了幾天才預繳、註冊。要比「幾天內」的整筆不列入——只排除有預繳的，
        沒預繳的留在分母，比率會低得離譜。"""
        return self.entered_on is not None and (self.entered_on - self.visit_date).days > BACKFILL_DAYS

    def waiting(self, today: date) -> WaitingState | None:
        """還沒預繳的現在是哪一種；已預繳、已註冊、已退出是 None。"""
        if self.stage != "visited":
            return None
        # 已匿名化的沒有姓名電話、也聯絡不了，一定是很久以前的。
        if self.anonymized:
            return "passed"
        return waiting_state(
            visit_date=self.visit_date, school_year=self.school_year, semester=self.semester,
            follow_up_at=self.follow_up_at, last_contacted_at=self.last_contacted_at, given_up=self.given_up, today=today,
        )


def _taipei_day(at: datetime) -> date:
    return at.astimezone(OPERATING_TZ).date()


async def load_facts(db: AsyncSession, filters: list[Any]) -> list[VisitFact]:
    """filters 是 RecruitmentVisit 的條件（校區一定要有）。已匿名化的照算：狀態與日期在匿名化後保留。"""
    v, e = RecruitmentVisit, RecruitmentEventLog
    marked = (
        select(
            e.recruitment_visit_id.label("visit_id"),
            func.max(e.created_at).filter(e.event_type == "deposit_added").label("deposit_at"),
            func.max(e.created_at).filter(e.event_type == "converted").label("converted_at"),
        )
        .where(e.event_type.in_(("deposit_added", "converted")))
        .group_by(e.recruitment_visit_id)
        .subquery()
    )
    rows = await db.execute(
        select(
            v.id, v.campus_key, v.month, v.visit_date, grade_label(), v.target_school_year, v.target_semester, v.source,
            v.has_deposit, v.enrolled, v.enrolled_on, v.withdrawn_at, v.withdrawn_from, v.follow_up_at, v.last_contacted_at,
            v.no_deposit_reason, v.anonymized_at, v.created_at, v.transfer_term, marked.c.deposit_at, marked.c.converted_at,
            given_up().label("given_up"),
        )
        .select_from(v)
        .outerjoin(marked, marked.c.visit_id == v.id)
        .where(*filters)
        .order_by(v.visit_date, v.created_at, v.id)
    )
    facts: list[VisitFact] = []
    for row in rows.all():
        ever = bool(row.has_deposit) or row.withdrawn_at is not None
        entered_on = _taipei_day(row.created_at)
        if row.enrolled:
            registered = row.enrolled_on
        else:
            registered = _taipei_day(row.converted_at) if row.withdrawn_from == "enrolled" and row.converted_at else None
        facts.append(VisitFact(
            visit_id=row.id, campus_key=row.campus_key, month=row.month, visit_date=row.visit_date, grade=row.grade,
            school_year=row.target_school_year, semester=row.target_semester, source=row.source, stage=derive_stage(row),
            has_deposit=bool(row.has_deposit), enrolled=bool(row.enrolled),
            deposit_on=recorded_day(entered_on, row.visit_date, _taipei_day(row.deposit_at)) if ever and row.deposit_at else None,
            enrolled_on=recorded_day(entered_on, row.visit_date, registered),
            withdrawn_on=recorded_day(entered_on, row.visit_date, _taipei_day(row.withdrawn_at)) if row.withdrawn_at else None,
            follow_up_at=row.follow_up_at, last_contacted_at=row.last_contacted_at,
            no_deposit_reason=row.no_deposit_reason, anonymized=row.anonymized_at is not None, given_up=bool(row.given_up),
            created_at=row.created_at, transfer_term=bool(row.transfer_term),
        ))
    return facts

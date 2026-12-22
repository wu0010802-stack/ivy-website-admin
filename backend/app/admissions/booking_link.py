"""官網預約與招生訪視的串接（規格 6.1）。

- contact_fields：家長／孩子四個欄位 → 招生訪視欄位的轉換（截斷、補預設、換算年級）。
  建立訪視與後台改家長資料時的同步共用這一份，兩邊規則才不會漂移。
- fields_from_visit_request：預約欄位 → 招生訪視欄位。純函式：截斷、補預設，
  不丟例外，也不碰 visit_request.slot（async 下 lazy load 會丟 MissingGreenlet）。
- ensure_from_visit_request：在「標記已到場」的同一個交易內建立招生訪視，已有
  就回傳那一筆；workflow_service.mark_completed 與補建端點共用。
- sync_from_visit_request：後台改了預約的家長資料後，把招生訪視上「仍是當初帶過去的值」
  的欄位一起改成新值（2026-10-12 規格 3.2）；招生端另外改過的不動。

整條建立路徑沒有會丟例外的資料檢查，也不用 try/except 吞例外：真的是資料庫
錯誤就讓整個「標記已到場」回滾，不會留下「已到場卻沒有招生訪視」的半套狀態。"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions import academic, constants, follow_up, funnel, records
from app.admissions.models import RecruitmentVisit
from app.booking import expected_start as start_rules
from app.booking import history
from app.booking.models import VisitRequest, VisitRequestEvent
from app.common.timezones import today_local
from app.operations import audit_service

# 「從哪裡知道我們」的後台顯示文案（與 admin labels.ts 的 REFERRAL_SOURCE_LABELS
# 同一組字，tests/test_admissions_booking_link.py 比對）。
REFERRAL_SOURCE_TEXT: dict[str, str] = {
    "friends_family": "親友介紹",
    "sibling": "哥哥姊姊讀過或正在讀",
    "nearby": "住附近／路過看到",
    "flyer": "傳單／DM",
    "online": "網路上看到",
    "other": "其他",
    # 2026-10-03 以前的選項，舊案件仍會有。
    "facebook": "Facebook",
    "google_reviews": "Google 評論",
    "parent_community": "媽媽社團",
}
NOTES_PREFIX = "家長想了解："


def _cut(value: str | None, limit: int) -> str | None:
    if not value:
        return None
    return value.strip()[:limit] or None


def contact_fields(
    parent_name: str | None,
    phone: str | None,
    child_name: str | None,
    child_birthdate: date | None,
    *,
    school_year: int,
) -> dict:
    """家長與孩子四個欄位轉成招生訪視的欄位（規格 6.1 第 1 點的前半）：

    - child_name：孩子姓名截到 50 字；沒填寫「（未填姓名）」。
    - birthday：生日原值。
    - grade：有生日時依 school_year（入學那一年）換算（範圍外為 None），同後台手動新增的「生日 × 入學學年」。
    - phone、contact_name：家長手機與稱呼（稱呼截到 50 字）。"""
    return {
        "contact_name": _cut(parent_name, constants.LEN_CONTACT),
        "phone": _cut(phone, constants.LEN_PHONE),
        "child_name": _cut(child_name, constants.LEN_CHILD_NAME) or constants.MISSING_CHILD_NAME,
        "birthday": child_birthdate,
        "grade": academic.grade_for_birthday(child_birthdate, school_year) if child_birthdate else None,
    }


def fields_from_visit_request(visit_request, *, today: date, slot_date: date | None = None) -> dict:
    """規格 6.1 第 1 點的欄位對應（today 是確認到場當天的台北日期）：

    - visit_date：場次日期（提早到場清掉場次的，呼叫端傳到場當天）；都沒有用 today。
    - child_name、birthday、grade、phone、contact_name：見 contact_fields。
    - source：勾選的「從哪裡知道我們」照後台文案以「、」串接，截到 50 字。
    - notes：「家長想了解：」＋想了解的事；沒填為 None。
    - target_school_year／target_semester：家長在預約表單選的預計入學時間（2026-10-15 規格 X4，
      expected_start.resolve_term）；沒選或「還不確定」是 today 所在學期（同園務建立時補當前學期）。
      grade 依這個入學學年換算（2026-12-22）：原本用 today 的學年，選下學年入學的孩子會低一班，
      招生統計、編班表與缺額統計的「下學年 8 月入園」都跟著錯（11-14 規格 §6：班別是下學年的班別）。
    家長 Email 不複製（園務招生沒有 Email 欄位）。"""
    visit_date = slot_date or today
    school_year, semester = start_rules.resolve_term(visit_request.expected_start, visit_date=visit_date, today=today)
    sources = "、".join(REFERRAL_SOURCE_TEXT.get(str(code), str(code)) for code in (visit_request.referral_sources or []))
    questions = (visit_request.questions or "").strip()
    return {
        "visit_date": visit_date,
        **contact_fields(
            visit_request.parent_name,
            visit_request.phone,
            visit_request.child_name,
            visit_request.child_birthdate,
            school_year=school_year,
        ),
        "source": _cut(sources, constants.LEN_SOURCE),
        "notes": f"{NOTES_PREFIX}{questions}" if questions else None,
        "target_school_year": school_year,
        "target_semester": semester,
    }


async def _completed_on(db: AsyncSession, visit_request_id: uuid.UUID) -> date | None:
    """沒有場次時的參觀日期：最後一筆 completed 歷程的台北日期。提早到場會清掉未來的
    場次（workflow_service.mark_completed），之後才補建招生訪視時不能拿補建當天當參觀日；
    同一個交易內剛標記完成的，這筆歷程就是今天。找不到（理論上不會）回 None，退回 today。"""
    completed_at = await db.scalar(
        select(func.max(VisitRequestEvent.created_at)).where(
            VisitRequestEvent.visit_request_id == visit_request_id,
            VisitRequestEvent.event_type == "completed",
        )
    )
    return today_local(completed_at) if completed_at is not None else None


async def ensure_from_visit_request(
    db: AsyncSession, visit_request: VisitRequest, *, actor_user_id: uuid.UUID | None
) -> tuple[RecruitmentVisit, bool]:
    """這筆預約的招生訪視；沒有就建立（created 事件 origin＝visit_request）。回傳
    (訪視, 是否新建立)。呼叫端已鎖住預約列（mark_completed 的 _lock_status、補建
    端點的 with_for_update），同一筆預約不會同時建兩次；唯一鍵
    uq_recruitment_visits_visit_request 是最後防線。

    追蹤欄位（2026-10-04 規格 6.1）：不自動排第一次聯絡；預約上還沒到的下次聯絡沿用，
    負責人是這次操作的人（2026-10-06 預約拿掉承辦人）。已有訪視時原樣回傳，不動追蹤欄位。
    預約本身不動（不清它的下次聯絡、不加版本）。"""
    existing = await db.scalar(select(RecruitmentVisit).where(RecruitmentVisit.visit_request_id == visit_request.id))
    if existing is not None:
        return existing, False
    slot = await history.load_slot(db, visit_request.slot_id)
    today = today_local()
    visit_date = slot.slot_date if slot else await _completed_on(db, visit_request.id)
    fields = fields_from_visit_request(visit_request, today=today, slot_date=visit_date)
    tracking = await follow_up.initial_fields(
        db,
        campus_key=visit_request.campus_key,
        booking_follow_up_at=visit_request.follow_up_at,
        owner_candidates=[actor_user_id],
    )
    visit = await records.create_visit(
        db,
        campus_key=visit_request.campus_key,
        fields=fields,
        actor_user_id=actor_user_id,
        origin="visit_request",
        visit_request_id=visit_request.id,
        today=today,
        **tracking,
    )
    return visit, True


# 預約欄位對應到的招生欄位；同步結果的欄位清單照這個順序（規格 3.2 表）。
_SYNCED_FIELDS = ("contact_name", "phone", "child_name", "birthday", "grade")


async def sync_from_visit_request(
    db: AsyncSession,
    visit_request_id: uuid.UUID,
    old: dict,
    new: dict,
    *,
    actor_user_id: uuid.UUID | None,
) -> tuple[list[str], list[str]]:
    """後台改了預約的家長資料，同一個交易內把招生訪視上「仍是當初帶過去的值」一起改成
    新值（2026-10-12 規格 3.2、裁定 Q2）。回傳 (已同步的招生欄位, 因為招生端另外改過而
    沒有同步的招生欄位)，欄位名是招生訪視的欄位名（contact_name、phone、child_name、
    birthday、grade）。

    old／new 各有 parent_name、phone、child_name、child_birthdate 四個鍵（預約改之前
    與改之後的值）。判斷「仍是當初的值」＝招生現值等於 old 套 contact_fields 的結果；
    年級依訪視的入學學年換算。2026-12-22 以前建立的訪視是用建立當天的學年換算的，
    那個值也算「沒被改過」，不會把舊資料誤判成招生端改過。

    年級是從生日換算出來的：生日沒有同步（招生端改過生日）時年級也不動，免得招生那筆
    出現「生日是 A、年級卻依 B 換算」；年級鎖住（已註冊且沒有 provisional_grade，見
    records.grade_locked）時同樣不動、列在 skipped，生日照同步。沒有招生訪視、已匿名化、或預約欄位轉換後沒有差異
    的就什麼都不做。有同步時訪視 version +1（招生端正在編輯的人送出會被樂觀鎖擋下）、
    寫稽核 recruitment_visit.synced_from_visit_request（metadata 只記欄位名）。
    呼叫端已鎖住預約列；這裡再鎖招生訪視列（鎖的順序固定：預約 → 招生訪視）。"""
    visit = await db.scalar(
        select(RecruitmentVisit)
        .where(RecruitmentVisit.visit_request_id == visit_request_id, RecruitmentVisit.anonymized_at.is_(None))
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if visit is None:
        return [], []
    created_year, _ = academic.current_term(today_local(visit.created_at))
    school_year = visit.target_school_year or created_year
    before = contact_fields(**old, school_year=school_year)
    after = contact_fields(**new, school_year=school_year)
    legacy_grade = contact_fields(**old, school_year=created_year)["grade"]
    synced: list[str] = []
    skipped: list[str] = []
    for field in _SYNCED_FIELDS:
        if before[field] == after[field]:
            continue
        untouched = getattr(visit, field) == before[field] or (field == "grade" and visit.grade == legacy_grade)
        if field == "grade" and "birthday" in skipped:
            untouched = False
        if field == "grade" and records.grade_locked(visit):
            # 已註冊且沒有 provisional_grade 的舊資料，年級鎖住（同 records._check_term_editable），
            # 同步不能繞過；要改請先取消註冊。
            untouched = False
        if untouched:
            setattr(visit, field, after[field])
            synced.append(field)
        else:
            skipped.append(field)
    if synced:
        visit.version += 1
        visit.updated_at = datetime.now(timezone.utc)
        # 2026-10-15 招生歷程（H4）：同步過來的也寫一筆 details_updated，只記欄位名並標 origin。
        stage = funnel.derive_stage(visit)
        records.write_event(
            db, visit, event_type="details_updated", from_stage=stage, to_stage=stage,
            actor_user_id=actor_user_id, metadata={"fields": list(synced), "origin": constants.DETAILS_ORIGIN_SYNC},
        )
        await audit_service.log_action(
            db,
            actor_user_id=actor_user_id,
            action="recruitment_visit.synced_from_visit_request",
            target_type="recruitment_visit",
            target_id=str(visit.id),
            campus_key=visit.campus_key,
            metadata={"fields": synced},
        )
    return synced, skipped

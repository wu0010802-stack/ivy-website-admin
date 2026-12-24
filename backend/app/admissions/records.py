"""招生訪視的建立、編輯、刪除、查詢、序號與歷程寫入（規格 5.1、5.2、6.1、6.6）。

只 flush、丟自訂例外；權限、稽核與 commit 在 routes.py。create_visit 也會在
「標記已到場」的交易內被 booking_link 呼叫：那條路徑的欄位已在
fields_from_visit_request 截斷並補好預設，也不帶帳號，這裡不做任何會丟例外的
資料檢查（帳號檢查只有帶了 tour_guide_user_id 才會發生）。

本檔不在模組層匯入 funnel 與 schemas：funnel 從 A4 起在模組層匯入本檔
（write_event、VersionConflict），反過來匯入會循環。"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
import unicodedata
import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import Header, HTTPException, Query, status
from sqlalchemy import ColumnElement, and_, func, literal_column, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.admissions import academic, completeness, constants
from app.admissions.models import RecruitmentEventLog, RecruitmentVisit
from app.auth.models import User
from app.auth.permissions import covers_campus
from app.common.search_header import SEARCH_HEADER, SEARCH_HEADER_DESCRIPTION, search_fields
from app.common.timezones import today_local

# 篩選選項（來源、家長介紹、帶參觀老師）各列幾個。
OPTION_LIMIT = 50

_Grade = Literal[constants.GRADES]
_FollowUpKind = Literal[constants.FOLLOW_UP_KINDS]
_Stage = Literal[constants.STAGES]
_NoDepositReason = Literal[constants.NO_DEPOSIT_REASONS]
_GeoFilter = Literal["no_village"]
# 同 facts.RecentEvent（不在模組層匯入 facts：它匯入 funnel，會循環）。
_RecentFilter = Literal["visits", "deposits", "enrollments"]
# 退出原因分類篩選（2026-10-15）：八項，或 unclassified＝已退出但沒有分類。
_WithdrawFilter = Literal[(*constants.WITHDRAW_REASON_CATEGORIES, constants.WITHDRAW_UNCLASSIFIED)]
_PRIORITY_OF = {reason: level for level, reasons in constants.NO_DEPOSIT_PRIORITY.items() for reason in reasons}


# 只含數字與電話符號的搜尋字才拿數字去比電話；「建國路 123」這種含文字的不算。
_PHONE_TERM_RE = re.compile(r"[0-9\s()+\-]+")
# 不滿 4 碼時照原文比對就好，去掉符號再比會撈出一大批。
_PHONE_TERM_MIN_DIGITS = 4


# 帶國碼的完整號碼（886、00886，後面接 8–9 碼，有沒有多寫一個 0 都算）；不到這個長度的是市話片段，不當國碼。
_COUNTRY_CODE = r"^(00)?8860?([1-9][0-9]{7,8})$"
_FULLWIDTH_DIGITS = "０１２３４５６７８９"


def _phone_digits(term: str) -> str | None:
    """搜尋字像電話時回傳它的數字（全形當半形、國碼換成 0 開頭），不像就回 None。"""
    term = unicodedata.normalize("NFKC", term)
    if not _PHONE_TERM_RE.fullmatch(term):
        return None
    digits = re.sub(r"[^0-9]", "", term)
    if len(digits) < _PHONE_TERM_MIN_DIGITS:
        return None
    return re.sub(_COUNTRY_CODE, r"0\2", digits)


def _stored_phone_digits():
    """存的電話換成同一種寫法再比（2026-12-24）：手動新增的照使用者打的原樣存，可能是 +886 或全形數字。
    在查詢這一側換，畫面照舊顯示原本的寫法，舊資料也不必補。"""
    halfwidth = func.translate(RecruitmentVisit.phone, _FULLWIDTH_DIGITS, "0123456789")
    return func.regexp_replace(func.regexp_replace(halfwidth, "[^0-9]", "", "g"), _COUNTRY_CODE, r"0\2")


class RecordNotFound(Exception):
    """找不到這筆招生訪視。"""


class VersionConflict(Exception):
    """訪視剛被別人改過（編輯、狀態轉換、保留座位、刪除都比對 version）。"""

    def __init__(self, current_version: int) -> None:
        self.current_version = current_version
        super().__init__(current_version)


class TourGuideNotFound(Exception):
    """tour_guide_user_id 指到不存在的帳號（不擋的話外鍵錯誤會變成 500）。"""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def has_address() -> ColumnElement[bool]:
    """訪視有填地址：address 非 NULL 且 trim 後非空。訪視明細的 geo=no_village 篩選與區域分析
    頁的筆數共用這一個判斷，畫面上的數字才會和「查看」跳到的清單一致。空字串寫成 SQL 字面值
    而不是參數：這個運算式也會放進 GROUP BY（asyncpg 的參數在 SELECT 與 GROUP BY 兩處對不上）。"""
    return and_(RecruitmentVisit.address.is_not(None), func.btrim(RecruitmentVisit.address) != literal_column("''"))


async def _apply_geo(db: AsyncSession, visit: RecruitmentVisit) -> None:
    """區域分析（2026-10-08 規格 §6.1）：依地址比對行政區與里，寫 recruitment_visit_geo
    並設定 district。只查資料庫、不呼叫外部服務、不加 version；比對本身沒有自訂例外，
    資料庫錯誤會直接往外丟，整筆寫入跟著 rollback（標記已到場的交易也會走到這裡）。
    matcher 用 Core upsert 寫入，identity map 裡已載入的舊比對結果不會自己更新，
    所以寫完重讀一次（populate_existing）掛回 visit.geo。"""
    from sqlalchemy.orm.attributes import set_committed_value

    from app.admissions.geo import matcher
    from app.admissions.geo.models import RecruitmentVisitGeo

    await matcher.apply_visit_geo(db, visit)
    await db.flush()
    geo = await db.scalar(
        select(RecruitmentVisitGeo)
        .where(RecruitmentVisitGeo.visit_id == visit.id)
        .execution_options(populate_existing=True)
    )
    set_committed_value(visit, "geo", geo)


async def _lock_month(db: AsyncSession, campus_key: str, month: str) -> None:
    """同校同月份配號排隊（交易結束自動釋放）。"""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"recruitment_visits.seq:{campus_key}:{month}"},
    )


async def _next_seq_no(db: AsyncSession, campus_key: str, month: str) -> str:
    """同校同月份現有序號「開頭數字」的最大值＋1（園務 shared.next_seq_no；
    「60補」這類舊序號只認開頭數字）。呼叫前先 _lock_month。"""
    current = await db.scalar(
        text(
            "SELECT COALESCE(MAX(CAST(substring(seq_no FROM '^[0-9]+') AS BIGINT)), 0) "
            "FROM recruitment_visits WHERE campus_key = :campus_key AND month = :month"
        ),
        {"campus_key": campus_key, "month": month},
    )
    return str(int(current or 0) + 1)


async def _resolve_tour_guide(db: AsyncSession, values: dict, campus_key: str) -> None:
    """有帶帳號就確認是這個校區啟用中的同事（不存在、已停用或不涵蓋這個校區都丟
    TourGuideNotFound，不分辨是哪一種，免得拿別校或停用帳號的 UUID 讀出顯示名稱）。
    沒給姓名時只用帳號的顯示名稱當快照（截到 LEN_TOUR_GUIDE）；沒設定顯示名稱就是 None，絕不用 Email。"""
    user_id = values.get("tour_guide_user_id")
    if user_id is None:
        return
    user = await db.scalar(select(User).options(selectinload(User.campus_scopes)).where(User.id == user_id))
    if user is None or not user.is_active or not covers_campus(user, campus_key):
        raise TourGuideNotFound()
    if not values.get("tour_guide_name"):
        # 只用顯示名稱；沒有就留空，不拿同事的 Email 當姓名快照（稽核也不寫 Email）。
        values["tour_guide_name"] = user.display_name[: constants.LEN_TOUR_GUIDE] if user.display_name else None


def write_event(
    db: AsyncSession,
    visit: RecruitmentVisit,
    *,
    event_type: str,
    from_stage: str | None,
    to_stage: str,
    actor_user_id: uuid.UUID | None,
    reason: str | None = None,
    metadata: dict | None = None,
    created_at: datetime | None = None,
) -> RecruitmentEventLog:
    """寫一筆招生歷程。created_at 只在同一個動作要寫兩筆、需要保證先後時傳入
    （取消註冊並取消預繳）。metadata 不放個資。"""
    event = RecruitmentEventLog(
        id=uuid.uuid4(),
        recruitment_visit_id=visit.id,
        event_type=event_type,
        from_stage=from_stage,
        to_stage=to_stage,
        reason=reason,
        actor_user_id=actor_user_id,
        metadata_json=metadata,
        created_at=created_at or _now(),
    )
    db.add(event)
    return event


class IdempotencyConflict(Exception):
    """同一把 Idempotency-Key 已經用不同內容建過訪視。"""


_CREATE_HASH_PURPOSE = b"recruitment-visit-manual-create"


def manual_create_hash(fields: dict, secret: str) -> str:
    """手動新增內容的 HMAC：記在 created 事件給重送比對，事件會顯示在歷程，所以不能放可暴力還原的裸雜湊。"""
    key = hmac.new(secret.encode("utf-8"), _CREATE_HASH_PURPOSE, hashlib.sha256).digest()
    body = json.dumps(fields, sort_keys=True, ensure_ascii=True, default=str).encode("utf-8")
    return hmac.new(key, body, hashlib.sha256).hexdigest()


async def find_manual_replay(
    db: AsyncSession, *, campus_key: str, idempotency_key: str, payload_hash: str
) -> RecruitmentVisit | None:
    """手動新增的重送（2026-10-20 稽核）：回應遺失後接待再按一次儲存，同一把 key 回原本那筆。

    key 記在 created 事件的 metadata，不另開欄位（不加 migration）。呼叫前先用 lock_manual_create
    讓同一把 key 的併發重送排隊，查詢才看得到前一個已 commit 的結果。同 key 不同內容丟
    IdempotencyConflict；原本那筆已被刪掉就當成沒送過。"""
    row = (
        await db.execute(
            select(RecruitmentVisit, RecruitmentEventLog.metadata_json)
            .join(RecruitmentEventLog, RecruitmentEventLog.recruitment_visit_id == RecruitmentVisit.id)
            .where(
                RecruitmentVisit.campus_key == campus_key,
                RecruitmentEventLog.event_type == "created",
                RecruitmentEventLog.metadata_json["idempotency_key"].as_string() == idempotency_key,
            )
            .limit(1)
        )
    ).first()
    if row is None:
        return None
    visit, metadata = row
    if not hmac.compare_digest(str((metadata or {}).get("payload_hash", "")), payload_hash):
        raise IdempotencyConflict()
    return visit


async def lock_manual_create(db: AsyncSession, campus_key: str, idempotency_key: str) -> None:
    """同校同一把 key 的手動新增排隊（交易結束自動釋放）。"""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"recruitment_visits.manual_create:{campus_key}:{idempotency_key}"},
    )


async def create_visit(
    db: AsyncSession,
    *,
    campus_key: str,
    fields: dict,
    actor_user_id: uuid.UUID | None,
    origin: str,
    visit_request_id: uuid.UUID | None = None,
    today: date | None = None,
    follow_up_at: datetime | None = None,
    follow_up_owner_id: uuid.UUID | None = None,
    idempotency: dict | None = None,
) -> RecruitmentVisit:
    """建立一筆招生訪視並寫 created 事件（metadata {"origin": origin, "follow_up": ...}，
    origin 是 constants.ORIGINS 之一）。fields 的鍵是 RecruitmentVisitCreate 的欄位名；month
    由 visit_date 算、seq_no 在同校同月份鎖內配號；入學學年或學期缺值時補
    today（台北日期，預設今天）所在學期，同園務 records.py:232-237。

    追蹤欄位由呼叫端用 follow_up.initial_fields 算好傳入（2026-10-04 規格 6.1）：不自動排
    第一次聯絡，follow_up_at 只會是沿用預約的下次聯絡，所以 metadata 的 follow_up 是
    booking（有沿用）或 none。"""
    values = dict(fields)
    await _resolve_tour_guide(db, values, campus_key)
    if values.get("target_school_year") is None or values.get("target_semester") is None:
        school_year, semester = academic.current_term(today or today_local())
        if values.get("target_school_year") is None:
            values["target_school_year"] = school_year
        if values.get("target_semester") is None:
            values["target_semester"] = semester
    rides_bus = bool(values.pop("rides_bus", False))
    transfer_term = bool(values.pop("transfer_term", False))
    month = academic.roc_month(values["visit_date"])
    await _lock_month(db, campus_key, month)
    seq_no = await _next_seq_no(db, campus_key, month)
    now = _now()
    visit = RecruitmentVisit(
        id=uuid.uuid4(),
        campus_key=campus_key,
        visit_request_id=visit_request_id,
        month=month,
        seq_no=seq_no,
        has_deposit=False,
        enrolled=False,
        rides_bus=rides_bus,
        transfer_term=transfer_term,
        version=1,
        created_at=now,
        updated_at=now,
        follow_up_at=follow_up_at,
        follow_up_owner_id=follow_up_owner_id,
        **values,
    )
    db.add(visit)
    await db.flush()
    write_event(
        db, visit, event_type="created", from_stage=None, to_stage="visited",
        actor_user_id=actor_user_id,
        metadata={
            "origin": origin,
            "follow_up": "booking" if follow_up_at is not None else "none",
            # 手動新增帶 Idempotency-Key 時記在 created 事件（見 find_manual_replay）。
            **(idempotency or {}),
        },
    )
    await db.flush()
    # 沒有地址也寫一列（no_address），區域分析的待比對只留給上線前的舊訪視。
    await _apply_geo(db, visit)
    return visit


async def get_visit_for_update(db: AsyncSession, visit_id: uuid.UUID) -> RecruitmentVisit | None:
    """鎖住訪視列並讀資料庫的最新值（同一個 session 先前讀過也覆蓋）。"""
    stmt = (
        select(RecruitmentVisit)
        .where(RecruitmentVisit.id == visit_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return (await db.execute(stmt)).scalar_one_or_none()


class NotWithdrawn(Exception):
    """只有已退出的訪視可以設定退出原因分類（2026-10-15 規格 W7；路由回 422 RECRUITMENT_NOT_WITHDRAWN）。"""


class TermLocked(Exception):
    """已註冊或保留座位的訪視不能從編輯表單改入學學年學期（路由回 409）。"""

    def __init__(self, code: str, message: str) -> None:
        self.code = code
        self.message = message
        super().__init__(message)


_TERM_FIELDS = ("target_school_year", "target_semester")


def grade_locked(visit: RecruitmentVisit) -> bool:
    """年級是否鎖住：已註冊（沒退出）且沒有 provisional_grade 的舊資料，年級決定算在
    哪一班，不能改。編輯表單（_check_term_editable）與官網預約改家長資料的同步
    （booking_link.sync_from_visit_request）共用這一條，兩邊才不會漂移。"""
    return bool(visit.enrolled and visit.withdrawn_at is None and visit.provisional_grade is None)


def _check_term_editable(visit: RecruitmentVisit, values: dict) -> None:
    """入學學年學期決定看板、統計與名額算在哪一學期。已註冊的要先取消註冊（同保留座位
    的規則），保留座位的要走 /seat（寫歷程、重算超額），不能從編輯表單直接搬。註冊時
    一定寫 provisional_grade；舊資料沒有時，年級也決定算在哪一班，一併鎖住。"""
    moved = [key for key in _TERM_FIELDS if key in values and values[key] != getattr(visit, key)]
    if visit.enrolled and visit.withdrawn_at is None:
        if grade_locked(visit) and "grade" in values and values["grade"] != visit.grade:
            moved.append("grade")
        if moved:
            raise TermLocked("RECRUITMENT_ENROLLED_TERM_LOCKED", "已註冊的訪視不能改入學學期或年級，要改請先取消註冊")
    elif moved and visit.provisional_grade is not None:
        raise TermLocked("RECRUITMENT_SEAT_TERM_LOCKED", "保留座位的訪視要改學期，請用「變更座位」調整")


async def update_visit(
    db: AsyncSession,
    visit: RecruitmentVisit,
    *,
    changes: dict,
    expected_version: int,
    actor_user_id: uuid.UUID | None = None,
) -> list[str]:
    """改表單欄位（呼叫前已 get_visit_for_update）。changes 只含請求有送的欄位；
    回傳值真的有變的欄位名（沒變就不加版本、不寫歷程）。參觀日期換到別的月份時，月份
    跟著換，並在新月份重新配號（舊序號在新月份可能已被用掉）。

    有變時同一個交易寫一筆 details_updated 歷程（2026-10-15 規格 H3）：只記排序後的欄位名，
    不記舊值與新值。withdraw_reason_category 只限已退出的訪視，否則丟 NotWithdrawn。"""
    from app.admissions.funnel import derive_stage

    if visit.version != expected_version:
        raise VersionConflict(visit.version)
    values = dict(changes)
    _check_term_editable(visit, values)
    if "withdraw_reason_category" in values and visit.withdrawn_at is None:
        raise NotWithdrawn()
    if values.get("tour_guide_user_id") is not None and values["tour_guide_user_id"] != visit.tour_guide_user_id:
        await _resolve_tour_guide(db, values, visit.campus_key)
    changed = [key for key, value in values.items() if getattr(visit, key) != value]
    if not changed:
        return []
    for key in changed:
        setattr(visit, key, values[key])
    if "visit_date" in changed:
        month = academic.roc_month(visit.visit_date)
        if month != visit.month:
            await _lock_month(db, visit.campus_key, month)
            # 先算新序號再一起改：先改 month 的話，查詢前的 autoflush 會把舊序號寫進新月份。
            seq_no = await _next_seq_no(db, visit.campus_key, month)
            visit.month, visit.seq_no = month, seq_no
    visit.version += 1
    visit.updated_at = _now()
    stage = derive_stage(visit)
    write_event(
        db, visit, event_type="details_updated", from_stage=stage, to_stage=stage,
        actor_user_id=actor_user_id, metadata={"fields": sorted(changed)},
    )
    await db.flush()
    if "address" in changed:
        await _apply_geo(db, visit)
    return changed


async def delete_visit(db: AsyncSession, visit: RecruitmentVisit, *, expected_version: int) -> None:
    """刪除訪視；歷程由資料庫 ON DELETE CASCADE 一併刪除（同園務）。"""
    if visit.version != expected_version:
        raise VersionConflict(visit.version)
    await db.delete(visit)
    await db.flush()


class RecruitmentVisitFilters:
    """訪視明細的篩選（規格 10「訪視明細」；園務 records.py GET /records）。路由用
    Depends() 帶入；權限在路由檢查。"""

    def __init__(
        self,
        campus_key: str,
        month: str | None = Query(default=None, pattern=academic.ROC_MONTH_RE.pattern, description="民國月份，例：115.09"),
        grade: _Grade | None = Query(default=None, description="適讀班級"),
        target_school_year: int | None = Query(
            default=None, ge=constants.SCHOOL_YEAR_MIN, le=constants.SCHOOL_YEAR_MAX, description="入學學年（民國）"
        ),
        target_semester: int | None = Query(default=None, ge=1, le=2, description="入學學期：1 上、2 下"),
        source: str | None = Query(default=None, max_length=constants.LEN_SOURCE),
        referrer: str | None = Query(default=None, max_length=constants.LEN_REFERRER),
        has_deposit: bool | None = Query(default=None),
        no_deposit_reason: _NoDepositReason | None = Query(default=None),
        withdraw_reason_category: _WithdrawFilter | None = Query(
            default=None, description="退出原因分類；unclassified＝已退出但沒有分類（2026-10-15）"
        ),
        stage: _Stage | None = Query(default=None, description="漏斗階段（由狀態欄位推導）"),
        visit_request_id: uuid.UUID | None = Query(default=None, description="連結的官網預約"),
        q: str | None = Query(default=None, max_length=100, description="幼生姓名、聯絡人、電話、地址、備註、電訪回應"),
        follow_up: _FollowUpKind | None = Query(
            default=None, description="追蹤狀態：due 已到期、upcoming 7 天內、unscheduled 未排定（2026-10-04 規格 6.2）"
        ),
        owner: str | None = Query(
            default=None, pattern=constants.OWNER_FILTER_PATTERN, description="追蹤負責人：me、none 或帳號 id"
        ),
        district: str | None = Query(default=None, max_length=30, description="行政區（2026-10-08 區域分析）"),
        village: str | None = Query(
            default=None, max_length=16, description="里；只算比對到里的訪視。要同時給 district（不同區有同名的里）"
        ),
        geo: _GeoFilter | None = Query(
            default=None,
            description="no_village：未定位到里（有地址、但只到區、未定位、待比對或沒有比對結果；沒填地址與已匿名化的不算）",
        ),
        missing: completeness.MissingField | None = Query(
            default=None,
            description="要補的資料（2026-12-23，招生進度點過來）。近半年參觀、還沒填的欄位：grade 班別、category 來源分類、"
            "guide 帶參觀老師、reason 未預繳原因；不限參觀時間：term 入學學期沒填、enroll 已預繳而入學學期開始滿兩週還沒標記註冊、"
            "follow_up 已預繳而約好的聯絡時間到了、withdraw_reason 退出原因沒分類",
        ),
        recent: _RecentFilter | None = Query(
            default=None,
            description="近 30 天（含今天）發生的（2026-12-23，招生進度的數字點過來）：visits 參觀、deposits 收到預繳（之後退出的也算）、enrollments 註冊",
        ),
        search: str | None = Header(default=None, alias=SEARCH_HEADER, description=SEARCH_HEADER_DESCRIPTION),
    ) -> None:
        # 後台把搜尋字、家長介紹與來源備註放 header（可能是人名，見 common/search_header.py）；查詢參數照收。
        fields = search_fields(
            search, {"q": 100, "referrer": constants.LEN_REFERRER, "source": constants.LEN_SOURCE}
        )
        q = fields.get("q", q)
        referrer = fields.get("referrer", referrer)
        source = fields.get("source", source)
        self.campus_key = campus_key
        self.month = month
        self.grade = grade
        self.target_school_year = target_school_year
        self.target_semester = target_semester
        self.source = source
        self.referrer = referrer
        self.has_deposit = has_deposit
        self.no_deposit_reason = no_deposit_reason
        self.withdraw_reason_category = withdraw_reason_category
        self.stage = stage
        self.visit_request_id = visit_request_id
        self.q = q.strip() if q and q.strip() else None
        self.follow_up = follow_up
        self.owner = owner
        self.district = district.strip() or None if district else None
        self.village = village.strip() or None if village else None
        self.geo = geo
        self.missing = missing
        self.recent = recent
        if self.village and not self.district:
            # 里名在不同行政區會重複（例：中正里）：只給里會把別區的也撈進來。
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "VILLAGE_NEEDS_DISTRICT", "message": "指定里時要同時指定行政區（不同行政區有同名的里）"},
            )

    def apply(self, stmt, *, current_user_id: uuid.UUID | None = None):
        """current_user_id 給 owner=me 用（路由傳入目前登入的帳號）。"""
        from app.admissions import follow_up
        from app.admissions.facts import recent_condition
        from app.admissions.funnel import stage_condition

        stmt = stmt.where(RecruitmentVisit.campus_key == self.campus_key)
        if self.month:
            stmt = stmt.where(RecruitmentVisit.month == self.month)
        if self.grade:
            stmt = stmt.where(RecruitmentVisit.grade == self.grade)
        if self.target_school_year is not None:
            stmt = stmt.where(RecruitmentVisit.target_school_year == self.target_school_year)
        if self.target_semester is not None:
            stmt = stmt.where(RecruitmentVisit.target_semester == self.target_semester)
        if self.source:
            stmt = stmt.where(RecruitmentVisit.source == self.source)
        if self.referrer:
            stmt = stmt.where(RecruitmentVisit.referrer == self.referrer)
        if self.has_deposit is not None:
            stmt = stmt.where(RecruitmentVisit.has_deposit.is_(self.has_deposit))
            # 「預繳：否」＝統計的未預繳（stats.py 同口徑，2026-10-06）：退預繳／退註冊會清
            # has_deposit，不排除的話明細會比統計多出已退出的。
            if not self.has_deposit:
                stmt = stmt.where(RecruitmentVisit.withdrawn_at.is_(None))
        if self.no_deposit_reason:
            stmt = stmt.where(RecruitmentVisit.no_deposit_reason == self.no_deposit_reason)
        if self.withdraw_reason_category == constants.WITHDRAW_UNCLASSIFIED:
            stmt = stmt.where(
                RecruitmentVisit.withdrawn_at.is_not(None), RecruitmentVisit.withdraw_reason_category.is_(None)
            )
        elif self.withdraw_reason_category:
            stmt = stmt.where(RecruitmentVisit.withdraw_reason_category == self.withdraw_reason_category)
        if self.stage:
            stmt = stmt.where(stage_condition(self.stage))
        if self.visit_request_id is not None:
            stmt = stmt.where(RecruitmentVisit.visit_request_id == self.visit_request_id)
        if self.follow_up:
            stmt = stmt.where(follow_up.condition(self.follow_up))
        if self.owner is not None and (self.owner != "me" or current_user_id is not None):
            stmt = stmt.where(follow_up.owner_condition(self.owner, current_user_id))
        if self.district or self.village or self.geo:
            stmt = self._apply_area(stmt)
        if self.missing:
            stmt = stmt.where(completeness.missing_condition(self.missing, _now()))
        if self.recent:
            stmt = stmt.where(recent_condition(self.recent, today_local()))
        if self.q:
            # 使用者打的 % 與 _ 是字面值（同 booking 的 VisitRequestFilters）。
            needle = self.q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{needle}%"
            matches = [
                RecruitmentVisit.child_name.ilike(pattern, escape="\\"),
                RecruitmentVisit.english_name.ilike(pattern, escape="\\"),
                RecruitmentVisit.contact_name.ilike(pattern, escape="\\"),
                RecruitmentVisit.phone.like(pattern, escape="\\"),
                RecruitmentVisit.address.ilike(pattern, escape="\\"),
                RecruitmentVisit.notes.ilike(pattern, escape="\\"),
                RecruitmentVisit.parent_response.ilike(pattern, escape="\\"),
            ]
            # 手動新增的電話照原樣存（0912-345-000），兩邊都去掉符號再比，
            # 接待用來電號碼才找得到人、不會重複建檔（2026-12-22）。
            if digits := _phone_digits(self.q):
                matches.append(_stored_phone_digits().like(f"%{digits}%"))
            stmt = stmt.where(or_(*matches))
        return stmt

    def _apply_area(self, stmt):
        """區域篩選（2026-10-08 區域分析規格 §8.4）。層級判斷同 area.py：里要比對到里
        （exact／nearby／street）且未匿名化才算。no_village 是「有地址卻沒比對到里」：
        沒填地址的、已匿名化的都不算（沒有地址可以補查），沒有 geo 列的舊訪視算。"""
        from app.admissions.geo.models import VILLAGE_LEVELS, RecruitmentVisitGeo

        at_village = RecruitmentVisit.geo.has(RecruitmentVisitGeo.match_level.in_(VILLAGE_LEVELS))
        if self.district:
            stmt = stmt.where(RecruitmentVisit.district == self.district)
        if self.village:
            stmt = stmt.where(
                RecruitmentVisit.anonymized_at.is_(None),
                RecruitmentVisit.geo.has(
                    (RecruitmentVisitGeo.village == self.village)
                    & RecruitmentVisitGeo.match_level.in_(VILLAGE_LEVELS)
                ),
            )
        if self.geo == "no_village":
            stmt = stmt.where(
                RecruitmentVisit.anonymized_at.is_(None),
                has_address(),
                ~at_village,
            )
        return stmt


async def _top_values(db: AsyncSession, campus_key: str, column, *, exclude_anonymized: bool = False) -> list[str]:
    """該校用過的值，次數多的在前，同次數依字排。exclude_anonymized：家長介紹可能是人名，
    已匿名化的訪視不列（來源是保留的統計欄位，照列，才篩得出那些舊訪視）。"""
    conditions = [RecruitmentVisit.campus_key == campus_key, column.is_not(None)]
    if exclude_anonymized:
        conditions.append(RecruitmentVisit.anonymized_at.is_(None))
    result = await db.execute(
        select(column)
        .where(*conditions)
        .group_by(column)
        .order_by(func.count().desc(), column)
        .limit(OPTION_LIMIT)
    )
    return list(result.scalars())


async def _top_tour_guides(db: AsyncSession, campus_key: str) -> list[str]:
    """該校帶參觀老師逐位統計（一筆可有多位），次數多的在前，同次數依字排。"""
    column = RecruitmentVisit.tour_guide_name
    result = await db.execute(
        select(column, func.count())
        .where(RecruitmentVisit.campus_key == campus_key, column.is_not(None))
        .group_by(column)
    )
    counts: dict[str, int] = {}
    for value, count in result.all():
        for name in constants.split_tour_guides(value):
            counts[name] = counts.get(name, 0) + count
    ordered = sorted(counts, key=lambda name: (-counts[name], name))
    return ordered[:OPTION_LIMIT]


async def options(db: AsyncSession, campus_key: str) -> dict:
    """GET /admin/admissions/options 的內容（AdmissionsOptionsOut）。"""
    months = await db.execute(
        select(RecruitmentVisit.month)
        .where(RecruitmentVisit.campus_key == campus_key)
        .distinct()
        .order_by(RecruitmentVisit.month.desc())
    )
    return {
        "months": list(months.scalars()),
        "sources": await _top_values(db, campus_key, RecruitmentVisit.source),
        "referrers": await _top_values(db, campus_key, RecruitmentVisit.referrer, exclude_anonymized=True),
        "tour_guides": await _top_tour_guides(db, campus_key),
        "grades": list(constants.GRADES),
        "no_deposit_reasons": [
            {"value": reason, "priority": _PRIORITY_OF.get(reason)} for reason in constants.NO_DEPOSIT_REASONS
        ],
        "source_categories": dict(constants.SOURCE_CATEGORIES),
        "contact_channels": dict(constants.CONTACT_CHANNELS),
    }

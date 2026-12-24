from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest

from sqlalchemy import select

from app.admissions import estimation, retention, stats
from app.admissions.academic import roc_month
from app.admissions.constants import split_tour_guides
from app.admissions.models import GradeIntakeTarget, RecruitmentContactLog, RecruitmentEventLog, RecruitmentVisit
from tests.admissions_helpers import reception_yihua_client, readonly_yihua_client  # noqa: F401

API = "/api/website/v1"
# 台北 2026-10-01 12:00。服務層測試一律注入 now，近 30／90 天與逾期都相對這個時刻。
NOW = datetime(2026, 10, 1, 4, 0, tzinfo=timezone.utc)
HIGH = "時程未到／仍在觀望"


def days_ago(days: float) -> datetime:
    return NOW - timedelta(days=days)


def snap(visit, deposit, enrolled, transfer, pending, effective, v2d, v2e, d2e, e2e) -> dict:
    """期望值的 metric snapshot（比率已手算到小數一位）。"""
    return {
        "visit": visit, "deposit": deposit, "enrolled": enrolled, "transfer_term": transfer,
        "pending_deposit": pending, "effective_deposit": effective,
        # 有轉期又註冊的另外測（test_effective_rate_leaves_transfers_out_of_both_sides），這裡都沒有。
        "effective_enrolled": enrolled,
        "visit_to_deposit_rate": v2d, "visit_to_enrolled_rate": v2e,
        "deposit_to_enrolled_rate": d2e, "effective_to_enrolled_rate": e2e,
    }


EMPTY = snap(0, 0, 0, 0, 0, 0, None, None, None, None)


def add_visit(db, *, campus_key="yihua", visit_date=date(2026, 9, 1), child_name="測試幼生", birthday=None,
              grade=None, source=None, referrer=None, tour_guide_name=None, has_deposit=False, enrolled=False, transfer_term=False,
              no_deposit_reason=None, withdrawn_at=None, provisional_grade=None, target_school_year=115,
              target_semester=1, created_at=NOW) -> RecruitmentVisit:
    """直接寫一筆招生訪視（統計只讀資料，不經 API，才能控制 created_at）。month 用 A1 的 roc_month 由參觀日期換算。"""
    visit = RecruitmentVisit(
        id=uuid.uuid4(), campus_key=campus_key, month=roc_month(visit_date), seq_no=None, visit_date=visit_date,
        child_name=child_name, birthday=birthday, grade=grade, source=source, referrer=referrer,
        tour_guide_name=tour_guide_name,
        has_deposit=has_deposit, rides_bus=False, enrolled=enrolled,
        enrolled_on=visit_date + timedelta(days=10) if enrolled else None,
        transfer_term=transfer_term, no_deposit_reason=no_deposit_reason,
        withdrawn_at=withdrawn_at, withdrawn_from="deposited" if withdrawn_at else None,
        withdraw_reason="家長改送他校" if withdrawn_at else None,
        provisional_grade=provisional_grade, target_school_year=target_school_year, target_semester=target_semester,
        version=1, created_at=created_at, updated_at=created_at,
    )
    db.add(visit)
    return visit


def add_contact(db, visit: RecruitmentVisit, at: datetime, *, next_follow_up_at: datetime | None = None) -> None:
    """記錄一次聯絡；沒排下次就是「不用再追」（同 follow_up.add_contact_log 寫的）。"""
    db.add(RecruitmentContactLog(
        id=uuid.uuid4(), recruitment_visit_id=visit.id, contacted_at=at, channel="phone", reached=False, note=None,
        next_follow_up_at=next_follow_up_at, created_by=None, created_at=at,
    ))
    visit.last_contacted_at, visit.follow_up_at = at, next_follow_up_at


async def seed_r10(db) -> None:
    """R10 合成資料：義華 115 學年上學期 9 筆（V1–V9），另有 4 筆不該被算進來（X1–X4）。

    | 筆 | 參觀日 → 月份 | 姓名｜生日 | 年級 | 來源 | 家長介紹＝帶參觀老師（同值） | 預繳 | 註冊 | 轉學期 | 未預繳原因 | 退出 | 建立 |
    | V1 | 08-10 → 115.08 | 王小明｜2022-03-01 | 小班 | Facebook | 林老師 | 是 | 是 | | | | 50 天前 |
    | V2 | 08-12 → 115.08 | 陳小華｜2022-05-02 | 小班 | Facebook | 林老師 | 是 | | | | | 95 天前 |
    | V3 | 08-15 → 115.08 | 李小美｜2021-04-03 | 中班 | 親友介紹 | 張老師 | 是 | | 是 | | | 29 天前 |
    | V4 | 09-03 → 115.09 | 林小安｜2022-06-04 | 小班 | Facebook | 林老師 | | | | 時程未到 | | 28 天前 |
    | V5 | 09-05 → 115.09 | 黃小雨｜2023-01-05 | 幼幼班 | Google 評論 | 張老師 | | | | （NULL） | | 26 天前 |
    | V6 | 09-10 → 115.09 | 吳小晴｜2021-02-06 | （NULL） | （NULL） | （NULL） | | | | 時程未到 | | 21 天前 |
    | V7 | 09-20 → 115.09 | 王小明｜2022-03-01（同 V1） | 小班 | Facebook | 林老師 | 是 | | | | | 11 天前 |
    | V8 | 09-25 → 115.09 | 周小宇｜2022-07-07 | 小班 | 親友介紹 | 林老師 | （退出後清掉） | | | 時程未到（舊值） | 2 天前退預繳 | 6 天前 |
    | V9 | 2025-12-15 → 114.12 | 鄭小芸｜2021-11-08 | 中班 | Facebook | 張老師 | 是 | 是 | | | | 290 天前 |
    """
    y = 2026
    add_visit(db, visit_date=date(y, 8, 10), child_name="王小明", birthday=date(2022, 3, 1), grade="小班", source="Facebook",
              referrer="林老師", tour_guide_name="林老師", has_deposit=True, enrolled=True, provisional_grade="小班", created_at=days_ago(50))
    add_visit(db, visit_date=date(y, 8, 12), child_name="陳小華", birthday=date(2022, 5, 2), grade="小班", source="Facebook",
              referrer="林老師", tour_guide_name="林老師", has_deposit=True, created_at=days_ago(95))
    add_visit(db, visit_date=date(y, 8, 15), child_name="李小美", birthday=date(2021, 4, 3), grade="中班", source="親友介紹",
              referrer="張老師", tour_guide_name="張老師", has_deposit=True, transfer_term=True, created_at=days_ago(29))
    add_visit(db, visit_date=date(y, 9, 3), child_name="林小安", birthday=date(2022, 6, 4), grade="小班", source="Facebook",
              referrer="林老師", tour_guide_name="林老師", no_deposit_reason=HIGH, created_at=days_ago(28))
    add_visit(db, visit_date=date(y, 9, 5), child_name="黃小雨", birthday=date(2023, 1, 5), grade="幼幼班", source="Google 評論",
              referrer="張老師", tour_guide_name="張老師", created_at=days_ago(26))
    add_visit(db, visit_date=date(y, 9, 10), child_name="吳小晴", birthday=date(2021, 2, 6), no_deposit_reason=HIGH,
              created_at=days_ago(21))
    add_visit(db, visit_date=date(y, 9, 20), child_name="王小明", birthday=date(2022, 3, 1), grade="小班", source="Facebook",
              referrer="林老師", tour_guide_name="林老師", has_deposit=True, created_at=days_ago(11))
    add_visit(db, visit_date=date(y, 9, 25), child_name="周小宇", birthday=date(2022, 7, 7), grade="小班", source="親友介紹",
              referrer="林老師", tour_guide_name="林老師", no_deposit_reason=HIGH, withdrawn_at=days_ago(2), created_at=days_ago(6))
    add_visit(db, visit_date=date(2025, 12, 15), child_name="鄭小芸", birthday=date(2021, 11, 8), grade="中班", source="Facebook",
              referrer="張老師", tour_guide_name="張老師", has_deposit=True, enrolled=True, provisional_grade="中班", created_at=days_ago(290))
    # X1 下學期、X2 114 學年、X3 沒填入學學期、X4 明華：篩選後都不在母體內。
    add_visit(db, visit_date=date(y, 9, 12), child_name="何小森", grade="大班", source="Facebook", has_deposit=True,
              target_semester=2, created_at=days_ago(15))
    add_visit(db, visit_date=date(y, 8, 20), child_name="許小樂", grade="大班", target_school_year=114, created_at=days_ago(40))
    add_visit(db, visit_date=date(y, 9, 18), child_name="蘇小晨", target_school_year=None, target_semester=None, created_at=days_ago(13))
    add_visit(db, campus_key="minghua", visit_date=date(y, 9, 22), child_name="楊小禾", has_deposit=True, created_at=days_ago(5))
    await db.commit()


async def test_stats_matches_ivy_semantics(db_session):
    """R10：每個指標都照園務 _visit_metric_cases 語意手算。"""
    await seed_r10(db_session)

    result = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month=None, now=NOW)

    # 母體 V1–V9 共 9 筆。預繳 V1 V2 V3 V7 V9＝5；註冊 V1 V9＝2；轉學期 V3＝1；
    # 預繳未註冊未轉學期 V2 V7＝2；有效預繳（預繳且未轉學期）V1 V2 V7 V9＝4。
    # 比率：5/9＝55.6、2/9＝22.2、2/5＝40.0、2/4＝50.0。
    # 唯一幼生：V1 與 V7 同「王小明|2022-03-01」→ 9－1＝8；預繳唯一：V1 V2 V3 V7(=V1) V9 → 4。
    assert result["kpi"] == {**snap(9, 5, 2, 1, 2, 4, 55.6, 22.2, 40.0, 50.0), "unique_visit": 8, "unique_deposit": 4}
    assert result["filters"] == {"campus_key": "yihua", "school_year": 115, "semester": 1, "reference_month": None}
    assert result["without_term"] == 1  # X3 沒填入學學期：選哪一個學年都算不到
    everything = await stats.query_stats(db_session, "yihua", school_year=None, semester=None, reference_month=None, now=NOW)
    assert (everything["without_term"], everything["kpi"]["visit"]) == (0, 12)
    assert result["as_of"] == NOW

    # 月度（民國月份升序）：114.12＝V9；115.08＝V1 V2 V3；115.09＝V4–V8。
    # 115.08：預繳 3、註冊 1（V1）、轉學期 1（V3）、預繳未註冊 1（V2）、有效 2（V1 V2）→ 3/3＝100.0、1/3＝33.3、1/3＝33.3、1/2＝50.0
    # 115.09：預繳 1（V7）、有效 1、預繳未註冊 1 → 1/5＝20.0、0/5＝0.0、0/1＝0.0、0/1＝0.0
    assert result["monthly"] == [
        {"month": "114.12", **snap(1, 1, 1, 0, 0, 1, 100.0, 100.0, 100.0, 100.0)},
        {"month": "115.08", **snap(3, 3, 1, 1, 1, 2, 100.0, 33.3, 33.3, 50.0)},
        {"month": "115.09", **snap(5, 1, 0, 0, 1, 1, 20.0, 0.0, 0.0, 0.0)},
    ]
    assert sum(row["visit"] for row in result["monthly"]) == result["kpi"]["visit"]  # 不重不漏
    # 年度＝月份的民國年相加：115 年＝115.08＋115.09 → 8、4、1、1、2、3 → 4/8＝50.0、1/8＝12.5、1/4＝25.0、1/3＝33.3
    assert result["by_year"] == [
        {"year": "114", **snap(1, 1, 1, 0, 0, 1, 100.0, 100.0, 100.0, 100.0)},
        {"year": "115", **snap(8, 4, 1, 1, 2, 3, 50.0, 12.5, 25.0, 33.3)},
    ]

    # 參考月份預設最新的 115.09，上月 115.08。
    assert result["reference_month"] == "115.09"
    summary = result["decision_summary"]
    assert summary["current_month"] == snap(5, 1, 0, 0, 1, 1, 20.0, 0.0, 0.0, 0.0)
    # 近 30 天看參觀日（2026-12-23 起，契約第 21 點），含今天：09-02～10-01 → V4–V8＝5 筆（V3 08-15 參觀、29 天前才建檔，不算）；
    # 預繳 V7＝1、轉學期 0、預繳未註冊 V7＝1、有效 V7＝1 → 1/5＝20.0、0/5＝0.0、0/1＝0.0、0/1＝0.0
    assert summary["rolling_30d"] == snap(5, 1, 0, 0, 1, 1, 20.0, 0.0, 0.0, 0.0)
    # 近 90 天：07-04～10-01 → V1–V8＝8 筆（V2 的建檔時間在 95 天前，照樣算）；
    # 預繳 V1 V2 V3 V7＝4、註冊 V1＝1、轉學期 V3＝1、預繳未註冊 V2 V7＝2、有效 V1 V2 V7＝3
    # → 4/8＝50.0、1/8＝12.5、1/4＝25.0、1/3＝33.3
    assert summary["rolling_90d"] == snap(8, 4, 1, 1, 2, 3, 50.0, 12.5, 25.0, 33.3)
    # 年度累計＝同民國年、月份 <= 9：115.08＋115.09（114.12 不算）
    assert summary["ytd"] == snap(8, 4, 1, 1, 2, 3, 50.0, 12.5, 25.0, 33.3)
    assert result["funnel_snapshot"] == {
        "visit": 5, "deposit": 1, "enrolled": 0, "transfer_term": 0, "effective_deposit": 1, "pending_deposit": 1,
    }

    # 月比（2026-12-23 起是同期）：115.09 到今天（10-01），對 115.08 到一個月前的今天（09-01）；delta＝round(本月－上月, 1)。
    # V3 是 09-02 才建檔的：09-01 那天還看不到，整筆不算、另外寫 1 筆。沒有歷程的照現在的階段：
    # V1 V2 → 預繳 2、註冊 V1＝1、預繳未註冊 V2＝1、有效 2 → 2/2＝100.0、1/2＝50.0、1/2＝50.0、1/2＝50.0。
    assert result["month_over_month"] == {
        "current_month": "115.09", "previous_month": "115.08", "previous_until": date(2026, 9, 1), "previous_entered_later": 1,
        "visit": {"current": 5, "previous": 2, "delta": 3},
        "deposit": {"current": 1, "previous": 2, "delta": -1},
        "enrolled": {"current": 0, "previous": 1, "delta": -1},
        "effective_deposit": {"current": 1, "previous": 2, "delta": -1},
        "pending_deposit": {"current": 1, "previous": 1, "delta": 0},
        "visit_to_deposit_rate": {"current": 20.0, "previous": 100.0, "delta": -80.0},
        "visit_to_enrolled_rate": {"current": 0.0, "previous": 50.0, "delta": -50.0},
        "deposit_to_enrolled_rate": {"current": 0.0, "previous": 50.0, "delta": -50.0},
        "effective_to_enrolled_rate": {"current": 0.0, "previous": 50.0, "delta": -50.0},
    }

    # 班別：小班 V1 V2 V4 V7 V8＝5（預繳 V1 V2 V7＝3、註冊 V1）→ 60.0、20.0、33.3；
    # 中班 V3 V9＝2（預繳 2、註冊 V9）→ 100.0、50.0、50.0；幼幼班 V5＝1 → 0.0、0.0、分母 0＝None；
    # 年級 NULL（V6）顯示「未填寫」。同為 1 筆時依標籤字碼升序：幼(U+5E7C) < 未(U+672A)。
    assert result["by_grade"] == [
        {"grade": "小班", "visit": 5, "deposit": 3, "enrolled": 1,
         "visit_to_deposit_rate": 60.0, "visit_to_enrolled_rate": 20.0, "deposit_to_enrolled_rate": 33.3,
         "visit_to_deposit_range": {"low": 40.0, "high": 72.4}},
        {"grade": "中班", "visit": 2, "deposit": 2, "enrolled": 1,
         "visit_to_deposit_rate": 100.0, "visit_to_enrolled_rate": 50.0, "deposit_to_enrolled_rate": 50.0,
         "visit_to_deposit_range": {"low": 44.0, "high": 79.3}},
        {"grade": "幼幼班", "visit": 1, "deposit": 0, "enrolled": 0,
         "visit_to_deposit_rate": 0.0, "visit_to_enrolled_rate": 0.0, "deposit_to_enrolled_rate": None,
         "visit_to_deposit_range": {"low": 30.6, "high": 68.6}},
        {"grade": "未填寫", "visit": 1, "deposit": 0, "enrolled": 0,
         "visit_to_deposit_rate": 0.0, "visit_to_enrolled_rate": 0.0, "deposit_to_enrolled_rate": None,
         "visit_to_deposit_range": {"low": 30.6, "high": 68.6}},
    ]
    assert result["month_grade"] == {
        "114.12": {"中班": 1, "合計": 1},
        "115.08": {"小班": 2, "中班": 1, "合計": 3},
        "115.09": {"小班": 3, "幼幼班": 1, "未填寫": 1, "合計": 5},
    }

    # 來源：Facebook V1 V2 V4 V7 V9＝5（預繳 4）→ 80.0；親友介紹 V3 V8＝2（預繳 1）→ 50.0；
    # Google 評論 1、未填寫 1 同票同預繳 → 來源升序，'G'(0x47) 排在「未」前面。
    assert result["by_source"] == [
        {"source": "Facebook", "visit": 5, "deposit": 4, "visit_to_deposit_rate": 80.0,
         "visit_to_deposit_range": {"low": 46.9, "high": 78.4}},
        {"source": "親友介紹", "visit": 2, "deposit": 1, "visit_to_deposit_rate": 50.0,
         "visit_to_deposit_range": {"low": 35.5, "high": 71.8}},
        {"source": "Google 評論", "visit": 1, "deposit": 0, "visit_to_deposit_rate": 0.0,
         "visit_to_deposit_range": {"low": 30.6, "high": 68.6}},
        {"source": "未填寫", "visit": 1, "deposit": 0, "visit_to_deposit_rate": 0.0,
         "visit_to_deposit_range": {"low": 30.6, "high": 68.6}},
    ]
    assert result["top_source_names"] == ["Facebook", "親友介紹", "Google 評論", "未填寫"]

    # 接待人員：林老師 V1 V2 V4 V7 V8＝5（預繳 3）→ 60.0，全是小班；
    # 張老師 V3 V5 V9＝3（預繳 V3 V9）→ 66.7，中班 2／2、幼幼班 1／0；V6 帶參觀老師與年級都是 NULL。
    assert result["by_tour_guide"] == [
        {"tour_guide": "林老師", "visit": 5, "deposit": 3, "visit_to_deposit_rate": 60.0,
         "visit_to_deposit_range": {"low": 40.0, "high": 72.4},
         "by_grade": {"小班": {"visit": 5, "deposit": 3}}},
        {"tour_guide": "張老師", "visit": 3, "deposit": 2, "visit_to_deposit_rate": 66.7,
         "visit_to_deposit_range": {"low": 39.7, "high": 74.4},
         "by_grade": {"中班": {"visit": 2, "deposit": 2}, "幼幼班": {"visit": 1, "deposit": 0}}},
        {"tour_guide": "未填寫", "visit": 1, "deposit": 0, "visit_to_deposit_rate": 0.0,
         "visit_to_deposit_range": {"low": 30.6, "high": 68.6},
         "by_grade": {"未填寫": {"visit": 1, "deposit": 0}}},
    ]
    # 管道（2026-12-23）：Facebook、Google 評論都是網路上看到＝6（預繳 4）→ 66.7；寫法多的在前。
    assert [(row["channel"], row["visit"], row["deposit"], row["visit_to_deposit_rate"]) for row in result["by_channel"]] == [
        ("網路上看到", 6, 4, 66.7), ("親友介紹", 2, 1, 50.0), ("未填寫", 1, 0, 0.0),
    ]
    assert result["by_channel"][0]["variants"] == [{"text": "Facebook", "count": 5}, {"text": "Google 評論", "count": 1}]
    # 帶參觀老師 × 管道：缺的補 0；total＝這位老師帶的參觀筆數。
    assert result["tour_guide_source_cross"] == {
        "sources": ["網路上看到", "親友介紹", "未填寫"],
        "tour_guides": [
            {"tour_guide": "林老師", "sources": {"網路上看到": 4, "親友介紹": 1, "未填寫": 0}, "total": 5},
            {"tour_guide": "張老師", "sources": {"網路上看到": 2, "親友介紹": 1, "未填寫": 0}, "total": 3},
            {"tour_guide": "未填寫", "sources": {"網路上看到": 0, "親友介紹": 0, "未填寫": 1}, "total": 1},
        ],
    }

    # 未預繳母體＝未預繳且未退出：V4 V5 V6（V8 退預繳後 has_deposit=false，但不算，舊的高潛力原因也不算）。
    # 時程未到：V4（小班）、V6（未填寫）→ 2；原因 NULL 的 V5 →「未分類」1。
    assert result["no_deposit_reasons"] == [
        {"reason": HIGH, "count": 2, "by_grade": {"小班": 1, "未填寫": 1}, "priority": "high"},
        {"reason": "未分類", "count": 1, "by_grade": {"幼幼班": 1}, "priority": None},
    ]
    assert result["no_deposit_total"] == 3
    assert result["no_deposit_priority"] == {"high": 2, "medium": 0, "low": 0, "other": 1}
    # 高潛力 V4 V6＝2；參觀日 <= 台北今天－14 天（09-17）：V4(09-03) V5(09-05) V6(09-10)＝3；
    # <= 今天－90 天（07-03）：0；高潛力、還沒聯絡過：V4 V6＝2（V8 已退出，不算）。
    assert result["no_deposit_summary"] == {
        "high_potential_count": 2, "overdue_followup_count": 3, "cold_count": 0, "high_potential_backlog_count": 2,
    }

    # 警示：R10 的訪視都是直接寫資料庫、沒有 deposit_added 事件 → 預繳過的 6 筆（V1 V2 V3 V7 V9＋退出的 V8）
    # 都沒有預繳時間，比較組沒有預繳 → 不判斷預繳速度（2026-10-12 起不再看月比百分點）；
    # 高潛力積壓 2 < 5 不警示；來源失衡同理不判斷。
    assert result["alerts"] == []
    assert result["deposit_pace"] == {
        "evaluable": False, "reason": "insufficient_baseline", "month": "115.09", "visits": 3, "expected": None,
        "observed": 0, "slow": False,
    }
    assert result["deposit_timing"] == {
        "status": "insufficient", "visits": 3, "deposited": 0, "missing_time": 6, "backfilled": 0, "min_events": 10,
        "checkpoints": [], "half_by_day": None,
    }
    assert result["top_action_queue"] == [
        {
            "code": "FOLLOW_HIGH_POTENTIAL", "title": "查看該聯絡的高潛力家長",
            "description": "有 2 位高潛力家長該聯絡了。",
            "target_tab": "nodeposit", "target_filter": {"state": "contact", "priority": "high"},
        },
        {
            # 今天是 10-01，最新有人參觀的是上個月：寫月份，不叫「本月」。
            "code": "REVIEW_CURRENT_MONTH", "title": "查看 115.09 明細",
            "description": "到訪視明細看 115.09 參觀的家長現在到哪一步。",
            "target_tab": "records", "target_filter": {"month": "115.09"},
        },
    ]


async def test_stats_endpoint_serializes_service_result(admin_client, db_session):
    await seed_r10(db_session)

    response = await admin_client.get(f"{API}/admin/admissions/stats?campus_key=yihua&school_year=115&semester=1")

    assert response.status_code == 200, response.text
    body = response.json()
    # 不依賴現在時間的部分（近 30／90 天、逾期隨真實時鐘變動，由上一個測試注入 now 驗證）。
    assert body["kpi"] == {**snap(9, 5, 2, 1, 2, 4, 55.6, 22.2, 40.0, 50.0), "unique_visit": 8, "unique_deposit": 4}
    assert body["reference_month"] == "115.09"
    assert [row["grade"] for row in body["by_grade"]] == ["小班", "中班", "幼幼班", "未填寫"]
    assert body["by_grade"][2]["deposit_to_enrolled_rate"] is None
    assert body["filters"] == {"campus_key": "yihua", "school_year": 115, "semester": 1, "reference_month": None}


async def test_channels_count_each_ticked_option_once(db_session):
    """複選的來源（2026-12-23）：「親友介紹、網路上看到」兩個管道各算一次，不再是第三個來源；
    同一筆寫了兩個同管道的寫法只算一次。帶參觀老師的 total 是參觀筆數，不是各管道相加。"""
    add_visit(db_session, campus_key="international", source="親友介紹、網路上看到", tour_guide_name="林老師", has_deposit=True)
    add_visit(db_session, campus_key="international", source="親友介紹", tour_guide_name="林老師")
    add_visit(db_session, campus_key="international", source="FB、臉書", tour_guide_name="林老師")
    add_visit(db_session, campus_key="international", source=None, tour_guide_name="林老師")
    await db_session.commit()

    result = await stats.query_stats(db_session, "international", school_year=None, semester=None, reference_month=None, now=NOW)

    assert [(row["channel"], row["visit"], row["deposit"]) for row in result["by_channel"]] == [
        ("網路上看到", 2, 1), ("親友介紹", 2, 1), ("未填寫", 1, 0),
    ]
    assert result["by_channel"][0]["variants"] == [
        {"text": "FB", "count": 1}, {"text": "網路上看到", "count": 1}, {"text": "臉書", "count": 1},
    ]
    assert result["by_channel"][0]["variant_total"] == 3
    # 可能範圍用管道自己的筆數，全體平均同其他表。
    assert result["by_channel"][0]["visit_to_deposit_range"] == estimation.rate_range(1, 2, estimation.prior_rate(1, 4))
    [row] = result["tour_guide_source_cross"]["tour_guides"]
    assert row["sources"] == {"網路上看到": 2, "親友介紹": 2, "未填寫": 1}
    assert row["total"] == 4
    # 原文分組還在（還沒重新整理的舊後台頁面用）。
    assert result["top_source_names"] == ["親友介紹、網路上看到", "FB、臉書", "未填寫", "親友介紹"]


async def test_source_categories_picked_by_teachers(db_session):
    for category, has_deposit in (("sibling_current", True), ("sibling_current", False), ("self_report", False), (None, False)):
        add_visit(db_session, campus_key="international", has_deposit=has_deposit).source_category = category
    await db_session.commit()

    result = await stats.query_stats(db_session, "international", school_year=None, semester=None, reference_month=None, now=NOW)

    assert [(row["code"], row["visit"], row["deposit"], row["visit_to_deposit_rate"]) for row in result["by_source_category"]] == [
        ("sibling_current", 2, 1, 50.0), (None, 1, 0, 0.0), ("self_report", 1, 0, 0.0),
    ]


async def test_children_too_young_for_the_youngest_class_are_not_unfilled(db_session):
    """入學那年 9/1 還沒滿 2 歲的（滿 2 歲就能在學期中入學）：另列「未滿 2 歲」，不混在沒填的裡面。"""
    young = {"campus_key": "international", "target_school_year": 115}
    add_visit(db_session, birthday=date(2024, 9, 2), has_deposit=True, tour_guide_name="林老師", **young)  # 9/1 差一天滿 2 歲
    add_visit(db_session, birthday=date(2024, 9, 1), **young)                   # 剛好滿 2 歲卻沒填班別：真的沒填
    add_visit(db_session, birthday=date(2025, 1, 5), grade="幼幼班", **young)    # 老師填了就照填的
    add_visit(db_session, birthday=None, **young)
    add_visit(db_session, campus_key="international", birthday=date(2025, 1, 5), target_school_year=None, target_semester=None)  # 不知道哪一年入學
    await db_session.commit()

    result = await stats.query_stats(db_session, "international", school_year=None, semester=None, reference_month=None, now=NOW)

    assert {row["grade"]: row["visit"] for row in result["by_grade"]} == {"未填寫": 3, "幼幼班": 1, "未滿 2 歲": 1}
    assert result["month_grade"]["115.09"] == {"未填寫": 3, "幼幼班": 1, "未滿 2 歲": 1, "合計": 5}
    assert [row["grade"] for row in result["month_grade_rows"]] == ["幼幼班", "未滿 2 歲", None]
    assert result["by_tour_guide"][-1]["by_grade"] == {"未滿 2 歲": {"visit": 1, "deposit": 1}}
    assert result["no_deposit_reasons"][0]["by_grade"] == {"未填寫": 3, "幼幼班": 1}
    listing = await no_deposit(db_session, "international", school_year=None, semester=None)
    assert sorted(row["grade"] or "" for row in listing["records"]) == ["", "", "", "幼幼班"]


async def test_without_term_looks_at_what_is_filtered(db_session):
    """「有幾筆沒填、算不進來」只看選了的那幾格：選學期時，只填學年、沒填學期的那筆也算不到。"""
    add_visit(db_session, campus_key="minghua", target_semester=None)
    add_visit(db_session, campus_key="minghua", target_school_year=None, target_semester=None)
    add_visit(db_session, campus_key="minghua")
    await db_session.commit()

    async def without(school_year, semester) -> int:
        result = await stats.query_stats(
            db_session, "minghua", school_year=school_year, semester=semester, reference_month=None, now=NOW
        )
        return result["without_term"]

    assert [await without(*term) for term in ((None, None), (115, None), (115, 1), (None, 1))] == [0, 1, 2, 2]


async def test_effective_rate_leaves_transfers_out_of_both_sides(db_session):
    """排除轉期→註冊率：分母不算轉期，分子也不算，不會超過 100%（園務的分子沒有排除）。"""
    add_visit(db_session, campus_key="minghua", has_deposit=True, enrolled=True)
    add_visit(db_session, campus_key="minghua", has_deposit=True, enrolled=True, transfer_term=True)
    add_visit(db_session, campus_key="minghua", has_deposit=True)
    await db_session.commit()

    kpi = (await stats.query_stats(db_session, "minghua", school_year=None, semester=None, reference_month=None, now=NOW))["kpi"]
    assert (kpi["enrolled"], kpi["effective_deposit"], kpi["effective_enrolled"], kpi["effective_to_enrolled_rate"]) == (2, 2, 1, 50.0)
    row = (await stats.compare(db_session, ["minghua"], school_year=None, semester=None, now=NOW))["rows"][0]
    assert row["effective_to_enrolled_rate"] == rate(50.0, 1, 2)


async def test_reference_month_ignores_mistyped_future_dates(db_session):
    """參觀日打成明年的一筆，不會讓「本月」變成明年那個月；明年那筆照樣算在合計裡。"""
    add_visit(db_session, campus_key="minghua", visit_date=date(2026, 9, 20))
    add_visit(db_session, campus_key="minghua", visit_date=date(2027, 9, 20))
    await db_session.commit()
    result = await stats.query_stats(db_session, "minghua", school_year=None, semester=None, reference_month=None, now=NOW)
    assert (result["reference_month"], result["decision_summary"]["current_month"]["visit"], result["kpi"]["visit"]) == ("115.09", 1, 2)
    # 全部都在未來：退回最後一個月，不會變成沒有月份。
    add_visit(db_session, campus_key="renwu", visit_date=date(2027, 9, 20))
    await db_session.commit()
    only = await stats.query_stats(db_session, "renwu", school_year=None, semester=None, reference_month=None, now=NOW)
    assert only["reference_month"] == "116.09"


async def test_compare_gives_every_campus_the_same_sixty_days(db_session):
    """各校開始記錄的時間不同：只看參觀滿 60 天的家長、只算那 60 天內發生的，才比得起。今天是台北 10-01。"""
    def visited(days: int, deposit_after: int | None = None, enrolled_after: int | None = None, created_days: int | None = None) -> RecruitmentVisit:
        day = date(2026, 10, 1) - timedelta(days=days)
        visit = add_visit(db_session, campus_key="minghua", visit_date=day, has_deposit=deposit_after is not None,
                          enrolled=enrolled_after is not None, created_at=days_ago(days if created_days is None else created_days))
        if enrolled_after is not None:
            visit.enrolled_on = day + timedelta(days=enrolled_after)
        return visit

    kept = [
        visited(60, deposit_after=5, enrolled_after=60),   # 剛好 60 天：兩個都算
        visited(100, deposit_after=61, enrolled_after=70), # 超過 60 天才預繳：只在分母
        visited(90),
    ]
    visited(59, deposit_after=1)                           # 還沒滿 60 天
    old = visited(200, deposit_after=195, created_days=5)  # 上禮拜才補登的舊資料：不知道哪天預繳，不列入
    visited(200, created_days=5)                           # 一起補登、沒預繳的也不列入：只留它們會把比率拉低
    gone = add_visit(db_session, campus_key="minghua", visit_date=date(2026, 7, 1), withdrawn_at=days_ago(10), created_at=days_ago(92))
    await db_session.flush()
    for visit, after in ((kept[0], 5), (kept[1], 61), (old, 195), (gone, 3)):
        at = datetime.combine(visit.visit_date + timedelta(days=after), NOW.timetz())
        db_session.add(RecruitmentEventLog(
            id=uuid.uuid4(), recruitment_visit_id=visit.id, event_type="deposit_added", from_stage="visited", to_stage="deposited", created_at=at,
        ))
    await db_session.commit()

    row = (await stats.compare(db_session, ["minghua"], school_year=None, semester=None, now=NOW))["rows"][0]
    assert row["matured"] == {"days": 60, "deposit_rate": rate(50.0, 2, 4), "enrolled_rate": rate(25.0, 1, 4)}


async def test_month_grade_rows_tell_cohort_from_happened(db_session):
    """參觀、預繳、註冊統計表（2026-12-23）：8 月參觀、9 月才預繳的，兩種算法落在不同的月份。"""
    august = add_visit(db_session, campus_key="international", visit_date=date(2026, 8, 20), grade="小班", has_deposit=True, enrolled=True,
                       created_at=days_ago(42))
    august.enrolled_on = date(2026, 9, 28)
    withdrawn = add_visit(db_session, campus_key="international", visit_date=date(2026, 8, 25), grade="小班", created_at=days_ago(37),
                          withdrawn_at=datetime(2026, 9, 30, 17, 0, tzinfo=timezone.utc))  # 台北 10-01 01:00
    legacy = add_visit(db_session, campus_key="international", visit_date=date(2026, 9, 2), has_deposit=True)
    await db_session.flush()
    for visit, at in ((august, datetime(2026, 9, 3, 2, 0, tzinfo=timezone.utc)), (withdrawn, datetime(2026, 8, 31, 17, 0, tzinfo=timezone.utc))):
        db_session.add(RecruitmentEventLog(
            id=uuid.uuid4(), recruitment_visit_id=visit.id, event_type="deposit_added", from_stage="visited", to_stage="deposited", created_at=at,
        ))
    await db_session.commit()
    assert legacy.has_deposit

    result = await stats.query_stats(db_session, "international", school_year=None, semester=None, reference_month=None, now=NOW)

    def cell(month, grade, visit=0, deposit=0, enrolled=0, deposit_received=0, enrolled_received=0, withdrawn=0):
        return {"month": month, "grade": grade, "visit": visit, "deposit": deposit, "enrolled": enrolled,
                "deposit_received": deposit_received, "enrolled_received": enrolled_received, "withdrawn": withdrawn}

    assert result["month_grade_rows"] == [
        # 8 月參觀的 2 位：現在 1 位預繳並註冊、1 位退出；那個月一筆預繳都沒收到。
        cell("115.08", "小班", visit=2, deposit=1, enrolled=1),
        # 9 月收到 2 筆預繳（台北 09-01 01:00 那筆也是 9 月）、1 筆註冊。
        cell("115.09", "小班", deposit_received=2, enrolled_received=1),
        # 沒填年級的排在同月最後；預繳過卻沒有紀錄時間的不算收到。
        cell("115.09", None, visit=1, deposit=1),
        cell("115.10", "小班", withdrawn=1),
    ]
    assert result["deposits_without_date"] == 1


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (None, []),
        ("", []),
        ("  ", []),
        ("林老師", ["林老師"]),
        ("林老師、王老師", ["林老師", "王老師"]),
        ("林老師，王老師,陳老師", ["林老師", "王老師", "陳老師"]),
        ("林老師／王老師/陳老師", ["林老師", "王老師", "陳老師"]),
        (" 林老師 、、 王老師 、", ["林老師", "王老師"]),
        ("林老師、王老師、林老師", ["林老師", "王老師"]),
        ("Amy Lin、Bob", ["Amy Lin", "Bob"]),
    ],
)
def test_split_tour_guides(value, expected):
    assert split_tour_guides(value) == expected


async def test_multi_tour_guides_each_counted_once(db_session):
    add_visit(db_session, campus_key="international", grade="小班", source="Facebook",
              tour_guide_name="林老師、王老師", has_deposit=True)
    add_visit(db_session, campus_key="international", grade="小班", source="Google 評論", tour_guide_name="林老師")
    add_visit(db_session, campus_key="international", grade="中班", source="Facebook", tour_guide_name="林老師，林老師")
    add_visit(db_session, campus_key="international", grade="中班", source="Facebook", tour_guide_name=None)
    await db_session.commit()

    result = await stats.query_stats(db_session, "international", school_year=None, semester=None, reference_month=None, now=NOW)

    rows = {row["tour_guide"]: row for row in result["by_tour_guide"]}
    assert rows["林老師"]["visit"] == 3 and rows["林老師"]["deposit"] == 1
    assert rows["林老師"]["by_grade"] == {"小班": {"visit": 2, "deposit": 1}, "中班": {"visit": 1, "deposit": 0}}
    assert rows["王老師"]["visit"] == 1 and rows["王老師"]["deposit"] == 1
    assert rows["未填寫"]["visit"] == 1
    assert "林老師、王老師" not in rows
    assert [row["tour_guide"] for row in result["by_tour_guide"]] == ["林老師", "未填寫", "王老師"]

    cross = {row["tour_guide"]: row for row in result["tour_guide_source_cross"]["tour_guides"]}
    assert cross["林老師"]["total"] == 3
    assert cross["林老師"]["sources"] == {"網路上看到": 3}
    assert cross["王老師"]["total"] == 1
    assert cross["未填寫"]["total"] == 1


async def test_high_potential_backlog_alert(db_session):
    # 明華：社區傳單 6 筆都是高潛力、未預繳、沒聯絡過——4 筆 09-10 參觀、1 筆剛好參觀滿 3 天（09-28，該聯絡了）、
    # 1 筆 09-29 參觀（還不用催）。看參觀日不看建檔：6 筆都是 20 天前建檔；親友介紹 4 筆 10 天前、預繳 3。
    for _ in range(4):
        add_visit(db_session, campus_key="minghua", visit_date=date(2026, 9, 10), source="社區傳單",
                  no_deposit_reason=HIGH, created_at=days_ago(20))
    add_visit(db_session, campus_key="minghua", visit_date=date(2026, 9, 28), source="社區傳單",
              no_deposit_reason=HIGH, created_at=days_ago(20))
    add_visit(db_session, campus_key="minghua", visit_date=date(2026, 9, 29), source="社區傳單",
              no_deposit_reason=HIGH, created_at=days_ago(20))
    for has_deposit in (True, True, True, False):
        add_visit(db_session, campus_key="minghua", visit_date=date(2026, 9, 12), source="親友介紹",
                  has_deposit=has_deposit, created_at=days_ago(10))
    await db_session.commit()

    result = await stats.query_stats(db_session, "minghua", school_year=None, semester=None, reference_month=None, now=NOW)

    # 積壓 4＋1＝5 >= 5 → 警示。來源失衡與漏斗下滑都要看預繳速度（2026-10-12），這裡的預繳沒有事件 → 不判斷，
    # 失衡與漏斗的情境在 test_admissions_deposit_pace.py。
    assert result["alerts"] == [
        {
            "code": "HIGH_POTENTIAL_BACKLOG", "level": "danger", "title": "高潛力未預繳名單堆積",
            "message": "現在該聯絡的高潛力家長有 5 位。",
            "target_tab": "nodeposit", "target_filter": {"state": "contact", "priority": "high"},
        },
    ]
    assert [action["code"] for action in result["top_action_queue"]] == ["FOLLOW_HIGH_POTENTIAL", "REVIEW_CURRENT_MONTH"]
    # 警示寫幾位，點過去的名單就是幾位。
    listing = await stats.no_deposit_records(
        db_session, "minghua", school_year=None, semester=None, reason=None, grade=None, priority="high", overdue_days=None,
        cold_only=None, page=1, page_size=50, state="contact", now=NOW,
    )
    assert listing["total"] == 5

    # 早一天算（台北 09-30）：09-28 參觀那筆還沒滿 3 天 → 4 < 5，不警示；行動入口只要 > 0 就列。
    earlier = await stats.query_stats(
        db_session, "minghua", school_year=None, semester=None, reference_month=None, now=NOW - timedelta(days=1)
    )
    assert earlier["alerts"] == []
    assert earlier["top_action_queue"][0]["description"] == "有 4 位高潛力家長該聯絡了。"


async def test_high_potential_backlog_goes_away_once_handled(db_session):
    """處理完警示就要消失（2026-12-23，契約第 23 點）：排了之後再聯絡、聯絡過不用再追、入學時間已過的都不算。"""
    def high(**kwargs) -> RecruitmentVisit:
        return add_visit(db_session, campus_key="minghua", visit_date=date(2026, 9, 10), no_deposit_reason=HIGH, **kwargs)

    waiting = [high() for _ in range(5)]
    old = add_visit(db_session, campus_key="minghua", visit_date=date(2026, 3, 10), no_deposit_reason=HIGH,
                    target_school_year=114, target_semester=2)
    await db_session.commit()

    async def backlog() -> int:
        result = await stats.query_stats(db_session, "minghua", school_year=None, semester=None, reference_month=None, now=NOW)
        assert ("HIGH_POTENTIAL_BACKLOG" in [alert["code"] for alert in result["alerts"]]) == (
            result["no_deposit_summary"]["high_potential_backlog_count"] >= 5
        )
        return result["no_deposit_summary"]["high_potential_backlog_count"]

    assert await backlog() == 5  # 3 月參觀、想念 114 下的那位入學時間已過
    waiting[0].follow_up_at = NOW + timedelta(days=2)
    add_contact(db_session, waiting[1], NOW - timedelta(days=1))
    await db_session.commit()
    assert await backlog() == 3
    # 約好的時間到了又會回來；入學時間過了但有人排了聯絡的也算。
    waiting[0].follow_up_at = NOW - timedelta(hours=1)
    old.follow_up_at = NOW - timedelta(days=1)
    await db_session.commit()
    assert await backlog() == 5


async def test_rolling_windows_follow_visit_date_in_taipei(db_session):
    """R11（2026-12-23 改看參觀日）：現在是台北 10/01 00:30（UTC 還是 09/30）。近 30／90 天含今天，
    今天剛補登一批舊資料不會變成「近 30 天」。"""
    now = datetime(2026, 9, 30, 16, 30, tzinfo=timezone.utc)
    for visit_date in (
        date(2026, 10, 1),  # A：台北的今天（UTC 的明天）→ 近 30、近 90
        date(2026, 9, 2),   # B：剛好第 30 天 → 近 30、近 90
        date(2026, 9, 1),   # C：第 31 天 → 只有近 90
        date(2026, 7, 4),   # D：剛好第 90 天 → 近 90
        date(2026, 7, 3),   # E：都不算
        date(2026, 10, 2),  # F：明天（日期打錯）→ 都不算
    ):
        add_visit(db_session, visit_date=visit_date, created_at=now)
    await db_session.commit()

    result = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month=None, now=now)

    assert result["kpi"]["visit"] == 6
    assert result["decision_summary"]["rolling_30d"]["visit"] == 2  # A B
    assert result["decision_summary"]["rolling_90d"]["visit"] == 4  # A B C D
    assert result["as_of"] == now


async def test_reference_month_previous_month_and_ytd_cross_year(db_session):
    """R11：參考月份與上月跨年（115.01 的上月是 114.12），年度累計只算同一個民國年。"""
    add_visit(db_session, visit_date=date(2025, 12, 31), has_deposit=True, created_at=datetime(2025, 12, 31, 4, tzinfo=timezone.utc))  # 114.12
    add_visit(db_session, visit_date=date(2026, 1, 1))                        # 115.01
    add_visit(db_session, visit_date=date(2026, 1, 20), has_deposit=True)    # 115.01
    await db_session.commit()

    default = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month=None, now=NOW)
    assert [row["month"] for row in default["monthly"]] == ["114.12", "115.01"]
    assert default["reference_month"] == "115.01"
    mom = default["month_over_month"]
    assert (mom["current_month"], mom["previous_month"]) == ("115.01", "114.12")
    assert mom["visit"] == {"current": 2, "previous": 1, "delta": 1}
    # 1/2＝50.0 對 1/1＝100.0 → －50.0（月比照算；漏斗警示 2026-10-12 起改看預繳速度）。
    assert mom["visit_to_deposit_rate"] == {"current": 50.0, "previous": 100.0, "delta": -50.0}
    assert default["decision_summary"]["ytd"]["visit"] == 2  # 114.12 是去年，不算

    december = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month="114.12", now=NOW)
    assert december["month_over_month"]["previous_month"] == "114.11"
    assert december["decision_summary"]["current_month"] == snap(1, 1, 0, 0, 1, 1, 100.0, 0.0, 0.0, 0.0)
    # 上月沒資料：計數是 0，比率是 None，delta 也是 None（園務會算成 100.0－0）。
    assert december["month_over_month"]["visit"] == {"current": 1, "previous": 0, "delta": 1}
    assert december["month_over_month"]["visit_to_deposit_rate"] == {"current": 100.0, "previous": None, "delta": None}
    assert december["decision_summary"]["ytd"]["visit"] == 1

    padded = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month="115.1", now=NOW)
    assert padded["reference_month"] == "115.01"
    assert padded["filters"]["reference_month"] == "115.01"

    no_data = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month="115.05", now=NOW)
    assert no_data["decision_summary"]["current_month"] == EMPTY
    assert no_data["decision_summary"]["ytd"]["visit"] == 2  # 115.01–115.05

    with pytest.raises(stats.InvalidReferenceMonth):
        await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month="115.13", now=NOW)


async def test_month_over_month_compares_the_same_period(db_session):
    """月比兩邊過了一樣多天（2026-12-23 使用者裁定）：上個月只看到一個月前的今天，狀態也是那一天的。
    原本拿整個上個月、而且是現在的狀態來比，上個月的家長多了一個月可以決定，月中以前幾乎一定是下降。"""
    now = datetime(2026, 12, 23, 4, tzinfo=timezone.utc)  # 台北 12/23 中午

    def noon(month: int, day: int) -> datetime:
        return datetime(2026, month, day, 4, tzinfo=timezone.utc)

    def visit(month: int, day: int, *steps: tuple[datetime, str], entered: datetime | None = None, **fields) -> None:
        """steps：什麼時候換到哪個階段；最後一個就是現在的階段。"""
        entered = (entered or noon(month, day)) - timedelta(hours=1)  # 比同一天換階段的早，兩筆歷程才分得出先後
        stage = steps[-1][1] if steps else "visited"
        row = add_visit(
            db_session, visit_date=date(2026, month, day), created_at=entered, has_deposit=stage in ("deposited", "enrolled"),
            enrolled=stage == "enrolled", withdrawn_at=steps[-1][0] if stage == "withdrawn" else None, **fields,
        )
        rows.append((row, [(entered, "visited"), *steps]))

    rows: list = []
    # 11 月，看到 11/23 為止。
    visit(11, 5, (noon(11, 10), "deposited"))
    visit(11, 8, (noon(12, 1), "deposited"))                              # 那天還沒預繳
    visit(11, 9, (noon(11, 10), "deposited"), transfer_term=True)         # 預繳了，但轉其他學期
    visit(11, 12, (noon(11, 15), "deposited"), (noon(11, 20), "withdrawn"))  # 那天已經退出
    visit(11, 13, (noon(11, 16), "deposited"), (noon(12, 10), "withdrawn"))  # 之後才退出，那天還在
    visit(11, 2, (noon(11, 3), "deposited"), (noon(11, 20), "enrolled"), (noon(12, 2), "deposited"))  # 那天是已註冊
    visit(11, 20, (noon(12, 5), "deposited"), entered=noon(12, 5))        # 12/5 才建檔：那天還看不到
    visit(11, 24, (noon(11, 25), "deposited"))                            # 一個月前的今天還沒來參觀
    # 台北換日：11/23 23:59 標的算，11/24 00:00 標的不算。
    visit(11, 23, (datetime(2026, 11, 23, 15, 59, tzinfo=timezone.utc), "deposited"))
    visit(11, 23, (datetime(2026, 11, 23, 16, 0, tzinfo=timezone.utc), "deposited"))
    # 12 月到今天。
    visit(12, 2, (noon(12, 9), "deposited"))
    visit(12, 20)
    # 10 月，只給「參考月份選 11 月」用：看到 11/23，整個月都算；11/24 才預繳的不算。
    visit(10, 31, (noon(11, 23), "deposited"))
    visit(10, 1, (noon(11, 24), "deposited"))
    await db_session.flush()
    for row, steps in rows:
        before = None
        for at, stage in steps:
            db_session.add(RecruitmentEventLog(
                id=uuid.uuid4(), recruitment_visit_id=row.id, from_stage=before, to_stage=stage, created_at=at,
                event_type={"visited": "created", "deposited": "deposit_added", "enrolled": "converted", "withdrawn": "withdrawn"}[stage],
            ))
            before = stage
    await db_session.commit()

    async def mom(reference_month: str | None) -> dict:
        result = await stats.query_stats(db_session, "yihua", school_year=None, semester=None, reference_month=reference_month, now=now)
        return result["month_over_month"]

    december = await mom(None)
    assert (december["current_month"], december["previous_month"]) == ("115.12", "115.11")
    assert (december["previous_until"], december["previous_entered_later"]) == (date(2026, 11, 23), 1)
    # 那天看得到的 8 位（11/24 那位還沒來、12/5 那位還沒建檔）：預繳 5（含已註冊的 1 位）、有效 4、還沒註冊的 3。
    assert december["visit"] == {"current": 2, "previous": 8, "delta": -6}
    assert {name: december[name]["previous"] for name in ("deposit", "enrolled", "effective_deposit", "pending_deposit")} == {
        "deposit": 5, "enrolled": 1, "effective_deposit": 4, "pending_deposit": 3,
    }
    assert december["visit_to_deposit_rate"] == {"current": 50.0, "previous": 62.5, "delta": -12.5}
    assert december["visit_to_enrolled_rate"] == {"current": 0.0, "previous": 12.5, "delta": -12.5}
    # 11 月已經過完：11 月到今天（現在的狀態），和 10 月到 11/23 比，一樣差一個月。
    november = await mom("115.11")
    assert (november["previous_until"], november["previous_entered_later"]) == (date(2026, 11, 23), 0)
    assert november["visit"] == {"current": 10, "previous": 2, "delta": 8}
    assert november["visit_to_deposit_rate"]["previous"] == 50.0
    # 參觀日打成明年的那個月沒有「同期」可言，照現在的比。
    assert (await mom("116.01"))["previous_until"] == date(2026, 12, 23)


async def test_month_over_month_is_fair_when_visits_are_entered_late(db_session):
    """每天剛好來一位、一律晚三天才建檔：看 12/10，這個月數得到 7 位，上月同期也是那天數得到的 7 位，不是 10 位。
    整個上月同期都是後來才回頭補的（才剛開始用）：一位都不算，另外寫有幾位。"""
    now = datetime(2026, 12, 10, 4, tzinfo=timezone.utc)
    for month, days in ((11, 30), (12, 7)):
        for day in range(1, days + 1):
            seen = date(2026, month, day)
            add_visit(db_session, visit_date=seen, created_at=datetime(2026, month, day, 4, tzinfo=timezone.utc) + timedelta(days=3))
            add_visit(db_session, campus_key="minghua", visit_date=seen, has_deposit=True, created_at=now - timedelta(days=1))
    await db_session.commit()
    steady = (await stats.query_stats(db_session, "yihua", school_year=None, semester=None, reference_month=None, now=now))["month_over_month"]
    assert (steady["visit"], steady["previous_entered_later"]) == ({"current": 7, "previous": 7, "delta": 0}, 3)
    started = (await stats.query_stats(db_session, "minghua", school_year=None, semester=None, reference_month=None, now=now))["month_over_month"]
    assert (started["visit"]["previous"], started["effective_deposit"]["previous"], started["previous_entered_later"]) == (0, 0, 10)
    assert started["visit_to_deposit_rate"] == {"current": 100.0, "previous": None, "delta": None}


async def test_invalid_reference_month_is_422(admin_client):
    response = await admin_client.get(f"{API}/admin/admissions/stats?campus_key=yihua&reference_month=115-09")
    assert response.status_code == 422, response.text
    assert response.json()["detail"]["code"] == "INVALID_REFERENCE_MONTH"
    assert response.json()["detail"]["message"] == "月份格式應為 民國年.月，如 115.03"

    # 兩位數年份格式本身合法，但 A 的 shift_roc_month 只收三位數年份：同樣 422，不是 500。
    short_year = await admin_client.get(f"{API}/admin/admissions/stats?campus_key=yihua&reference_month=99.12")
    assert short_year.status_code == 422, short_year.text
    assert short_year.json()["detail"]["code"] == "INVALID_REFERENCE_MONTH"


async def test_stats_empty_campus(admin_client, db_session):
    """Review Focus 5：一筆訪視都沒有的校區——比率 null、參考月份 null、不報錯。"""
    result = await stats.query_stats(db_session, "renwu", school_year=115, semester=1, reference_month=None, now=NOW)

    assert result["kpi"] == {**EMPTY, "unique_visit": 0, "unique_deposit": 0}
    assert result["reference_month"] is None
    assert result["decision_summary"] == {"current_month": EMPTY, "rolling_30d": EMPTY, "rolling_90d": EMPTY, "ytd": EMPTY}
    assert result["funnel_snapshot"] == dict.fromkeys(
        ("visit", "deposit", "enrolled", "transfer_term", "effective_deposit", "pending_deposit"), 0
    )
    mom = result["month_over_month"]
    assert (mom["current_month"], mom["previous_month"]) == (None, None)
    assert mom["visit"] == {"current": 0, "previous": 0, "delta": 0}
    assert mom["visit_to_deposit_rate"] == {"current": None, "previous": None, "delta": None}
    for key in ("monthly", "by_year", "by_grade", "by_source", "top_source_names", "by_tour_guide",
                "no_deposit_reasons", "alerts", "top_action_queue"):
        assert result[key] == [], key
    assert result["month_grade"] == {}
    assert result["tour_guide_source_cross"] == {"tour_guides": [], "sources": []}
    assert result["no_deposit_total"] == 0
    assert [row["total"] for row in result["withdraw_reasons"]] == [0] * 9
    assert result["withdraw_reasons"][-1]["reason"] == "未分類"
    assert result["withdraw_total"] == 0
    assert result["no_deposit_priority"] == {"high": 0, "medium": 0, "low": 0, "other": 0}
    assert result["no_deposit_summary"] == dict.fromkeys(
        ("high_potential_count", "overdue_followup_count", "cold_count", "high_potential_backlog_count"), 0
    )
    assert result["deposit_timing"] == {
        "status": "insufficient", "visits": 0, "deposited": 0, "missing_time": 0, "backfilled": 0, "min_events": 10,
        "checkpoints": [], "half_by_day": None,
    }
    assert result["deposit_pace"] == {
        "evaluable": False, "reason": "no_reference_month", "month": None, "visits": 0, "expected": None,
        "observed": 0, "slow": False,
    }

    response = await admin_client.get(f"{API}/admin/admissions/stats?campus_key=renwu&school_year=115&semester=1")
    assert response.status_code == 200, response.text
    assert response.json()["reference_month"] is None
    assert response.json()["kpi"]["visit_to_deposit_rate"] is None


async def test_stats_permissions(reception_yihua_client, readonly_yihua_client, minghua_client, editor_client, admin_client):
    """2026-10-16 起限總管理者（admissions.stats）：統計含接待人員名字，分校管理者、接待人員、editor、readonly
    不論本校或他校一律 403（沒有 capability，不會走到校區 404）。"""
    path = f"{API}/admin/admissions/stats?campus_key="
    for client in (reception_yihua_client, minghua_client, editor_client, readonly_yihua_client):
        assert (await client.get(path + "yihua")).status_code == 403
        assert (await client.get(path + "minghua")).status_code == 403
    # 總管理者看得到任一校。
    assert (await admin_client.get(path + "yihua")).status_code == 200
    assert (await admin_client.get(path + "minghua")).status_code == 200
    # 不存在的校區：總管理者是 404。
    assert (await admin_client.get(path + "nowhere")).status_code == 404


async def test_unique_counts_keep_anonymized_rows_apart(db_session):
    """同一孩子（同姓名、同生日）兩筆訪視：其中一筆依保存政策匿名化後，不能再併成同一人。"""
    first = add_visit(db_session, child_name="王小明", birthday=date(2022, 3, 1), has_deposit=True)
    add_visit(db_session, child_name="王小明", birthday=date(2022, 3, 1), has_deposit=True)
    await db_session.commit()

    before = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month=None, now=NOW)
    assert (before["kpi"]["unique_visit"], before["kpi"]["unique_deposit"]) == (1, 1)

    retention.anonymize_visit(first, [])  # 姓名換固定文字、生日清空、anonymized_at 設值
    await db_session.commit()

    after = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month=None, now=NOW)
    assert after["kpi"]["visit"] == 2
    assert (after["kpi"]["unique_visit"], after["kpi"]["unique_deposit"]) == (2, 2)


async def test_unique_counts_keep_unnamed_children_apart(db_session):
    """2026-11-12 QA M7：到場時自動建立的訪視，孩子姓名都是同一段「（未填姓名）」、生日為空；
    不同家庭照「姓名|生日」的鍵會被併成同一個孩子，唯一幼生少算。沒有姓名也沒有生日的一筆算一個；
    有填生日的照舊用鍵（同一個孩子來兩次仍算一個）。"""
    from app.admissions.constants import MISSING_CHILD_NAME

    add_visit(db_session, child_name=MISSING_CHILD_NAME, birthday=None, has_deposit=True)
    add_visit(db_session, child_name=MISSING_CHILD_NAME, birthday=None, has_deposit=True)
    add_visit(db_session, child_name=MISSING_CHILD_NAME, birthday=date(2022, 3, 1))
    add_visit(db_session, child_name=MISSING_CHILD_NAME, birthday=date(2022, 3, 1))
    await db_session.commit()

    result = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month=None, now=NOW)
    assert result["kpi"]["visit"] == 4
    assert (result["kpi"]["unique_visit"], result["kpi"]["unique_deposit"]) == (3, 2)


def add_target(db, *, campus_key: str, grade: str, seats: int, school_year: int = 115, semester: int = 1) -> None:
    db.add(GradeIntakeTarget(
        id=uuid.uuid4(), campus_key=campus_key, grade=grade, school_year=school_year, semester=semester,
        target_seats=seats, created_at=NOW, updated_at=NOW, updated_by=None,
    ))


def rate(value, numerator, denominator) -> dict:
    return {"value": value, "numerator": numerator, "denominator": denominator}


NO_RATE = rate(None, 0, 0)


async def seed_compare(db) -> None:
    # 義華 115 上：小班已保留 1、中班已註冊 1、大班已保留 1（大班沒計畫）、小班未預繳 1；另 1 筆是下學期。
    add_visit(db, grade="小班", has_deposit=True, provisional_grade="小班")
    add_visit(db, grade="中班", has_deposit=True, enrolled=True, provisional_grade="中班")
    add_visit(db, grade="大班", has_deposit=True, provisional_grade="大班")
    add_visit(db, grade="小班")
    add_visit(db, grade="小班", has_deposit=True, target_semester=2)
    add_target(db, campus_key="yihua", grade="小班", seats=10)
    add_target(db, campus_key="yihua", grade="中班", seats=0)   # 設成 0 也算「有設定」
    # 明華 115 上：1 筆未預繳，沒有任何計畫名額。
    add_visit(db, campus_key="minghua", grade="中班")
    await db.commit()


async def test_compare_rows_and_seats(db_session):
    await seed_compare(db_session)

    result = await stats.compare(db_session, ["yihua", "minghua", "renwu"], school_year=115, semester=1, now=NOW)
    rows = result["rows"]

    assert (result["as_of"], result["school_year"], result["semester"], result["seat_semester"]) == (NOW, 115, 1, 1)
    assert [row["campus_key"] for row in rows] == ["yihua", "minghua", "renwu"]
    # 義華：4 筆、預繳 3、註冊 1、有效預繳 3、預繳未註冊 2（小班、大班保留中）
    # → 3/4＝75.0、1/4＝25.0、1/3＝33.3、1/3＝33.3。
    # 剩餘：小班 10－1－0＝9，中班 0－0－1＝－1，大班沒計畫不算 → 8；計畫合計 10＋0＝10。
    assert rows[0] == {
        "campus_key": "yihua", "visit": 4, "deposit": 3, "enrolled": 1, "transfer_term": 0,
        "effective_deposit": 3, "effective_enrolled": 1, "pending_deposit": 2,
        # 都還沒參觀滿 60 天：沒有可以比的。
        "matured": {"days": 60, "deposit_rate": NO_RATE, "enrolled_rate": NO_RATE},
        "visit_to_deposit_rate": rate(75.0, 3, 4),
        # 三校合計 3/5 → prior 4/7，義華 3/4 的範圍往合計收縮。
        "visit_to_deposit_range": {"low": 45.5, "high": 78.2},
        "visit_to_enrolled_rate": rate(25.0, 1, 4),
        "deposit_to_enrolled_rate": rate(33.3, 1, 3), "effective_to_enrolled_rate": rate(33.3, 1, 3),
        "target_seats": 10, "remaining_seats": 8, "grades_with_target": 2,
    }


async def test_compare_whole_year_counts_all_terms_and_seats_use_first_term(db_session):
    """5A：不帶學期＝件數算整學年；名額剩餘仍用名額規劃的上學期，seat_semester 標明。"""
    await seed_compare(db_session)

    result = await stats.compare(db_session, ["yihua"], school_year=115, semester=None, now=NOW)
    row = result["rows"][0]

    assert (result["school_year"], result["semester"], result["seat_semester"]) == (115, None, 1)
    # 上學期 4 筆（預繳 3）＋下學期 1 筆（預繳 1）＝5 筆、預繳 4。
    assert (row["visit"], row["deposit"], row["enrolled"]) == (5, 4, 1)
    assert row["visit_to_deposit_rate"] == rate(80.0, 4, 5)
    # 名額剩餘與上學期相同：小班 10－1＝9、中班 0－1＝－1 → 8；下學期的保留不扣上學期名額。
    assert (row["target_seats"], row["remaining_seats"]) == (10, 8)

    second = await stats.compare(db_session, ["yihua"], school_year=115, semester=2, now=NOW)
    assert (second["semester"], second["seat_semester"]) == (2, 2)
    assert (second["rows"][0]["visit"], second["rows"][0]["deposit"]) == (1, 1)
    assert second["rows"][0]["target_seats"] is None


async def test_compare_without_targets(db_session):
    """Review Focus 5：沒設計畫名額＝未設定（None），不是 0；沒資料的比率是 None。"""
    await seed_compare(db_session)

    rows = (await stats.compare(db_session, ["minghua", "renwu"], school_year=115, semester=1, now=NOW))["rows"]

    # 明華：1 筆未預繳 → 0/1＝0.0；預繳 0 → 後兩個比率分母 0＝None。
    assert rows[0] == {
        "campus_key": "minghua", "visit": 1, "deposit": 0, "enrolled": 0, "transfer_term": 0,
        "effective_deposit": 0, "effective_enrolled": 0, "pending_deposit": 0,
        "matured": {"days": 60, "deposit_rate": NO_RATE, "enrolled_rate": NO_RATE},
        "visit_to_deposit_rate": rate(0.0, 0, 1),
        # 明華 0/1、仁武 0/0 合計 0/1 → prior 1/3；範圍不是 0–0%（Review Focus 3）。
        "visit_to_deposit_range": {"low": 13.9, "high": 48.5},
        "visit_to_enrolled_rate": rate(0.0, 0, 1),
        "deposit_to_enrolled_rate": NO_RATE, "effective_to_enrolled_rate": NO_RATE,
        "target_seats": None, "remaining_seats": None, "grades_with_target": 0,
    }
    # 仁武：沒有任何訪視。
    assert rows[1]["visit"] == 0
    assert rows[1]["visit_to_deposit_rate"] == NO_RATE
    assert (rows[1]["target_seats"], rows[1]["remaining_seats"]) == (None, None)
    assert rows[1]["visit_to_deposit_range"] is None


async def test_compare_ranges(db_session):
    """Review Focus 3：五校合計 0 筆預繳時，各校範圍不是 0–0%。"""
    add_visit(db_session, campus_key="minghua", grade="中班")
    add_visit(db_session, campus_key="renwu", grade="小班")
    add_visit(db_session, campus_key="renwu", grade="小班")
    await db_session.commit()

    rows = (await stats.compare(db_session, ["minghua", "renwu"], school_year=115, semester=1, now=NOW))["rows"]

    # 合計 0/3 → prior 1/5；0/1 與 0/2 的範圍下限 0 附近、上限 > 0。
    assert rows[0]["visit_to_deposit_range"]["high"] > 0
    assert rows[1]["visit_to_deposit_range"]["high"] > 0
    assert rows[1]["visit_to_deposit_range"]["high"] < rows[0]["visit_to_deposit_range"]["high"]


async def test_compare_endpoint_scope(admin_client, minghua_client, reception_yihua_client, editor_client, db_session):
    await seed_compare(db_session)
    path = f"{API}/admin/admissions/compare?school_year=115&semester=1"

    everyone = await admin_client.get(path)
    assert everyone.status_code == 200, everyone.text
    body = everyone.json()
    assert body["as_of"]
    assert (body["school_year"], body["semester"]) == (115, 1)
    assert [row["campus_key"] for row in body["rows"]] == ["yihua", "minghua", "chongde", "international", "renwu"]
    assert body["rows"][0]["remaining_seats"] == 8

    # 2026-10-16 起限總管理者（admissions.stats）：分校帳號、接待人員、editor 一律 403，看不到任何校區。
    for client in (minghua_client, reception_yihua_client, editor_client):
        assert (await client.get(path)).status_code == 403
    assert body["seat_semester"] == 1

    # 學期選填：只帶學年＝件數整學年（上下學期都算）、名額用上學期、seat_semester 標 1。
    whole = await admin_client.get(f"{API}/admin/admissions/compare?school_year=115")
    assert whole.status_code == 200, whole.text
    whole_body = whole.json()
    assert (whole_body["semester"], whole_body["seat_semester"]) == (None, 1)
    assert (whole_body["rows"][0]["visit"], whole_body["rows"][0]["remaining_seats"]) == (5, 8)
    second = (await admin_client.get(f"{API}/admin/admissions/compare?school_year=115&semester=2")).json()
    assert (second["semester"], second["seat_semester"]) == (2, 2)
    # 不帶學年＝所有入學學年（2026-12-23），沒填入學學年的也算；沒有哪一年的名額可比，兩欄是 null。
    add_visit(db_session, target_school_year=116)
    add_visit(db_session, target_school_year=None, target_semester=None)
    await db_session.commit()
    every = (await admin_client.get(f"{API}/admin/admissions/compare")).json()
    assert (every["school_year"], every["semester"]) == (None, None)
    assert every["rows"][0]["visit"] == whole_body["rows"][0]["visit"] + 2
    assert (every["rows"][0]["target_seats"], every["rows"][0]["remaining_seats"], every["rows"][0]["grades_with_target"]) == (None, None, 0)
    first_terms = (await admin_client.get(f"{API}/admin/admissions/compare?semester=1")).json()
    assert first_terms["rows"][0]["visit"] <= every["rows"][0]["visit"]


# ── 未預繳明細（C2b）：園務 GET /no-deposit-analysis（stats.py:938-1005）──

EVALUATING = "課程／環境仍在評估"
COST = "費用考量"
OTHER_SCHOOL = "已有其他就學選項／比較他校"
UNSPECIFIED = "未註明／待追蹤"
RECORD_KEYS = {
    "id", "month", "seq_no", "child_name", "grade", "no_deposit_reason", "no_deposit_reason_detail",
    "source", "referrer", "parent_response", "created_at", "priority", "cold",
    "visit_date", "target_school_year", "target_semester", "follow_up_at", "last_contacted_at", "state", "anonymized", "contact",
}
# seed_no_deposit 的 N1–N7 依「月份降序、序號數字升序」排好的順序。
ALL_SEVEN = ["陳小魚", "林小安", "黃小雨", "王小樹", "李小美", "周小宇", "鄭小芸"]


def add_numbered(db, seq_no: str | None, **kwargs) -> RecruitmentVisit:
    """add_visit 不配序號（seq_no=None）；名單要驗排序，這裡補上。"""
    visit = add_visit(db, **kwargs)
    visit.seq_no = seq_no
    return visit


async def seed_no_deposit(db) -> uuid.UUID:
    """未預繳明細的合成資料：義華 115 學年上學期 N1–N7 在母體內，X1–X4 不在。回傳 N1 的 id。

    逾期、冷名單看參觀日（2026-10-06 起，和園務看建檔時間分歧）：台北今天 10-01，逾 14 天＝參觀日 <= 09-17，
    冷名單＝參觀日 <= 07-03。建檔時間刻意和參觀日對不上（補登、隔很久才建），證明不看建檔。

    | 筆 | 參觀日 → 月份 | 序號 | 姓名 | 年級 | 未預繳原因（潛力） | 建檔 | 逾 14 天 | 冷名單 |
    | N1 | 09-03 → 115.09 | 2 | 林小安 | 小班 | 時程未到／仍在觀望（高） | 20 天前 | 是 | |
    | N2 | 09-17 → 115.09 | 10 | 黃小雨 | 幼幼班 | 費用考量（中） | 3 天前 | 是（剛好 14 天） | |
    | N3 | 09-18 → 115.09 | 1 | 陳小魚 | 中班 | 課程／環境仍在評估（高） | 30 天前 | （差 1 天） | |
    | N4 | 08-20 → 115.08 | 5 | 王小樹 | 大班 | （NULL，未分類） | 3 天前（補登） | 是 | |
    | N5 | 07-03 → 115.07 | 3 | 周小宇 | 小班 | 已有其他就學選項／比較他校（低） | 10 天前（補登） | 是 | 是（剛好 90 天） |
    | N6 | 07-04 → 115.07 | 1 | 李小美 | 中班 | 未註明／待追蹤（—） | 120 天前 | 是 | （差 1 天） |
    | N7 | 2025-12-15 → 114.12 | 4 | 鄭小芸 | 大班 | 時程未到／仍在觀望（高） | 290 天前 | 是 | 是 |

    X1 已預繳、X2 退預繳（殘留高潛力原因）、X3 下學期、X4 明華。
    """
    y = 2026
    n1 = add_numbered(db, "2", visit_date=date(y, 9, 3), child_name="林小安", birthday=date(2022, 6, 4), grade="小班",
                      source="Facebook", referrer="林老師", no_deposit_reason=HIGH, created_at=days_ago(20))
    n1.no_deposit_reason_detail = "想等明年再決定"
    n1.parent_response = "下週再電訪"
    n1.phone = "0912345678"
    n1.address = "高雄市三民區測試路 1 號"
    n1_id = n1.id  # commit 後再讀屬性會觸發 lazy refresh，先記下來
    add_numbered(db, "10", visit_date=date(y, 9, 17), child_name="黃小雨", grade="幼幼班", no_deposit_reason=COST,
                 created_at=days_ago(3))
    add_numbered(db, "1", visit_date=date(y, 9, 18), child_name="陳小魚", grade="中班", no_deposit_reason=EVALUATING,
                 created_at=days_ago(30))
    add_numbered(db, "5", visit_date=date(y, 8, 20), child_name="王小樹", grade="大班", created_at=days_ago(3))
    add_numbered(db, "3", visit_date=date(y, 7, 3), child_name="周小宇", grade="小班", no_deposit_reason=OTHER_SCHOOL,
                 created_at=days_ago(10))
    add_numbered(db, "1", visit_date=date(y, 7, 4), child_name="李小美", grade="中班", no_deposit_reason=UNSPECIFIED,
                 created_at=days_ago(120))
    add_numbered(db, "4", visit_date=date(2025, 12, 15), child_name="鄭小芸", grade="大班", no_deposit_reason=HIGH,
                 created_at=days_ago(290))
    add_numbered(db, "3", visit_date=date(y, 9, 10), child_name="何小森", grade="小班", has_deposit=True,
                 created_at=days_ago(30))
    add_numbered(db, "4", visit_date=date(y, 9, 12), child_name="許小樂", grade="小班", no_deposit_reason=HIGH,
                 withdrawn_at=days_ago(2), created_at=days_ago(30))
    add_numbered(db, "5", visit_date=date(y, 9, 15), child_name="蘇小晨", grade="小班", no_deposit_reason=HIGH,
                 target_semester=2, created_at=days_ago(30))
    add_numbered(db, "1", campus_key="minghua", visit_date=date(y, 9, 3), child_name="楊小禾", grade="小班",
                 no_deposit_reason=HIGH, created_at=days_ago(30))
    await db.commit()
    return n1_id


async def no_deposit(db, campus_key: str = "yihua", **changes) -> dict:
    params = {
        "school_year": 115, "semester": 1, "reason": None, "grade": None, "priority": None,
        "overdue_days": None, "cold_only": None, "page": 1, "page_size": 100, **changes,
    }
    return await stats.no_deposit_records(db, campus_key, now=NOW, **params)


def names(result: dict) -> list[str]:
    return [row["child_name"] for row in result["records"]]


async def test_no_deposit_records_population_order_and_fields(db_session):
    """母體同 C1 的 no_deposit（未預繳且未退出、篩入學學年學期）；月份降序、序號依數字升序。"""
    n1_id = await seed_no_deposit(db_session)

    result = await no_deposit(db_session)

    # X1 已預繳、X2 已退出、X3 下學期、X4 明華都不在。
    # 115.09 的序號 1、2、10（字串排序會是 1、10、2）→ 115.08 → 115.07 的 1、3 → 114.12（跨民國年照月份降序）。
    assert names(result) == ALL_SEVEN
    assert (result["total"], result["page"], result["page_size"]) == (7, 1, 100)
    # 高潛力 N1 N3 N7＝3；參觀日 <= 09-17：N1 N2 N4 N5 N6 N7＝6（N3 差 1 天不算）；<= 07-03：N5 N7＝2（N6 差 1 天不算）。
    assert result["summary"] == {"high_potential_count": 3, "overdue_followup_count": 6, "cold_count": 2}
    # 與 /stats 同口徑：統計寫幾筆，名單就是幾筆；三個數字也對得起來。
    overall = await stats.query_stats(db_session, "yihua", school_year=115, semester=1, reference_month=None, now=NOW)
    assert result["total"] == overall["no_deposit_total"]
    assert {key: overall["no_deposit_summary"][key] for key in result["summary"]} == result["summary"]

    lin = result["records"][1]
    assert set(lin) == RECORD_KEYS  # 不含電話、地址、生日
    assert lin == {
        "id": n1_id, "month": "115.09", "seq_no": "2", "child_name": "林小安", "grade": "小班",
        "no_deposit_reason": HIGH, "no_deposit_reason_detail": "想等明年再決定", "source": "Facebook",
        "referrer": "林老師", "parent_response": "下週再電訪", "created_at": days_ago(20), "priority": "high", "cold": False,
        "visit_date": date(2026, 9, 3), "target_school_year": 115, "target_semester": 1, "follow_up_at": None, "last_contacted_at": None,
        "state": "open", "anonymized": False, "contact": "never",
    }
    # 潛力：「未註明／待追蹤」與沒填原因（未分類）都是 None；冷名單＝參觀滿 90 天。
    assert [(row["priority"], row["cold"]) for row in result["records"]] == [
        ("high", False), ("high", False), ("medium", False), (None, False), (None, False), ("low", True), ("high", True),
    ]


async def test_no_deposit_records_filters_keep_summary(db_session):
    """潛力、冷名單只篩名單，summary 不變；逾期天數同園務：篩名單，也決定 summary 的逾期筆數；原因與班別兩邊都篩。"""
    await seed_no_deposit(db_session)
    base = (await no_deposit(db_session))["summary"]

    high = await no_deposit(db_session, priority="high")
    assert (names(high), high["total"], high["summary"]) == (["陳小魚", "林小安", "鄭小芸"], 3, base)
    assert names(await no_deposit(db_session, priority="medium")) == ["黃小雨"]
    assert names(await no_deposit(db_session, priority="low")) == ["周小宇"]

    # 畫面的「逾 14 天」開關：summary 的逾期本來就用 14 天，所以不變。
    overdue = await no_deposit(db_session, overdue_days=14)
    assert (names(overdue), overdue["summary"]) == (["林小安", "黃小雨", "王小樹", "李小美", "周小宇", "鄭小芸"], base)
    # 逾 25 天（參觀日 <= 09-06）：N2 也掉出去；summary 只有逾期筆數跟著天數變（園務 effective_overdue_days）。
    overdue_25 = await no_deposit(db_session, overdue_days=25)
    assert names(overdue_25) == ["林小安", "王小樹", "李小美", "周小宇", "鄭小芸"]
    assert overdue_25["summary"] == {**base, "overdue_followup_count": 5}

    cold = await no_deposit(db_session, cold_only=True)
    assert (names(cold), cold["total"], cold["summary"]) == (["周小宇", "鄭小芸"], 2, base)
    assert names(await no_deposit(db_session, cold_only=False)) == ALL_SEVEN  # 園務只在 true 時篩
    assert names(await no_deposit(db_session, priority="high", overdue_days=14)) == ["林小安", "鄭小芸"]

    # 原因、班別：名單與 summary 都只算符合的（園務 base_query）。
    by_reason = await no_deposit(db_session, reason=HIGH)
    assert names(by_reason) == ["林小安", "鄭小芸"]
    assert by_reason["summary"] == {"high_potential_count": 2, "overdue_followup_count": 2, "cold_count": 1}
    by_grade = await no_deposit(db_session, grade="小班")
    assert names(by_grade) == ["林小安", "周小宇"]
    assert by_grade["summary"] == {"high_potential_count": 1, "overdue_followup_count": 2, "cold_count": 1}


async def test_no_deposit_records_cutoff_is_inclusive(db_session):
    """參觀剛好滿 14／90 天就算逾期／冷名單（<=，同園務）；差 1 天就不算。看參觀日，不看建檔時間。"""
    await seed_no_deposit(db_session)

    overdue = names(await no_deposit(db_session, overdue_days=14))
    assert "黃小雨" in overdue      # 09-17 參觀，剛好 14 天（3 天前才建檔）
    assert "陳小魚" not in overdue  # 09-18 參觀（30 天前就建檔）
    assert "王小樹" in overdue      # 08-20 參觀，3 天前才補登
    cold = {row["child_name"]: row["cold"] for row in (await no_deposit(db_session))["records"]}
    assert (cold["周小宇"], cold["李小美"]) == (True, False)  # 07-03 參觀（10 天前補登）／07-04（120 天前建檔）
    assert names(await no_deposit(db_session, cold_only=True)) == ["周小宇", "鄭小芸"]


async def test_no_deposit_cutoff_uses_taipei_date(db_session):
    """「今天」是台北日期：UTC 10-01 16:30＝台北 10-02 00:30，09-18 參觀的那筆就滿 14 天了。"""
    await seed_no_deposit(db_session)
    after_midnight = datetime(2026, 10, 1, 16, 30, tzinfo=timezone.utc)
    before_midnight = datetime(2026, 10, 1, 15, 59, tzinfo=timezone.utc)

    def overdue_at(now):
        return stats.no_deposit_records(
            db_session, "yihua", school_year=115, semester=1, reason=None, grade=None, priority=None,
            overdue_days=14, cold_only=None, page=1, page_size=100, now=now,
        )

    assert "陳小魚" in names(await overdue_at(after_midnight))
    assert "陳小魚" not in names(await overdue_at(before_midnight))
    summary = (await stats.query_stats(
        db_session, "yihua", school_year=115, semester=1, reference_month=None, now=after_midnight,
    ))["no_deposit_summary"]
    assert summary["overdue_followup_count"] == 7


async def test_no_deposit_records_pagination(db_session):
    await seed_no_deposit(db_session)

    pages = [await no_deposit(db_session, page=page, page_size=3) for page in (1, 2, 3, 4)]

    # 排序固定，換頁不重複、不漏；超過最後一頁回空陣列，total 照算。
    assert [names(result) for result in pages] == [ALL_SEVEN[0:3], ALL_SEVEN[3:6], ALL_SEVEN[6:], []]
    assert {(result["total"], result["page_size"]) for result in pages} == {(7, 3)}
    assert [result["page"] for result in pages] == [1, 2, 3, 4]


async def test_no_deposit_records_empty_campus(db_session):
    await seed_no_deposit(db_session)

    result = await no_deposit(db_session, "renwu", priority="high")

    assert result == {
        "total": 0, "page": 1, "page_size": 100,
        "summary": {"high_potential_count": 0, "overdue_followup_count": 0, "cold_count": 0},
        "states": {"contact": 0, "due": 0, "never": 0, "open": 0, "dropped": 0, "passed": 0},
        "records": [],
    }


async def test_no_deposit_records_states_and_urgency(db_session):
    """現在是哪一種、該不該聯絡（2026-12-23）：states 受其他篩選影響、不受 state 影響；選了 state，最近才該聯絡的在最上面。
    今天是台北 10-01；要讀 114 下學期（02-01 開始）、07-03 參觀的到今天剛好滿 90 天＝入學時間已過，07-04 的差一天。"""
    await seed_no_deposit(db_session)
    rows = {row.child_name: row for row in await db_session.scalars(
        select(RecruitmentVisit).where(RecruitmentVisit.campus_key == "yihua")
    )}
    for name in ("周小宇", "李小美"):
        rows[name].target_school_year, rows[name].target_semester = 114, 2
    rows["王小樹"].follow_up_at = NOW - timedelta(days=2)         # 約好的時間到了
    rows["黃小雨"].follow_up_at = NOW + timedelta(days=3)         # 排了、還沒到
    add_contact(db_session, rows["林小安"], NOW - timedelta(days=5))  # 聯絡過、不用再追
    rows["鄭小芸"].follow_up_at = NOW - timedelta(days=9)         # 去年參觀，但有人排了聯絡：還在追
    await db_session.commit()

    every_term = {"school_year": None, "semester": None}
    everyone = await no_deposit(db_session, **every_term)
    # 沒選 state：順序照舊（月份降序、序號升序；蘇小晨是下學期的）。
    assert names(everyone) == ["陳小魚", "林小安", "蘇小晨", "黃小雨", "王小樹", "李小美", "周小宇", "鄭小芸"]
    assert everyone["states"] == {"contact": 5, "due": 2, "never": 3, "open": 6, "dropped": 1, "passed": 1}
    assert {row["child_name"]: (row["state"], row["contact"]) for row in everyone["records"]} == {
        "陳小魚": ("open", "never"), "林小安": ("dropped", None), "蘇小晨": ("open", "never"), "黃小雨": ("open", "scheduled"),
        "王小樹": ("open", "due"), "李小美": ("open", "never"), "周小宇": ("passed", None), "鄭小芸": ("open", "due"),
    }

    contact = await no_deposit(db_session, state="contact", **every_term)
    # 約好 09-29 的、09-22 的，和 09-18、09-15、07-04 參觀還沒聯絡過的（參觀滿 3 天那天：09-21、09-18、07-07）放在一起排。
    assert (names(contact), contact["total"]) == (["王小樹", "鄭小芸", "陳小魚", "蘇小晨", "李小美"], 5)
    assert contact["states"] == everyone["states"]
    assert contact["summary"] == everyone["summary"]
    assert names(await no_deposit(db_session, state="open", **every_term)) == ["王小樹", "鄭小芸", "陳小魚", "蘇小晨", "李小美", "黃小雨"]
    # 同一天該聯絡的，約好的在前：07-04 參觀的那位滿 3 天是 07-07，另一位約在 07-07。
    rows["黃小雨"].follow_up_at = datetime(2026, 7, 7, 2, 0, tzinfo=timezone.utc)
    await db_session.commit()
    assert names(await no_deposit(db_session, state="contact", **every_term)) == ["王小樹", "鄭小芸", "陳小魚", "蘇小晨", "黃小雨", "李小美"]
    # 同一天約好的照時間先後：鄭小芸和王小樹同一天、早兩個小時。
    was, rows["鄭小芸"].follow_up_at = rows["鄭小芸"].follow_up_at, rows["王小樹"].follow_up_at - timedelta(hours=2)
    await db_session.commit()
    assert names(await no_deposit(db_session, state="contact", **every_term))[:2] == ["鄭小芸", "王小樹"]
    rows["鄭小芸"].follow_up_at = was
    rows["黃小雨"].follow_up_at = NOW + timedelta(days=3)
    await db_session.commit()
    assert names(await no_deposit(db_session, state="dropped", **every_term)) == ["林小安"]
    assert names(await no_deposit(db_session, state="passed", **every_term)) == ["周小宇"]
    # 潛力等篩選兩邊都套：高潛力裡該聯絡的。
    high = await no_deposit(db_session, state="contact", priority="high", **every_term)
    assert (names(high), high["states"]["contact"], high["states"]["dropped"]) == (["鄭小芸", "陳小魚", "蘇小晨"], 3, 1)
    # 「未分類」（還沒填原因）也篩得到：原因分佈最多的常常是這一列。
    unfilled = await no_deposit(db_session, reason="未分類", **every_term)
    assert names(unfilled) == [row["child_name"] for row in everyone["records"] if row["no_deposit_reason"] is None] != []
    # 已匿名化的沒有姓名電話、聯絡不了：不管哪天參觀，都不會叫人聯絡。
    rows["陳小魚"].anonymized_at = NOW
    await db_session.commit()
    left = await no_deposit(db_session, **every_term)
    assert left["states"] == {"contact": 4, "due": 2, "never": 2, "open": 5, "dropped": 1, "passed": 2}
    assert {row["contact"] for row in left["records"] if row["state"] == "passed"} == {None}


async def test_no_deposit_records_endpoint(admin_client, db_session):
    await seed_no_deposit(db_session)
    path = f"{API}/admin/admissions/no-deposit-records?campus_key=yihua&school_year=115&semester=1"

    response = await admin_client.get(path)
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["total"], body["page"], body["page_size"]) == (7, 1, 100)
    assert [row["child_name"] for row in body["records"]] == ALL_SEVEN
    assert set(body["records"][1]) == RECORD_KEYS
    # 電話、地址、生日不在回應裡（N1 三個都有填）。
    for secret in ("0912345678", "測試路", "2022-06-04"):
        assert secret not in response.text, secret

    filtered = await admin_client.get(path + "&priority=high&page=1&page_size=2")
    assert filtered.status_code == 200, filtered.text
    assert (filtered.json()["total"], [row["child_name"] for row in filtered.json()["records"]]) == (3, ["陳小魚", "林小安"])

    base = f"{API}/admin/admissions/no-deposit-records?campus_key=yihua"
    urgent = await admin_client.get(f"{base}&school_year=115&semester=1&state=contact")
    assert urgent.status_code == 200, urgent.text
    assert {row["state"] for row in urgent.json()["records"]} <= {"open"}
    for bad in ("priority=urgent", "state=waiting", "overdue_days=0", "overdue_days=366", "page=0", "page_size=0", "page_size=501", "semester=3"):
        assert (await admin_client.get(f"{base}&{bad}")).status_code == 422, bad


async def test_no_deposit_records_permissions(reception_yihua_client, readonly_yihua_client, minghua_client, editor_client, admin_client):
    """名單含孩子姓名：權限同統計（2026-10-16 起限總管理者 admissions.stats；其他角色不論本校或他校一律 403）。"""
    path = f"{API}/admin/admissions/no-deposit-records?campus_key="
    for client in (reception_yihua_client, minghua_client, editor_client, readonly_yihua_client):
        assert (await client.get(path + "yihua")).status_code == 403
        assert (await client.get(path + "minghua")).status_code == 403
    assert (await admin_client.get(path + "yihua")).status_code == 200
    assert (await admin_client.get(path + "minghua")).status_code == 200
    assert (await admin_client.get(path + "nowhere")).status_code == 404

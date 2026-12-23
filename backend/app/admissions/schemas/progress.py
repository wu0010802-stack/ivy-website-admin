"""招生進度（2026-12-23 規格 §3）：招生統計的第一頁與各校一列。"""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel


class ProgressCounts(BaseModel):
    """一筆訪視剛好在一種狀態：visits＝deposits＋withdrawn＋open＋dropped＋passed；enrolled 已含在 deposits。"""

    visits: int
    deposits: int
    enrolled: int
    withdrawn: int
    # 參觀過、還沒預繳的三種（waiting.py）：還在考慮、不用再追、入學時間已過。
    open: int
    dropped: int
    passed: int


class ProgressChange(BaseModel):
    current: int
    previous: int


class ProgressRecent(BaseModel):
    """近 days 天（含今天）與前 days 天各發生幾件：依參觀日、標記預繳那天、註冊日、退出那天。"""

    days: int
    date_from: date
    date_to: date
    # 最早一筆的參觀日或建檔日晚於前一段的開頭：才剛開始記，兩段不能比。
    comparable: bool
    visits: ProgressChange
    deposits: ProgressChange
    enrollments: ProgressChange
    withdrawals: ProgressChange
    # 預繳過、註冊了卻不知道是哪一天（舊資料沒有紀錄，或事後補登），不在 deposits、enrollments 裡。
    deposits_without_date: int
    enrollments_without_date: int


class ProgressHappened(BaseModel):
    deposits: int
    enrollments: int
    withdrawals: int


class ProgressEarly(BaseModel):
    deposits: int
    visits: int


class ProgressMonth(ProgressCounts):
    """民國月份「115.09」。計數是那個月參觀的家長現在的狀態；happened 是那個月發生的件數。"""

    month: str
    happened: ProgressHappened
    # 參觀後 early_days 天內預繳的；這個月還有人沒滿那麼多天、或整個月都是事後補登的就是 None。
    early: ProgressEarly | None


class ProgressGrade(ProgressCounts):
    # 四個年級、未滿 2 歲，None＝沒填。
    grade: str | None


class ProgressSeatGrade(BaseModel):
    grade: str
    estimate: int
    target: int | None
    # 預估－目標：負的是還缺，正的是超額；沒設目標是 None。
    gap: int | None


class ProgressSeats(BaseModel):
    """編班與缺額的預估人數對目標（roster/calc.py 同一支算法）。"""

    estimate: int
    # 四個年級都設了目標才有合計。
    target: int | None
    gap: int | None
    # 全校三段目標的下一段（base／boost／top）與還差幾人；都達成或沒設是 None。
    next_tier: str | None
    next_tier_short: int | None
    grades: list[ProgressSeatGrade]


class ProgressTermKey(BaseModel):
    school_year: int
    semester: int


class ProgressTerm(ProgressCounts):
    # None＝沒填入學學期。
    school_year: int | None
    semester: int | None
    starts_on: date | None
    ended: bool
    grades: list[ProgressGrade]
    # 只有這學年下學期與下一個 8 月有；沒在用編班表的學校是 None。
    seats: ProgressSeats | None


class ProgressLastYear(ProgressTermKey):
    """去年同一個學期最後的新生數字（資料匯入的歷年註冊；沒匯入或欄位不全是 None）。"""

    as_of: date
    visits: int
    deposits: int
    registered: int


class ProgressContact(BaseModel):
    """還在考慮、現在該聯絡的家長：約好的時間到了（due），或參觀滿幾天還沒排聯絡時間（never，含取消預繳後還沒重新聯絡的）。"""

    total: int
    due: int
    due_since: date | None
    never: int
    never_since: date | None


class ProgressMissing(BaseModel):
    """待處理的各有幾筆（completeness.py，訪視明細 missing 篩選同一組條件）。grade、category、guide、reason 只看近半年參觀的。"""

    term: int
    grade: int
    category: int
    guide: int
    reason: int
    # 已預繳、入學學期開始滿兩週了，還沒標記註冊。
    enroll: int
    # 已預繳，約好的聯絡時間到了。
    follow_up: int
    # 退出了、還沒選退出原因分類。
    withdraw_reason: int


class ProgressChannelRow(BaseModel):
    channel: str
    visits: int
    deposits: int


class ProgressChannels(BaseModel):
    days: int
    visits: int
    # 可複選，各列相加會大於 visits。
    rows: list[ProgressChannelRow]


class AdmissionsProgressOut(BaseModel):
    as_of: datetime
    campus_key: str
    # 這一校全部的招生訪視筆數；0 就只寫一句還沒有。
    visits: int
    recent: ProgressRecent
    months: list[ProgressMonth]
    early_days: int
    terms: list[ProgressTerm]
    # 開頭那句話講的學期：下一個 8 月，除非最近 90 天明顯更多家長要別的學期。
    main_term: ProgressTermKey
    last_year: ProgressLastYear | None
    contact: ProgressContact
    # 場次過了還沒標記到場或沒來的預約。
    unmarked: int
    # 看板已經退預繳、編班表還掛著的幼生（只算在預估裡的）：離目標還差幾位會少算這幾位。
    roster_stale: int
    missing: ProgressMissing
    channels: ProgressChannels


class ProgressCampusRow(BaseModel):
    campus_key: str
    visits: ProgressChange
    deposits: ProgressChange
    comparable: bool
    # 下一個 8 月入學的那一屆。
    intake: ProgressCounts
    seats: ProgressSeats | None
    contact: int
    unmarked: int


class AdmissionsProgressCampusesOut(BaseModel):
    as_of: datetime
    days: int
    term: ProgressTermKey
    rows: list[ProgressCampusRow]

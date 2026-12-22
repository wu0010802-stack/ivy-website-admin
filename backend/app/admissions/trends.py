"""里的變化（docs/specs/2026-10-14-admissions-village-trends-design.md §5、§6）：/admin/admissions/area/trends。

只讀：不 flush、不 commit、不寫稽核。回應只有里層級的公開資料與加總，不含家長個資。
半徑內的里同招生機會：里界面積重心在本校半徑內（boundaries.village_centroids）。

- 這一年淨增（V1）：本月 M 的 2–5 歲 − 一年前 M−12 的 1–4 歲（同一批孩子）＝這一年搬進來減搬出去的
  幼兒園年紀孩子。要有兩個月份的年齡歷史，以及 M 往回 12 個月內至少 10 個月的遷入遷出（判斷里界調整）。
- 近 12 個月出生、全年齡淨遷入（V2）：各自以表裡最新的月份往回 12 個月，有資料的月份相加。
- 出生和前一年同月份比只在半徑合計（V3、V4），只比兩段都有資料的月份，不到 6 個月、或前一年可比的出生不到 20 位不比；
  另有每 12 個月一期、最多 6 期的出生數（births_series，出生走勢規格）。
- 里界調整（V5）：上面三個期間內代碼頭尾不齊，或某個月行政區域調整人數（增或減取大）≥ 該里人口 1% 且
  ≥ 20 人的里，同一區的合併成一組（含已廢止的舊代碼），數字整組相加；組裡只要有一個里在半徑內，整組列一列。
- 分級（V6）：戶籍是全數登記不是抽樣，不做統計檢定，用固定門檻。
- 所得（V9，C 段）：最新年度的中位數，只當背景，不排序、不分級、不進合計。合併組不列（中位數不能相加）；
  里界在所得年度之後調整過（V5 的門檻，看遷入遷出表裡所有存著的月份）的里照列，另標 income_boundary_changed。
- 新屋交屋（V7、V8，B2 段）：最新季往回 4 季、到里（exact、nearby、street）的筆數，另回最近一季。多數里是 0，
  匯入了新成屋 0 就是 0；只到區、待比對、里名對不到里界的不進里表，另回「範圍內的區沒對到里的筆數」。合併組整組相加，
  另回各代碼自己的筆數（新屋交屋是用當前門牌比對的流量，不需要合併就能比；地圖靠它替組內各里上色）。
- 在建預售（2026-10-20 預售建案規格 P10）：住宅、沒有第 1 次登記日、建照日在往回 6 年內的預售建案，依比到的里加總戶數
  （parcel、exact、nearby、street 才算到里；只到區、待比對的不進里表，另回半徑內有里的區裡沒對到里的案數）。沒匯入是 null，
  匯入了沒有是 0；合併組整組相加，另回各代碼自己的戶數（地圖靠它替組內各里上色）。
- 國小學區（V10、V11，D 段）：每列寫對到的國小（部分鄰、自由學區另標）。「依國小學區」只列學區碰到半徑內任一個里
  的國小，每所合計**整個學區**（含半徑外的里）的孩子、這一年淨增與參觀人數；部分里與自由學區的里同時算進每一所，
  各列不能相加。參觀人數的母體同 /area/opportunity（頁首校區＋入學學年學期，到里且未匿名化）。

- 同比環比（2026-12-07）：每一列與半徑合計另回 compare。2–5 歲、0–1 歲回上月（M−1）與去年同月（M−12）同一個年齡層的
  人數（和「這一年淨增」比同一批孩子不同，這裡比的是同一個年齡層的人數）；出生、結婚、淨遷入回前 12 個月（同比）、
  近 3 個月與再往前 3 個月（環比）、去年同 3 個月。單一里的單月數字太小，流量的環比一律看 3 個月。要比的月份在表裡不齊、
  那一列在那段期間沒有資料就是 null；前一年那 12 個月裡里界調整過（V5 的門檻）的列，前一年的數字是舊範圍，前 12 個月與
  去年同 3 個月是 null——這個判斷只影響 compare，不改變哪些里合併成一組。半徑合計的流量直接加總所有代碼，不看里界
  （同出生和前一年比）；2–5 歲、0–1 歲要每一列都比得出來才有合計。

這些都是描述性的數字，不預測、不打分（招生統計「不做」清單不變）。"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admissions.area import campus_out
from app.admissions.geo import boundaries
from app.admissions.geo import income as income_io
from app.admissions.geo import new_homes as new_homes_io
from app.admissions.geo import presale as presale_io
from app.admissions.geo import school_districts as sd
from app.admissions.geo import village_series as series_io
from app.admissions.geo.models import (
    PRESALE_VILLAGE_LEVELS,
    VILLAGE_LEVELS,
    GeoDatasetStatus,
    GeoNewHomeSale,
    GeoPresaleBuildcase,
    GeoVillageAges,
    GeoVillageBirths,
    GeoVillageMarriages,
    GeoVillageIncome,
    GeoVillageMigration,
    GeoVillagePopulation,
)
from app.admissions.geo.projection import haversine_m
from app.admissions.opportunity import visits_by_village
from app.admissions.stats import pct
from app.common.timezones import today_local

# 本月 2–5 歲（幼兒園年紀，同招生機會）；一年前的同一批孩子是 1–4 歲。
KIDS_BAND = (2, 5)
YEAR_AGO_BAND = (1, 4)
PERIOD_MONTHS = 12
# 判斷里界調整至少要有幾個月的遷入遷出；出生和前一年比至少要比幾個月。
MIN_MIGRATION_MONTHS = 10
MIN_COMPARE_MONTHS = 6
# 出生走勢（2026-10-14 規格 S3、S5）：最多幾期、一期至少有幾個月的資料才列、前一年可比的出生至少幾位才算增減。
BIRTH_PERIODS = 6
MIN_PERIOD_MONTHS = 10
MIN_CHANGE_BASE = 20
# 一年前 1–4 歲不到這個數字：「孩子少」，不分級。
FEW_BASE = 20
# 里界調整的門檻：調整人數（增或減取大）≥ 該里人口的這個比例，而且 ≥ 這個人數。
BOUNDARY_SHARE = 0.01
BOUNDARY_MIN_PEOPLE = 20
DISTANCE_ROUND_M = 100
# 新屋交屋看最新季往回幾季。
NEW_HOME_SEASONS = 4
# 同比環比（2026-12-07）：0–1 歲；流量的環比看近幾個月。
INFANT_BAND = (0, 1)
RECENT_MONTHS = 3
_FLOW_KEYS = ("prev_12m", "last_3m", "prev_3m", "year_ago_3m")
_STOCK_KEYS = ("children_month_ago", "children_year_ago", "infants_month_ago", "infants_year_ago")


def kids_level(net: int | None, base: int | None) -> str:
    """孩子增減的分級（規格 V6）：up2 增加多／up1 增加／flat 差不多／down1 減少／down2 減少多；
    一年前 1–4 歲不到 20 位是 few，算不出來是 unknown。"""
    if net is None or base is None:
        return "unknown"
    if base < FEW_BASE:
        return "few"
    share = net / base
    if net >= 5 and share >= 0.10:
        return "up2"
    if net >= 3 and share >= 0.03:
        return "up1"
    if net <= -5 and share <= -0.10:
        return "down2"
    if net <= -3 and share <= -0.03:
        return "down1"
    return "flat"


def _round_distance(meters: float) -> int:
    return int(round(meters / DISTANCE_ROUND_M) * DISTANCE_ROUND_M)


async def _label(db: AsyncSession, dataset: str) -> str | None:
    status = await db.get(GeoDatasetStatus, dataset)
    return status.label if status is not None and status.active_version is not None else None


async def _income(db: AsyncSession, districts: set[str]) -> tuple[int | None, str, dict[str, int]]:
    """(使用中的所得年度, 顯名與附註, 代碼 → 中位數)。"""
    status = await db.get(GeoDatasetStatus, "income")
    if status is None or status.active_version is None:
        return None, "", {}
    year = int(status.active_version)
    rows = await db.execute(
        select(GeoVillageIncome.village_code, GeoVillageIncome.median).where(GeoVillageIncome.district.in_(districts))
    )
    return year, income_io.citation(year, status.synced_at), {code: median for code, median in rows.all()}


async def _new_homes(
    db: AsyncSession, districts: set[str]
) -> tuple[str | None, list[str], dict[str, tuple[int, int]], int]:
    """(使用中的最新季, 近 4 季裡表有資料的季, 里代碼 → (近 4 季筆數, 最近一季筆數), 沒對到里的筆數)。
    districts 是半徑內有里的區：只讀這些區的列；沒對到里的筆數也只算這些區。到里的列用 (區, 里) 轉代碼，
    里界檔沒有那個 (區, 里)（理論上不會發生）和參觀人數一樣算沒對到里。表裡比最新季新的季不算。"""
    status = await db.get(GeoDatasetStatus, "new_homes")
    if status is None or status.active_version is None:
        return None, [], {}, 0
    latest = status.active_version
    window = new_homes_io.window(latest, NEW_HOME_SEASONS)
    sale = GeoNewHomeSale
    seasons = sorted((await db.execute(select(sale.season).where(sale.season.in_(window)).distinct())).scalars().all())
    rows = await db.execute(
        select(sale.district, sale.village, sale.season, sale.match_level, func.count())
        .where(sale.season.in_(window), sale.district.in_(districts))
        .group_by(sale.district, sale.village, sale.season, sale.match_level)
    )
    counts: dict[str, tuple[int, int]] = {}
    unplaced = 0
    for district, village, season, level, count in rows.all():
        code = boundaries.village_code(district, village) if level in VILLAGE_LEVELS and village else None
        if code is None:
            unplaced += count
            continue
        total, newest = counts.get(code, (0, 0))
        counts[code] = (total + count, newest + (count if season == latest else 0))
    return latest, seasons, counts, unplaced


async def building_cases(db: AsyncSession, districts: set[str], today: date) -> list[GeoPresaleBuildcase]:
    """在建的預售建案（P3：住宅、沒有第 1 次登記日、建照日在今天往回 6 年內）；只讀 districts 這些區。
    與 presale.status_of 同一條規則，這裡用 SQL 條件先篩掉不要的列。"""
    c = GeoPresaleBuildcase
    rows = await db.execute(
        select(c).where(
            c.district.in_(districts), c.residential.is_(True), c.first_registered_on.is_(None),
            c.permit_on.is_not(None), c.permit_on >= presale_io.years_before(today, presale_io.BUILDING_YEARS),
        )
    )
    return list(rows.scalars())


async def _presale(
    db: AsyncSession, districts: set[str], today: date
) -> tuple[str | None, dict[str, tuple[int, int]], int]:
    """(使用中的版本, 里代碼 → (在建戶數, 在建案數), 沒對到里的案數)。沒匯入版本是 None。沒對到里＝只到區或待比對。"""
    status = await db.get(GeoDatasetStatus, "presale_buildcases")
    if status is None or status.active_version is None:
        return None, {}, 0
    by_code: dict[str, tuple[int, int]] = {}
    unplaced = 0
    for case in await building_cases(db, districts, today):
        if case.match_level in PRESALE_VILLAGE_LEVELS and case.village_code:
            households, cases = by_code.get(case.village_code, (0, 0))
            by_code[case.village_code] = (households + case.households, cases + 1)
        else:
            unplaced += 1
    return status.label, by_code, unplaced


async def _adjusted_since(db: AsyncSession, districts: set[str], year: int, people: dict[str, int]) -> set[str]:
    """所得年度之後（遷入遷出表裡所有存著的月份），行政區域調整人數過 V5 門檻的代碼。表只存 25 個月，
    更早的調整看不到（規格 §5.8 的限制）。"""
    m = GeoVillageMigration
    moved = func.greatest(m.boundary_in, m.boundary_out)
    rows = await db.execute(
        select(m.village_code, func.max(moved))
        .where(m.district.in_(districts), m.month > f"{year:03d}-12", moved >= BOUNDARY_MIN_PEOPLE)
        .group_by(m.village_code)
    )
    return {code for code, most in rows.all() if most >= BOUNDARY_SHARE * people.get(code, 0)}


@dataclass
class _Data:
    """這次計算讀進來的資料（只讀半徑內的里所在的行政區）。"""

    population: dict[str, GeoVillagePopulation] = field(default_factory=dict)
    ages: dict[str, dict[str, GeoVillageAges]] = field(default_factory=dict)  # 月份 → 代碼 → 列
    # 上月（M−1）的年齡，代碼 → 列。另外放、不進 ages：里界調整與 _people 只看本月與一年前。
    ages_month_ago: dict[str, GeoVillageAges] = field(default_factory=dict)
    births: dict[str, dict[str, int]] = field(default_factory=dict)  # 月份 → 代碼 → 出生數
    marriages: dict[str, dict[str, int]] = field(default_factory=dict)  # 月份 → 代碼 → 結婚對數（廣告成效 §9）
    migration: dict[str, dict[str, Any]] = field(default_factory=dict)  # 月份 → 代碼 → 列
    # 更早的遷入遷出（同比用的前一年）。另外放、不進 migration：哪些里合併成一組只看 migration 裡的月份。
    migration_older: dict[str, dict[str, Any]] = field(default_factory=dict)
    districts: dict[str, str] = field(default_factory=dict)  # 代碼 → 區（含已廢止的舊代碼）
    names: dict[str, str] = field(default_factory=dict)  # 代碼 → 里名


async def _load(
    db: AsyncSession,
    districts: set[str],
    *,
    current: str | None,
    births_months: list[str],
    migration_months: list[str],
    marriages_months: list[str] | None = None,
    month_ago: str | None = None,
    migration_older_months: list[str] | None = None,
) -> _Data:
    """month_ago、migration_older_months（同比環比用）：上月的年齡與更早的遷入遷出，各自放在 ages_month_ago、
    migration_older；沒給就不讀。"""
    data = _Data()
    for row in (
        await db.execute(select(GeoVillagePopulation).where(GeoVillagePopulation.district.in_(districts)))
    ).scalars():
        data.population[row.village_code] = row
    if current is not None:
        months = [current, series_io.shift(current, -PERIOD_MONTHS), *([month_ago] if month_ago else [])]
        for row in (
            await db.execute(
                select(GeoVillageAges).where(GeoVillageAges.month.in_(months), GeoVillageAges.district.in_(districts))
            )
        ).scalars():
            if row.month == month_ago:
                data.ages_month_ago[row.village_code] = row
            else:
                data.ages.setdefault(row.month, {})[row.village_code] = row
    if births_months:
        b = GeoVillageBirths
        rows = await db.execute(
            select(b.month, b.village_code, b.district, b.village, b.births).where(
                b.month.in_(births_months), b.district.in_(districts)
            )
        )
        for month, code, district, village, births in rows.all():
            data.births.setdefault(month, {})[code] = births
            data.districts.setdefault(code, district)
            data.names.setdefault(code, village)
    if marriages_months:
        # 各里結婚對數（2026-11-16 廣告成效 §9）：只進出生走勢旁的對照，不參與里界調整的判斷。
        w = GeoVillageMarriages
        rows = await db.execute(
            select(w.month, w.village_code, w.district, w.village, w.marriages).where(
                w.month.in_(marriages_months), w.district.in_(districts)
            )
        )
        for month, code, district, village, marriages in rows.all():
            data.marriages.setdefault(month, {})[code] = marriages
            data.districts.setdefault(code, district)
            data.names.setdefault(code, village)
    if migration_months:
        m = GeoVillageMigration
        current_months = set(migration_months)
        wanted = current_months | set(migration_older_months or ())
        rows = await db.execute(select(m).where(m.month.in_(wanted), m.district.in_(districts)))
        for row in rows.scalars():
            if row.month not in current_months:
                data.migration_older.setdefault(row.month, {})[row.village_code] = row
                continue
            data.migration.setdefault(row.month, {})[row.village_code] = row
            data.districts.setdefault(row.village_code, row.district)
            data.names.setdefault(row.village_code, row.village)
    for month_rows in data.ages.values():
        for code, row in month_rows.items():
            data.districts.setdefault(code, row.district)
            data.names.setdefault(code, row.village)
    return data


def _month_total(
    rows_by_month: dict[str, dict[str, Any]],
    months: list[str],
    codes: list[str],
    value: Callable[[Any], int] = lambda count: count,
) -> int:
    """這些月份、這些代碼的 value(列) 加總；缺的月份與代碼略過，不估算。出生數的列本身就是整數（value 取原值）。"""
    return sum(value(rows_by_month[month][code]) for month in months for code in codes if code in rows_by_month.get(month, {}))


def births_change(births: dict[str, dict[str, int]], present: list[str], codes: list[str]) -> tuple[float | None, int]:
    """present（這一段有資料的月份）裡「前一年同月份也有資料」的月份拿來比（只比兩段都有的月份）。
    回傳 (增減百分比, 比較的月份數)；比較的月份不到 6 個、或前一年可比的出生不到 20 位（半徑太小，比例會亂跳）時
    百分比是 None。"""
    compared = [month for month in present if series_io.shift(month, -PERIOD_MONTHS) in births]
    before = _month_total(births, [series_io.shift(month, -PERIOD_MONTHS) for month in compared], codes)
    now = _month_total(births, compared, codes)
    if len(compared) < MIN_COMPARE_MONTHS or before < MIN_CHANGE_BASE:
        return None, len(compared)
    return round((now / before - 1) * 100, 1), len(compared)


def birth_series(
    births: dict[str, dict[str, int]],
    latest: str,
    codes: list[str],
    marriages: dict[str, dict[str, int]] | None = None,
) -> list[dict[str, Any]]:
    """最新月份往回每 12 個月一期、最多 6 期，最新在前；一期有資料的月份不到 10 個月不列。缺月不估算。
    marriages（2026-11-16 廣告成效 §9）：同一期 12 個月裡結婚有資料的月份不到 10 個月，該期結婚是 None，不估算。"""
    periods: list[dict[str, Any]] = []
    for index in range(BIRTH_PERIODS):
        months = series_io.window(series_io.shift(latest, -PERIOD_MONTHS * index), PERIOD_MONTHS)
        present = [month for month in months if month in births]
        if len(present) < MIN_PERIOD_MONTHS:
            continue
        change, _ = births_change(births, present, codes)
        married = [month for month in months if month in (marriages or {})]
        marriages_total = _month_total(marriages, married, codes) if marriages and len(married) >= MIN_PERIOD_MONTHS else None
        periods.append(
            {
                "starts": months[0],
                "ends": months[-1],
                "months": len(present),
                "missing": [month for month in months if month not in births],
                "births": _month_total(births, present, codes),
                "change_pct": change,
                "marriages": marriages_total,
            }
        )
    return periods


def _ends_differ(rows_by_month: dict[str, dict[str, Any]], months: list[str]) -> set[str]:
    """期間內有資料的第一個月與最後一個月，代碼只在其中一端出現的（新設或廢止的里）。"""
    present = [month for month in months if month in rows_by_month]
    if len(present) < 2:
        return set()
    first, last = set(rows_by_month[present[0]]), set(rows_by_month[present[-1]])
    return first ^ last


def _people(data: _Data, code: str) -> int:
    if code in data.population:
        return data.population[code].people_total
    return max((rows[code].people_total for rows in data.ages.values() if code in rows), default=0)


def _adjusted_codes(data: _Data, *, kids_months: list[str], births_window: list[str], migration_window: list[str]) -> set[str]:
    """V5：三個期間任一個裡，代碼頭尾不齊或行政區域調整人數過門檻的代碼。"""
    flagged = _ends_differ(data.births, births_window) | _ends_differ(data.migration, migration_window)
    if len(kids_months) == 2 and all(month in data.ages for month in kids_months):
        flagged |= set(data.ages[kids_months[0]]) ^ set(data.ages[kids_months[1]])
    return flagged | _boundary_moved(data, data.migration.values())


def _boundary_moved(data: _Data, months: Iterable[dict[str, Any]]) -> set[str]:
    """這些月份的遷入遷出裡，行政區域調整人數（增或減取大）過 V5 門檻的代碼。"""
    flagged = set()
    for rows in months:
        for code, row in rows.items():
            moved = max(row.boundary_in, row.boundary_out)
            if moved >= BOUNDARY_MIN_PEOPLE and moved >= BOUNDARY_SHARE * _people(data, code):
                flagged.add(code)
    return flagged


def _older_adjusted(data: _Data, *, births_latest: str | None, migration_latest: str | None) -> set[str]:
    """同比環比：前一年那 12 個月（最新月份往回第 13–24 個月）裡，代碼頭尾不齊或行政區域調整人數過門檻的代碼。
    這些代碼前一年的數字是舊範圍，不能拿來和近 12 個月比。只給 compare 用，不影響哪些里合併成一組。"""
    flagged: set[str] = set()
    if births_latest:
        flagged |= _ends_differ(data.births, series_io.window(series_io.shift(births_latest, -PERIOD_MONTHS), PERIOD_MONTHS))
    if migration_latest:
        older = series_io.window(series_io.shift(migration_latest, -PERIOD_MONTHS), PERIOD_MONTHS)
        stored = {**data.migration_older, **data.migration}
        flagged |= _ends_differ(stored, older)
        flagged |= _boundary_moved(data, [stored[month] for month in older if month in stored])
    return flagged


def _no_compare() -> dict[str, Any]:
    flow = dict.fromkeys(_FLOW_KEYS)
    return {**dict.fromkeys(_STOCK_KEYS), "births": dict(flow), "marriages": dict(flow), "migration": dict(flow)}


def flow_compare(
    rows_by_month: dict[str, dict[str, Any]],
    latest: str | None,
    codes: list[str],
    *,
    older_ok: bool = True,
    value: Callable[[Any], int] = lambda count: count,
) -> dict[str, int | None]:
    """一種每月流量（出生、結婚、淨遷入）拿來比的數字：前 12 個月、近 3 個月、再往前 3 個月、去年同 3 個月。
    一段期間的月份在表裡要齊、而且這些代碼在那段期間有資料才有數字（不拿缺月的加總去比）；前 12 個月還要近 12 個月也齊，
    前 3 個月與去年同 3 個月要近 3 個月有數字。older_ok 是 False（前一年里界調整過）時前 12 個月與去年同 3 個月是 null。"""
    result: dict[str, int | None] = dict.fromkeys(_FLOW_KEYS)
    if latest is None:
        return result

    def total(months: list[str]) -> int | None:
        if any(month not in rows_by_month for month in months):
            return None
        if not any(code in rows_by_month[month] for month in months for code in codes):
            return None
        return _month_total(rows_by_month, months, codes, value)

    year_before = series_io.shift(latest, -PERIOD_MONTHS)
    result["last_3m"] = total(series_io.window(latest, RECENT_MONTHS))
    if result["last_3m"] is not None:
        result["prev_3m"] = total(series_io.window(series_io.shift(latest, -RECENT_MONTHS), RECENT_MONTHS))
        if older_ok:
            result["year_ago_3m"] = total(series_io.window(year_before, RECENT_MONTHS))
    if older_ok and total(series_io.window(latest, PERIOD_MONTHS)) is not None:
        result["prev_12m"] = total(series_io.window(year_before, PERIOD_MONTHS))
    return result


def _sum_ages(row: GeoVillageAges | GeoVillagePopulation | None, band: tuple[int, int]) -> int:
    if row is None:
        return 0
    return sum(getattr(row, f"age_{age}") for age in range(band[0], band[1] + 1))


def _unit_schools(codes: list[str]) -> list[dict[str, Any]]:
    """一列（一個里或合併組）對到的國小：整里在前、部分在後，同級依校名。合併組裡只要有一個里只屬部分鄰、或
    有里不屬這所，就算部分。"""
    found: dict[str, dict[str, Any]] = {}
    for code in codes:
        for item in sd.by_village().get(code, ()):
            school = sd.schools()[item.school_code]
            entry = found.setdefault(
                item.school_code,
                {"code": school.code, "name": school.name, "district": school.district, "partial": False,
                 "free_zone": False, "villages": 0},
            )
            entry["partial"] = entry["partial"] or item.partial
            entry["free_zone"] = entry["free_zone"] or item.free_zone
            entry["villages"] += 1
    rows = []
    for entry in found.values():
        villages = entry.pop("villages")
        entry["partial"] = entry["partial"] or villages < len(codes)
        rows.append(entry)
    return sorted(rows, key=lambda row: (row["partial"], row["name"], row["district"]))


async def _schools(
    db: AsyncSession,
    touched: list[str],
    data: _Data,
    *,
    adjusted: set[str],
    kids_months: list[str],
    campus_key: str,
    school_year: int | None,
    semester: int | None,
) -> list[dict[str, Any]]:
    """依國小學區（規格 §5.9）：每所合計整個學區的里。這一年淨增只加算得出的里（里界調整過、或缺一年前年齡的
    另標 kids_partial）；kids_months 是空的（全部算不出來）時是 null。"""
    if not touched:
        return []
    visits, _, _ = await visits_by_village(db, campus_key, school_year, semester)
    rows = []
    for school_code in touched:
        school = sd.schools()[school_code]
        items = sd.by_school()[school_code]
        codes = [item.village_code for item in items]
        with_population = [code for code in codes if code in data.population]
        children = sum(_sum_ages(data.population[code], KIDS_BAND) for code in with_population) if with_population else None
        kids_net, kids_partial = None, False
        if kids_months:
            countable = [
                code for code in codes
                if code not in adjusted and all(code in data.ages.get(month, {}) for month in kids_months)
            ]
            kids_partial = len(countable) < len(codes)
            if countable:
                kids_net = sum(
                    _sum_ages(data.ages[kids_months[1]][code], KIDS_BAND)
                    - _sum_ages(data.ages[kids_months[0]][code], YEAR_AGO_BAND)
                    for code in countable
                )
        visit = sum(visits.get(code, 0) for code in codes)
        rows.append(
            {
                "code": school.code,
                "name": school.name,
                "district": school.district,
                "enrollment": school.enrollment,
                "villages_full": sum(not item.partial for item in items),
                "villages_partial": sum(item.partial for item in items),
                "children": children,
                "kids_net": kids_net,
                "kids_partial": kids_partial,
                "visit": visit,
                "rate": pct(visit, children) if children else None,
            }
        )
    rows.sort(key=lambda row: (-row["visit"], -(row["children"] or 0), row["district"], row["name"]))
    return rows


async def query_trends(
    db: AsyncSession,
    campus_key: str,
    *,
    school_year: int | None,
    semester: int | None,
    radius_km: int,
    now: datetime | None = None,
    kids_only: bool = False,
) -> dict[str, Any]:
    """kids_only（2026-11-16 五校並排）：只算 2–5 歲孩子與這一年淨增，不讀所得、新屋、預售、國小學區；回應鍵不變，
    其他來源維持初始值、schools 是空的。孩子數與淨增（含里界調整合併組）和完整模式完全相同。"""
    campus = await campus_out(db, campus_key)
    current = await _label(db, "population")
    births_latest = await _label(db, "births")
    migration_latest = await _label(db, "migration")
    # 結婚（廣告成效 §9）用自己的最新月份，不跟出生對齊；五校並排（kids_only）不讀。
    marriages_latest = None if kids_only else await _label(db, "marriages")
    marriages_window = series_io.window(marriages_latest, PERIOD_MONTHS) if marriages_latest else []
    births_window = series_io.window(births_latest, PERIOD_MONTHS) if births_latest else []
    migration_window = series_io.window(migration_latest, PERIOD_MONTHS) if migration_latest else []
    kids_window = series_io.window(current, PERIOD_MONTHS) if current else []
    kids_months = [series_io.shift(current, -PERIOD_MONTHS), current] if current else []

    result: dict[str, Any] = {
        "as_of": now or datetime.now(timezone.utc),
        "filters": {"campus_key": campus_key, "school_year": school_year, "semester": semester},
        "radius_km": radius_km,
        "campus": campus,
        "sources": {
            "population": {"month": current, "year_ago_month": None},
            "births": {"latest": births_latest, "months": [], "missing": []},
            "marriages": {"latest": marriages_latest, "months": [], "missing": []},
            "migration": {"latest": migration_latest, "months": [], "missing": []},
            "note": series_io.SOURCE_NOTE,
            "income": {"year": None, "note": ""},
            "new_homes": {"latest": None, "seasons": [], "unplaced": 0, "note": ""},
            "presale": {"version": None, "unplaced": 0, "note": ""},
            "school_districts": {"school_year": sd.SCHOOL_DISTRICT_YEAR, "note": sd.SOURCE_NOTE},
        },
        "baseline": None,
        "kids_unavailable": None,
        "villages": [],
        "schools": [],
    }
    if campus["lat"] is None or campus["lng"] is None:
        return result

    radius_m = radius_km * 1000
    near: dict[str, int] = {}
    for code, point in boundaries.village_centroids().items():
        distance = haversine_m(campus["lat"], campus["lng"], *point)
        if distance <= radius_m:
            near[code] = _round_distance(distance)
    names = boundaries.village_names()
    # 學區碰到半徑內任一個里的國小，整個學區的里都要讀（含半徑外的里所在的區）。
    touched = [] if kids_only else sorted({item.school_code for code in near for item in sd.by_village().get(code, ())})
    school_villages = {item.village_code for school in touched for item in sd.by_school()[school]}
    districts = {names[code][0] for code in (*near, *school_villages) if code in names}
    data = await _load(
        db,
        districts,
        current=current,
        births_months=series_io.window(births_latest, series_io.BIRTHS.keep_months) if births_latest else [],
        migration_months=sorted({*migration_window, *kids_window}),
        marriages_months=(
            series_io.window(marriages_latest, series_io.MARRIAGES.keep_months) if marriages_latest else []
        ),
        # 同比環比（五校並排不讀）：上月的年齡、遷入遷出的前一年。
        month_ago=series_io.shift(current, -1) if current and not kids_only else None,
        migration_older_months=(
            series_io.window(series_io.shift(migration_latest, -PERIOD_MONTHS), PERIOD_MONTHS)
            if migration_latest and not kids_only
            else None
        ),
    )

    if kids_only:
        income_year, income_note, incomes = None, "", {}
    else:
        income_year, income_note, incomes = await _income(db, districts)
        result["sources"]["income"] = {"year": income_year, "note": income_note}
    income_changed = (
        await _adjusted_since(db, districts, income_year, {code: _people(data, code) for code in incomes})
        if income_year is not None
        else set()
    )

    if kids_only:
        homes_latest, homes_seasons, homes, homes_unplaced = None, [], {}, 0
    else:
        homes_latest, homes_seasons, homes, homes_unplaced = await _new_homes(db, {names[code][0] for code in near})
    if homes_latest is not None:
        result["sources"]["new_homes"] = {
            "latest": homes_latest, "seasons": homes_seasons, "unplaced": homes_unplaced, "note": new_homes_io.SOURCE_NOTE,
        }

    if kids_only:
        presale_version, presale, presale_unplaced = None, {}, 0
    else:
        presale_version, presale, presale_unplaced = await _presale(db, {names[code][0] for code in near}, today_local())
    if presale_version is not None:
        result["sources"]["presale"] = {
            "version": presale_version, "unplaced": presale_unplaced, "note": presale_io.SOURCE_NOTE,
        }

    births_present = [month for month in births_window if month in data.births]
    migration_present = [month for month in migration_window if month in data.migration]
    marriages_present = [month for month in marriages_window if month in data.marriages]
    result["sources"]["marriages"].update(
        months=marriages_present, missing=[month for month in marriages_window if month not in data.marriages]
    )
    result["sources"]["births"].update(
        months=births_present, missing=[month for month in births_window if month not in data.births]
    )
    result["sources"]["migration"].update(
        months=migration_present, missing=[month for month in migration_window if month not in data.migration]
    )
    kids_ready = bool(kids_months) and all(month in data.ages for month in kids_months)
    if kids_ready:
        result["sources"]["population"]["year_ago_month"] = kids_months[0]
    if current is None:
        unavailable = "no_population"
    elif not kids_ready:
        unavailable = "no_year_ago"
    elif sum(month in data.migration for month in kids_window) < MIN_MIGRATION_MONTHS:
        unavailable = "no_migration"
    else:
        unavailable = None
    result["kids_unavailable"] = unavailable

    adjusted = _adjusted_codes(
        data, kids_months=kids_months if kids_ready else [], births_window=births_window, migration_window=migration_window
    )
    groups: dict[str, list[str]] = defaultdict(list)
    for code in sorted(adjusted):
        district = names[code][0] if code in names else data.districts.get(code)
        if district is not None:
            groups[district].append(code)

    # 半徑內的里 → 一列（沒調整過的里）或一組（同區調整過的里合併）。
    units: dict[str, dict[str, Any]] = {}
    for code, distance in near.items():
        district = names[code][0]
        if code in adjusted:
            codes = groups[district]
            key = f"group:{district}:{codes[0]}"
        else:
            codes = [code]
            key = code
        unit = units.setdefault(key, {"key": key, "district": district, "codes": codes, "distance_m": distance})
        unit["distance_m"] = min(unit["distance_m"], distance)

    def has_rows(rows_by_month: dict[str, dict[str, Any]], months: list[str], codes: list[str]) -> bool:
        """這些代碼在這些月份裡至少有一列（沒有就是 null，不寫 0）。"""
        return any(code in rows_by_month.get(month, {}) for month in months for code in codes)

    def net_moves(row: GeoVillageMigration) -> int:
        return row.moved_in - row.moved_out + row.address_in - row.address_out

    older_adjusted = (
        set() if kids_only else _older_adjusted(data, births_latest=births_latest, migration_latest=migration_latest)
    )
    migration_stored = {**data.migration_older, **data.migration}

    villages = []
    for unit in units.values():
        codes = unit["codes"]
        current_codes = [code for code in codes if code in names]
        in_population = any(code in data.population for code in current_codes)
        children = sum(_sum_ages(data.population.get(code), KIDS_BAND) for code in current_codes) if in_population else None
        infants = sum(_sum_ages(data.population.get(code), INFANT_BAND) for code in current_codes) if in_population else None
        kids_net = kids_base = None
        compare = _no_compare()
        if unavailable is None and all(has_rows(data.ages, [month], codes) for month in kids_months):
            now_kids = sum(_sum_ages(data.ages[kids_months[1]].get(code), KIDS_BAND) for code in codes)
            kids_base = sum(_sum_ages(data.ages[kids_months[0]].get(code), YEAR_AGO_BAND) for code in codes)
            kids_net = now_kids - kids_base
            if not kids_only:
                year_ago = data.ages[kids_months[0]]
                compare["children_year_ago"] = sum(_sum_ages(year_ago.get(code), KIDS_BAND) for code in codes)
                compare["infants_year_ago"] = sum(_sum_ages(year_ago.get(code), INFANT_BAND) for code in codes)
                if any(code in data.ages_month_ago for code in codes):
                    month_ago = data.ages_month_ago
                    compare["children_month_ago"] = sum(_sum_ages(month_ago.get(code), KIDS_BAND) for code in codes)
                    compare["infants_month_ago"] = sum(_sum_ages(month_ago.get(code), INFANT_BAND) for code in codes)
        if not kids_only:
            older_ok = older_adjusted.isdisjoint(codes)
            compare["births"] = flow_compare(data.births, births_latest, codes, older_ok=older_ok)
            compare["marriages"] = flow_compare(data.marriages, marriages_latest, codes, older_ok=older_ok)
            compare["migration"] = flow_compare(
                migration_stored, migration_latest, codes, older_ok=older_ok, value=net_moves
            )
        merged = unit["key"].startswith("group:")
        villages.append(
            {
                "schools": _unit_schools(current_codes),
                "key": unit["key"],
                "district": unit["district"],
                "village": "、".join(names[code][1] for code in current_codes),
                "codes": codes,
                "merged": merged,
                "distance_m": unit["distance_m"],
                "children": children,
                "infants": infants,
                "compare": compare,
                "kids_net": kids_net,
                "kids_base": kids_base,
                "kids_level": kids_level(kids_net, kids_base),
                "births_12m": (
                    _month_total(data.births, births_present, codes)
                    if has_rows(data.births, births_present, codes)
                    else None
                ),
                "marriages_12m": (
                    _month_total(data.marriages, marriages_present, codes)
                    if has_rows(data.marriages, marriages_present, codes)
                    else None
                ),
                "migration_net_12m": (
                    _month_total(data.migration, migration_present, codes, net_moves)
                    if has_rows(data.migration, migration_present, codes)
                    else None
                ),
                "income_median": None if merged else incomes.get(codes[0]),
                "income_boundary_changed": not merged and codes[0] in incomes and codes[0] in income_changed,
                "new_homes": sum(homes.get(code, (0, 0))[0] for code in codes) if homes_latest is not None else None,
                "new_homes_latest": sum(homes.get(code, (0, 0))[1] for code in codes) if homes_latest is not None else None,
                # 各代碼自己的近 4 季筆數（只列有交屋的）：合併組的數字是整組的，地圖要靠它替組內各里上色。
                "new_homes_by_code": {code: homes[code][0] for code in codes if code in homes},
                # 在建預售（P10）：該里在建住宅建案的戶數合計；合併組整組相加，另回各代碼自己的戶數（只列有的）。
                "presale_households": (
                    sum(presale.get(code, (0, 0))[0] for code in codes) if presale_version is not None else None
                ),
                "presale_by_code": {code: presale[code][0] for code in codes if code in presale},
            }
        )
    villages.sort(
        key=lambda row: (
            row["kids_net"] is None, -(row["kids_net"] or 0), -(row["children"] or 0), row["district"], row["village"],
        )
    )
    result["villages"] = villages
    if not kids_only:
        result["schools"] = await _schools(
            db, touched, data, adjusted=adjusted, kids_months=kids_months if unavailable is None else [],
            campus_key=campus_key, school_year=school_year, semester=semester,
        )

    all_codes = [code for row in villages for code in row["codes"]]
    change, compared_months = births_change(data.births, births_present, all_codes)
    with_kids = [row for row in villages if row["kids_net"] is not None]
    with_children = [row for row in villages if row["children"] is not None]
    # 合併組整組算（調整過的里單獨和一年前比沒有意義），會帶進半徑外的組員；孩子數、淨增都含它們，
    # 只寫半徑內的里數會和人數對不上（2026-10-20 稽核）。另列這些組員的里數，畫面寫明。
    pulled_in = {code for row in villages if row["merged"] for code in row["codes"] if code in names and code not in near}

    def stock_total(key: str) -> int | None:
        """有孩子數的列每一列都比得出來才有合計（缺一塊的加總會和合計的孩子數對不上）。"""
        values = [row["compare"][key] for row in with_children]
        return sum(values) if values and all(value is not None for value in values) else None

    baseline_compare = _no_compare()
    if not kids_only:
        baseline_compare = {
            **{key: stock_total(key) for key in _STOCK_KEYS},
            "births": flow_compare(data.births, births_latest, all_codes),
            "marriages": flow_compare(data.marriages, marriages_latest, all_codes),
            "migration": flow_compare(migration_stored, migration_latest, all_codes, value=net_moves),
        }
    result["baseline"] = {
        "villages": len(near),
        "villages_outside": len(pulled_in),
        "children": sum(row["children"] for row in with_children) if with_children else None,
        "infants": sum(row["infants"] for row in with_children) if with_children else None,
        "compare": baseline_compare,
        "kids_net": sum(row["kids_net"] for row in with_kids) if with_kids else None,
        "kids_base": sum(row["kids_base"] for row in with_kids) if with_kids else None,
        "births_12m": sum(row["births_12m"] or 0 for row in villages) if births_present else None,
        "births_months": len(births_present),
        "births_compared_months": compared_months,
        "births_change_pct": change,
        "births_series": (
            birth_series(data.births, births_latest, all_codes, data.marriages) if births_latest else []
        ),
        "marriages_12m": sum(row["marriages_12m"] or 0 for row in villages) if marriages_present else None,
        "marriages_months": len(marriages_present),
        "migration_net_12m": sum(row["migration_net_12m"] or 0 for row in villages) if migration_present else None,
        "migration_months": len(migration_present),
        "new_homes": sum(row["new_homes"] for row in villages) if homes_latest is not None else None,
        "new_homes_latest": sum(row["new_homes_latest"] for row in villages) if homes_latest is not None else None,
        "new_homes_seasons": len(homes_seasons),
        "presale_households": (
            sum(row["presale_households"] for row in villages) if presale_version is not None else None
        ),
        "presale_cases": (
            sum(presale.get(code, (0, 0))[1] for row in villages for code in row["codes"])
            if presale_version is not None else None
        ),
    }
    return result

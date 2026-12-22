"""里的變化的同比環比（2026-12-07）：每一列與半徑合計的 compare——2–5 歲、0–1 歲比上月與去年同月，
出生、結婚、淨遷入的前 12 個月、近 3 個月、前 3 個月、去年同 3 個月。

資料沿用 test_admissions_trends 的 _seed：本揚里近 12 個月每月出生 2 位、更早每月 3 位，每月淨遷入 7 人；
人口月份 115-09。這裡另外補上月（115-08）的年齡、較早的遷入遷出與結婚。"""

from __future__ import annotations

from sqlalchemy import delete, update

from app.admissions import trends
from app.admissions.geo import village_series as series_io
from app.admissions.geo.models import (
    GeoDatasetStatus,
    GeoVillageAges,
    GeoVillageBirths,
    GeoVillageMarriages,
    GeoVillageMigration,
    GeoVillagePopulation,
)
from tests.test_admissions_trends import (  # noqa: F401 - located_campus 是 fixture
    AGES,
    BAOHUA,
    BAOYE,
    BENSHANG,
    BENYANG,
    CURRENT,
    NOW,
    OLD_CODE,
    _by_key,
    _get,
    _name,
    _seed,
    located_campus,
)

MONTH_AGO = series_io.shift(CURRENT, -1)
NO_FLOW = {"prev_12m": None, "last_3m": None, "prev_3m": None, "year_ago_3m": None}
NO_COMPARE = {
    "children_month_ago": None, "children_year_ago": None, "infants_month_ago": None, "infants_year_ago": None,
    "births": NO_FLOW, "marriages": NO_FLOW, "migration": NO_FLOW,
}
OLDER_MONTHS = series_io.window(series_io.shift(CURRENT, -12), 12)


def _ages(month: str, code: str, *, kids: int, infants: int) -> GeoVillageAges:
    """那個月份每一歲 2–5 歲 kids 位、0–1 歲 infants 位。"""
    district, village = _name(code)
    values = {f"age_{age}": (infants if age <= 1 else kids if age <= 5 else 0) for age in range(7)}
    return GeoVillageAges(month=month, village_code=code, district=district, village=village, people_total=3000, **values)


async def _seed_month_ago(db, values: dict[str, tuple[int, int]]) -> None:
    """上月（115-08）的年齡：代碼 → (每一歲 2–5 歲, 每一歲 0–1 歲)。"""
    for code, (kids, infants) in values.items():
        db.add(_ages(MONTH_AGO, code, kids=kids, infants=infants))
    await db.commit()


async def _seed_older_migration(db, *, boundary: dict[tuple[str, str], int] | None = None) -> None:
    """再往前 12 個月（113-10 到 114-09）的遷入遷出：本揚里每月淨遷入 5 人；boundary＝(代碼, 月份) → 行政區域調整人數。"""
    for month in OLDER_MONTHS:
        for code in AGES:
            district, village = _name(code)
            moves = (8, 4, 2, 1) if code == BENYANG else (0, 0, 0, 0)
            db.add(
                GeoVillageMigration(
                    month=month, village_code=code, district=district, village=village,
                    moved_in=moves[0], moved_out=moves[1], address_in=moves[2], address_out=moves[3],
                    boundary_in=(boundary or {}).get((code, month), 0), boundary_out=0,
                )
            )
    await db.commit()


async def test_children_and_infants_compare_with_last_month_and_the_same_month_last_year(
    admin_client, db_session, located_campus
):
    await _seed(db_session)
    await db_session.execute(
        update(GeoVillagePopulation).where(GeoVillagePopulation.village_code == BENYANG).values(age_0=8, age_1=9)
    )
    await _seed_month_ago(db_session, {BENYANG: (29, 10)})
    row = _by_key(await _get(admin_client))[BENYANG]
    assert (row["children"], row["infants"]) == (120, 17)
    # 上月 2–5 歲每一歲 29 位、0–1 歲每一歲 10 位；一年前的年齡列只有 1–4 歲各 25 位：2–5 歲是 2、3、4 歲共 75 位，0–1 歲是 1 歲 25 位。
    assert row["compare"]["children_month_ago"] == 116
    assert row["compare"]["children_year_ago"] == 75
    assert row["compare"]["infants_month_ago"] == 20
    assert row["compare"]["infants_year_ago"] == 25


async def test_without_last_month_ages_only_the_month_comparison_is_missing(admin_client, db_session, located_campus):
    await _seed(db_session)
    compare = _by_key(await _get(admin_client))[BENYANG]["compare"]
    assert (compare["children_month_ago"], compare["infants_month_ago"]) == (None, None)
    assert (compare["children_year_ago"], compare["infants_year_ago"]) == (75, 25)


async def test_births_compare_with_the_year_before_and_the_three_months_before(admin_client, db_session, located_campus):
    await _seed(db_session)
    compare = _by_key(await _get(admin_client))[BENYANG]["compare"]
    # 近 12 個月每月 2 位、更早每月 3 位：前 12 個月 36、近 3 個月 6、前 3 個月 6、去年同 3 個月 9。
    assert compare["births"] == {"prev_12m": 36, "last_3m": 6, "prev_3m": 6, "year_ago_3m": 9}


async def test_migration_needs_the_older_months_for_the_yearly_comparison(admin_client, db_session, located_campus):
    await _seed(db_session)
    compare = _by_key(await _get(admin_client))[BENYANG]["compare"]
    # 只有近 12 個月的遷入遷出：近 3 個月與前 3 個月各 21 人，前 12 個月與去年同 3 個月沒得比。
    assert compare["migration"] == {"prev_12m": None, "last_3m": 21, "prev_3m": 21, "year_ago_3m": None}
    await _seed_older_migration(db_session)
    compare = _by_key(await _get(admin_client))[BENYANG]["compare"]
    assert compare["migration"] == {"prev_12m": 60, "last_3m": 21, "prev_3m": 21, "year_ago_3m": 15}


async def test_a_missing_month_in_the_year_before_gives_no_yearly_comparison(admin_client, db_session, located_campus):
    await _seed(db_session)
    await db_session.execute(delete(GeoVillageBirths).where(GeoVillageBirths.month == "114-02"))
    await db_session.commit()
    compare = _by_key(await _get(admin_client))[BENYANG]["compare"]
    # 前 12 個月缺 114-02：不拿 11 個月的數字去比 12 個月；去年同 3 個月（114-07 到 114-09）不受影響。
    assert compare["births"] == {"prev_12m": None, "last_3m": 6, "prev_3m": 6, "year_ago_3m": 9}


async def test_marriages_are_compared_like_births(admin_client, db_session, located_campus):
    await _seed(db_session)
    for month in series_io.window(CURRENT, 24):
        district, village = _name(BENYANG)
        count = 1 if month > series_io.shift(CURRENT, -12) else 4
        db_session.add(GeoVillageMarriages(month=month, village_code=BENYANG, district=district, village=village, marriages=count))
    db_session.add(GeoDatasetStatus(dataset="marriages", active_version=CURRENT, label=CURRENT, synced_at=NOW))
    await db_session.commit()
    rows = _by_key(await _get(admin_client))
    assert rows[BENYANG]["compare"]["marriages"] == {"prev_12m": 48, "last_3m": 3, "prev_3m": 3, "year_ago_3m": 12}
    # 結婚表裡沒有這個里：沒得比，不寫 0。
    assert rows[BAOYE]["compare"]["marriages"] == NO_FLOW


async def test_an_older_boundary_adjustment_blanks_the_yearly_comparison_without_merging(
    admin_client, db_session, located_campus
):
    """里界在 13–24 個月前調整過：前一年的數字是舊範圍，不能比；近 12 個月內沒調整，照舊不合併、近 3 個月照比。"""
    await _seed(db_session)
    await _seed_older_migration(db_session, boundary={(BAOYE, "114-03"): 100})
    rows = _by_key(await _get(admin_client))
    row = rows[BAOYE]
    assert (row["key"], row["merged"], row["kids_net"]) == (BAOYE, False, 0)
    assert row["compare"]["births"] == {"prev_12m": None, "last_3m": 0, "prev_3m": 0, "year_ago_3m": None}
    assert row["compare"]["migration"] == {"prev_12m": None, "last_3m": 0, "prev_3m": 0, "year_ago_3m": None}
    # 沒調整過的里不受影響。
    assert rows[BENYANG]["compare"]["births"]["prev_12m"] == 36
    assert rows[BENYANG]["compare"]["migration"]["prev_12m"] == 60


async def test_a_merged_group_is_compared_as_a_whole(admin_client, db_session, located_campus):
    await _seed(db_session)
    await _seed_month_ago(db_session, {BENSHANG: (11, 3)})
    group = _by_key(await _get(admin_client))[f"group:三民區:{BENSHANG}"]
    assert group["infants"] == 0
    # 上月只有本上里（舊里 115-07 起不見了）：44 位；一年前本上里 2–4 歲各 5 位、舊里各 6 位：33 位。
    assert group["compare"]["children_month_ago"] == 44
    assert group["compare"]["children_year_ago"] == 33
    assert group["compare"]["infants_year_ago"] == 11
    assert group["compare"]["births"] == {"prev_12m": 0, "last_3m": 0, "prev_3m": 0, "year_ago_3m": 0}


async def test_a_village_without_any_data_has_nothing_to_compare(admin_client, db_session, located_campus):
    await _seed(db_session)
    row = _by_key(await _get(admin_client))[BAOHUA]
    assert row["infants"] is None
    assert row["compare"] == NO_COMPARE


async def test_children_are_not_compared_when_the_boundaries_cannot_be_checked(admin_client, db_session, located_campus):
    """遷入遷出不到 10 個月（看不出里界有沒有調整）：和「這一年淨增」一樣，2–5 歲、0–1 歲都不比。"""
    await _seed(db_session, migration_months=series_io.window(CURRENT, 9))
    await _seed_month_ago(db_session, {BENYANG: (29, 10)})
    body = await _get(admin_client)
    assert body["kids_unavailable"] == "no_migration"
    compare = _by_key(body)[BENYANG]["compare"]
    assert [compare[key] for key in ("children_month_ago", "children_year_ago", "infants_month_ago", "infants_year_ago")] == [None] * 4


async def test_baseline_compares_the_whole_radius(admin_client, db_session, located_campus):
    await _seed(db_session)
    await _seed_older_migration(db_session)
    await _seed_month_ago(db_session, {code: (now, 1) for code, (now, _) in AGES.items() if now is not None})
    baseline = (await _get(admin_client))["baseline"]
    assert baseline["infants"] == 0
    # 上月和本月每一歲人數相同：2–5 歲 340 位（本揚 120、寶業 100、寶國 80、本上 40；本武里在 1 公里外）。
    assert baseline["compare"]["children_month_ago"] == 340
    # 一年前 2–5 歲：本揚、寶業、寶國各 75，本上＋舊里 33。
    assert baseline["compare"]["children_year_ago"] == 75 * 3 + 33
    assert baseline["compare"]["infants_month_ago"] == 2 * 4
    assert baseline["compare"]["births"] == {"prev_12m": 36, "last_3m": 6, "prev_3m": 6, "year_ago_3m": 9}
    assert baseline["compare"]["migration"] == {"prev_12m": 60, "last_3m": 21, "prev_3m": 21, "year_ago_3m": 15}
    assert baseline["compare"]["marriages"] == NO_FLOW


async def test_baseline_children_are_not_compared_when_a_row_cannot_be(admin_client, db_session, located_campus):
    """半徑合計的 2–5 歲比上月：有孩子數的列只要有一列沒有上月的數字就整個不比（缺一塊的加總會誤導）。"""
    await _seed(db_session)
    await _seed_month_ago(db_session, {BENYANG: (29, 10)})
    baseline = (await _get(admin_client))["baseline"]
    assert baseline["compare"]["children_month_ago"] is None
    assert baseline["compare"]["children_year_ago"] == 75 * 3 + 33


async def test_kids_only_skips_the_comparisons(db_session, located_campus):
    """五校並排（kids_only）只要孩子數與淨增：不讀上月的年齡與較早的遷入遷出，compare 全是 null。"""
    await _seed(db_session)
    await _seed_older_migration(db_session)
    await _seed_month_ago(db_session, {BENYANG: (29, 10)})
    light = await trends.query_trends(db_session, "yihua", school_year=None, semester=None, radius_km=1, kids_only=True)
    assert all(row["compare"] == NO_COMPARE for row in light["villages"])
    assert light["baseline"]["compare"] == NO_COMPARE

"""2026-12-08 審查：掃描程式一天試探上百個設定檔網址（/.env、/.git/config…），原本和真的找不到的網址共用
「一天最多 300 個不同網址」的上限，掃描一輪就把當天的名額用完，之後訪客撞到的壞連結都記不進來。
試探網址另有自己的上限，不佔真網址的名額。"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from app.common.timezones import today_local
from app.operations import crawler_service
from app.operations.models import NOT_FOUND_DAILY_PATHS, NOT_FOUND_DAILY_PROBE_PATHS, NotFoundDaily


async def _distinct(db_session, today, probes: bool) -> int:
    paths = (await db_session.scalars(select(func.distinct(NotFoundDaily.path)).where(NotFoundDaily.day == today))).all()
    return sum(1 for path in paths if crawler_service.is_probe_path(path) == probes)


@pytest.mark.asyncio
async def test_scanner_probes_do_not_use_up_the_daily_path_cap(db_session):
    today = today_local()
    probes = [(f"/.env.{i}", "none", 1) for i in range(NOT_FOUND_DAILY_PATHS + 50)]
    await crawler_service.record_not_found(db_session, probes, today)
    await crawler_service.record_not_found(db_session, [("/old-news-link", "external", 2)], today)
    await db_session.commit()
    assert await db_session.scalar(select(NotFoundDaily.hits).where(NotFoundDaily.path == "/old-news-link")) == 2
    # 試探網址自己有上限：滿了只累加已經記過的。
    assert await _distinct(db_session, today, probes=True) == NOT_FOUND_DAILY_PROBE_PATHS
    await crawler_service.record_not_found(db_session, [("/.env.0", "none", 3), ("/.env.new", "none", 1)], today)
    await db_session.commit()
    assert await db_session.scalar(select(NotFoundDaily.hits).where(NotFoundDaily.path == "/.env.0")) == 4
    assert await db_session.scalar(select(func.count()).select_from(NotFoundDaily).where(NotFoundDaily.path == "/.env.new")) == 0


@pytest.mark.asyncio
async def test_real_paths_still_capped_separately(db_session):
    today = today_local()
    rows = [(f"/p{i}", "none", 1) for i in range(NOT_FOUND_DAILY_PATHS + 5)] + [("/.git/config", "none", 1)]
    await crawler_service.record_not_found(db_session, rows, today)
    await db_session.commit()
    assert await _distinct(db_session, today, probes=False) == NOT_FOUND_DAILY_PATHS
    assert await _distinct(db_session, today, probes=True) == 1

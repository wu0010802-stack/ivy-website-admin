"""API 程序內的 Meta 廣告花費同步迴圈（docs/specs/2026-11-29-meta-ad-campaigns-design.md §4）。

比照 MetaLeadSyncLoop：自己一個 asyncio task。權杖與廣告帳號都設了才啟動（app/main.py）。"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.meta_ads.sync import AdSyncResult, sync_ads

logger = logging.getLogger("app.meta_ads.loop")

FIRST_DELAY_SECONDS = 45.0


class MetaAdsSyncLoop:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        settings: Settings,
        *,
        interval_seconds: float,
        first_delay_seconds: float = FIRST_DELAY_SECONDS,
    ) -> None:
        self._session_factory = session_factory
        self._settings = settings
        self.interval_seconds = interval_seconds
        self.first_delay_seconds = first_delay_seconds
        self.last_results: list[AdSyncResult] = []
        self.last_run_at: datetime | None = None
        self._stopping = asyncio.Event()
        self._task: asyncio.Task | None = None

    def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="meta-ads-loop")

    @property
    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def stop(self, *, timeout: float = 10.0) -> None:
        self._stopping.set()
        if self._task is None:
            return
        try:
            await asyncio.wait_for(asyncio.shield(self._task), timeout=timeout)
        except asyncio.TimeoutError:
            self._task.cancel()
            await asyncio.gather(self._task, return_exceptions=True)

    async def run_once(self) -> list[AdSyncResult]:
        self.last_results = await sync_ads(self._session_factory, self._settings)
        self.last_run_at = datetime.now(timezone.utc)
        return self.last_results

    async def _sleep(self, seconds: float) -> bool:
        try:
            await asyncio.wait_for(self._stopping.wait(), timeout=seconds)
        except asyncio.TimeoutError:
            return True
        return False

    async def _run(self) -> None:
        if not await self._sleep(self.first_delay_seconds):
            return
        while True:
            try:
                await self.run_once()
            except Exception:  # noqa: BLE001 - 資料庫暫時連不上等，下一輪再試
                logger.exception("Meta 廣告花費同步：這一輪無法完成")
            if not await self._sleep(self.interval_seconds):
                return

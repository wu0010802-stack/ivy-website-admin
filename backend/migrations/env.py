from __future__ import annotations

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_engine_from_config

from app.config import get_settings
from app.db import Base

# 匯入所有 model 模組讓 Base.metadata 收齊，供 autogenerate 使用。
from app.auth import models as auth_models  # noqa: F401
from app.campuses import models as campus_models  # noqa: F401
from app.media import models as media_models  # noqa: F401
from app.content import models as content_models  # noqa: F401
from app.booking import models as booking_models  # noqa: F401
from app.booking import access_models as booking_access_models  # noqa: F401
from app.admissions import models as admissions_models  # noqa: F401
from app.admissions.geo import models as geo_models  # noqa: F401
from app.admissions.roster import models as roster_models  # noqa: F401
from app.notifications import models as notification_models  # noqa: F401
from app.operations import models as operations_models  # noqa: F401
from app.common import models as common_models  # noqa: F401
from app.contact_phrases import models as contact_phrase_models  # noqa: F401
from app.ad_conversions import models as ad_conversion_models  # noqa: F401
from app.insights import models as insights_models  # noqa: F401
from app.facebook import models as facebook_models  # noqa: F401
from app.meta_ads import models as meta_ads_models  # noqa: F401
from app.meta_leads import models as meta_leads_models  # noqa: F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata

settings = get_settings()
# migration 用自己的連線（WEBSITE_MIGRATION_DATABASE_URL，schema owner），
# 沒設定時沿用 WEBSITE_DATABASE_URL；執行期因此可以改用只有 DML 權限的角色。
# 這裡另建 engine，不經過 app.db.create_engine：執行期的 statement_timeout／
# lock_timeout／idle_in_transaction 逾時不能套到 migration，改表等鎖逾時會讓部署失敗。
migration_url = settings.active_migration_database_url()
# ConfigParser 會把 % 當插值語法；密碼經 URL 編碼（%40 等）時要跳脫。
config.set_main_option("sqlalchemy.url", migration_url.replace("%", "%%"))


def run_migrations_offline() -> None:
    context.configure(
        url=migration_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        # 正式 API 每次啟動都會 upgrade（deploy/api-start.py）。重疊的部署或
        # 手動執行在此排隊，後到者讀到的已是新版本，不會重跑同一支 migration。
        connection.execute(text("SELECT pg_advisory_xact_lock(hashtext('ivy-website:alembic'))"))
        context.run_migrations()


async def run_migrations_online() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())

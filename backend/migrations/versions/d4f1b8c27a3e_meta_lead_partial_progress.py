"""廣告名單：每張表單讀到哪、每筆名單通知過哪些群組

Revision ID: d4f1b8c27a3e
Revises: b9e4c7a2d615
Create Date: 2026-12-24

#178：一校一輪讀滿 500 筆時，記下每張表單讀到哪一頁，下一輪接著讀。
#179：有群組推不出去時，記下哪些群組已經收到，下一輪只補沒收到的。

只新增兩個可為空的欄位，不改既有資料、不重寫資料表；舊版程式不讀不寫這兩欄，可以照常執行。
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "d4f1b8c27a3e"
down_revision = "b9e4c7a2d615"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("meta_lead_sync", sa.Column("form_cursors", sa.JSON(), nullable=True))
    op.add_column("meta_leads", sa.Column("notified_targets", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("meta_leads", "notified_targets")
    op.drop_column("meta_lead_sync", "form_cursors")

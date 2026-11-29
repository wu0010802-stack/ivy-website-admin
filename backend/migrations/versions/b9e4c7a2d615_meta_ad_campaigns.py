"""Meta 廣告活動的花費（2026-11-29，docs/specs/2026-11-29-meta-ad-campaigns-design.md）

- 新表 meta_ad_accounts：抓花費的廣告帳號與最近一次同步的結果、權杖到期時間。
- 新表 meta_ad_campaigns：Meta 的行銷活動（名稱、狀態、起訖時間）。
- 新表 meta_ad_campaign_days：每個活動每天的花費、曝光、連結點擊、名單數。

只新增三張空表，不改寫既有資料，不需要事先備份正式庫。

Revision ID: b9e4c7a2d615
Revises: a4d7e1c9b352
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "b9e4c7a2d615"
down_revision = "a4d7e1c9b352"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "meta_ad_accounts",
        sa.Column("account_id", sa.String(32), primary_key=True),
        sa.Column("name", sa.String(200), nullable=True),
        sa.Column("currency", sa.String(8), nullable=True),
        sa.Column("timezone_name", sa.String(64), nullable=True),
        sa.Column("last_attempt_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_error", sa.String(200), nullable=True),
        sa.Column("token_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("token_data_access_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_table(
        "meta_ad_campaigns",
        sa.Column("campaign_id", sa.String(32), primary_key=True),
        sa.Column(
            "account_id",
            sa.String(32),
            sa.ForeignKey("meta_ad_accounts.account_id", ondelete="CASCADE", name="fk_meta_ad_campaigns_account"),
            nullable=False,
        ),
        sa.Column("name", sa.String(300), nullable=False),
        sa.Column("objective", sa.String(64), nullable=True),
        sa.Column("status", sa.String(32), nullable=True),
        sa.Column("start_time", sa.DateTime(timezone=True), nullable=True),
        sa.Column("stop_time", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_time", sa.DateTime(timezone=True), nullable=True),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_meta_ad_campaigns_account", "meta_ad_campaigns", ["account_id"])
    op.create_table(
        "meta_ad_campaign_days",
        sa.Column(
            "campaign_id",
            sa.String(32),
            sa.ForeignKey("meta_ad_campaigns.campaign_id", ondelete="CASCADE", name="fk_meta_ad_campaign_days_campaign"),
            primary_key=True,
        ),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("spend", sa.Numeric(12, 2), nullable=False),
        sa.Column("impressions", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("link_clicks", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("leads", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_meta_ad_campaign_days_day", "meta_ad_campaign_days", ["day"])


def downgrade() -> None:
    op.drop_table("meta_ad_campaign_days")
    op.drop_table("meta_ad_campaigns")
    op.drop_table("meta_ad_accounts")

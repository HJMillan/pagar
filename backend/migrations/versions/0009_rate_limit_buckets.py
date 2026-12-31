"""add rate_limit_buckets table for postgres-backed rate limiting

Revision ID: 0009_rate_limit_buckets
Revises: 0008_refunds_entry_type
Create Date: 2026-12-30 23:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009_rate_limit_buckets"
down_revision: str | Sequence[str] | None = "0008_refunds_entry_type"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rate_limit_buckets",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("bucket_key", sa.String(length=255), nullable=False),
        sa.Column("hit_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("window_started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("bucket_key", name="uq_rate_limit_buckets_bucket_key"),
    )
    op.create_index(
        "ix_rate_limit_buckets_window_started",
        "rate_limit_buckets",
        ["window_started_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_rate_limit_buckets_window_started", table_name="rate_limit_buckets")
    op.drop_table("rate_limit_buckets")

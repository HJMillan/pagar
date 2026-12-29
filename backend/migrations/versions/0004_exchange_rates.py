"""create exchange_rates table

Revision ID: 0004_exchange_rates
Revises: 0003_tags_expenses_and_templates
Create Date: 2026-12-29 07:05:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_exchange_rates"
down_revision: str | Sequence[str] | None = "0003_tags_expenses_and_templates"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "exchange_rates",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("source", sa.String(length=40), nullable=False),
        sa.Column("quote_kind", sa.String(length=10), nullable=False),
        sa.Column("buy", sa.Numeric(14, 4), nullable=False),
        sa.Column("sell", sa.Numeric(14, 4), nullable=False),
        sa.Column("rate_date", sa.Date(), nullable=False),
        sa.Column(
            "fetched_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "quote_kind IN ('billete', 'divisa')",
            name="ck_exchange_rates_quote_kind",
        ),
        sa.CheckConstraint("buy > 0", name="ck_exchange_rates_buy_positive"),
        sa.CheckConstraint("sell > 0", name="ck_exchange_rates_sell_positive"),
        sa.UniqueConstraint(
            "source",
            "quote_kind",
            "rate_date",
            name="uq_exchange_rates_source_kind_date",
        ),
    )
    op.create_index(
        "ix_exchange_rates_kind_date_desc",
        "exchange_rates",
        ["quote_kind", sa.text("rate_date DESC")],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_exchange_rates_kind_date_desc", table_name="exchange_rates")
    op.drop_table("exchange_rates")

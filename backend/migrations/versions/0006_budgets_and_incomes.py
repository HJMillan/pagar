"""create budgets and incomes tables

Revision ID: 0006_budgets_and_incomes
Revises: 0005_cards_and_installments
Create Date: 2026-12-30 19:40:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006_budgets_and_incomes"
down_revision: str | Sequence[str] | None = "0005_cards_and_installments"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "budgets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "category_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("categories.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("period_year", sa.SmallInteger(), nullable=False),
        sa.Column("period_month", sa.SmallInteger(), nullable=False),
        sa.Column("limit_ars", sa.Numeric(14, 2), nullable=False),
        sa.Column(
            "alert_threshold_pct",
            sa.Numeric(5, 2),
            nullable=False,
            server_default="80.00",
        ),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "period_year BETWEEN 2000 AND 2100",
            name="ck_budgets_period_year",
        ),
        sa.CheckConstraint(
            "period_month BETWEEN 1 AND 12",
            name="ck_budgets_period_month",
        ),
        sa.CheckConstraint("limit_ars > 0", name="ck_budgets_limit_positive"),
        sa.CheckConstraint(
            "alert_threshold_pct > 0 AND alert_threshold_pct <= 100",
            name="ck_budgets_alert_threshold",
        ),
    )
    op.create_index(
        "uq_budgets_user_period_general_active",
        "budgets",
        ["user_id", "period_year", "period_month"],
        unique=True,
        postgresql_where=sa.text("category_id IS NULL AND deleted_at IS NULL"),
    )
    op.create_index(
        "uq_budgets_user_period_category_active",
        "budgets",
        ["user_id", "period_year", "period_month", "category_id"],
        unique=True,
        postgresql_where=sa.text("category_id IS NOT NULL AND deleted_at IS NULL"),
    )
    op.create_index(
        "ix_budgets_user_period_active",
        "budgets",
        ["user_id", "period_year", "period_month"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.create_table(
        "incomes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("concept", sa.String(length=160), nullable=False),
        sa.Column(
            "source_type",
            sa.String(length=30),
            nullable=False,
            server_default="salary",
        ),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False, server_default="ARS"),
        sa.Column("income_date", sa.Date(), nullable=False),
        sa.Column("exchange_rate", sa.Numeric(14, 4), nullable=True),
        sa.Column("quote_kind", sa.String(length=10), nullable=True),
        sa.Column("rate_side", sa.String(length=10), nullable=True),
        sa.Column("rate_source", sa.String(length=40), nullable=True),
        sa.Column("rate_date", sa.Date(), nullable=True),
        sa.Column(
            "is_manual_rate",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("amount_ars", sa.Numeric(14, 2), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "source_type IN ('salary', 'freelance', 'investment', 'rental', 'gift', 'other')",
            name="ck_incomes_source_type",
        ),
        sa.CheckConstraint("amount > 0", name="ck_incomes_amount_positive"),
        sa.CheckConstraint("currency IN ('ARS', 'USD')", name="ck_incomes_currency"),
        sa.CheckConstraint(
            "exchange_rate IS NULL OR exchange_rate > 0",
            name="ck_incomes_exchange_rate_positive",
        ),
        sa.CheckConstraint(
            "quote_kind IS NULL OR quote_kind IN ('billete', 'divisa')",
            name="ck_incomes_quote_kind",
        ),
        sa.CheckConstraint(
            "rate_side IS NULL OR rate_side IN ('buy', 'sell')",
            name="ck_incomes_rate_side",
        ),
        sa.CheckConstraint(
            "currency = 'ARS' OR exchange_rate IS NOT NULL",
            name="ck_incomes_usd_rate_required",
        ),
        sa.CheckConstraint("amount_ars > 0", name="ck_incomes_amount_ars_positive"),
    )
    op.create_index(
        "ix_incomes_user_date_active",
        "incomes",
        ["user_id", sa.text("income_date DESC")],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_incomes_user_date_active", table_name="incomes")
    op.drop_table("incomes")
    op.drop_index("ix_budgets_user_period_active", table_name="budgets")
    op.drop_index("uq_budgets_user_period_category_active", table_name="budgets")
    op.drop_index("uq_budgets_user_period_general_active", table_name="budgets")
    op.drop_table("budgets")

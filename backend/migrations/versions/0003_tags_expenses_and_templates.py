"""create tags, expenses, expense_tags, expense_charges and expense_templates tables

Revision ID: 0003_tags_expenses_and_templates
Revises: 0002_users_auth_and_seed_tables
Create Date: 2026-12-29 06:35:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_tags_expenses_and_templates"
down_revision: str | Sequence[str] | None = "0002_users_auth_and_seed_tables"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "tags",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=50), nullable=False),
        sa.Column("color_token", sa.String(length=50), nullable=False),
        sa.Column("icon", sa.String(length=50), nullable=True),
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
    )
    op.create_index(
        "uq_tags_user_name_active",
        "tags",
        ["user_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.create_table(
        "expenses",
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
        sa.Column("card_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("statement_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("installment_plan_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("installment_number", sa.SmallInteger(), nullable=True),
        sa.Column("concept", sa.String(length=160), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("payment_method", sa.String(length=20), nullable=False),
        sa.Column("expense_origin", sa.String(length=30), nullable=True),
        sa.Column("usd_settlement", sa.String(length=20), nullable=True),
        sa.Column("expense_date", sa.Date(), nullable=False),
        sa.Column("exchange_rate", sa.Numeric(14, 4), nullable=True),
        sa.Column("quote_kind", sa.String(length=10), nullable=True),
        sa.Column("rate_side", sa.String(length=10), nullable=True),
        sa.Column("rate_source", sa.String(length=40), nullable=True),
        sa.Column("rate_date", sa.Date(), nullable=True),
        sa.Column("is_manual_rate", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("base_amount_ars", sa.Numeric(14, 2), nullable=False),
        sa.Column("charges_ars", sa.Numeric(14, 2), nullable=False, server_default="0.00"),
        sa.Column("total_ars", sa.Numeric(14, 2), nullable=False),
        sa.Column("status", sa.String(length=25), nullable=False, server_default="confirmed"),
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
        sa.CheckConstraint("amount > 0", name="ck_expenses_amount_positive"),
        sa.CheckConstraint("currency IN ('ARS', 'USD')", name="ck_expenses_currency"),
        sa.CheckConstraint(
            "payment_method IN ('cash', 'debit', 'transfer_wallet', 'credit_card')",
            name="ck_expenses_payment_method",
        ),
        sa.CheckConstraint(
            "expense_origin IS NULL OR expense_origin IN "
            "('local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'exempt')",
            name="ck_expenses_origin",
        ),
        sa.CheckConstraint(
            "usd_settlement IS NULL OR usd_settlement IN ('own_usd', 'ars_card')",
            name="ck_expenses_usd_settlement",
        ),
        sa.CheckConstraint(
            "status IN ('scheduled', 'pending_confirmation', 'confirmed', 'paid', 'cancelled')",
            name="ck_expenses_status",
        ),
        sa.CheckConstraint(
            "currency = 'ARS' OR (expense_origin IS NOT NULL AND usd_settlement IS NOT NULL "
            "AND exchange_rate IS NOT NULL)",
            name="ck_expenses_usd_required_fields",
        ),
    )
    op.create_index(
        "ix_expenses_user_date_active",
        "expenses",
        ["user_id", sa.text("expense_date DESC")],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_expenses_user_category_date_active",
        "expenses",
        ["user_id", "category_id", "expense_date"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.create_table(
        "expense_tags",
        sa.Column(
            "expense_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("expenses.id", ondelete="CASCADE"),
            primary_key=True,
            nullable=False,
        ),
        sa.Column(
            "tag_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tags.id", ondelete="RESTRICT"),
            primary_key=True,
            nullable=False,
        ),
    )

    op.create_table(
        "expense_charges",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "expense_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("expenses.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "charge_rule_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("charge_rules.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("percentage", sa.Numeric(5, 2), nullable=False),
        sa.Column(
            "calculation_base", sa.String(length=20), nullable=False, server_default="BASE_AMOUNT"
        ),
        sa.Column("amount_ars", sa.Numeric(14, 2), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "calculation_base IN ('BASE_AMOUNT', 'AMOUNT_WITH_TAX')",
            name="ck_expense_charges_calculation_base",
        ),
    )
    op.create_index("ix_expense_charges_expense_id", "expense_charges", ["expense_id"])

    op.create_table(
        "expense_templates",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("concept", sa.String(length=160), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=True),
        sa.Column("currency", sa.String(length=3), nullable=False, server_default="ARS"),
        sa.Column(
            "category_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("categories.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("card_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("payment_method", sa.String(length=20), nullable=False),
        sa.Column("expense_origin", sa.String(length=30), nullable=True),
        sa.Column("usd_settlement", sa.String(length=20), nullable=True),
        sa.Column(
            "tag_ids",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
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
        sa.CheckConstraint("amount IS NULL OR amount > 0", name="ck_expense_templates_amount"),
        sa.CheckConstraint("currency IN ('ARS', 'USD')", name="ck_expense_templates_currency"),
        sa.CheckConstraint(
            "payment_method IN ('cash', 'debit', 'transfer_wallet', 'credit_card')",
            name="ck_expense_templates_payment_method",
        ),
    )
    op.create_index(
        "uq_expense_templates_user_name_active",
        "expense_templates",
        ["user_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_expense_templates_user_name_active", table_name="expense_templates")
    op.drop_table("expense_templates")
    op.drop_index("ix_expense_charges_expense_id", table_name="expense_charges")
    op.drop_table("expense_charges")
    op.drop_table("expense_tags")
    op.drop_index("ix_expenses_user_category_date_active", table_name="expenses")
    op.drop_index("ix_expenses_user_date_active", table_name="expenses")
    op.drop_table("expenses")
    op.drop_index("uq_tags_user_name_active", table_name="tags")
    op.drop_table("tags")

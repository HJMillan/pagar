"""create cards, card_statements and installment_plans tables and wire FKs

Revision ID: 0005_cards_and_installments
Revises: 0004_exchange_rates
Create Date: 2026-12-29 17:52:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_cards_and_installments"
down_revision: str | Sequence[str] | None = "0004_exchange_rates"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "cards",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("closing_day", sa.SmallInteger(), nullable=False),
        sa.Column("due_day", sa.SmallInteger(), nullable=False),
        sa.Column(
            "color_token",
            sa.String(length=50),
            nullable=False,
            server_default="card-neutral",
        ),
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
        sa.CheckConstraint("closing_day BETWEEN 1 AND 31", name="ck_cards_closing_day"),
        sa.CheckConstraint("due_day BETWEEN 1 AND 31", name="ck_cards_due_day"),
    )
    op.create_index(
        "uq_cards_user_name_active",
        "cards",
        ["user_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.create_table(
        "card_statements",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "card_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cards.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("statement_year", sa.SmallInteger(), nullable=False),
        sa.Column("statement_month", sa.SmallInteger(), nullable=False),
        sa.Column("closing_date", sa.Date(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("official_exchange_rate", sa.Numeric(14, 4), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="open"),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint(
            "statement_month BETWEEN 1 AND 12", name="ck_card_statements_month"
        ),
        sa.CheckConstraint(
            "status IN ('open', 'closed', 'paid')", name="ck_card_statements_status"
        ),
        sa.CheckConstraint(
            "official_exchange_rate IS NULL OR official_exchange_rate > 0",
            name="ck_card_statements_rate_positive",
        ),
        sa.UniqueConstraint(
            "card_id",
            "statement_year",
            "statement_month",
            name="uq_card_statements_card_period",
        ),
    )
    op.create_index(
        "ix_card_statements_user_due_date",
        "card_statements",
        ["user_id", "due_date"],
        unique=False,
    )

    op.create_table(
        "installment_plans",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "card_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cards.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column(
            "category_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("categories.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("concept", sa.String(length=160), nullable=False),
        sa.Column("purchase_date", sa.Date(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("input_mode", sa.String(length=20), nullable=False, server_default="total"),
        sa.Column("total_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("installment_amount", sa.Numeric(14, 2), nullable=False),
        sa.Column("total_installments", sa.SmallInteger(), nullable=False),
        sa.Column(
            "starting_installment", sa.SmallInteger(), nullable=False, server_default="1"
        ),
        sa.Column("first_statement_year", sa.SmallInteger(), nullable=False),
        sa.Column("first_statement_month", sa.SmallInteger(), nullable=False),
        sa.Column("expense_origin", sa.String(length=30), nullable=True),
        sa.Column("usd_settlement", sa.String(length=20), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="active"),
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
        sa.CheckConstraint("currency IN ('ARS', 'USD')", name="ck_installment_plans_currency"),
        sa.CheckConstraint(
            "input_mode IN ('total', 'per_installment')",
            name="ck_installment_plans_input_mode",
        ),
        sa.CheckConstraint("total_amount > 0", name="ck_installment_plans_total_positive"),
        sa.CheckConstraint(
            "installment_amount > 0", name="ck_installment_plans_installment_positive"
        ),
        sa.CheckConstraint(
            "total_installments >= 2", name="ck_installment_plans_total_installments"
        ),
        sa.CheckConstraint(
            "starting_installment >= 1 AND starting_installment <= total_installments",
            name="ck_installment_plans_starting_installment",
        ),
        sa.CheckConstraint(
            "first_statement_month BETWEEN 1 AND 12",
            name="ck_installment_plans_first_month",
        ),
        sa.CheckConstraint(
            "expense_origin IS NULL OR expense_origin IN "
            "('local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'exempt')",
            name="ck_installment_plans_origin",
        ),
        sa.CheckConstraint(
            "usd_settlement IS NULL OR usd_settlement IN ('own_usd', 'ars_card')",
            name="ck_installment_plans_usd_settlement",
        ),
        sa.CheckConstraint(
            "status IN ('active', 'completed', 'cancelled')",
            name="ck_installment_plans_status",
        ),
    )

    op.create_foreign_key(
        "fk_expenses_card_id",
        "expenses",
        "cards",
        ["card_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_expenses_statement_id",
        "expenses",
        "card_statements",
        ["statement_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_expenses_installment_plan_id",
        "expenses",
        "installment_plans",
        ["installment_plan_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_expense_templates_card_id",
        "expense_templates",
        "cards",
        ["card_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_index(
        "ix_expenses_user_statement_active",
        "expenses",
        ["user_id", "statement_id"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_expenses_plan_installment",
        "expenses",
        ["installment_plan_id", "installment_number"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_expenses_plan_installment", table_name="expenses")
    op.drop_index("ix_expenses_user_statement_active", table_name="expenses")

    op.drop_constraint("fk_expense_templates_card_id", "expense_templates", type_="foreignkey")
    op.drop_constraint("fk_expenses_installment_plan_id", "expenses", type_="foreignkey")
    op.drop_constraint("fk_expenses_statement_id", "expenses", type_="foreignkey")
    op.drop_constraint("fk_expenses_card_id", "expenses", type_="foreignkey")

    op.drop_table("installment_plans")
    op.drop_index("ix_card_statements_user_due_date", table_name="card_statements")
    op.drop_table("card_statements")
    op.drop_index("uq_cards_user_name_active", table_name="cards")
    op.drop_table("cards")

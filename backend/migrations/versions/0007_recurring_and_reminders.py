"""create recurring_expenses, reminders, and link expenses

Revision ID: 0007_recurring_and_reminders
Revises: 0006_budgets_and_incomes
Create Date: 2026-12-30 20:15:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007_recurring_and_reminders"
down_revision: str | Sequence[str] | None = "0006_budgets_and_incomes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "recurring_expenses",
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
        sa.Column(
            "card_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("cards.id", ondelete="RESTRICT"),
            nullable=True,
        ),
        sa.Column("concept", sa.String(length=160), nullable=False),
        sa.Column(
            "kind",
            sa.String(length=20),
            nullable=False,
            server_default="recurring",
        ),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.Column(
            "currency",
            sa.String(length=3),
            nullable=False,
            server_default="ARS",
        ),
        sa.Column("payment_method", sa.String(length=20), nullable=False),
        sa.Column("expense_origin", sa.String(length=30), nullable=True),
        sa.Column("usd_settlement", sa.String(length=20), nullable=True),
        sa.Column(
            "frequency",
            sa.String(length=20),
            nullable=False,
            server_default="monthly",
        ),
        sa.Column("day_of_month", sa.SmallInteger(), nullable=True),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("next_due_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column(
            "auto_create",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column(
            "remind_days_before",
            sa.SmallInteger(),
            nullable=False,
            server_default="3",
        ),
        sa.Column(
            "active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column("last_generated_date", sa.Date(), nullable=True),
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
            "kind IN ('recurring', 'subscription')",
            name="ck_recurring_expenses_kind",
        ),
        sa.CheckConstraint("amount > 0", name="ck_recurring_expenses_amount_positive"),
        sa.CheckConstraint("currency IN ('ARS', 'USD')", name="ck_recurring_expenses_currency"),
        sa.CheckConstraint(
            "payment_method IN ('cash', 'debit', 'transfer_wallet', 'credit_card')",
            name="ck_recurring_expenses_payment_method",
        ),
        sa.CheckConstraint(
            "expense_origin IS NULL OR expense_origin IN "
            "('local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'exempt')",
            name="ck_recurring_expenses_origin",
        ),
        sa.CheckConstraint(
            "usd_settlement IS NULL OR usd_settlement IN ('own_usd', 'ars_card')",
            name="ck_recurring_expenses_usd_settlement",
        ),
        sa.CheckConstraint(
            "currency = 'ARS' OR (expense_origin IS NOT NULL AND usd_settlement IS NOT NULL)",
            name="ck_recurring_expenses_usd_fields",
        ),
        sa.CheckConstraint(
            "payment_method != 'credit_card' OR card_id IS NOT NULL",
            name="ck_recurring_expenses_card_required",
        ),
        sa.CheckConstraint(
            "frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'annual')",
            name="ck_recurring_expenses_frequency",
        ),
        sa.CheckConstraint(
            "day_of_month IS NULL OR day_of_month BETWEEN 1 AND 31",
            name="ck_recurring_expenses_day_of_month",
        ),
        sa.CheckConstraint(
            "end_date IS NULL OR end_date >= start_date",
            name="ck_recurring_expenses_end_date",
        ),
        sa.CheckConstraint(
            "remind_days_before BETWEEN 0 AND 60",
            name="ck_recurring_expenses_remind_days",
        ),
    )
    op.create_index(
        "ix_recurring_expenses_user_next_due_active",
        "recurring_expenses",
        ["user_id", "next_due_date"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )
    op.create_index(
        "ix_recurring_expenses_auto_due",
        "recurring_expenses",
        ["next_due_date"],
        unique=False,
        postgresql_where=sa.text("active = true AND auto_create = true AND deleted_at IS NULL"),
    )

    op.create_table(
        "reminders",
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
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=True),
        sa.Column(
            "currency",
            sa.String(length=3),
            nullable=False,
            server_default="ARS",
        ),
        sa.Column(
            "remind_days_before",
            sa.SmallInteger(),
            nullable=False,
            server_default="3",
        ),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.CheckConstraint("amount IS NULL OR amount > 0", name="ck_reminders_amount_positive"),
        sa.CheckConstraint("currency IN ('ARS', 'USD')", name="ck_reminders_currency"),
        sa.CheckConstraint(
            "remind_days_before BETWEEN 0 AND 60",
            name="ck_reminders_remind_days",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'completed', 'dismissed')",
            name="ck_reminders_status",
        ),
    )
    op.create_index(
        "ix_reminders_user_due_active",
        "reminders",
        ["user_id", "due_date"],
        unique=False,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    op.add_column(
        "expenses",
        sa.Column("recurring_expense_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.add_column(
        "expenses",
        sa.Column("recurring_due_date", sa.Date(), nullable=True),
    )
    op.create_foreign_key(
        "fk_expenses_recurring_expense_id",
        "expenses",
        "recurring_expenses",
        ["recurring_expense_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "uq_expenses_recurring_due_date_active",
        "expenses",
        ["recurring_expense_id", "recurring_due_date"],
        unique=True,
        postgresql_where=sa.text("recurring_expense_id IS NOT NULL AND deleted_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_expenses_recurring_due_date_active", table_name="expenses")
    op.drop_constraint("fk_expenses_recurring_expense_id", "expenses", type_="foreignkey")
    op.drop_column("expenses", "recurring_due_date")
    op.drop_column("expenses", "recurring_expense_id")
    op.drop_index("ix_reminders_user_due_active", table_name="reminders")
    op.drop_table("reminders")
    op.drop_index("ix_recurring_expenses_auto_due", table_name="recurring_expenses")
    op.drop_index("ix_recurring_expenses_user_next_due_active", table_name="recurring_expenses")
    op.drop_table("recurring_expenses")

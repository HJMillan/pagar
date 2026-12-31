"""add entry_type and parent_expense_id to expenses for refunds

Revision ID: 0008_refunds_entry_type
Revises: 0007_recurring_and_reminders
Create Date: 2026-12-30 21:25:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008_refunds_entry_type"
down_revision: str | Sequence[str] | None = "0007_recurring_and_reminders"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "expenses",
        sa.Column(
            "entry_type",
            sa.String(length=20),
            nullable=False,
            server_default="expense",
        ),
    )
    op.add_column(
        "expenses",
        sa.Column("parent_expense_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_expenses_parent_expense_id",
        "expenses",
        "expenses",
        ["parent_expense_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_check_constraint(
        "ck_expenses_entry_type",
        "expenses",
        "entry_type IN ('expense', 'refund')",
    )
    op.create_check_constraint(
        "ck_expenses_parent_not_self",
        "expenses",
        "parent_expense_id IS NULL OR parent_expense_id != id",
    )
    op.create_index(
        "ix_expenses_parent_expense_id",
        "expenses",
        ["parent_expense_id"],
        unique=False,
        postgresql_where=sa.text("parent_expense_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_expenses_parent_expense_id", table_name="expenses")
    op.drop_constraint("ck_expenses_parent_not_self", "expenses", type_="check")
    op.drop_constraint("ck_expenses_entry_type", "expenses", type_="check")
    op.drop_constraint("fk_expenses_parent_expense_id", "expenses", type_="foreignkey")
    op.drop_column("expenses", "parent_expense_id")
    op.drop_column("expenses", "entry_type")

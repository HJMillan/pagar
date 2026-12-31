"""add ON DELETE SET NULL on refresh_tokens.replaced_by_id and missing indexes

Revision ID: 0010_auth_fk_and_missing_indexes
Revises: 0009_rate_limit_buckets
Create Date: 2026-12-31 08:00:00.000000

"""
from collections.abc import Sequence

from alembic import op

revision: str = "0010_auth_fk_and_missing_indexes"
down_revision: str | Sequence[str] | None = "0009_rate_limit_buckets"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(
        "refresh_tokens_replaced_by_id_fkey",
        "refresh_tokens",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "refresh_tokens_replaced_by_id_fkey",
        "refresh_tokens",
        "refresh_tokens",
        ["replaced_by_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_charge_rules_user_id",
        "charge_rules",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_installment_plans_user_id",
        "installment_plans",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_expense_tags_tag_id",
        "expense_tags",
        ["tag_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_expense_tags_tag_id", table_name="expense_tags")
    op.drop_index("ix_installment_plans_user_id", table_name="installment_plans")
    op.drop_index("ix_charge_rules_user_id", table_name="charge_rules")
    op.drop_constraint(
        "refresh_tokens_replaced_by_id_fkey",
        "refresh_tokens",
        type_="foreignkey",
    )
    op.create_foreign_key(
        "refresh_tokens_replaced_by_id_fkey",
        "refresh_tokens",
        "refresh_tokens",
        ["replaced_by_id"],
        ["id"],
    )

"""add the foreign_game expense origin

Game platforms are left out of the RG 5617 perception (RG ARCA 5677/2025), but still pay the
digital services taxes. Saved expenses are not touched.

Publish the code before running it: the previous version cannot read a rule with the new origin.

Revision ID: 0012_foreign_game_origin
Revises: 0011_email_verified_at
Create Date: 2027-01-02 15:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_foreign_game_origin"
down_revision: str | Sequence[str] | None = "0011_email_verified_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("expenses", "installment_plans", "recurring_expenses")
OLD_ORIGINS = "'local_usd', 'foreign_goods_travel', 'foreign_digital_service', 'exempt'"
NEW_ORIGINS = f"{OLD_ORIGINS}, 'foreign_game'"


def _replace_checks(origins: str) -> None:
    for table in TABLES:
        op.drop_constraint(f"ck_{table}_origin", table, type_="check")
        op.create_check_constraint(
            f"ck_{table}_origin",
            table,
            f"expense_origin IS NULL OR expense_origin IN ({origins})",
        )


def upgrade() -> None:
    _replace_checks(NEW_ORIGINS)
    # Existing accounts: what already applies to digital services also applies to games,
    # except the 30 %. Percentages and saved expenses stay as they are.
    op.execute(
        """
        UPDATE charge_rules
        SET applies_to_origins = applies_to_origins || '["foreign_game"]'::jsonb
        WHERE code <> 'RG_5617'
          AND applies_to_origins @> '["foreign_digital_service"]'::jsonb
          AND NOT applies_to_origins @> '["foreign_game"]'::jsonb
        """
    )


def downgrade() -> None:
    op.execute("UPDATE charge_rules SET applies_to_origins = applies_to_origins - 'foreign_game'")
    for table in (*TABLES, "expense_templates"):
        origins = sa.table(table, sa.column("expense_origin", sa.String))
        op.execute(
            origins.update()
            .where(origins.c.expense_origin == "foreign_game")
            .values(expense_origin="foreign_digital_service")
        )
    _replace_checks(OLD_ORIGINS)

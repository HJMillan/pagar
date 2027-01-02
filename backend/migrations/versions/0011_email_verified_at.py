"""add users.email_verified_at

Revision ID: 0011_email_verified_at
Revises: 0010_auth_fk_and_missing_indexes
Create Date: 2027-01-02 12:00:00.000000

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_email_verified_at"
down_revision: str | Sequence[str] | None = "0010_auth_fk_and_missing_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("users", "email_verified_at")

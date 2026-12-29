"""initial baseline

Revision ID: 0001_initial_baseline
Revises:
Create Date: 2026-12-28 00:00:00.000000

"""
from collections.abc import Sequence

revision: str = "0001_initial_baseline"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Initial empty baseline revision for Stage 1."""


def downgrade() -> None:
    """Revert initial empty baseline revision."""

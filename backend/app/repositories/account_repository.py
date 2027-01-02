from typing import Any
from uuid import UUID

from sqlalchemy import Table, delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import Base
from app.models.auth import LoginAttempt
from app.models.expense import Expense
from app.models.user import User

# Sign-in secrets: of no use to the person, and dangerous in a downloaded file
NOT_EXPORTED_TABLES = {"refresh_tokens"}
NOT_EXPORTED_COLUMNS = {"password_hash", "user_id"}


def _owned_by(table: Table, user_id: UUID) -> Any | None:
    """Condition that selects the user's rows, or None if the table is not theirs."""
    if table.name == "users":
        return table.c.id == user_id
    if "user_id" in table.c:
        return table.c.user_id == user_id
    if "expense_id" in table.c:
        return table.c.expense_id.in_(select(Expense.id).where(Expense.user_id == user_id))
    return None


class AccountRepository:
    """Read or delete all a user has. New tables with `user_id` are included by themselves."""

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def read_all(self, user_id: UUID) -> dict[str, list[dict[str, Any]]]:
        content: dict[str, list[dict[str, Any]]] = {}
        for table in Base.metadata.sorted_tables:
            owned = _owned_by(table, user_id)
            if owned is None or table.name in NOT_EXPORTED_TABLES:
                continue
            columns = [column for column in table.c if column.name not in NOT_EXPORTED_COLUMNS]
            rows = await self._db.execute(select(*columns).where(owned))
            content[table.name] = [dict(row) for row in rows.mappings()]
        return content

    async def delete_all(self, user: User) -> None:
        """Delete from the dependent tables up, since cards and categories restrict it."""
        for table in reversed(Base.metadata.sorted_tables):
            owned = _owned_by(table, user.id)
            if owned is not None:
                await self._db.execute(delete(table).where(owned))
        await self._db.execute(delete(LoginAttempt).where(LoginAttempt.email == user.email))

    async def lock_active_admins(self) -> list[UUID]:
        """Lock them, so that two admins cannot delete their accounts at the same time."""
        stmt = (
            select(User.id)
            .where(User.role == "admin", User.is_active.is_(True))
            .order_by(User.id)
            .with_for_update()
        )
        return list((await self._db.execute(stmt)).scalars().all())

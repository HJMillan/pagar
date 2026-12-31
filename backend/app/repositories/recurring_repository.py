from datetime import date, datetime
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.expense import Expense
from app.models.recurring_expense import RecurringExpense
from app.models.user import User


class RecurringRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_by_user(
        self,
        user_id: UUID,
        *,
        active: bool | None = None,
        kind: str | None = None,
        currency: str | None = None,
    ) -> list[RecurringExpense]:
        filters = [
            RecurringExpense.user_id == user_id,
            RecurringExpense.deleted_at.is_(None),
        ]
        if active is not None:
            filters.append(RecurringExpense.active.is_(active))
        if kind is not None:
            filters.append(RecurringExpense.kind == kind)
        if currency is not None:
            filters.append(RecurringExpense.currency == currency)
        stmt = (
            select(RecurringExpense)
            .where(*filters)
            .order_by(
                RecurringExpense.active.desc(),
                RecurringExpense.next_due_date.asc(),
                func.lower(RecurringExpense.concept).asc(),
            )
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(
        self, recurring_id: UUID, user_id: UUID
    ) -> RecurringExpense | None:
        stmt = select(RecurringExpense).where(
            RecurringExpense.id == recurring_id,
            RecurringExpense.user_id == user_id,
            RecurringExpense.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_due_for_auto_create(self, as_of_date: date) -> list[RecurringExpense]:
        """Internal cron query across active users for due auto_create rules."""
        stmt = (
            select(RecurringExpense)
            .join(User, User.id == RecurringExpense.user_id)
            .where(
                User.is_active.is_(True),
                RecurringExpense.active.is_(True),
                RecurringExpense.auto_create.is_(True),
                RecurringExpense.deleted_at.is_(None),
                RecurringExpense.next_due_date <= as_of_date,
            )
            .order_by(RecurringExpense.next_due_date.asc(), RecurringExpense.created_at.asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def exists_expense_for_due_date(
        self, recurring_id: UUID, due_date: date, user_id: UUID
    ) -> bool:
        stmt = select(func.count(Expense.id)).where(
            Expense.user_id == user_id,
            Expense.recurring_expense_id == recurring_id,
            Expense.recurring_due_date == due_date,
            Expense.deleted_at.is_(None),
        )
        count = int((await self._db.execute(stmt)).scalar_one())
        return count > 0

    async def create(self, recurring: RecurringExpense) -> RecurringExpense:
        self._db.add(recurring)
        await self._db.flush()
        return recurring

    async def soft_delete(self, recurring: RecurringExpense, deleted_at: datetime) -> None:
        recurring.deleted_at = deleted_at
        recurring.active = False
        await self._db.flush()

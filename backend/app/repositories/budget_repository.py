from datetime import datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.budget import Budget


class BudgetRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list_for_period(
        self,
        *,
        user_id: UUID,
        period_year: int,
        period_month: int,
    ) -> list[Budget]:
        stmt = (
            select(Budget)
            .where(
                Budget.user_id == user_id,
                Budget.period_year == period_year,
                Budget.period_month == period_month,
                Budget.deleted_at.is_(None),
            )
            .order_by(Budget.category_id.asc().nulls_first(), Budget.created_at.asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id_for_user(self, budget_id: UUID, user_id: UUID) -> Budget | None:
        stmt = select(Budget).where(
            Budget.id == budget_id,
            Budget.user_id == user_id,
            Budget.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def find_active_duplicate(
        self,
        *,
        user_id: UUID,
        period_year: int,
        period_month: int,
        category_id: UUID | None,
    ) -> Budget | None:
        filters = [
            Budget.user_id == user_id,
            Budget.period_year == period_year,
            Budget.period_month == period_month,
            Budget.deleted_at.is_(None),
        ]
        if category_id is None:
            filters.append(Budget.category_id.is_(None))
        else:
            filters.append(Budget.category_id == category_id)
        stmt = select(Budget).where(*filters)
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def create(self, budget: Budget) -> Budget:
        self._db.add(budget)
        await self._db.flush()
        return budget

    async def soft_delete(self, budget: Budget, deleted_at: datetime) -> None:
        budget.deleted_at = deleted_at
        await self._db.flush()

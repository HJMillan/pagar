from datetime import date, datetime
from uuid import UUID

from sqlalchemy import extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.periods import period_bounds
from app.models.income import Income


class IncomeRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def create(self, income: Income) -> Income:
        self._db.add(income)
        await self._db.flush()
        return income

    async def get_by_id_for_user(self, income_id: UUID, user_id: UUID) -> Income | None:
        stmt = select(Income).where(
            Income.id == income_id,
            Income.user_id == user_id,
            Income.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_for_period(
        self,
        *,
        user_id: UUID,
        year: int,
        month: int,
    ) -> list[Income]:
        stmt = (
            select(Income)
            .where(
                Income.user_id == user_id,
                Income.deleted_at.is_(None),
                Income.income_date.between(*period_bounds(year, month)),
            )
            .order_by(Income.income_date.desc(), Income.created_at.desc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

    async def list_paginated_for_user(
        self,
        *,
        user_id: UUID,
        page: int,
        page_size: int,
        date_from: date | None = None,
        date_to: date | None = None,
        year: int | None = None,
        month: int | None = None,
        currency: str | None = None,
        source_type: str | None = None,
        search: str | None = None,
    ) -> tuple[list[Income], int]:
        filters = [Income.user_id == user_id, Income.deleted_at.is_(None)]
        if date_from is not None:
            filters.append(Income.income_date >= date_from)
        if date_to is not None:
            filters.append(Income.income_date <= date_to)
        if year is not None:
            filters.append(Income.income_date.between(*period_bounds(year, month)))
        elif month is not None:
            filters.append(extract("month", Income.income_date) == month)
        if currency is not None:
            filters.append(Income.currency == currency)
        if source_type is not None:
            filters.append(Income.source_type == source_type)
        if search and search.strip():
            escaped = (
                search.strip()
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_")
            )
            filters.append(Income.concept.ilike(f"%{escaped}%", escape="\\"))

        count_stmt = select(func.count(Income.id)).where(*filters)
        total = int((await self._db.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            select(Income)
            .where(*filters)
            .order_by(Income.income_date.desc(), Income.created_at.desc())
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self._db.execute(items_stmt)).scalars().all())
        return items, total

    async def soft_delete(self, income: Income, deleted_at: datetime) -> None:
        income.deleted_at = deleted_at
        await self._db.flush()

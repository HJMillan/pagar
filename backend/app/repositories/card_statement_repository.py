from datetime import date
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.card import CardStatement


class CardStatementRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def get_by_id_for_user(
        self, statement_id: UUID, user_id: UUID
    ) -> CardStatement | None:
        stmt = select(CardStatement).where(
            CardStatement.id == statement_id,
            CardStatement.user_id == user_id,
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_card_and_period(
        self,
        card_id: UUID,
        user_id: UUID,
        statement_year: int,
        statement_month: int,
    ) -> CardStatement | None:
        stmt = select(CardStatement).where(
            CardStatement.card_id == card_id,
            CardStatement.user_id == user_id,
            CardStatement.statement_year == statement_year,
            CardStatement.statement_month == statement_month,
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def create_if_absent(
        self,
        *,
        card_id: UUID,
        user_id: UUID,
        statement_year: int,
        statement_month: int,
        closing_date: date,
        due_date: date,
    ) -> CardStatement | None:
        """Create an open statement. Return None if a simultaneous request created it first."""
        stmt = (
            insert(CardStatement)
            .values(
                card_id=card_id,
                user_id=user_id,
                statement_year=statement_year,
                statement_month=statement_month,
                closing_date=closing_date,
                due_date=due_date,
                status="open",
            )
            .on_conflict_do_nothing(constraint="uq_card_statements_card_period")
            .returning(CardStatement)
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_for_user(
        self,
        *,
        user_id: UUID,
        card_id: UUID | None = None,
        year: int | None = None,
        month: int | None = None,
        status: str | None = None,
    ) -> list[CardStatement]:
        filters = [CardStatement.user_id == user_id]
        if card_id is not None:
            filters.append(CardStatement.card_id == card_id)
        if year is not None:
            filters.append(CardStatement.statement_year == year)
        if month is not None:
            filters.append(CardStatement.statement_month == month)
        if status is not None:
            filters.append(CardStatement.status == status)
        stmt = (
            select(CardStatement)
            .where(*filters)
            .order_by(
                CardStatement.statement_year.desc(),
                CardStatement.statement_month.desc(),
                CardStatement.due_date.desc(),
            )
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

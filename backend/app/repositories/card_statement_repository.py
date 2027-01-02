from collections.abc import Collection
from datetime import date
from typing import NamedTuple
from uuid import UUID

from sqlalchemy import case, select, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.card import CardStatement


class StatementPeriod(NamedTuple):
    card_id: UUID
    year: int
    month: int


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

    async def get_by_periods(
        self, user_id: UUID, periods: Collection[StatementPeriod]
    ) -> dict[StatementPeriod, CardStatement]:
        stmt = select(CardStatement).where(
            CardStatement.user_id == user_id,
            tuple_(
                CardStatement.card_id,
                CardStatement.statement_year,
                CardStatement.statement_month,
            ).in_(list(periods)),
        )
        found = (await self._db.execute(stmt)).scalars().all()
        return {
            StatementPeriod(item.card_id, item.statement_year, item.statement_month): item
            for item in found
        }

    async def create_absent(
        self, user_id: UUID, dates_by_period: dict[StatementPeriod, tuple[date, date]]
    ) -> None:
        """Create open statements with their (closing, due) dates.

        Skips those a simultaneous request created first. The fixed order keeps two requests
        that create the same statements from blocking each other.
        """
        stmt = insert(CardStatement).on_conflict_do_nothing(
            constraint="uq_card_statements_card_period"
        )
        await self._db.execute(
            stmt,
            [
                {
                    "card_id": period.card_id,
                    "user_id": user_id,
                    "statement_year": period.year,
                    "statement_month": period.month,
                    "closing_date": dates_by_period[period][0],
                    "due_date": dates_by_period[period][1],
                    "status": "open",
                }
                for period in sorted(dates_by_period)
            ],
        )

    async def list_ids_due_between(
        self, user_id: UUID, date_from: date, date_to: date
    ) -> list[UUID]:
        stmt = select(CardStatement.id).where(
            CardStatement.user_id == user_id,
            CardStatement.due_date.between(date_from, date_to),
        )
        return list((await self._db.execute(stmt)).scalars().all())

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
        is_paid = CardStatement.status == "paid"
        stmt = (
            select(CardStatement)
            .where(*filters)
            # First the ones to pay, starting with the earliest. Then the paid ones, latest first.
            .order_by(
                is_paid,
                case((~is_paid, CardStatement.due_date)).asc(),
                CardStatement.due_date.desc(),
                CardStatement.card_id,
            )
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().all())

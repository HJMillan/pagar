from datetime import date, datetime
from uuid import UUID

from sqlalchemy import delete, extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.expense import Expense, ExpenseCharge, ExpenseTag
from app.models.tag import Tag


class ExpenseRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def create(self, expense: Expense) -> Expense:
        self._db.add(expense)
        await self._db.flush()
        return expense

    async def get_by_id_for_user(self, expense_id: UUID, user_id: UUID) -> Expense | None:
        stmt = select(Expense).where(
            Expense.id == expense_id,
            Expense.user_id == user_id,
            Expense.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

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
        category_id: UUID | None = None,
        tag_id: UUID | None = None,
        currency: str | None = None,
        payment_method: str | None = None,
        expense_origin: str | None = None,
        usd_settlement: str | None = None,
        card_id: UUID | None = None,
        statement_id: UUID | None = None,
        status: str | None = None,
        search: str | None = None,
    ) -> tuple[list[Expense], int]:
        filters = [Expense.user_id == user_id, Expense.deleted_at.is_(None)]
        if date_from is not None:
            filters.append(Expense.expense_date >= date_from)
        if date_to is not None:
            filters.append(Expense.expense_date <= date_to)
        if year is not None:
            filters.append(extract("year", Expense.expense_date) == year)
        if month is not None:
            filters.append(extract("month", Expense.expense_date) == month)
        if category_id is not None:
            filters.append(Expense.category_id == category_id)
        if currency is not None:
            filters.append(Expense.currency == currency)
        if payment_method is not None:
            filters.append(Expense.payment_method == payment_method)
        if expense_origin is not None:
            filters.append(Expense.expense_origin == expense_origin)
        if usd_settlement is not None:
            filters.append(Expense.usd_settlement == usd_settlement)
        if card_id is not None:
            filters.append(Expense.card_id == card_id)
        if statement_id is not None:
            filters.append(Expense.statement_id == statement_id)
        if status is not None:
            filters.append(Expense.status == status)
        if search and search.strip():
            term = f"%{search.strip()}%"
            filters.append(Expense.concept.ilike(term))
        if tag_id is not None:
            tag_exists = (
                select(ExpenseTag.expense_id)
                .join(Tag, Tag.id == ExpenseTag.tag_id)
                .where(
                    ExpenseTag.expense_id == Expense.id,
                    ExpenseTag.tag_id == tag_id,
                    Tag.user_id == user_id,
                )
                .exists()
            )
            filters.append(tag_exists)

        count_stmt = select(func.count(Expense.id)).where(*filters)
        total = int((await self._db.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = (
            select(Expense)
            .where(*filters)
            .order_by(Expense.expense_date.desc(), Expense.created_at.desc())
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self._db.execute(items_stmt)).scalars().unique().all())
        return items, total

    async def replace_tags(self, expense_id: UUID, tag_ids: list[UUID]) -> None:
        await self._db.execute(delete(ExpenseTag).where(ExpenseTag.expense_id == expense_id))
        if tag_ids:
            self._db.add_all(
                [ExpenseTag(expense_id=expense_id, tag_id=tag_id) for tag_id in tag_ids]
            )
        await self._db.flush()

    async def replace_charges(self, expense_id: UUID, charges: list[ExpenseCharge]) -> None:
        await self._db.execute(
            delete(ExpenseCharge).where(ExpenseCharge.expense_id == expense_id)
        )
        if charges:
            self._db.add_all(charges)
        await self._db.flush()

    async def list_by_statement(self, statement_id: UUID, user_id: UUID) -> list[Expense]:
        stmt = (
            select(Expense)
            .where(
                Expense.statement_id == statement_id,
                Expense.user_id == user_id,
                Expense.deleted_at.is_(None),
            )
            .order_by(Expense.expense_date.asc(), Expense.created_at.asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().unique().all())

    async def soft_delete(self, expense: Expense, deleted_at: datetime) -> None:
        expense.deleted_at = deleted_at
        await self._db.flush()

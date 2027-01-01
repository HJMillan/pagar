from collections.abc import Collection
from datetime import date, datetime
from decimal import Decimal
from typing import NamedTuple
from uuid import UUID

from sqlalchemy import ColumnElement, and_, case, delete, exists, extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import raiseload

from app.models.card import CardStatement
from app.models.expense import Expense, ExpenseCharge, ExpenseTag
from app.models.tag import Tag


class StatementTotals(NamedTuple):
    """Net totals of a card statement: refunds subtract and cancelled expenses do not count."""

    total_ars: Decimal
    total_usd_capital: Decimal
    pending_usd_count: int
    active_count: int


def _has_tag(tag_id: UUID, user_id: UUID) -> ColumnElement[bool]:
    return (
        select(ExpenseTag.expense_id)
        .join(Tag, Tag.id == ExpenseTag.tag_id)
        .where(
            ExpenseTag.expense_id == Expense.id,
            ExpenseTag.tag_id == tag_id,
            Tag.user_id == user_id,
        )
        .exists()
    )


class ExpenseRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def create(self, expense: Expense) -> Expense:
        self._db.add(expense)
        await self._db.flush()
        return expense

    async def create_many(
        self,
        expenses: list[Expense],
        *,
        tags: list[ExpenseTag],
        charges: list[ExpenseCharge],
    ) -> None:
        """Insert new expenses in batches. Their ids must be set: tags and charges use them."""
        self._db.add_all(expenses)
        await self._db.flush()
        self._db.add_all([*tags, *charges])
        await self._db.flush()

    async def get_by_id_for_user(self, expense_id: UUID, user_id: UUID) -> Expense | None:
        stmt = select(Expense).where(
            Expense.id == expense_id,
            Expense.user_id == user_id,
            Expense.deleted_at.is_(None),
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def has_refunds(self, expense_id: UUID, user_id: UUID) -> bool:
        stmt = select(
            exists().where(
                Expense.parent_expense_id == expense_id,
                Expense.user_id == user_id,
                Expense.deleted_at.is_(None),
            )
        )
        return bool(await self._db.scalar(stmt))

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
        entry_type: str | None = None,
        view_mode: str = "accrual",
        search: str | None = None,
    ) -> tuple[list[Expense], int]:
        effective_date = (
            func.coalesce(CardStatement.due_date, Expense.expense_date)
            if view_mode == "cash"
            else Expense.expense_date
        )

        filters = [Expense.user_id == user_id, Expense.deleted_at.is_(None)]
        if date_from is not None:
            filters.append(effective_date >= date_from)
        if date_to is not None:
            filters.append(effective_date <= date_to)
        if year is not None:
            filters.append(extract("year", effective_date) == year)
        if month is not None:
            filters.append(extract("month", effective_date) == month)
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
        if entry_type is not None:
            filters.append(Expense.entry_type == entry_type)
        if search and search.strip():
            escaped = (
                search.strip()
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_")
            )
            term = f"%{escaped}%"
            filters.append(Expense.concept.ilike(term, escape="\\"))
        if tag_id is not None:
            filters.append(_has_tag(tag_id, user_id))

        count_stmt = select(func.count(Expense.id))
        if view_mode == "cash":
            count_stmt = count_stmt.outerjoin(
                CardStatement, CardStatement.id == Expense.statement_id
            )
        count_stmt = count_stmt.where(*filters)
        total = int((await self._db.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        items_stmt = select(Expense)
        if view_mode == "cash":
            items_stmt = items_stmt.outerjoin(
                CardStatement, CardStatement.id == Expense.statement_id
            )
        items_stmt = (
            items_stmt.where(*filters)
            .order_by(effective_date.desc(), Expense.created_at.desc())
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self._db.execute(items_stmt)).scalars().unique().all())
        return items, total

    async def list_for_analytics(
        self,
        *,
        user_id: UUID,
        view_mode: str = "accrual",
        date_from: date | None = None,
        date_to: date | None = None,
        category_id: UUID | None = None,
        tag_id: UUID | None = None,
        currency: str | None = None,
        payment_method: str | None = None,
        expense_origin: str | None = None,
        card_id: UUID | None = None,
        entry_type: str | None = None,
        search: str | None = None,
        with_details: bool = True,
    ) -> list[tuple[Expense, date]]:
        """List active expenses with their effective date.

        Pass `with_details=False` when only amounts and category are needed: it skips the two
        extra queries for tags and charges, and reading either of them raises an error.
        """
        effective_date = (
            func.coalesce(CardStatement.due_date, Expense.expense_date)
            if view_mode == "cash"
            else Expense.expense_date
        )

        filters = [
            Expense.user_id == user_id,
            Expense.deleted_at.is_(None),
            Expense.status != "cancelled",
        ]
        if date_from is not None:
            filters.append(effective_date >= date_from)
        if date_to is not None:
            filters.append(effective_date <= date_to)
        if category_id is not None:
            filters.append(Expense.category_id == category_id)
        if currency is not None:
            filters.append(Expense.currency == currency)
        if payment_method is not None:
            filters.append(Expense.payment_method == payment_method)
        if expense_origin is not None:
            filters.append(Expense.expense_origin == expense_origin)
        if card_id is not None:
            filters.append(Expense.card_id == card_id)
        if entry_type is not None:
            filters.append(Expense.entry_type == entry_type)
        if tag_id is not None:
            filters.append(_has_tag(tag_id, user_id))
        if search and search.strip():
            escaped = (
                search.strip()
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_")
            )
            term = f"%{escaped}%"
            filters.append(Expense.concept.ilike(term, escape="\\"))

        stmt = select(Expense, effective_date.label("effective_date"))
        if not with_details:
            stmt = stmt.options(raiseload(Expense.tags), raiseload(Expense.charges))
        if view_mode == "cash":
            stmt = stmt.outerjoin(CardStatement, CardStatement.id == Expense.statement_id)
        stmt = stmt.where(*filters).order_by(effective_date.desc(), Expense.created_at.desc())

        result = await self._db.execute(stmt)
        rows = result.unique().all()
        return [(row[0], row[1]) for row in rows]

    async def get_with_details(
        self, expense_ids: Collection[UUID], user_id: UUID
    ) -> dict[UUID, Expense]:
        """Load tags and charges for expenses listed with `with_details=False`."""
        if not expense_ids:
            return {}
        stmt = select(Expense).where(Expense.user_id == user_id, Expense.id.in_(expense_ids))
        result = await self._db.execute(stmt)
        return {expense.id: expense for expense in result.scalars().unique().all()}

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

    async def get_totals_by_statement(
        self, statement_ids: Collection[UUID], user_id: UUID
    ) -> dict[UUID, StatementTotals]:
        """Total several statements in a single query. Those without active expenses are omitted.

        Must match `_aggregate_statement_expenses`, which totals already loaded expenses.
        """
        if not statement_ids:
            return {}
        is_refund = Expense.entry_type == "refund"
        is_usd = Expense.currency == "USD"
        signed_total = case((is_refund, -Expense.total_ars), else_=Expense.total_ars)
        signed_amount = case((is_refund, -Expense.amount), else_=Expense.amount)
        stmt = (
            select(
                Expense.statement_id,
                func.sum(signed_total),
                func.coalesce(func.sum(signed_amount).filter(is_usd), Decimal("0.00")),
                func.count(Expense.id).filter(
                    and_(is_usd, Expense.status == "pending_confirmation")
                ),
                func.count(Expense.id),
            )
            .where(
                Expense.user_id == user_id,
                Expense.statement_id.in_(statement_ids),
                Expense.deleted_at.is_(None),
                Expense.status != "cancelled",
            )
            .group_by(Expense.statement_id)
        )
        rows = (await self._db.execute(stmt)).all()
        return {row[0]: StatementTotals(row[1], row[2], row[3], row[4]) for row in rows}

    async def soft_delete(self, expense: Expense, deleted_at: datetime) -> None:
        expense.deleted_at = deleted_at
        await self._db.flush()

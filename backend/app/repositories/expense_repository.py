from collections.abc import Collection
from datetime import date, datetime
from decimal import Decimal
from typing import Any, NamedTuple, NotRequired, TypedDict, Unpack
from uuid import UUID

from sqlalchemy import (
    ColumnElement,
    Date,
    DateTime,
    Select,
    and_,
    case,
    cast,
    delete,
    exists,
    extract,
    func,
    literal_column,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import raiseload

from app.core.periods import period_bounds
from app.models.card import CardStatement
from app.models.category import Category
from app.models.expense import Expense, ExpenseCharge, ExpenseTag
from app.models.tag import Tag


class StatementTotals(NamedTuple):
    """Net totals of a card statement: refunds subtract and cancelled expenses do not count."""

    total_ars: Decimal
    total_usd_capital: Decimal
    pending_usd_count: int
    active_count: int


class RecurringCycle(NamedTuple):
    due_date: date
    amount: Decimal
    currency: str


class ExpenseGroup(NamedTuple):
    """Expenses added up by month, category, currency and origin. Refunds subtract."""

    month: date
    category_id: UUID | None
    category_name: str | None
    color_token: str | None
    currency: str
    expense_origin: str | None
    total_ars: Decimal
    amount: Decimal
    charges_ars: Decimal
    expense_count: int
    first_date: date
    last_date: date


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


class AnalyticsFilters(TypedDict):
    user_id: UUID
    view_mode: NotRequired[str]
    date_from: NotRequired[date | None]
    date_to: NotRequired[date | None]
    category_id: NotRequired[UUID | None]
    tag_id: NotRequired[UUID | None]
    currency: NotRequired[str | None]
    payment_method: NotRequired[str | None]
    expense_origin: NotRequired[str | None]
    usd_settlement: NotRequired[str | None]
    status: NotRequired[str | None]
    card_id: NotRequired[UUID | None]
    entry_type: NotRequired[str | None]
    search: NotRequired[str | None]


def _effective_date(filters: AnalyticsFilters) -> ColumnElement[date]:
    if filters.get("view_mode") == "cash":
        return func.coalesce(CardStatement.due_date, Expense.expense_date)
    return Expense.expense_date


def _signed(amount: ColumnElement[Decimal]) -> ColumnElement[Decimal]:
    """Refunds subtract. Must match `signed_expense_value`."""
    return case((Expense.entry_type == "refund", -amount), else_=amount)


def _matches_concept(search: str) -> ColumnElement[bool]:
    escaped = search.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return Expense.concept.ilike(f"%{escaped}%", escape="\\")


def _filter_for_analytics[T: tuple[Any, ...]](
    stmt: Select[T], filters: AnalyticsFilters
) -> Select[T]:
    """Keep the expenses that match, joining their statement when the view needs it.

    Cancelled expenses are left out unless that `status` is asked for.
    """
    if filters.get("view_mode") == "cash":
        stmt = stmt.outerjoin(CardStatement, CardStatement.id == Expense.statement_id)
    stmt = stmt.where(
        Expense.user_id == filters["user_id"],
        Expense.deleted_at.is_(None),
        Expense.status == status
        if (status := filters.get("status")) is not None
        else Expense.status != "cancelled",
    )
    effective_date = _effective_date(filters)
    if (date_from := filters.get("date_from")) is not None:
        stmt = stmt.where(effective_date >= date_from)
    if (date_to := filters.get("date_to")) is not None:
        stmt = stmt.where(effective_date <= date_to)
    for column, value in (
        (Expense.category_id, filters.get("category_id")),
        (Expense.currency, filters.get("currency")),
        (Expense.payment_method, filters.get("payment_method")),
        (Expense.expense_origin, filters.get("expense_origin")),
        (Expense.usd_settlement, filters.get("usd_settlement")),
        (Expense.card_id, filters.get("card_id")),
        (Expense.entry_type, filters.get("entry_type")),
    ):
        if value is not None:
            stmt = stmt.where(column == value)
    if (tag_id := filters.get("tag_id")) is not None:
        stmt = stmt.where(_has_tag(tag_id, filters["user_id"]))
    search = filters.get("search")
    if search and search.strip():
        stmt = stmt.where(_matches_concept(search))
    return stmt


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

    async def get_by_id_for_user(
        self, expense_id: UUID, user_id: UUID, *, include_deleted: bool = False
    ) -> Expense | None:
        stmt = select(Expense).where(Expense.id == expense_id, Expense.user_id == user_id)
        if not include_deleted:
            stmt = stmt.where(Expense.deleted_at.is_(None))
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
            filters.append(effective_date.between(*period_bounds(year, month)))
        elif month is not None:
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
            filters.append(_matches_concept(search))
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
        with_details: bool = True,
        limit: int | None = None,
        **filters: Unpack[AnalyticsFilters],
    ) -> list[tuple[Expense, date]]:
        """List active expenses with their effective date, the most recent first.

        Pass `with_details=False` when only amounts and category are needed: it skips the two
        extra queries for tags and charges, and reading either of them raises an error.
        """
        effective_date = _effective_date(filters)
        stmt = select(Expense, effective_date.label("effective_date"))
        if not with_details:
            stmt = stmt.options(raiseload(Expense.tags), raiseload(Expense.charges))
        stmt = (
            _filter_for_analytics(stmt, filters)
            .order_by(effective_date.desc(), Expense.created_at.desc())
            .limit(limit)
        )

        result = await self._db.execute(stmt)
        rows = result.unique().all()
        return [(row[0], row[1]) for row in rows]

    async def sum_by_month(
        self, *, split_days: bool = False, **filters: Unpack[AnalyticsFilters]
    ) -> list[ExpenseGroup]:
        """Add up the expenses of `list_for_analytics` in the database.

        With `split_days` each group covers a single day, its `first_date`.
        """
        effective_date = _effective_date(filters)
        month = cast(
            func.date_trunc(literal_column("'month'"), cast(effective_date, DateTime)), Date
        )
        last_date = func.max(effective_date)
        stmt = (
            _filter_for_analytics(
                select(
                    month,
                    Expense.category_id,
                    Category.name,
                    Category.color_token,
                    Expense.currency,
                    Expense.expense_origin,
                    func.sum(_signed(Expense.total_ars)),
                    func.sum(_signed(Expense.amount)),
                    func.sum(_signed(Expense.charges_ars)),
                    func.count(Expense.id),
                    func.min(effective_date),
                    last_date,
                ).select_from(Expense),
                filters,
            )
            .outerjoin(Category, Category.id == Expense.category_id)
            .group_by(
                month,
                Expense.category_id,
                Category.name,
                Category.color_token,
                Expense.currency,
                Expense.expense_origin,
                *([effective_date] if split_days else []),
            )
            .order_by(last_date.desc(), func.max(Expense.created_at).desc())
        )
        return [ExpenseGroup(*row) for row in (await self._db.execute(stmt)).all()]

    async def sum_without_card(self, user_id: UUID, date_from: date, date_to: date) -> Decimal:
        """Net total of the expenses dated in the range that no card statement includes."""
        stmt = select(func.coalesce(func.sum(_signed(Expense.total_ars)), Decimal("0.00"))).where(
            Expense.user_id == user_id,
            Expense.deleted_at.is_(None),
            Expense.status != "cancelled",
            Expense.payment_method != "credit_card",
            Expense.expense_date.between(date_from, date_to),
        )
        return (await self._db.execute(stmt)).scalar_one()

    async def get_latest_with_concept(self, concept: str, user_id: UUID) -> Expense | None:
        """Return the most recent expense with that concept, whatever its capital letters."""
        stmt = (
            select(Expense)
            .where(
                Expense.user_id == user_id,
                Expense.deleted_at.is_(None),
                Expense.status != "cancelled",
                Expense.entry_type == "expense",
                func.lower(Expense.concept) == func.lower(concept),
            )
            .order_by(Expense.expense_date.desc(), Expense.created_at.desc())
            .limit(1)
        )
        return (await self._db.execute(stmt)).scalar_one_or_none()

    async def list_last_two_cycles(
        self, recurring_ids: Collection[UUID], user_id: UUID
    ) -> dict[UUID, list[RecurringCycle]]:
        """Return the last two registered cycles of each recurring expense, latest first."""
        ranked = (
            select(
                Expense.recurring_expense_id.label("recurring_id"),
                Expense.recurring_due_date.label("due_date"),
                Expense.amount,
                Expense.currency,
                func.row_number()
                .over(
                    partition_by=Expense.recurring_expense_id,
                    order_by=Expense.recurring_due_date.desc(),
                )
                .label("position"),
            )
            .where(
                Expense.user_id == user_id,
                Expense.recurring_expense_id.in_(recurring_ids),
                Expense.recurring_due_date.is_not(None),
                Expense.deleted_at.is_(None),
                Expense.status != "cancelled",
            )
            .subquery()
        )
        stmt = (
            select(ranked.c.recurring_id, ranked.c.due_date, ranked.c.amount, ranked.c.currency)
            .where(ranked.c.position <= 2)
            .order_by(ranked.c.recurring_id, ranked.c.position)
        )
        cycles: dict[UUID, list[RecurringCycle]] = {}
        for recurring_id, *cycle in (await self._db.execute(stmt)).all():
            cycles.setdefault(recurring_id, []).append(RecurringCycle(*cycle))
        return cycles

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
        is_usd = Expense.currency == "USD"
        signed_amount = _signed(Expense.amount)
        stmt = (
            select(
                Expense.statement_id,
                func.sum(_signed(Expense.total_ars)),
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

    async def restore(self, expense: Expense) -> None:
        expense.deleted_at = None
        await self._db.flush()

from collections import defaultdict
from collections.abc import Collection
from decimal import Decimal
from typing import NamedTuple
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.card import CardStatement, InstallmentPlan
from app.models.expense import Expense


class InstallmentAmounts(NamedTuple):
    """What a plan summary needs from each installment."""

    status: str
    amount: Decimal
    total_ars: Decimal


class InstallmentPlanRepository:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def create(self, plan: InstallmentPlan) -> InstallmentPlan:
        self._db.add(plan)
        await self._db.flush()
        return plan

    async def get_by_id_for_user(
        self, plan_id: UUID, user_id: UUID
    ) -> InstallmentPlan | None:
        stmt = select(InstallmentPlan).where(
            InstallmentPlan.id == plan_id,
            InstallmentPlan.user_id == user_id,
        )
        result = await self._db.execute(stmt)
        return result.scalar_one_or_none()

    async def list_for_user(
        self,
        *,
        user_id: UUID,
        card_id: UUID | None = None,
        status: str | None = None,
    ) -> list[InstallmentPlan]:
        filters = [InstallmentPlan.user_id == user_id]
        if card_id is not None:
            filters.append(InstallmentPlan.card_id == card_id)
        if status is not None:
            filters.append(InstallmentPlan.status == status)
        stmt = (
            select(InstallmentPlan)
            .where(*filters)
            .order_by(InstallmentPlan.created_at.desc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().unique().all())

    async def list_expenses_by_plan(
        self, plan_id: UUID, user_id: UUID
    ) -> list[Expense]:
        stmt = (
            select(Expense)
            .where(
                Expense.installment_plan_id == plan_id,
                Expense.user_id == user_id,
                Expense.deleted_at.is_(None),
            )
            .order_by(Expense.installment_number.asc())
        )
        result = await self._db.execute(stmt)
        return list(result.scalars().unique().all())

    async def list_amounts_by_plan(
        self, plan_ids: Collection[UUID], user_id: UUID
    ) -> dict[UUID, list[InstallmentAmounts]]:
        """Load the installments of several plans in a single query."""
        amounts: dict[UUID, list[InstallmentAmounts]] = defaultdict(list)
        if not plan_ids:
            return amounts
        stmt = select(
            Expense.installment_plan_id, Expense.status, Expense.amount, Expense.total_ars
        ).where(
            Expense.installment_plan_id.in_(plan_ids),
            Expense.user_id == user_id,
            Expense.deleted_at.is_(None),
        )
        for plan_id, *values in (await self._db.execute(stmt)).all():
            amounts[plan_id].append(InstallmentAmounts(*values))
        return amounts

    async def list_pending_installments_with_statements(
        self,
        *,
        user_id: UUID,
        card_id: UUID | None = None,
    ) -> list[tuple[Expense, CardStatement]]:
        filters = [
            Expense.user_id == user_id,
            Expense.installment_plan_id.is_not(None),
            Expense.statement_id.is_not(None),
            Expense.deleted_at.is_(None),
            Expense.status.not_in(("paid", "cancelled")),
        ]
        if card_id is not None:
            filters.append(Expense.card_id == card_id)
        stmt = (
            select(Expense, CardStatement)
            .join(CardStatement, CardStatement.id == Expense.statement_id)
            .where(*filters)
            .order_by(CardStatement.due_date.asc(), Expense.installment_number.asc())
        )
        result = await self._db.execute(stmt)
        return list(result.all())

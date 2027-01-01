import calendar
from collections import defaultdict
from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.errors import AppError, ErrorCode
from app.core.money import (
    MONEY_QUANT,
    PERCENTAGE_QUANT,
    format_decimal_str,
    round_money,
    round_percentage,
    signed_expense_value,
    today_ar,
)
from app.models.budget import Budget
from app.repositories.budget_repository import BudgetRepository
from app.repositories.category_repository import CategoryRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.user_repository import UserRepository
from app.schemas.budget import (
    BudgetCopyPreviousRequest,
    BudgetCopyPreviousResponse,
    BudgetCreateRequest,
    BudgetsPeriodResponse,
    BudgetStatusResponse,
    BudgetUpdateRequest,
    ViewMode,
)
from app.schemas.expense import ExpenseCategorySummary
from app.services.budget_income_calculator import evaluate_budget_status
from app.services.card_calculator import add_months


def _to_budget_status_response(budget: Budget, spent_ars: Decimal) -> BudgetStatusResponse:
    evaluation = evaluate_budget_status(
        limit_ars=budget.limit_ars,
        spent_ars=spent_ars,
        alert_threshold_pct=budget.alert_threshold_pct,
    )
    category_summary: ExpenseCategorySummary | None = None
    if budget.category is not None:
        category_summary = ExpenseCategorySummary(
            id=budget.category.id,
            name=budget.category.name,
            color_token=budget.category.color_token,
            icon=budget.category.icon,
            is_deleted=budget.category.deleted_at is not None,
        )

    return BudgetStatusResponse(
        id=budget.id,
        category_id=budget.category_id,
        category=category_summary,
        period_year=budget.period_year,
        period_month=budget.period_month,
        limit_ars=format_decimal_str(round_money(budget.limit_ars), MONEY_QUANT),
        alert_threshold_pct=format_decimal_str(
            round_percentage(budget.alert_threshold_pct), PERCENTAGE_QUANT
        ),
        spent_ars=format_decimal_str(evaluation.spent_ars, MONEY_QUANT),
        remaining_ars=format_decimal_str(evaluation.remaining_ars, MONEY_QUANT),
        spent_pct=format_decimal_str(evaluation.spent_pct, PERCENTAGE_QUANT),
        status=evaluation.status,
        notes=budget.notes,
        created_at=budget.created_at,
        updated_at=budget.updated_at,
    )


class BudgetService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._budgets = BudgetRepository(db)
        self._categories = CategoryRepository(db)
        self._expenses = ExpenseRepository(db)
        self._users = UserRepository(db)

    async def _resolve_view_mode(self, user_id: UUID, view_mode: ViewMode | None) -> ViewMode:
        if view_mode is not None:
            return view_mode
        settings = await self._users.get_settings_by_user_id(user_id)
        if settings and settings.default_dashboard_view == "cash":
            return "cash"
        return "accrual"

    async def _compute_period_spending(
        self,
        *,
        user_id: UUID,
        year: int,
        month: int,
        view_mode: ViewMode,
    ) -> tuple[Decimal, dict[UUID | None, Decimal]]:
        last_day = calendar.monthrange(year, month)[1]
        rows = await self._expenses.list_for_analytics(
            user_id=user_id,
            view_mode=view_mode,
            date_from=date(year, month, 1),
            date_to=date(year, month, last_day),
            with_details=False,
        )
        total_spent = Decimal("0.00")
        by_category: dict[UUID | None, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for expense, _ in rows:
            signed_val = signed_expense_value(expense.total_ars, expense.entry_type)
            total_spent += signed_val
            by_category[expense.category_id] += signed_val
        return round_money(total_spent), by_category

    async def list_budgets_with_progress(
        self,
        *,
        user_id: UUID,
        year: int | None = None,
        month: int | None = None,
        view_mode: ViewMode | None = None,
    ) -> BudgetsPeriodResponse:
        today = today_ar()
        target_year = year or today.year
        target_month = month or today.month
        effective_mode = await self._resolve_view_mode(user_id, view_mode)

        budgets = await self._budgets.list_for_period(
            user_id=user_id,
            period_year=target_year,
            period_month=target_month,
        )
        total_spent, by_category = await self._compute_period_spending(
            user_id=user_id,
            year=target_year,
            month=target_month,
            view_mode=effective_mode,
        )

        general_budget: BudgetStatusResponse | None = None
        category_budgets: list[BudgetStatusResponse] = []
        alerts_count = 0

        for budget in budgets:
            spent = (
                total_spent
                if budget.category_id is None
                else round_money(by_category.get(budget.category_id, Decimal("0.00")))
            )
            evaluated = _to_budget_status_response(budget, spent)
            if evaluated.status in ("warning", "exceeded"):
                alerts_count += 1
            if budget.category_id is None:
                general_budget = evaluated
            else:
                category_budgets.append(evaluated)

        category_budgets.sort(key=lambda item: Decimal(item.spent_pct), reverse=True)
        return BudgetsPeriodResponse(
            period_year=target_year,
            period_month=target_month,
            view_mode=effective_mode,
            general_budget=general_budget,
            category_budgets=category_budgets,
            alerts_count=alerts_count,
        )

    async def create_budget(
        self,
        *,
        user_id: UUID,
        payload: BudgetCreateRequest,
        view_mode: ViewMode | None = None,
    ) -> BudgetStatusResponse:
        if payload.category_id is not None:
            category = await self._categories.get_by_id_for_user(payload.category_id, user_id)
            if category is None:
                raise AppError(
                    code=ErrorCode.COMMON_NOT_FOUND,
                    message="La categoría seleccionada no existe.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

        duplicate = await self._budgets.find_active_duplicate(
            user_id=user_id,
            period_year=payload.period_year,
            period_month=payload.period_month,
            category_id=payload.category_id,
        )
        if duplicate is not None:
            raise AppError(
                code=ErrorCode.COMMON_CONFLICT,
                message="Ya existe un presupuesto activo para este período y categoría.",
                status_code=status.HTTP_409_CONFLICT,
            )

        budget = Budget(
            user_id=user_id,
            category_id=payload.category_id,
            period_year=payload.period_year,
            period_month=payload.period_month,
            limit_ars=round_money(payload.limit_ars),
            alert_threshold_pct=round_percentage(payload.alert_threshold_pct),
            notes=payload.notes.strip() if payload.notes and payload.notes.strip() else None,
        )
        await self._budgets.create(budget)
        await self._db.commit()
        loaded = await self._budgets.get_by_id_for_user(budget.id, user_id)
        effective_mode = await self._resolve_view_mode(user_id, view_mode)
        total_spent, by_category = await self._compute_period_spending(
            user_id=user_id,
            year=payload.period_year,
            month=payload.period_month,
            view_mode=effective_mode,
        )
        spent = (
            total_spent
            if payload.category_id is None
            else round_money(by_category.get(payload.category_id, Decimal("0.00")))
        )
        return _to_budget_status_response(loaded or budget, spent)

    async def update_budget(
        self,
        *,
        budget_id: UUID,
        user_id: UUID,
        payload: BudgetUpdateRequest,
        view_mode: ViewMode | None = None,
    ) -> BudgetStatusResponse:
        budget = await self._budgets.get_by_id_for_user(budget_id, user_id)
        if budget is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Presupuesto no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        budget.limit_ars = round_money(payload.limit_ars)
        budget.alert_threshold_pct = round_percentage(payload.alert_threshold_pct)
        budget.notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None
        await self._db.commit()
        await self._db.refresh(budget)

        effective_mode = await self._resolve_view_mode(user_id, view_mode)
        total_spent, by_category = await self._compute_period_spending(
            user_id=user_id,
            year=budget.period_year,
            month=budget.period_month,
            view_mode=effective_mode,
        )
        spent = (
            total_spent
            if budget.category_id is None
            else round_money(by_category.get(budget.category_id, Decimal("0.00")))
        )
        return _to_budget_status_response(budget, spent)

    async def delete_budget(self, *, budget_id: UUID, user_id: UUID) -> None:
        budget = await self._budgets.get_by_id_for_user(budget_id, user_id)
        if budget is None:
            raise AppError(
                code=ErrorCode.COMMON_NOT_FOUND,
                message="Presupuesto no encontrado.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        await self._budgets.soft_delete(budget, utc_now())
        await self._db.commit()

    async def copy_from_previous_month(
        self,
        *,
        user_id: UUID,
        payload: BudgetCopyPreviousRequest,
    ) -> BudgetCopyPreviousResponse:
        prev_year, prev_month = add_months(payload.target_year, payload.target_month, -1)
        source_budgets = await self._budgets.list_for_period(
            user_id=user_id,
            period_year=prev_year,
            period_month=prev_month,
        )
        copied_count = 0
        skipped_count = 0

        for src in source_budgets:
            if src.category_id is not None and (
                src.category is None or src.category.deleted_at is not None
            ):
                skipped_count += 1
                continue

            existing = await self._budgets.find_active_duplicate(
                user_id=user_id,
                period_year=payload.target_year,
                period_month=payload.target_month,
                category_id=src.category_id,
            )
            if existing is not None:
                skipped_count += 1
                continue

            clone = Budget(
                user_id=user_id,
                category_id=src.category_id,
                period_year=payload.target_year,
                period_month=payload.target_month,
                limit_ars=src.limit_ars,
                alert_threshold_pct=src.alert_threshold_pct,
                notes=src.notes,
            )
            await self._budgets.create(clone)
            copied_count += 1

        await self._db.commit()
        return BudgetCopyPreviousResponse(
            copied_count=copied_count,
            skipped_count=skipped_count,
        )

import calendar
from datetime import date
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.money import AR_TIMEZONE, today_ar
from app.core.threads import run_blocking
from app.repositories.card_repository import CardRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.user_repository import UserRepository
from app.schemas.analytics import MonthlyBalanceSummary, ViewMode
from app.services.analytics_service import AnalyticsService
from app.services.budget_service import BudgetService
from app.services.income_service import _to_income_response
from app.services.report_builders import (
    MonthlyReportData,
    build_expenses_csv,
    build_monthly_excel,
    build_monthly_pdf,
)


class ReportService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._cards = CardRepository(db)
        self._expenses = ExpenseRepository(db)
        self._incomes = IncomeRepository(db)
        self._users = UserRepository(db)
        self._analytics = AnalyticsService(db)
        self._budgets = BudgetService(db)

    async def _resolve_view_mode(self, user_id: UUID, view_mode: ViewMode | None) -> ViewMode:
        if view_mode is not None:
            return view_mode
        settings = await self._users.get_settings_by_user_id(user_id)
        if settings and settings.default_dashboard_view == "cash":
            return "cash"
        return "accrual"

    async def export_expenses_csv(
        self,
        *,
        user_id: UUID,
        view_mode: ViewMode | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        category_id: UUID | None = None,
        tag_id: UUID | None = None,
        currency: str | None = None,
        payment_method: str | None = None,
        expense_origin: str | None = None,
        usd_settlement: str | None = None,
        status: str | None = None,
        card_id: UUID | None = None,
        entry_type: str | None = None,
        search: str | None = None,
    ) -> tuple[bytes, str]:
        effective_mode = await self._resolve_view_mode(user_id, view_mode)
        rows = await self._expenses.list_for_analytics(
            user_id=user_id,
            view_mode=effective_mode,
            date_from=date_from,
            date_to=date_to,
            category_id=category_id,
            tag_id=tag_id,
            currency=currency,
            payment_method=payment_method,
            expense_origin=expense_origin,
            usd_settlement=usd_settlement,
            status=status,
            card_id=card_id,
            entry_type=entry_type,
            search=search,
        )
        cards = await self._cards.list_by_user(user_id, include_deleted=True)
        card_names = {card.id: card.name for card in cards}
        content = build_expenses_csv(rows, view_mode=effective_mode, card_names=card_names)
        today_str = today_ar().strftime("%Y%m%d")
        filename = f"pagar-gastos-{effective_mode}-{today_str}.csv"
        return content, filename

    async def _build_monthly_data(
        self,
        *,
        user_id: UUID,
        year: int | None,
        month: int | None,
        view_mode: ViewMode | None,
    ) -> MonthlyReportData:
        today = today_ar()
        target_year = year or today.year
        target_month = month or today.month
        effective_mode = await self._resolve_view_mode(user_id, view_mode)

        user = await self._users.get_by_id(user_id)
        user_name = user.name if user is not None else "Usuario"
        user_email = user.email if user is not None else ""

        summary = await self._analytics.get_dashboard_summary(
            user_id=user_id,
            year=target_year,
            month=target_month,
            view_mode=effective_mode,
        )

        last_day = calendar.monthrange(target_year, target_month)[1]
        expenses = await self._expenses.list_for_analytics(
            user_id=user_id,
            view_mode=effective_mode,
            date_from=date(target_year, target_month, 1),
            date_to=date(target_year, target_month, last_day),
        )
        incomes_models = await self._incomes.list_for_period(
            user_id=user_id, year=target_year, month=target_month
        )
        incomes = [_to_income_response(inc) for inc in incomes_models]
        budgets_resp = await self._budgets.list_budgets_with_progress(
            user_id=user_id,
            year=target_year,
            month=target_month,
            view_mode=effective_mode,
        )

        balance = summary.balance or MonthlyBalanceSummary(
            total_income_ars="0.00",
            total_expenses_ars=summary.totals.total_equivalent_ars,
            net_balance_ars="0.00",
            savings_rate_pct=None,
            income_count=0,
        )

        all_budgets = [
            *([budgets_resp.general_budget] if budgets_resp.general_budget is not None else []),
            *budgets_resp.category_budgets,
        ]

        return MonthlyReportData(
            user_name=user_name,
            user_email=user_email,
            year=target_year,
            month=target_month,
            view_mode=effective_mode,
            generated_at=utc_now().astimezone(AR_TIMEZONE),
            totals=summary.totals,
            previous_comparison=summary.previous_period_comparison,
            balance=balance,
            by_category=summary.by_category,
            expenses=expenses,
            incomes=incomes,
            budgets=all_budgets,
        )

    async def export_monthly_excel(
        self,
        *,
        user_id: UUID,
        year: int | None = None,
        month: int | None = None,
        view_mode: ViewMode | None = None,
    ) -> tuple[bytes, str]:
        data = await self._build_monthly_data(
            user_id=user_id, year=year, month=month, view_mode=view_mode
        )
        content = await run_blocking(build_monthly_excel, data)
        filename = f"pagar-informe-{data.year}-{data.month:02d}-{data.view_mode}.xlsx"
        return content, filename

    async def export_monthly_pdf(
        self,
        *,
        user_id: UUID,
        year: int | None = None,
        month: int | None = None,
        view_mode: ViewMode | None = None,
    ) -> tuple[bytes, str]:
        data = await self._build_monthly_data(
            user_id=user_id, year=year, month=month, view_mode=view_mode
        )
        content = await run_blocking(build_monthly_pdf, data)
        filename = f"pagar-informe-{data.year}-{data.month:02d}-{data.view_mode}.pdf"
        return content, filename

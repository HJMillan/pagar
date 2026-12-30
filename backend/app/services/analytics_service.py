import calendar
from collections import defaultdict
from datetime import date
from decimal import Decimal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.money import (
    MONEY_QUANT,
    PERCENTAGE_QUANT,
    format_decimal_str,
    round_money,
    round_percentage,
    today_ar,
)
from app.models.expense import Expense
from app.repositories.budget_repository import BudgetRepository
from app.repositories.expense_repository import ExpenseRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.user_repository import UserRepository
from app.schemas.analytics import (
    CategoryBreakdownItem,
    DailyEvolutionPoint,
    DashboardPeriod,
    DashboardSummaryResponse,
    DashboardTotals,
    MonthlyBalanceSummary,
    MonthlyEvolutionPoint,
    OriginBreakdownItem,
    PreviousPeriodComparison,
    StatisticsResponse,
    ViewMode,
)
from app.schemas.budget import BudgetStatusResponse
from app.services.budget_income_calculator import calculate_monthly_balance
from app.services.budget_service import _to_budget_status_response
from app.services.card_calculator import add_months
from app.services.due_calendar_service import DueCalendarService
from app.services.expense_service import _to_expense_response


def compute_totals(expenses: list[Expense]) -> DashboardTotals:
    total_equiv = Decimal("0.00")
    ars_only = Decimal("0.00")
    usd_capital = Decimal("0.00")
    usd_taxes = Decimal("0.00")
    usd_equiv = Decimal("0.00")

    for exp in expenses:
        total_equiv += exp.total_ars
        if exp.currency == "ARS":
            ars_only += exp.total_ars
        else:
            usd_capital += exp.amount
            usd_taxes += exp.charges_ars
            usd_equiv += exp.total_ars

    return DashboardTotals(
        total_equivalent_ars=format_decimal_str(round_money(total_equiv), MONEY_QUANT),
        ars_only_expenses_ars=format_decimal_str(round_money(ars_only), MONEY_QUANT),
        usd_capital_usd=format_decimal_str(round_money(usd_capital), MONEY_QUANT),
        usd_taxes_ars=format_decimal_str(round_money(usd_taxes), MONEY_QUANT),
        usd_equivalent_ars=format_decimal_str(round_money(usd_equiv), MONEY_QUANT),
        expense_count=len(expenses),
    )


def compute_comparison(current_total: Decimal, previous_total: Decimal) -> PreviousPeriodComparison:
    delta = round_money(current_total - previous_total)
    if previous_total > Decimal("0.00"):
        delta_pct = format_decimal_str(
            round_percentage((delta / previous_total) * Decimal("100")),
            PERCENTAGE_QUANT,
        )
    else:
        delta_pct = None
    return PreviousPeriodComparison(
        previous_total_equivalent_ars=format_decimal_str(round_money(previous_total), MONEY_QUANT),
        delta_ars=format_decimal_str(delta, MONEY_QUANT),
        delta_percentage=delta_pct,
    )


def compute_category_breakdown(expenses: list[Expense]) -> list[CategoryBreakdownItem]:
    grand_total = sum((exp.total_ars for exp in expenses), Decimal("0.00"))
    buckets: dict[UUID | None, dict[str, object]] = {}

    for exp in expenses:
        key = exp.category_id
        bucket = buckets.setdefault(
            key,
            {
                "name": exp.category.name if exp.category is not None else "Sin categoría",
                "color_token": (
                    exp.category.color_token if exp.category is not None else "category-10"
                ),
                "total": Decimal("0.00"),
                "count": 0,
            },
        )
        bucket["total"] = bucket["total"] + exp.total_ars  # type: ignore[operator]
        bucket["count"] = int(bucket["count"]) + 1  # type: ignore[arg-type]

    items: list[CategoryBreakdownItem] = []
    for cat_id, data in buckets.items():
        cat_total = round_money(data["total"])  # type: ignore[arg-type]
        pct = (
            round_percentage((cat_total / grand_total) * Decimal("100"))
            if grand_total > Decimal("0.00")
            else Decimal("0.00")
        )
        items.append(
            CategoryBreakdownItem(
                category_id=cat_id,
                category_name=str(data["name"]),
                color_token=str(data["color_token"]),
                total_ars=format_decimal_str(cat_total, MONEY_QUANT),
                percentage=format_decimal_str(pct, PERCENTAGE_QUANT),
                expense_count=int(data["count"]),  # type: ignore[arg-type]
            )
        )

    return sorted(items, key=lambda item: Decimal(item.total_ars), reverse=True)


def compute_origin_breakdown(expenses: list[Expense]) -> list[OriginBreakdownItem]:
    buckets: dict[str, dict[str, object]] = {}
    for exp in expenses:
        if exp.currency != "USD" or exp.expense_origin is None:
            continue
        bucket = buckets.setdefault(
            exp.expense_origin,
            {
                "usd": Decimal("0.00"),
                "taxes": Decimal("0.00"),
                "total": Decimal("0.00"),
                "count": 0,
            },
        )
        bucket["usd"] = bucket["usd"] + exp.amount  # type: ignore[operator]
        bucket["taxes"] = bucket["taxes"] + exp.charges_ars  # type: ignore[operator]
        bucket["total"] = bucket["total"] + exp.total_ars  # type: ignore[operator]
        bucket["count"] = int(bucket["count"]) + 1  # type: ignore[arg-type]

    items = [
        OriginBreakdownItem(
            expense_origin=origin,  # type: ignore[arg-type]
            total_usd_capital=format_decimal_str(round_money(data["usd"]), MONEY_QUANT),  # type: ignore[arg-type]
            total_taxes_ars=format_decimal_str(round_money(data["taxes"]), MONEY_QUANT),  # type: ignore[arg-type]
            total_ars=format_decimal_str(round_money(data["total"]), MONEY_QUANT),  # type: ignore[arg-type]
            expense_count=int(data["count"]),  # type: ignore[arg-type]
        )
        for origin, data in buckets.items()
    ]
    return sorted(items, key=lambda item: Decimal(item.total_ars), reverse=True)


def _compute_monthly_buckets(
    rows: list[tuple[Expense, date]],
    periods: list[tuple[int, int]] | None = None,
) -> list[MonthlyEvolutionPoint]:
    buckets: dict[tuple[int, int], dict[str, object]] = defaultdict(
        lambda: {
            "total": Decimal("0.00"),
            "ars": Decimal("0.00"),
            "usd": Decimal("0.00"),
            "count": 0,
        }
    )
    if periods:
        for period in periods:
            _ = buckets[period]

    for exp, eff_date in rows:
        key = (eff_date.year, eff_date.month)
        bucket = buckets[key]
        bucket["total"] = bucket["total"] + exp.total_ars  # type: ignore[operator]
        if exp.currency == "ARS":
            bucket["ars"] = bucket["ars"] + exp.total_ars  # type: ignore[operator]
        else:
            bucket["usd"] = bucket["usd"] + exp.total_ars  # type: ignore[operator]
        bucket["count"] = int(bucket["count"]) + 1  # type: ignore[arg-type]

    ordered_keys = periods if periods is not None else sorted(buckets.keys())
    return [
        MonthlyEvolutionPoint(
            year=year,
            month=month,
            total_ars=format_decimal_str(round_money(buckets[(year, month)]["total"]), MONEY_QUANT),  # type: ignore[arg-type]
            ars_only_ars=format_decimal_str(
                round_money(buckets[(year, month)]["ars"]), MONEY_QUANT  # type: ignore[arg-type]
            ),
            usd_equivalent_ars=format_decimal_str(
                round_money(buckets[(year, month)]["usd"]), MONEY_QUANT  # type: ignore[arg-type]
            ),
            expense_count=int(buckets[(year, month)]["count"]),  # type: ignore[arg-type]
        )
        for year, month in ordered_keys
    ]


class AnalyticsService:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._expenses = ExpenseRepository(db)
        self._users = UserRepository(db)
        self._budgets = BudgetRepository(db)
        self._incomes = IncomeRepository(db)

    async def _resolve_view_mode(self, user_id: UUID, view_mode: ViewMode | None) -> ViewMode:
        if view_mode is not None:
            return view_mode
        settings = await self._users.get_settings_by_user_id(user_id)
        if settings and settings.default_dashboard_view == "cash":
            return "cash"
        return "accrual"

    async def get_dashboard_summary(
        self,
        *,
        user_id: UUID,
        year: int | None = None,
        month: int | None = None,
        view_mode: ViewMode | None = None,
    ) -> DashboardSummaryResponse:
        today = today_ar()
        target_year = year or today.year
        target_month = month or today.month
        effective_mode = await self._resolve_view_mode(user_id, view_mode)

        periods = [add_months(target_year, target_month, offset) for offset in range(-5, 1)]
        first_year, first_month = periods[0]
        last_day = calendar.monthrange(target_year, target_month)[1]
        range_start = date(first_year, first_month, 1)
        range_end = date(target_year, target_month, last_day)

        rows = await self._expenses.list_for_analytics(
            user_id=user_id,
            view_mode=effective_mode,
            date_from=range_start,
            date_to=range_end,
        )

        current_rows = [
            (exp, eff_date)
            for exp, eff_date in rows
            if eff_date.year == target_year and eff_date.month == target_month
        ]
        prev_year, prev_month = add_months(target_year, target_month, -1)
        prev_rows = [
            exp
            for exp, eff_date in rows
            if eff_date.year == prev_year and eff_date.month == prev_month
        ]

        current_expenses = [exp for exp, _ in current_rows]
        totals = compute_totals(current_expenses)
        prev_total = round_money(sum((exp.total_ars for exp in prev_rows), Decimal("0.00")))
        comparison = compute_comparison(Decimal(totals.total_equivalent_ars), prev_total)
        by_category = compute_category_breakdown(current_expenses)

        daily_buckets: dict[int, tuple[Decimal, int]] = {
            day: (Decimal("0.00"), 0) for day in range(1, last_day + 1)
        }
        for exp, eff_date in current_rows:
            prev_amt, prev_cnt = daily_buckets[eff_date.day]
            daily_buckets[eff_date.day] = (prev_amt + exp.total_ars, prev_cnt + 1)

        daily_evolution = [
            DailyEvolutionPoint(
                day=day,
                date=date(target_year, target_month, day).isoformat(),
                total_ars=format_decimal_str(round_money(daily_buckets[day][0]), MONEY_QUANT),
                expense_count=daily_buckets[day][1],
            )
            for day in range(1, last_day + 1)
        ]

        monthly_evolution = _compute_monthly_buckets(rows, periods=periods)
        recent = [_to_expense_response(exp) for exp in current_expenses[:8]]

        # Monthly balance (incomes vs. expenses in active view_mode)
        incomes = await self._incomes.list_for_period(
            user_id=user_id,
            year=target_year,
            month=target_month,
        )
        total_income_ars = round_money(sum((inc.amount_ars for inc in incomes), Decimal("0.00")))
        total_expenses_ars = Decimal(totals.total_equivalent_ars)
        net_balance, savings_rate = calculate_monthly_balance(
            total_income_ars=total_income_ars,
            total_expenses_ars=total_expenses_ars,
        )
        balance_summary = MonthlyBalanceSummary(
            total_income_ars=format_decimal_str(total_income_ars, MONEY_QUANT),
            total_expenses_ars=format_decimal_str(total_expenses_ars, MONEY_QUANT),
            net_balance_ars=format_decimal_str(net_balance, MONEY_QUANT),
            savings_rate_pct=(
                format_decimal_str(savings_rate, PERCENTAGE_QUANT)
                if savings_rate is not None
                else None
            ),
            income_count=len(incomes),
        )

        # Active budget alerts (warning / exceeded)
        budgets = await self._budgets.list_for_period(
            user_id=user_id,
            period_year=target_year,
            period_month=target_month,
        )
        by_category_spent: dict[UUID | None, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for exp in current_expenses:
            by_category_spent[exp.category_id] += exp.total_ars
        budget_alerts: list[BudgetStatusResponse] = []
        for budget in budgets:
            spent = (
                total_expenses_ars
                if budget.category_id is None
                else round_money(by_category_spent.get(budget.category_id, Decimal("0.00")))
            )
            evaluated = _to_budget_status_response(budget, spent)
            if evaluated.status in ("warning", "exceeded"):
                budget_alerts.append(evaluated)
        budget_alerts.sort(key=lambda item: Decimal(item.spent_pct), reverse=True)

        due_alerts = await DueCalendarService(self._db).get_alerts_summary(
            user_id=user_id, limit=5
        )

        return DashboardSummaryResponse(
            period=DashboardPeriod(
                year=target_year, month=target_month, view_mode=effective_mode
            ),
            totals=totals,
            previous_period_comparison=comparison,
            by_category=by_category,
            daily_evolution=daily_evolution,
            monthly_evolution=monthly_evolution,
            recent_expenses=recent,
            balance=balance_summary,
            budget_alerts=budget_alerts,
            upcoming_due_dates=due_alerts.items,
            due_alerts_count=due_alerts.alert_count,
        )

    async def get_statistics(
        self,
        *,
        user_id: UUID,
        view_mode: ViewMode | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        category_id: UUID | None = None,
        currency: str | None = None,
        payment_method: str | None = None,
        expense_origin: str | None = None,
        card_id: UUID | None = None,
        search: str | None = None,
    ) -> StatisticsResponse:
        effective_mode = await self._resolve_view_mode(user_id, view_mode)
        rows = await self._expenses.list_for_analytics(
            user_id=user_id,
            view_mode=effective_mode,
            date_from=date_from,
            date_to=date_to,
            category_id=category_id,
            currency=currency,
            payment_method=payment_method,
            expense_origin=expense_origin,
            card_id=card_id,
            search=search,
        )
        expenses = [exp for exp, _ in rows]
        return StatisticsResponse(
            view_mode=effective_mode,
            totals=compute_totals(expenses),
            by_category=compute_category_breakdown(expenses),
            by_origin=compute_origin_breakdown(expenses),
            monthly_evolution=_compute_monthly_buckets(rows, periods=None),
        )

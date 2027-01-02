from collections import defaultdict
from collections.abc import Iterable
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
from app.core.periods import period_bounds
from app.repositories.budget_repository import BudgetRepository
from app.repositories.expense_repository import AnalyticsFilters, ExpenseGroup, ExpenseRepository
from app.repositories.income_repository import IncomeRepository
from app.repositories.recurring_repository import RecurringRepository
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
    UnusualIncreaseItem,
    ViewMode,
    YearOverYearComparison,
)
from app.schemas.budget import BudgetStatusResponse
from app.services.budget_income_calculator import calculate_monthly_balance
from app.services.budget_service import _to_budget_status_response
from app.services.card_calculator import add_months
from app.services.due_calendar_service import DueCalendarService
from app.services.expense_service import _to_expense_response
from app.services.month_remaining_service import MonthRemainingService
from app.services.statistics_calculator import (
    CategoryCurrentMetric,
    compute_active_days,
    compute_daily_average,
    compute_year_over_year,
    detect_unusual_increases,
    subtract_one_year,
)

RECENT_EXPENSES_LIMIT = 8


def _total_ars(groups: Iterable[ExpenseGroup]) -> Decimal:
    return sum((group.total_ars for group in groups), Decimal("0.00"))


def compute_totals(groups: list[ExpenseGroup]) -> DashboardTotals:
    total_equiv = _total_ars(groups)
    ars_only = _total_ars(group for group in groups if group.currency == "ARS")
    usd_groups = [group for group in groups if group.currency != "ARS"]
    usd_capital = sum((group.amount for group in usd_groups), Decimal("0.00"))
    usd_taxes = sum((group.charges_ars for group in usd_groups), Decimal("0.00"))
    usd_equiv = _total_ars(usd_groups)

    return DashboardTotals(
        total_equivalent_ars=format_decimal_str(round_money(total_equiv), MONEY_QUANT),
        ars_only_expenses_ars=format_decimal_str(round_money(ars_only), MONEY_QUANT),
        usd_capital_usd=format_decimal_str(round_money(usd_capital), MONEY_QUANT),
        usd_taxes_ars=format_decimal_str(round_money(usd_taxes), MONEY_QUANT),
        usd_equivalent_ars=format_decimal_str(round_money(usd_equiv), MONEY_QUANT),
        expense_count=sum(group.expense_count for group in groups),
    )


def compute_comparison(
    current_total: Decimal, previous_total: Decimal, until_day: int | None = None
) -> PreviousPeriodComparison:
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
        until_day=until_day,
    )


def _category_label(group: ExpenseGroup) -> tuple[str, str]:
    if group.category_name is None or group.color_token is None:
        return "Sin categoría", "category-10"
    return group.category_name, group.color_token


def compute_category_breakdown(groups: list[ExpenseGroup]) -> list[CategoryBreakdownItem]:
    grand_total = _total_ars(groups)
    buckets: dict[UUID | None, dict[str, object]] = {}

    for group in groups:
        name, color_token = _category_label(group)
        bucket = buckets.setdefault(
            group.category_id,
            {"name": name, "color_token": color_token, "total": Decimal("0.00"), "count": 0},
        )
        bucket["total"] = bucket["total"] + group.total_ars  # type: ignore[operator]
        bucket["count"] = int(bucket["count"]) + group.expense_count  # type: ignore[arg-type]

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


def compute_origin_breakdown(groups: list[ExpenseGroup]) -> list[OriginBreakdownItem]:
    buckets: dict[str, dict[str, object]] = {}
    for group in groups:
        if group.currency != "USD" or group.expense_origin is None:
            continue
        bucket = buckets.setdefault(
            group.expense_origin,
            {
                "usd": Decimal("0.00"),
                "taxes": Decimal("0.00"),
                "total": Decimal("0.00"),
                "count": 0,
            },
        )
        bucket["usd"] = bucket["usd"] + group.amount  # type: ignore[operator]
        bucket["taxes"] = bucket["taxes"] + group.charges_ars  # type: ignore[operator]
        bucket["total"] = bucket["total"] + group.total_ars  # type: ignore[operator]
        bucket["count"] = int(bucket["count"]) + group.expense_count  # type: ignore[arg-type]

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
    groups: list[ExpenseGroup],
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

    for group in groups:
        bucket = buckets[(group.month.year, group.month.month)]
        bucket["total"] = bucket["total"] + group.total_ars  # type: ignore[operator]
        currency_key = "ars" if group.currency == "ARS" else "usd"
        bucket[currency_key] = bucket[currency_key] + group.total_ars  # type: ignore[operator]
        bucket["count"] = int(bucket["count"]) + group.expense_count  # type: ignore[arg-type]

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
        self._recurring = RecurringRepository(db)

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
        month_start, month_end = period_bounds(target_year, target_month)

        groups = await self._expenses.sum_by_month(
            split_days=True,
            user_id=user_id,
            view_mode=effective_mode,
            date_from=date(first_year, first_month, 1),
            date_to=month_end,
        )
        current = [group for group in groups if group.month == month_start]
        previous_start = date(*add_months(target_year, target_month, -1), 1)

        totals = compute_totals(current)
        # A month in progress is only comparable with the same days of the previous one
        until_day = today.day if month_start <= today < month_end else None

        def comparable_total(month_date: date) -> Decimal:
            return round_money(
                _total_ars(
                    group
                    for group in groups
                    if group.month == month_date
                    and (until_day is None or group.first_date.day <= until_day)
                )
            )

        comparison = compute_comparison(
            comparable_total(month_start), comparable_total(previous_start), until_day
        )
        by_category = compute_category_breakdown(current)

        daily_groups: dict[int, list[ExpenseGroup]] = defaultdict(list)
        for group in current:
            daily_groups[group.first_date.day].append(group)
        daily_evolution = [
            DailyEvolutionPoint(
                day=day,
                date=date(target_year, target_month, day).isoformat(),
                total_ars=format_decimal_str(
                    round_money(_total_ars(daily_groups[day])), MONEY_QUANT
                ),
                expense_count=sum(group.expense_count for group in daily_groups[day]),
            )
            for day in range(1, month_end.day + 1)
        ]

        monthly_evolution = _compute_monthly_buckets(groups, periods=periods)
        recent_rows = await self._expenses.list_for_analytics(
            user_id=user_id,
            view_mode=effective_mode,
            date_from=month_start,
            date_to=month_end,
            limit=RECENT_EXPENSES_LIMIT,
        )
        recent = [_to_expense_response(expense) for expense, _ in recent_rows]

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

        active_recurring = await self._recurring.list_by_user(user_id, active=True)
        month_remaining = (
            await MonthRemainingService(self._db).get_summary(
                user_id=user_id,
                today=today,
                income_ars=total_income_ars,
                active_recurring=active_recurring,
            )
            if month_start <= today <= month_end
            else None
        )

        # Active budget alerts (warning / exceeded)
        budgets = await self._budgets.list_for_period(
            user_id=user_id,
            period_year=target_year,
            period_month=target_month,
        )
        by_category_spent: dict[UUID | None, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for group in current:
            by_category_spent[group.category_id] += group.total_ars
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
            user_id=user_id, limit=5, active_recurring=active_recurring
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
            month_remaining=month_remaining,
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
        filters = AnalyticsFilters(
            user_id=user_id,
            view_mode=effective_mode,
            category_id=category_id,
            currency=currency,
            payment_method=payment_method,
            expense_origin=expense_origin,
            card_id=card_id,
            search=search,
        )
        groups = await self._expenses.sum_by_month(
            **filters, date_from=date_from, date_to=date_to
        )
        totals = compute_totals(groups)
        by_category = compute_category_breakdown(groups)
        by_origin = compute_origin_breakdown(groups)
        monthly_evolution = _compute_monthly_buckets(groups, periods=None)

        eff_dates = [day for group in groups for day in (group.first_date, group.last_date)]
        active_days = compute_active_days(
            eff_dates, date_from=date_from, date_to=date_to
        )
        daily_avg = compute_daily_average(
            Decimal(totals.total_equivalent_ars), active_days
        )
        top_categories = by_category[:5]

        # Year-over-Year (YoY) comparison
        if date_from is not None and date_to is not None:
            yoy_cur_start, yoy_cur_end = date_from, date_to
            yoy_prev_start = subtract_one_year(date_from)
            yoy_prev_end = subtract_one_year(date_to)
            cur_label = f"{yoy_cur_start.strftime('%d/%m/%Y')} - {yoy_cur_end.strftime('%d/%m/%Y')}"
            prev_label = (
                f"{yoy_prev_start.strftime('%d/%m/%Y')} - {yoy_prev_end.strftime('%d/%m/%Y')}"
            )
            yoy_cur_total = Decimal(totals.total_equivalent_ars)
        else:
            ref_date = date_to or today_ar()
            ref_year, ref_month = ref_date.year, ref_date.month
            prev_y, _ = add_months(ref_year, ref_month, -12)
            yoy_prev_start, yoy_prev_end = period_bounds(prev_y, ref_month)
            cur_label = f"{ref_month:02d}/{ref_year}"
            prev_label = f"{ref_month:02d}/{prev_y}"
            yoy_cur_total = round_money(
                _total_ars(
                    group for group in groups if group.month == date(ref_year, ref_month, 1)
                )
            )

        yoy_prev_total = round_money(
            _total_ars(
                await self._expenses.sum_by_month(
                    **filters, date_from=yoy_prev_start, date_to=yoy_prev_end
                )
            )
        )
        yoy_res = compute_year_over_year(
            current_total=yoy_cur_total,
            previous_year_total=yoy_prev_total,
            current_label=cur_label,
            previous_label=prev_label,
        )
        yoy_schema = YearOverYearComparison(
            current_period_label=yoy_res.current_period_label,
            previous_period_label=yoy_res.previous_period_label,
            current_total_ars=format_decimal_str(yoy_res.current_total_ars, MONEY_QUANT),
            previous_year_total_ars=format_decimal_str(
                yoy_res.previous_year_total_ars, MONEY_QUANT
            ),
            delta_ars=format_decimal_str(yoy_res.delta_ars, MONEY_QUANT),
            delta_percentage=(
                format_decimal_str(yoy_res.delta_percentage, PERCENTAGE_QUANT)
                if yoy_res.delta_percentage is not None
                else None
            ),
        )

        # Unusual increases vs. previous 3 months average per category
        ref_for_inc = date_to or today_ar()
        inc_year, inc_month = ref_for_inc.year, ref_for_inc.month
        b_start_y, b_start_m = add_months(inc_year, inc_month, -3)
        inc_start, inc_end = period_bounds(inc_year, inc_month)
        inc_groups = await self._expenses.sum_by_month(
            **filters, date_from=date(b_start_y, b_start_m, 1), date_to=inc_end
        )
        cur_cat_map: dict[UUID | None, tuple[str, str, Decimal]] = {}
        baseline_totals: dict[UUID | None, Decimal] = defaultdict(lambda: Decimal("0.00"))
        for group in inc_groups:
            if group.month == inc_start:
                name, color, amount = cur_cat_map.get(
                    group.category_id, (*_category_label(group), Decimal("0.00"))
                )
                cur_cat_map[group.category_id] = (name, color, amount + group.total_ars)
            else:
                baseline_totals[group.category_id] += group.total_ars

        current_metrics = [
            CategoryCurrentMetric(
                category_id=cat_id,
                category_name=name,
                color_token=color,
                current_ars=amount,
            )
            for cat_id, (name, color, amount) in cur_cat_map.items()
        ]
        detected_increases = detect_unusual_increases(
            current_categories=current_metrics,
            baseline_3m_totals=dict(baseline_totals),
        )
        unusual_items = [
            UnusualIncreaseItem(
                category_id=it.category_id,
                category_name=it.category_name,
                color_token=it.color_token,
                current_ars=format_decimal_str(it.current_ars, MONEY_QUANT),
                baseline_avg_ars=format_decimal_str(it.baseline_avg_ars, MONEY_QUANT),
                delta_ars=format_decimal_str(it.delta_ars, MONEY_QUANT),
                increase_pct=format_decimal_str(it.increase_pct, PERCENTAGE_QUANT),
            )
            for it in detected_increases
        ]

        return StatisticsResponse(
            view_mode=effective_mode,
            totals=totals,
            by_category=by_category,
            by_origin=by_origin,
            monthly_evolution=monthly_evolution,
            daily_average_ars=format_decimal_str(daily_avg, MONEY_QUANT),
            active_days=active_days,
            top_categories=top_categories,
            year_over_year=yoy_schema,
            unusual_increases=unusual_items,
        )

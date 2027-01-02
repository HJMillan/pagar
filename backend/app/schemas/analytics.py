from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.budget import BudgetStatusResponse
from app.schemas.expense import ExpenseOrigin, ExpenseResponse
from app.schemas.recurring import DueCalendarItem

ViewMode = Literal["accrual", "cash"]


class DashboardPeriod(BaseModel):
    year: int
    month: int
    view_mode: ViewMode


class DashboardTotals(BaseModel):
    total_equivalent_ars: str
    ars_only_expenses_ars: str
    usd_capital_usd: str
    usd_taxes_ars: str
    usd_equivalent_ars: str
    expense_count: int


class PreviousPeriodComparison(BaseModel):
    previous_total_equivalent_ars: str
    delta_ars: str
    delta_percentage: str | None
    until_day: int | None = Field(
        description=(
            "While the month is in progress, both months are added up only until this day. "
            "Null when whole months are compared."
        )
    )


class CategoryBreakdownItem(BaseModel):
    category_id: UUID | None
    category_name: str
    color_token: str
    total_ars: str
    percentage: str
    expense_count: int


class DailyEvolutionPoint(BaseModel):
    day: int
    date: str
    total_ars: str
    expense_count: int


class MonthlyEvolutionPoint(BaseModel):
    year: int
    month: int
    total_ars: str
    ars_only_ars: str
    usd_equivalent_ars: str
    expense_count: int


class MonthlyBalanceSummary(BaseModel):
    total_income_ars: str
    total_expenses_ars: str
    net_balance_ars: str
    savings_rate_pct: str | None
    income_count: int


class MonthRemainingSummary(BaseModel):
    """What is left of this month's income. It does not depend on the view mode."""

    income_ars: str
    paid_without_card_ars: str
    card_statements_ars: str
    pending_recurring_ars: str
    remaining_ars: str
    recurring_without_rate_count: int = Field(
        description="Pending recurring expenses in USD left out because there is no stored rate."
    )


class DashboardSummaryResponse(BaseModel):
    period: DashboardPeriod
    totals: DashboardTotals
    previous_period_comparison: PreviousPeriodComparison
    by_category: list[CategoryBreakdownItem]
    daily_evolution: list[DailyEvolutionPoint]
    monthly_evolution: list[MonthlyEvolutionPoint]
    recent_expenses: list[ExpenseResponse]
    balance: MonthlyBalanceSummary | None = None
    month_remaining: MonthRemainingSummary | None = Field(
        default=None, description="Only for the current month."
    )
    budget_alerts: list[BudgetStatusResponse] = Field(default_factory=list)
    upcoming_due_dates: list[DueCalendarItem] = Field(default_factory=list)
    due_alerts_count: int = 0


class OriginBreakdownItem(BaseModel):
    expense_origin: ExpenseOrigin
    total_usd_capital: str
    total_taxes_ars: str
    total_ars: str
    expense_count: int


class YearOverYearComparison(BaseModel):
    current_period_label: str
    previous_period_label: str
    current_total_ars: str
    previous_year_total_ars: str
    delta_ars: str
    delta_percentage: str | None


class UnusualIncreaseItem(BaseModel):
    category_id: UUID | None
    category_name: str
    color_token: str
    current_ars: str
    baseline_avg_ars: str
    delta_ars: str
    increase_pct: str


class StatisticsResponse(BaseModel):
    view_mode: ViewMode
    totals: DashboardTotals
    by_category: list[CategoryBreakdownItem]
    by_origin: list[OriginBreakdownItem]
    monthly_evolution: list[MonthlyEvolutionPoint]
    daily_average_ars: str = "0.00"
    active_days: int = 0
    top_categories: list[CategoryBreakdownItem] = Field(default_factory=list)
    year_over_year: YearOverYearComparison | None = None
    unusual_increases: list[UnusualIncreaseItem] = Field(default_factory=list)

from typing import Literal
from uuid import UUID

from pydantic import BaseModel

from app.schemas.expense import ExpenseOrigin, ExpenseResponse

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


class DashboardSummaryResponse(BaseModel):
    period: DashboardPeriod
    totals: DashboardTotals
    previous_period_comparison: PreviousPeriodComparison
    by_category: list[CategoryBreakdownItem]
    daily_evolution: list[DailyEvolutionPoint]
    monthly_evolution: list[MonthlyEvolutionPoint]
    recent_expenses: list[ExpenseResponse]


class OriginBreakdownItem(BaseModel):
    expense_origin: ExpenseOrigin
    total_usd_capital: str
    total_taxes_ars: str
    total_ars: str
    expense_count: int


class StatisticsResponse(BaseModel):
    view_mode: ViewMode
    totals: DashboardTotals
    by_category: list[CategoryBreakdownItem]
    by_origin: list[OriginBreakdownItem]
    monthly_evolution: list[MonthlyEvolutionPoint]

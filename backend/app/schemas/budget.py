from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.core.money import PERCENTAGE_QUANT
from app.schemas.expense import (
    MAX_MONEY_AMOUNT,
    MAX_NOTES_LENGTH,
    MIN_MONEY_AMOUNT,
    ExpenseCategorySummary,
)

BudgetStatus = Literal["ok", "warning", "exceeded"]
ViewMode = Literal["accrual", "cash"]


class BudgetCreateRequest(BaseModel):
    category_id: UUID | None = None
    period_year: int = Field(ge=2000, le=2100)
    period_month: int = Field(ge=1, le=12)
    limit_ars: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    alert_threshold_pct: Decimal = Field(
        default=Decimal("80.00"),
        ge=PERCENTAGE_QUANT,
        le=Decimal("100"),
        allow_inf_nan=False,
    )
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class BudgetUpdateRequest(BaseModel):
    limit_ars: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    alert_threshold_pct: Decimal = Field(
        ge=PERCENTAGE_QUANT, le=Decimal("100"), allow_inf_nan=False
    )
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class BudgetStatusResponse(BaseModel):
    id: UUID
    category_id: UUID | None
    category: ExpenseCategorySummary | None
    period_year: int
    period_month: int
    limit_ars: str
    alert_threshold_pct: str
    spent_ars: str
    remaining_ars: str
    spent_pct: str
    status: BudgetStatus
    notes: str | None
    created_at: datetime
    updated_at: datetime


class BudgetsPeriodResponse(BaseModel):
    period_year: int
    period_month: int
    view_mode: ViewMode
    general_budget: BudgetStatusResponse | None
    category_budgets: list[BudgetStatusResponse]
    alerts_count: int


class BudgetCopyPreviousRequest(BaseModel):
    target_year: int = Field(ge=2000, le=2100)
    target_month: int = Field(ge=1, le=12)


class BudgetCopyPreviousResponse(BaseModel):
    copied_count: int
    skipped_count: int

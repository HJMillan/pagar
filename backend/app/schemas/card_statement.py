from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.card import CardSummary
from app.schemas.expense import MAX_EXCHANGE_RATE, MIN_EXCHANGE_RATE, ExpenseResponse, UsdSettlement

StatementStatus = Literal["open", "closed", "paid"]


class CardStatementForDateResponse(BaseModel):
    """The statement that a purchase made on a date belongs to."""

    statement_year: int
    statement_month: int
    closing_date: date
    due_date: date
    status: StatementStatus


class StatementExpenseRateOverride(BaseModel):
    expense_id: UUID
    official_exchange_rate: Decimal = Field(
        ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    usd_settlement: UsdSettlement | None = None


class StatementExpenseConfirmRequest(BaseModel):
    official_exchange_rate: Decimal = Field(
        ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    usd_settlement: UsdSettlement | None = None


class CardStatementConfirmRequest(BaseModel):
    official_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    expense_overrides: list[StatementExpenseRateOverride] = Field(
        default_factory=list, max_length=500
    )


class CardStatementResponse(BaseModel):
    id: UUID
    card: CardSummary
    statement_year: int
    statement_month: int
    closing_date: date
    due_date: date
    official_exchange_rate: str | None
    status: StatementStatus
    total_ars: str
    total_usd_capital: str
    pending_usd_count: int
    expense_count: int
    confirmed_at: datetime | None
    paid_at: datetime | None
    created_at: datetime
    updated_at: datetime


class CardStatementDetailResponse(CardStatementResponse):
    expenses: list[ExpenseResponse]

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.expense import (
    MAX_EXCHANGE_RATE,
    MAX_MONEY_AMOUNT,
    MAX_NOTES_LENGTH,
    MIN_EXCHANGE_RATE,
    MIN_MONEY_AMOUNT,
    Concept,
    Currency,
)

IncomeSourceType = Literal[
    "salary",
    "freelance",
    "investment",
    "rental",
    "gift",
    "other",
]
ViewMode = Literal["accrual", "cash"]


class IncomePreviewRequest(BaseModel):
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency
    income_date: date
    quote_kind: Literal["billete", "divisa"] | None = None
    rate_side: Literal["buy", "sell"] | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )


class IncomePreviewResponse(BaseModel):
    amount: str
    currency: Currency
    exchange_rate: str | None
    quote_kind: Literal["billete", "divisa"] | None
    rate_side: Literal["buy", "sell"] | None
    rate_source: str | None
    rate_date: date | None
    is_fallback_date: bool
    is_manual_rate: bool
    amount_ars: str


class IncomeCreateRequest(BaseModel):
    concept: Concept
    source_type: IncomeSourceType = "salary"
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency = "ARS"
    income_date: date
    quote_kind: Literal["billete", "divisa"] | None = None
    rate_side: Literal["buy", "sell"] | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class IncomeUpdateRequest(BaseModel):
    concept: Concept
    source_type: IncomeSourceType = "salary"
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency = "ARS"
    income_date: date
    quote_kind: Literal["billete", "divisa"] | None = None
    rate_side: Literal["buy", "sell"] | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class IncomeResponse(BaseModel):
    id: UUID
    concept: str
    source_type: IncomeSourceType
    amount: str
    currency: Currency
    income_date: date
    exchange_rate: str | None
    quote_kind: Literal["billete", "divisa"] | None
    rate_side: Literal["buy", "sell"] | None
    rate_source: str | None
    rate_date: date | None
    is_manual_rate: bool
    amount_ars: str
    notes: str | None
    created_at: datetime
    updated_at: datetime


class PaginatedIncomesResponse(BaseModel):
    items: list[IncomeResponse]
    page: int
    page_size: int
    total: int
    total_pages: int


class MonthlyBalanceResponse(BaseModel):
    period_year: int
    period_month: int
    view_mode: ViewMode
    total_income_ars: str
    ars_income_ars: str
    usd_income_usd: str
    usd_income_ars: str
    income_count: int
    total_expenses_ars: str
    net_balance_ars: str
    savings_rate_pct: str | None

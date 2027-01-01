from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.card import CardSummary
from app.schemas.expense import (
    MAX_EXCHANGE_RATE,
    MAX_LIST_ITEMS,
    MAX_MONEY_AMOUNT,
    MAX_NOTES_LENGTH,
    MIN_EXCHANGE_RATE,
    MIN_MONEY_AMOUNT,
    Concept,
    Currency,
    ExpenseCategorySummary,
    ExpenseOrigin,
    ExpenseResponse,
    UsdSettlement,
)

InstallmentInputMode = Literal["total", "per_installment"]
InstallmentPlanStatus = Literal["active", "completed", "cancelled"]


class InstallmentPlanCreateRequest(BaseModel):
    card_id: UUID
    category_id: UUID | None = None
    tag_ids: list[UUID] = Field(default_factory=list, max_length=MAX_LIST_ITEMS)
    concept: Concept
    purchase_date: date
    currency: Currency = "ARS"
    input_mode: InstallmentInputMode = "total"
    total_amount: Decimal | None = Field(
        default=None, ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False
    )
    installment_amount: Decimal | None = Field(
        default=None, ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False
    )
    total_installments: int = Field(ge=2, le=120)
    starting_installment: int = Field(default=1, ge=1, le=120)
    first_statement_year: int = Field(ge=2000, le=2100)
    first_statement_month: int = Field(ge=1, le=12)
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    enabled_charge_rule_ids: list[UUID] | None = Field(default=None, max_length=MAX_LIST_ITEMS)
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class InstallmentPlanResponse(BaseModel):
    id: UUID
    card: CardSummary
    category: ExpenseCategorySummary | None
    concept: str
    purchase_date: date
    currency: Currency
    input_mode: InstallmentInputMode
    total_amount: str
    installment_amount: str
    total_installments: int
    starting_installment: int
    first_statement_year: int
    first_statement_month: int
    expense_origin: ExpenseOrigin | None
    usd_settlement: UsdSettlement | None
    status: InstallmentPlanStatus
    paid_count: int
    pending_count: int
    cancelled_count: int
    remaining_amount: str
    remaining_ars_equivalent: str
    notes: str | None
    created_at: datetime
    updated_at: datetime


class InstallmentPlanDetailResponse(InstallmentPlanResponse):
    installments: list[ExpenseResponse]


class CommitmentCardBreakdown(BaseModel):
    card_id: UUID
    card_name: str
    color_token: str
    total_ars: str
    total_usd_capital: str
    installment_count: int


class MonthlyCommitmentResponse(BaseModel):
    year: int
    month: int
    total_ars: str
    total_usd_capital: str
    installment_count: int
    by_card: list[CommitmentCardBreakdown]

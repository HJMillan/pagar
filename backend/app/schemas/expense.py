from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

from app.core.money import MAX_EXCHANGE_RATE, MAX_MONEY_AMOUNT, MONEY_QUANT, RATE_QUANT

Currency = Literal["ARS", "USD"]
EntryType = Literal["expense", "refund"]
PaymentMethod = Literal["cash", "debit", "transfer_wallet", "credit_card"]
ExpenseOrigin = Literal[
    "local_usd",
    "foreign_goods_travel",
    "foreign_digital_service",
    "foreign_game",
    "exempt",
]
UsdSettlement = Literal["own_usd", "ars_card"]
ExpenseStatus = Literal[
    "scheduled",
    "pending_confirmation",
    "confirmed",
    "paid",
    "cancelled",
]
CalculationBase = Literal["BASE_AMOUNT", "AMOUNT_WITH_TAX"]

# Smaller values would be rounded to zero.
MIN_MONEY_AMOUNT = MONEY_QUANT
MIN_EXCHANGE_RATE = RATE_QUANT
MAX_NOTES_LENGTH = 1000
MAX_LIST_ITEMS = 100

# Trimmed before measuring, so a concept made only of spaces is rejected.
Concept = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)
]


class ExpenseSuggestionResponse(BaseModel):
    """Values of the last expense with the same concept. The person can change them."""

    category_id: UUID | None
    payment_method: PaymentMethod
    card_id: UUID | None


class ExpenseCategorySummary(BaseModel):
    id: UUID
    name: str
    color_token: str
    icon: str
    is_deleted: bool


class ExpenseTagSummary(BaseModel):
    id: UUID
    name: str
    color_token: str
    icon: str | None


class ExpenseChargePreview(BaseModel):
    charge_rule_id: UUID | None
    code: str
    name: str
    percentage: str
    calculation_base: CalculationBase
    amount_ars: str
    enabled: bool


class ExpenseChargeResponse(BaseModel):
    id: UUID
    charge_rule_id: UUID | None
    name: str
    percentage: str
    calculation_base: CalculationBase
    amount_ars: str


class ExpensePreviewRequest(BaseModel):
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency
    payment_method: PaymentMethod
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    expense_date: date
    quote_kind: Literal["billete", "divisa"] | None = None
    rate_side: Literal["buy", "sell"] | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    enabled_charge_rule_ids: list[UUID] | None = Field(default=None, max_length=MAX_LIST_ITEMS)
    card_id: UUID | None = None
    expense_id: UUID | None = Field(
        default=None, description="Gasto que se está editando: conserva su cotización e impuestos."
    )


class RealCashflowResponse(BaseModel):
    capital_amount: str
    capital_currency: Currency
    taxes_ars: str


class ExpensePreviewResponse(BaseModel):
    amount: str
    currency: Currency
    exchange_rate: str | None
    quote_kind: Literal["billete", "divisa"] | None
    rate_side: Literal["buy", "sell"] | None
    rate_source: str | None
    rate_date: date | None
    is_fallback_date: bool
    is_manual_rate: bool
    base_amount_ars: str
    charges: list[ExpenseChargePreview]
    charges_ars: str
    total_ars: str
    real_cashflow: RealCashflowResponse


class ExpenseCreateRequest(BaseModel):
    concept: Concept
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency = "ARS"
    entry_type: EntryType = "expense"
    parent_expense_id: UUID | None = None
    payment_method: PaymentMethod
    category_id: UUID | None = None
    card_id: UUID | None = None
    tag_ids: list[UUID] = Field(default_factory=list, max_length=MAX_LIST_ITEMS)
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    expense_date: date
    quote_kind: Literal["billete", "divisa"] | None = None
    rate_side: Literal["buy", "sell"] | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    enabled_charge_rule_ids: list[UUID] | None = Field(default=None, max_length=MAX_LIST_ITEMS)
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class ExpenseUpdateRequest(BaseModel):
    concept: Concept
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency = "ARS"
    entry_type: EntryType = "expense"
    parent_expense_id: UUID | None = None
    payment_method: PaymentMethod
    category_id: UUID | None = None
    card_id: UUID | None = None
    tag_ids: list[UUID] = Field(default_factory=list, max_length=MAX_LIST_ITEMS)
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    expense_date: date
    quote_kind: Literal["billete", "divisa"] | None = None
    rate_side: Literal["buy", "sell"] | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    enabled_charge_rule_ids: list[UUID] | None = Field(default=None, max_length=MAX_LIST_ITEMS)
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class ExpenseResponse(BaseModel):
    id: UUID
    concept: str
    amount: str
    currency: Currency
    entry_type: EntryType = "expense"
    parent_expense_id: UUID | None = None
    payment_method: PaymentMethod
    category: ExpenseCategorySummary | None
    tags: list[ExpenseTagSummary]
    card_id: UUID | None
    statement_id: UUID | None
    installment_plan_id: UUID | None
    installment_number: int | None
    recurring_expense_id: UUID | None = None
    expense_origin: ExpenseOrigin | None
    usd_settlement: UsdSettlement | None
    expense_date: date
    exchange_rate: str | None
    quote_kind: Literal["billete", "divisa"] | None
    rate_side: Literal["buy", "sell"] | None
    rate_source: str | None
    rate_date: date | None
    is_manual_rate: bool
    base_amount_ars: str
    charges_ars: str
    total_ars: str
    charges: list[ExpenseChargeResponse]
    status: ExpenseStatus
    notes: str | None
    created_at: datetime
    updated_at: datetime


class PaginatedExpensesResponse(BaseModel):
    items: list[ExpenseResponse]
    page: int
    page_size: int
    total: int
    total_pages: int

from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.expense import (
    MAX_EXCHANGE_RATE,
    MAX_MONEY_AMOUNT,
    MIN_EXCHANGE_RATE,
    MIN_MONEY_AMOUNT,
    Concept,
    Currency,
    ExpenseCategorySummary,
    ExpenseOrigin,
    ExpenseResponse,
    PaymentMethod,
    UsdSettlement,
)

RecurringKind = Literal["recurring", "subscription"]
RecurringFrequency = Literal[
    "weekly", "biweekly", "monthly", "quarterly", "semiannual", "annual"
]
DueStatus = Literal["completed", "overdue", "due_today", "due_soon", "upcoming"]
DueSourceType = Literal[
    "recurring_expense", "subscription", "card_closing", "card_due", "reminder"
]
ReminderStatus = Literal["pending", "completed", "dismissed"]


class RecurringExpenseCreateRequest(BaseModel):
    concept: Concept
    kind: RecurringKind = "recurring"
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency = "ARS"
    payment_method: PaymentMethod
    category_id: UUID | None = None
    card_id: UUID | None = None
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    frequency: RecurringFrequency = "monthly"
    day_of_month: int | None = Field(default=None, ge=1, le=31)
    start_date: date
    next_due_date: date | None = None
    end_date: date | None = None
    auto_create: bool = False
    remind_days_before: int = Field(default=3, ge=0, le=60)
    active: bool = True
    notes: str | None = Field(default=None, max_length=1000)


class RecurringExpenseUpdateRequest(BaseModel):
    concept: Concept
    kind: RecurringKind = "recurring"
    amount: Decimal = Field(ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False)
    currency: Currency = "ARS"
    payment_method: PaymentMethod
    category_id: UUID | None = None
    card_id: UUID | None = None
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    frequency: RecurringFrequency = "monthly"
    day_of_month: int | None = Field(default=None, ge=1, le=31)
    start_date: date
    next_due_date: date
    end_date: date | None = None
    auto_create: bool = False
    remind_days_before: int = Field(default=3, ge=0, le=60)
    active: bool = True
    notes: str | None = Field(default=None, max_length=1000)


class RecurringPriceChange(BaseModel):
    """The last registered cycle costs something else than the one before, in the same currency."""

    previous_amount: str
    current_amount: str
    change_percentage: str
    due_date: date


class RecurringExpenseResponse(BaseModel):
    id: UUID
    concept: str
    kind: RecurringKind
    amount: str
    currency: Currency
    payment_method: PaymentMethod
    category_id: UUID | None
    category: ExpenseCategorySummary | None
    card_id: UUID | None
    card_name: str | None
    expense_origin: ExpenseOrigin | None
    usd_settlement: UsdSettlement | None
    frequency: RecurringFrequency
    day_of_month: int | None
    start_date: date
    next_due_date: date
    end_date: date | None
    auto_create: bool
    remind_days_before: int
    active: bool
    last_generated_date: date | None
    due_status: DueStatus
    days_until_due: int
    price_change: RecurringPriceChange | None
    notes: str | None
    created_at: datetime
    updated_at: datetime


class RecurringGenerateRequest(BaseModel):
    amount: Decimal | None = Field(
        default=None, ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False
    )
    expense_date: date | None = None
    manual_exchange_rate: Decimal | None = Field(
        default=None, ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False
    )
    notes: str | None = Field(default=None, max_length=1000)


class RecurringGenerateResponse(BaseModel):
    expense: ExpenseResponse
    recurring: RecurringExpenseResponse


class ProcessRecurringErrorItem(BaseModel):
    recurring_id: UUID
    concept: str
    error_code: str
    message: str


class ProcessRecurringResponse(BaseModel):
    processed_date: date
    created_count: int
    skipped_count: int
    failed_count: int
    errors: list[ProcessRecurringErrorItem] = Field(default_factory=list)


class ReminderCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    due_date: date
    amount: Decimal | None = Field(
        default=None, ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False
    )
    currency: Currency = "ARS"
    category_id: UUID | None = None
    remind_days_before: int = Field(default=3, ge=0, le=60)
    notes: str | None = Field(default=None, max_length=1000)


class ReminderUpdateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    due_date: date
    amount: Decimal | None = Field(
        default=None, ge=MIN_MONEY_AMOUNT, le=MAX_MONEY_AMOUNT, allow_inf_nan=False
    )
    currency: Currency = "ARS"
    category_id: UUID | None = None
    remind_days_before: int = Field(default=3, ge=0, le=60)
    status: ReminderStatus | None = None
    notes: str | None = Field(default=None, max_length=1000)


class ReminderResponse(BaseModel):
    id: UUID
    title: str
    due_date: date
    amount: str | None
    currency: Currency
    category_id: UUID | None
    category: ExpenseCategorySummary | None
    remind_days_before: int
    status: ReminderStatus
    due_status: DueStatus
    days_until_due: int
    completed_at: datetime | None
    notes: str | None
    created_at: datetime
    updated_at: datetime


class DueCalendarItem(BaseModel):
    id: str
    source_type: DueSourceType
    entity_id: UUID
    title: str
    due_date: date
    amount: str | None
    currency: Currency | None
    due_status: DueStatus
    days_until_due: int
    remind_days_before: int
    auto_create: bool
    can_action: bool
    category: ExpenseCategorySummary | None
    card_id: UUID | None
    card_name: str | None
    notes: str | None


class DueCalendarResponse(BaseModel):
    year: int
    month: int
    overdue_count: int
    due_today_count: int
    due_soon_count: int
    alert_count: int
    total_count: int
    items: list[DueCalendarItem]


class DueAlertsSummaryResponse(BaseModel):
    alert_count: int
    overdue_count: int
    due_today_count: int
    due_soon_count: int
    items: list[DueCalendarItem]

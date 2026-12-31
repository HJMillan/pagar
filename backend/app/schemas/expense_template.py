from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.expense import (
    MAX_LIST_ITEMS,
    MAX_MONEY_AMOUNT,
    MAX_NOTES_LENGTH,
    Currency,
    ExpenseOrigin,
    PaymentMethod,
    UsdSettlement,
)


class ExpenseTemplateCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    concept: str = Field(min_length=1, max_length=160)
    amount: Decimal | None = Field(
        default=None, gt=Decimal("0"), le=MAX_MONEY_AMOUNT, allow_inf_nan=False
    )
    currency: Currency = "ARS"
    category_id: UUID | None = None
    card_id: UUID | None = None
    payment_method: PaymentMethod
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    tag_ids: list[UUID] = Field(default_factory=list, max_length=MAX_LIST_ITEMS)
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class ExpenseTemplateUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    concept: str | None = Field(default=None, min_length=1, max_length=160)
    amount: Decimal | None = Field(
        default=None, gt=Decimal("0"), le=MAX_MONEY_AMOUNT, allow_inf_nan=False
    )
    currency: Currency | None = None
    category_id: UUID | None = None
    card_id: UUID | None = None
    payment_method: PaymentMethod | None = None
    expense_origin: ExpenseOrigin | None = None
    usd_settlement: UsdSettlement | None = None
    tag_ids: list[UUID] | None = Field(default=None, max_length=MAX_LIST_ITEMS)
    notes: str | None = Field(default=None, max_length=MAX_NOTES_LENGTH)


class ExpenseTemplateResponse(BaseModel):
    id: UUID
    name: str
    concept: str
    amount: str | None
    currency: Currency
    category_id: UUID | None
    card_id: UUID | None
    payment_method: PaymentMethod
    expense_origin: ExpenseOrigin | None
    usd_settlement: UsdSettlement | None
    tag_ids: list[UUID]
    notes: str | None
    created_at: datetime
    updated_at: datetime

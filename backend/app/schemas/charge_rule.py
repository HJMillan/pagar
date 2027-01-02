from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

CalculationBase = Literal["BASE_AMOUNT", "AMOUNT_WITH_TAX"]
Currency = Literal["ARS", "USD"]
ExpenseOrigin = Literal[
    "local_usd",
    "foreign_goods_travel",
    "foreign_digital_service",
    "foreign_game",
    "exempt",
]
UsdSettlement = Literal["own_usd", "ars_card"]


class ChargeRuleResponse(BaseModel):
    id: UUID
    code: str
    name: str
    percentage: str
    calculation_base: CalculationBase
    applies_to_currency: Currency
    applies_to_origins: list[ExpenseOrigin]
    applies_to_settlements: list[UsdSettlement]
    valid_from: date | None
    valid_to: date | None
    sort_order: int
    active: bool
    created_at: datetime
    updated_at: datetime


class ChargeRuleCreateRequest(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=100)
    percentage: Decimal = Field(ge=Decimal("0"), le=Decimal("100"), allow_inf_nan=False)
    calculation_base: CalculationBase = "BASE_AMOUNT"
    applies_to_currency: Currency = "USD"
    applies_to_origins: list[ExpenseOrigin] = Field(default_factory=list, max_length=10)
    applies_to_settlements: list[UsdSettlement] = Field(default_factory=list, max_length=10)
    valid_from: date | None = None
    valid_to: date | None = None
    sort_order: int = Field(default=50, ge=0, le=999)
    active: bool = True


class ChargeRuleUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    percentage: Decimal | None = Field(
        default=None, ge=Decimal("0"), le=Decimal("100"), allow_inf_nan=False
    )
    calculation_base: CalculationBase | None = None
    applies_to_currency: Currency | None = None
    applies_to_origins: list[ExpenseOrigin] | None = Field(default=None, max_length=10)
    applies_to_settlements: list[UsdSettlement] | None = Field(default=None, max_length=10)
    valid_from: date | None = None
    valid_to: date | None = None
    sort_order: int | None = Field(default=None, ge=0, le=999)
    active: bool | None = None

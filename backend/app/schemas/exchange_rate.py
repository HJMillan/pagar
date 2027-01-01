from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.expense import MAX_EXCHANGE_RATE, MIN_EXCHANGE_RATE

QuoteKind = Literal["billete", "divisa"]
RateSide = Literal["buy", "sell"]


class ExchangeRateResponse(BaseModel):
    id: UUID
    source: str
    quote_kind: QuoteKind
    buy: str
    sell: str
    rate_date: date
    fetched_at: datetime


class LatestExchangeRateResponse(BaseModel):
    id: UUID
    source: str
    quote_kind: QuoteKind
    rate_side: RateSide
    buy: str
    sell: str
    selected_rate: str
    requested_date: date
    rate_date: date
    is_fallback_date: bool
    fetched_at: datetime


class ManualExchangeRateCreateRequest(BaseModel):
    quote_kind: QuoteKind = "billete"
    buy: Decimal = Field(ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False)
    sell: Decimal = Field(ge=MIN_EXCHANGE_RATE, le=MAX_EXCHANGE_RATE, allow_inf_nan=False)
    rate_date: date


class PaginatedExchangeRatesResponse(BaseModel):
    items: list[ExchangeRateResponse]
    page: int
    page_size: int
    total: int
    total_pages: int


class SyncRatesResponse(BaseModel):
    synced_count: int
    rates: list[ExchangeRateResponse]

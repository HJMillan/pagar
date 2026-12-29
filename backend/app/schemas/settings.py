from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


class UserSettingsResponse(BaseModel):
    user_id: UUID
    name: str
    email: str
    default_currency: Literal["ARS", "USD"]
    default_quote_kind: Literal["billete", "divisa"]
    default_rate_side: Literal["buy", "sell"]
    province_code: str
    theme: Literal["light", "dark", "system"]
    default_dashboard_view: Literal["accrual", "cash"]
    updated_at: datetime


class UpdateUserSettingsRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    default_currency: Literal["ARS", "USD"] | None = None
    default_quote_kind: Literal["billete", "divisa"] | None = None
    default_rate_side: Literal["buy", "sell"] | None = None
    province_code: str | None = Field(default=None, min_length=4, max_length=10)
    theme: Literal["light", "dark", "system"] | None = None
    default_dashboard_view: Literal["accrual", "cash"] | None = None


class ProvinceReferenceResponse(BaseModel):
    code: str
    name: str
    default_iibb_percentage: str

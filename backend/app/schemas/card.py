from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class CardSummary(BaseModel):
    id: UUID
    name: str
    closing_day: int
    due_day: int
    color_token: str
    is_deleted: bool


class CardCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    closing_day: int = Field(ge=1, le=31)
    due_day: int = Field(ge=1, le=31)
    color_token: str = Field(default="card-neutral", min_length=1, max_length=50)


class CardUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    closing_day: int | None = Field(default=None, ge=1, le=31)
    due_day: int | None = Field(default=None, ge=1, le=31)
    color_token: str | None = Field(default=None, min_length=1, max_length=50)


class CardResponse(BaseModel):
    id: UUID
    name: str
    closing_day: int
    due_day: int
    color_token: str
    created_at: datetime
    updated_at: datetime

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class TagCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    color_token: str = Field(min_length=1, max_length=50)
    icon: str | None = Field(default=None, max_length=50)


class TagUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=50)
    color_token: str | None = Field(default=None, min_length=1, max_length=50)
    icon: str | None = Field(default=None, max_length=50)


class TagResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    color_token: str
    icon: str | None
    created_at: datetime
    updated_at: datetime

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class PositionCreate(BaseModel):
    """Схема создания должности в справочнике."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=150)
    is_active: bool = True


class PositionUpdate(BaseModel):
    """Схема частичного обновления должности."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=150)
    is_active: bool | None = None


class PositionResponse(BaseModel):
    """Схема должности в ответе API с количеством привязанных сотрудников."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    is_active: bool
    employees_count: int = 0
    created_at: datetime
    updated_at: datetime

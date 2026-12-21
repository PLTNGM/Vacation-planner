from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class DepartmentCreate(BaseModel):
    """Схема создания подразделения в справочнике."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=150)
    parent_id: int | None = Field(default=None, ge=1)
    is_active: bool = True


class DepartmentUpdate(BaseModel):
    """Схема частичного обновления подразделения."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=150)
    parent_id: int | None = Field(default=None, ge=1)
    is_active: bool | None = None


class DepartmentResponse(BaseModel):
    """Схема подразделения в ответе API с агрегатами численности и дочерних записей."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    parent_id: int | None
    is_active: bool
    employees_count: int = 0
    children_count: int = 0
    created_at: datetime
    updated_at: datetime

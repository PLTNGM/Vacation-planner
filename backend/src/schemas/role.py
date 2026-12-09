from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

HEX_COLOR_PATTERN = r"^#[0-9A-Fa-f]{6}$"


def _normalize_optional_text(value: str | None) -> str | None:
    """Преобразует пустую строку после обрезки пробелов в None."""
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


class RoleCreate(BaseModel):
    """Схема создания функциональной роли."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=255)
    color: str = Field(pattern=HEX_COLOR_PATTERN)

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        """Преобразует пустое описание роли в None."""
        return _normalize_optional_text(value)

    @field_validator("color")
    @classmethod
    def normalize_color(cls, value: str) -> str:
        """Приводит HEX-цвет роли к верхнему регистру."""
        return value.upper()


class RoleUpdate(BaseModel):
    """Схема частичного обновления функциональной роли."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=255)
    color: str | None = Field(default=None, pattern=HEX_COLOR_PATTERN)

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        """Преобразует пустое описание роли в None."""
        return _normalize_optional_text(value)

    @field_validator("color")
    @classmethod
    def normalize_color(cls, value: str | None) -> str | None:
        """Приводит HEX-цвет роли к верхнему регистру."""
        return value.upper() if value is not None else None


class RoleResponse(BaseModel):
    """Схема функциональной роли в ответе API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str | None
    color: str
    created_at: datetime
    updated_at: datetime


class RoleBriefResponse(BaseModel):
    """Краткое представление функциональной роли."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    color: str

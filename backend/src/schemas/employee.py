from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

EntityStatusFilter = Literal["active", "archived", "all"]


class _EmployeeInputBase(BaseModel):
    """Общая конфигурация и нормализация строковых полей сотрудника."""

    model_config = ConfigDict(str_strip_whitespace=True)

    @field_validator("middle_name", mode="before", check_fields=False)
    @classmethod
    def normalize_middle_name(cls, value: object) -> object:
        """Нормализует опциональное отчество."""
        if isinstance(value, str):
            stripped = value.strip()
            return stripped or None
        return value

    @field_validator("email", mode="before", check_fields=False)
    @classmethod
    def normalize_email(cls, value: object) -> object:
        """Нормализует email до валидации EmailStr."""
        if isinstance(value, str):
            return value.strip().lower()
        return value


class EmployeeCreate(_EmployeeInputBase):
    """Схема создания сотрудника."""

    last_name: str = Field(min_length=1, max_length=100)
    first_name: str = Field(min_length=1, max_length=100)
    middle_name: str | None = Field(default=None, max_length=100)
    email: EmailStr = Field(max_length=255)


class EmployeeUpdate(_EmployeeInputBase):
    """Схема частичного обновления сотрудника."""

    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    middle_name: str | None = Field(default=None, max_length=100)
    email: EmailStr | None = Field(default=None, max_length=255)
    is_active: bool | None = None


class EmployeeResponse(BaseModel):
    """Схема сотрудника в ответе API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    last_name: str
    first_name: str
    middle_name: str | None
    full_name: str
    email: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class RoleBriefResponse(BaseModel):
    """Краткая схема роли в составе карточки сотрудника."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    color: str


class EmployeeGroupAssignmentResponse(BaseModel):
    """Схема контрольной группы и ролей сотрудника в ней."""

    control_group_id: int
    control_group_name: str
    control_group_is_active: bool
    roles: list[RoleBriefResponse]


class EmployeeDetailResponse(EmployeeResponse):
    """Детальная карточка сотрудника с перечнем контрольных групп."""

    control_groups: list[EmployeeGroupAssignmentResponse] = Field(default_factory=list)


class EmployeeListResponse(BaseModel):
    """Пагинированный список сотрудников."""

    items: list[EmployeeResponse]
    total: int
    limit: int
    offset: int

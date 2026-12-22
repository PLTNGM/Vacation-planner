from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictInt, field_validator

from src.models.account import ResponsibilityScope, SystemRole
from src.schemas.common import normalize_optional_text
from src.schemas.role import RoleBriefResponse


class _EmployeeInputBase(BaseModel):
    """Общая конфигурация и нормализация строковых полей сотрудника."""

    model_config = ConfigDict(str_strip_whitespace=True)

    @field_validator("middle_name", "tab_number", "department", "position", mode="before", check_fields=False)
    @classmethod
    def normalize_optional_fields(cls, value: object) -> object:
        """Нормализует опциональные строковые поля сотрудника."""
        return normalize_optional_text(value)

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
    tab_number: str | None = Field(default=None, max_length=50)
    department_id: int | None = Field(default=None, ge=1)
    department: str | None = Field(default=None, max_length=150)
    position_id: int | None = Field(default=None, ge=1)
    position: str | None = Field(default=None, max_length=150)
    annual_vacation_days: StrictInt = Field(default=28, ge=0, le=366)


class EmployeeUpdate(_EmployeeInputBase):
    """Схема частичного обновления сотрудника."""

    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    middle_name: str | None = Field(default=None, max_length=100)
    email: EmailStr | None = Field(default=None, max_length=255)
    tab_number: str | None = Field(default=None, max_length=50)
    department_id: int | None = Field(default=None, ge=1)
    department: str | None = Field(default=None, max_length=150)
    position_id: int | None = Field(default=None, ge=1)
    position: str | None = Field(default=None, max_length=150)
    is_active: bool | None = None
    annual_vacation_days: StrictInt | None = Field(default=None, ge=0, le=366)


class EmployeeResponse(BaseModel):
    """Схема сотрудника в ответе API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    last_name: str
    first_name: str
    middle_name: str | None
    full_name: str
    email: str
    tab_number: str | None
    department_id: int | None = None
    department: str | None
    position_id: int | None = None
    position: str | None
    annual_vacation_days: int
    is_active: bool
    created_at: datetime
    updated_at: datetime


class EmployeePublicResponse(BaseModel):
    """Усечённый профиль коллеги для роли employee (без email, табельного номера и годовой нормы)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    last_name: str
    first_name: str
    middle_name: str | None
    full_name: str
    department_id: int | None = None
    department: str | None
    position_id: int | None = None
    position: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class EmployeeGroupAssignmentResponse(BaseModel):
    """Схема контрольной группы и ролей сотрудника в ней."""

    control_group_id: int
    control_group_name: str
    control_group_is_active: bool
    roles: list[RoleBriefResponse]


class EmployeeDetailResponse(EmployeeResponse):
    """Детальная карточка сотрудника с перечнем контрольных групп."""

    control_groups: list[EmployeeGroupAssignmentResponse] = Field(default_factory=list)


class EmployeePublicDetailResponse(EmployeePublicResponse):
    """Усечённая детальная карточка коллеги для роли employee с общими контрольными группами."""

    control_groups: list[EmployeeGroupAssignmentResponse] = Field(default_factory=list)


class EmployeeListResponse(BaseModel):
    """Пагинированный список сотрудников."""

    items: list[EmployeeResponse | EmployeePublicResponse]
    total: int
    limit: int
    offset: int


class ResponsibleManagerItem(BaseModel):
    """Ответственный руководитель (или резервный администратор), покрывающий контур сотрудника."""

    account_id: int
    employee_id: int | None
    display_name: str
    system_role: SystemRole
    responsibility_scope: ResponsibilityScope


class ResponsibleManagersResponse(BaseModel):
    """Динамически вычисленный список ответственных руководителей сотрудника."""

    employee_id: int
    scope_tier: Literal["groups", "department", "all", "admin_fallback"]
    items: list[ResponsibleManagerItem]

from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictInt, field_validator, model_validator

from src.models.account import ResponsibilityScope, SystemRole
from src.schemas.auth import AccountResponse, PasswordStr, normalize_email_input

InviteStatus = Literal["pending", "used", "revoked", "expired"]
InviteStatusFilter = Literal["pending", "used", "revoked", "expired", "all"]


class _AccountScopeInput(BaseModel):
    """Общие поля ввода и нормализации области ответственности."""

    responsibility_scope: ResponsibilityScope | None = None
    scope_department_id: StrictInt | None = Field(default=None, ge=1)
    scope_group_ids: list[StrictInt] | None = None

    @field_validator("scope_group_ids")
    @classmethod
    def _validate_scope_group_ids(cls, value: list[int] | None) -> list[int] | None:
        if value is None:
            return None
        if any(group_id < 1 for group_id in value):
            raise ValueError("Идентификаторы контрольных групп должны быть положительными")
        return list(dict.fromkeys(value))


class AccountCreate(_AccountScopeInput):
    """Схема прямого создания учётной записи администратором."""

    employee_id: StrictInt | None = Field(default=None, ge=1)
    email: EmailStr | None = Field(default=None, max_length=255)
    password: PasswordStr
    system_role: SystemRole = SystemRole.EMPLOYEE

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, value: object) -> object:
        return normalize_email_input(value)

    @model_validator(mode="after")
    def _validate_technical_admin_mode(self) -> Self:
        if self.employee_id is None:
            if self.system_role != SystemRole.ADMIN:
                raise ValueError("Учётная запись без привязки к сотруднику может иметь только роль admin")
            if self.email is None:
                raise ValueError("Для технического администратора без employee_id поле email обязательно")
        return self


class AccountUpdate(_AccountScopeInput):
    """Схема частичного обновления роли, активности и области ответственности учётной записи."""

    system_role: SystemRole | None = None
    is_active: bool | None = None


class AccountResetPasswordRequest(BaseModel):
    """Схема административного сброса пароля учётной записи."""

    new_password: PasswordStr


class AccountListResponse(BaseModel):
    """Пагинированный список учётных записей."""

    items: list[AccountResponse]
    total: int
    limit: int
    offset: int


class AccountInviteCreate(_AccountScopeInput):
    """Схема запроса на выпуск одноразового приглашения для сотрудника."""

    employee_id: StrictInt = Field(ge=1)
    system_role: SystemRole = SystemRole.EMPLOYEE


class AccountInviteResponse(BaseModel):
    """Схема карточки приглашения на регистрацию."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    employee_id: int
    employee_full_name: str
    employee_email: str
    system_role: SystemRole
    responsibility_scope: ResponsibilityScope
    scope_department_id: int | None
    scope_group_ids: list[int]
    status: InviteStatus
    created_by_account_id: int | None
    expires_at: datetime
    used_at: datetime | None
    revoked_at: datetime | None
    created_at: datetime


class AccountInviteCreatedResponse(AccountInviteResponse):
    """Схема ответа при создании приглашения с одноразовым сырым токеном."""

    invite_token: str


class AccountInviteListResponse(BaseModel):
    """Пагинированный список приглашений."""

    items: list[AccountInviteResponse]
    total: int
    limit: int
    offset: int

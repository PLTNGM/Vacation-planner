from datetime import datetime
from typing import Annotated, Literal, overload

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, field_validator

from src.models.account import ResponsibilityScope, SystemRole
from src.services.security import PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validate_password_policy

PasswordStr = Annotated[
    str,
    Field(min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH),
    AfterValidator(validate_password_policy),
]


@overload
def normalize_email_input(value: str) -> str: ...


@overload
def normalize_email_input(value: object) -> object: ...


def normalize_email_input(value: object) -> object:
    """Нормализует email (обрезает пробелы и приводит к нижнему регистру) до валидации."""
    if isinstance(value, str):
        return value.strip().lower()
    return value


class AccountResponse(BaseModel):
    """Схема учётной записи в ответах API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    employee_id: int | None
    employee_full_name: str | None
    email: str
    system_role: SystemRole
    is_active: bool
    responsibility_scope: ResponsibilityScope
    scope_department_id: int | None
    scope_group_ids: list[int]
    last_login_at: datetime | None
    created_at: datetime
    updated_at: datetime


class AuthTokenResponse(BaseModel):
    """Схема ответа при успешной аутентификации или обновлении пары токенов."""

    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    account: AccountResponse


class AuthLoginRequest(BaseModel):
    """Схема запроса входа по email и паролю."""

    email: EmailStr = Field(max_length=255)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, value: object) -> object:
        return normalize_email_input(value)


class AuthRegisterRequest(BaseModel):
    """Схема запроса регистрации сотрудника по одноразовому invite-токену."""

    invite_token: str = Field(min_length=1)
    password: PasswordStr

    @field_validator("invite_token", mode="before")
    @classmethod
    def _strip_invite_token(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class _RefreshTokenRequest(BaseModel):
    """Общая схема запроса, принимающего refresh_token."""

    model_config = ConfigDict(str_strip_whitespace=True)

    refresh_token: str = Field(min_length=1)


class AuthRefreshRequest(_RefreshTokenRequest):
    """Схема запроса обновления пары токенов."""


class AuthLogoutRequest(_RefreshTokenRequest):
    """Схема запроса отзыва одного refresh-токена."""


class AuthChangePasswordRequest(BaseModel):
    """Схема смены собственного пароля текущей учётной записи."""

    current_password: str = Field(min_length=1, max_length=PASSWORD_MAX_LENGTH)
    new_password: PasswordStr

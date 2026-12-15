from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt

from src.models.account import SystemRole

InviteStatus = Literal["pending", "used", "revoked", "expired"]
InviteStatusFilter = Literal["pending", "used", "revoked", "expired", "all"]


class AccountInviteCreate(BaseModel):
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

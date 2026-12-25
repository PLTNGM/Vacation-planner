from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import require_role
from src.db import get_db
from src.models.account import Account, SystemRole
from src.routers._helpers import ensure_patch_fields_not_null
from src.schemas.accounts import (
    AccountCreate,
    AccountInviteCreate,
    AccountInviteCreatedResponse,
    AccountInviteListResponse,
    AccountListResponse,
    AccountResetPasswordRequest,
    AccountUpdate,
    InviteStatusFilter,
)
from src.schemas.auth import AccountResponse
from src.services.accounts import (
    create_account,
    create_account_invite,
    get_account_detail,
    list_account_invites,
    list_accounts,
    reset_account_password,
    revoke_account_invite,
    update_account,
)

router = APIRouter(prefix="/api/v1/accounts", tags=["accounts"])


# Маршруты /invites регистрируются до динамических маршрутов /{account_id},
# чтобы строка "invites" никогда не парсилась как account_id
@router.get("/invites", response_model=AccountInviteListResponse)
async def list_invites(
    _current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
    employee_id: Annotated[int | None, Query(ge=1)] = None,
    status_filter: Annotated[InviteStatusFilter, Query(alias="status")] = "all",
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AccountInviteListResponse:
    """Возвращает пагинированный список приглашений с фильтрацией по сотруднику и статусу."""
    return await list_account_invites(
        db,
        employee_id=employee_id,
        status_filter=status_filter,
        limit=limit,
        offset=offset,
    )


@router.post("/invites", response_model=AccountInviteCreatedResponse, status_code=status.HTTP_201_CREATED)
async def create_invite(
    payload: AccountInviteCreate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AccountInviteCreatedResponse:
    """Выпускает одноразовое приглашение для предварительной регистрации сотрудника."""
    return await create_account_invite(db, payload, created_by=current_account)


@router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_invite(
    invite_id: Annotated[int, Path(ge=1)],
    _current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Отзывает активное приглашение на регистрацию."""
    await revoke_account_invite(db, invite_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "",
    response_model=AccountListResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def list_accounts_endpoint(
    db: Annotated[AsyncSession, Depends(get_db)],
    employee_id: Annotated[int | None, Query(ge=1)] = None,
    system_role: Annotated[SystemRole | None, Query()] = None,
    is_active: Annotated[bool | None, Query()] = None,
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AccountListResponse:
    """Возвращает пагинированный список учётных записей с фильтрацией по сотруднику, роли, статусу и поиску."""
    return await list_accounts(
        db,
        employee_id=employee_id,
        system_role=system_role,
        is_active=is_active,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.get(
    "/{account_id}",
    response_model=AccountResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def get_account_endpoint(
    account_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AccountResponse:
    """Возвращает карточку учётной записи по ID."""
    return await get_account_detail(db, account_id)


@router.post(
    "",
    response_model=AccountResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def create_account_endpoint(
    payload: AccountCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AccountResponse:
    """Создаёт учётную запись напрямую администратором."""
    return await create_account(db, payload)


@router.patch("/{account_id}", response_model=AccountResponse)
async def update_account_endpoint(
    account_id: Annotated[int, Path(ge=1)],
    payload: AccountUpdate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AccountResponse:
    """Изменяет системную роль, статус активности и область ответственности учётной записи."""
    ensure_patch_fields_not_null(payload, ("system_role", "is_active", "responsibility_scope"))
    return await update_account(db, account_id, payload, current_account=current_account)


@router.post(
    "/{account_id}/reset-password",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def reset_account_password_endpoint(
    account_id: Annotated[int, Path(ge=1)],
    payload: AccountResetPasswordRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Сбрасывает пароль учётной записи и отзывает все её активные сессии обновления."""
    await reset_account_password(db, account_id, payload)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

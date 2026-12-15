from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import require_role
from src.db import get_db
from src.models.account import Account, SystemRole
from src.schemas.accounts import (
    AccountInviteCreate,
    AccountInviteCreatedResponse,
    AccountInviteListResponse,
    InviteStatusFilter,
)
from src.services.accounts import create_account_invite, list_account_invites, revoke_account_invite

router = APIRouter(prefix="/api/v1/accounts", tags=["accounts"])


# Маршруты /invites регистрируются до любых будущих динамических маршрутов /{account_id}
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

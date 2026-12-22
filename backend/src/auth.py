from collections.abc import Callable, Coroutine
from typing import Annotated, Any

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from src.db import get_db
from src.models.account import Account, SystemRole
from src.services.security import decode_access_token

bearer_scheme = HTTPBearer(auto_error=False)

_UNAUTHORIZED_HEADERS = {"WWW-Authenticate": "Bearer"}


def _unauthorized(detail: str = "Требуется аутентификация") -> HTTPException:
    """Формирует ошибку 401 Unauthorized с заголовком WWW-Authenticate: Bearer."""
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers=_UNAUTHORIZED_HEADERS,
    )


async def get_current_account(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Account:
    """Проверяет Bearer JWT access_token и актуальную активность учётной записи в БД."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise _unauthorized()

    account_id = decode_access_token(credentials.credentials)
    if account_id is None:
        raise _unauthorized("Недействительный или истёкший токен доступа")

    stmt = (
        select(Account).options(joinedload(Account.employee), selectinload(Account.scope_groups)).where(Account.id == account_id)
    )
    account = (await db.execute(stmt)).scalar_one_or_none()
    if account is None or not account.is_active:
        raise _unauthorized("Учётная запись неактивна или не найдена")

    if account.employee_id is not None and (account.employee is None or not account.employee.is_active):
        raise _unauthorized("Связанный сотрудник архивирован")

    return account


def require_role(min_role: SystemRole) -> Callable[..., Coroutine[Any, Any, Account]]:
    """Фабрика FastAPI-зависимости, проверяющая минимальную системную роль (admin > manager > employee)."""

    async def _role_dependency(
        current_account: Annotated[Account, Depends(get_current_account)],
    ) -> Account:
        if not current_account.system_role.has_at_least(min_role):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Недостаточно прав для выполнения операции",
            )
        return current_account

    return _role_dependency


__all__ = [
    "SystemRole",
    "bearer_scheme",
    "get_current_account",
    "require_role",
]

from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import get_current_account
from src.db import get_db
from src.models.account import Account
from src.schemas.auth import (
    AccountResponse,
    AuthChangePasswordRequest,
    AuthLoginRequest,
    AuthLogoutRequest,
    AuthRefreshRequest,
    AuthRegisterRequest,
    AuthTokenResponse,
)
from src.services.auth import (
    account_to_response,
    change_own_password,
    login_account,
    logout_all_sessions,
    logout_session,
    refresh_auth_tokens,
    register_by_invite,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def register(
    payload: AuthRegisterRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AuthTokenResponse:
    """Регистрирует сотрудника по одноразовому invite_token и автоматически выполняет вход."""
    return await register_by_invite(db, payload)


@router.post("/login", response_model=AuthTokenResponse, status_code=status.HTTP_200_OK)
async def login(
    payload: AuthLoginRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AuthTokenResponse:
    """Аутентифицирует учётную запись по email и паролю и выдаёт пару токенов."""
    return await login_account(db, payload)


@router.post("/refresh", response_model=AuthTokenResponse, status_code=status.HTTP_200_OK)
async def refresh(
    payload: AuthRefreshRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AuthTokenResponse:
    """Обновляет пару access/refresh токенов с ротацией и защитой от повторного использования."""
    return await refresh_auth_tokens(db, payload)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    payload: AuthLogoutRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Идемпотентно отзывает переданный refresh-токен."""
    await logout_session(db, payload)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
async def logout_all(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Отзывает все активные refresh-токены текущей учётной записи."""
    await logout_all_sessions(db, current_account)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=AccountResponse, status_code=status.HTTP_200_OK)
async def get_me(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AccountResponse:
    """Возвращает профиль текущей аутентифицированной учётной записи."""
    # scope_groups не грузятся глобально в get_current_account, чтобы не добавлять лишний SELECT на каждый запрос.
    await db.refresh(current_account, attribute_names=["scope_groups"])
    return account_to_response(current_account)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    payload: AuthChangePasswordRequest,
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Меняет пароль текущей учётной записи и отзывает её активные refresh-токены."""
    await change_own_password(db, current_account, payload)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

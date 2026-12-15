from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from src.config import settings
from src.models.account import Account, AccountInvite, RefreshToken
from src.schemas.auth import (
    AccountResponse,
    AuthChangePasswordRequest,
    AuthLoginRequest,
    AuthLogoutRequest,
    AuthRefreshRequest,
    AuthRegisterRequest,
    AuthTokenResponse,
)
from src.services.accounts import ensure_employee_has_no_account_conflict
from src.services.employees import lock_active_employee_or_error
from src.services.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)


def account_to_response(account: Account) -> AccountResponse:
    """Преобразует ORM-модель Account (с загруженным employee) в AccountResponse."""
    employee = account.employee
    return AccountResponse(
        id=account.id,
        employee_id=account.employee_id,
        employee_full_name=employee.full_name if employee is not None else None,
        email=account.email,
        system_role=account.system_role,
        is_active=account.is_active,
        last_login_at=account.last_login_at,
        created_at=account.created_at,
        updated_at=account.updated_at,
    )


async def issue_auth_tokens(db: AsyncSession, account: Account, *, now: datetime | None = None) -> AuthTokenResponse:
    """Создаёт новую пару access/refresh токенов, сохраняет хэш refresh-токена и фиксирует изменения."""
    current_time = now if now is not None else datetime.now(UTC)
    raw_refresh = generate_refresh_token()
    refresh_row = RefreshToken(
        account_id=account.id,
        token_hash=hash_token(raw_refresh),
        expires_at=current_time + timedelta(days=settings.refresh_token_expire_days),
    )
    db.add(refresh_row)
    await db.commit()
    await db.refresh(account)
    access_token, expires_in = create_access_token(account.id, account.system_role)
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        account=account_to_response(account),
    )


async def login_account(db: AsyncSession, payload: AuthLoginRequest) -> AuthTokenResponse:
    """Аутентифицирует учётную запись по email и паролю и выдаёт пару токенов."""
    stmt = select(Account).options(joinedload(Account.employee)).where(func.lower(Account.email) == str(payload.email))
    account = (await db.execute(stmt)).scalar_one_or_none()
    if account is None or not verify_password(payload.password, account.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль",
        )

    if not account.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Учётная запись заблокирована",
        )
    if account.employee_id is not None and (account.employee is None or not account.employee.is_active):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Связанный сотрудник архивирован",
        )

    now = datetime.now(UTC)
    account.last_login_at = now
    return await issue_auth_tokens(db, account, now=now)


async def revoke_all_account_refresh_tokens(
    db: AsyncSession,
    account_id: int,
    *,
    revoked_at: datetime | None = None,
) -> None:
    """Отзывает все активные refresh-токены указанной учётной записи (без commit)."""
    current_time = revoked_at if revoked_at is not None else datetime.now(UTC)
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.account_id == account_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=current_time)
    )


async def refresh_auth_tokens(db: AsyncSession, payload: AuthRefreshRequest) -> AuthTokenResponse:
    """Ротирует refresh-токен под блокировкой FOR UPDATE с детекцией повторного использования."""
    token_hash = hash_token(payload.refresh_token)
    stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
    token_row = (await db.execute(stmt)).scalar_one_or_none()
    if token_row is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Недействительный токен обновления",
        )

    now = datetime.now(UTC)
    if token_row.revoked_at is not None:
        # Повторное использование уже ротированного/отозванного токена — компрометация сессии
        await revoke_all_account_refresh_tokens(db, token_row.account_id, revoked_at=now)
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Токен обновления уже был использован или отозван",
        )

    if token_row.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Срок действия токена обновления истёк",
        )

    acc_stmt = (
        select(Account)
        .options(joinedload(Account.employee))
        .where(Account.id == token_row.account_id)
        .with_for_update(of=Account)
    )
    account = (await db.execute(acc_stmt)).scalar_one_or_none()
    if (
        account is None
        or not account.is_active
        or (account.employee_id is not None and (account.employee is None or not account.employee.is_active))
    ):
        token_row.revoked_at = now
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Учётная запись или связанный сотрудник неактивны",
        )

    raw_refresh = generate_refresh_token()
    new_token = RefreshToken(
        account_id=account.id,
        token_hash=hash_token(raw_refresh),
        expires_at=now + timedelta(days=settings.refresh_token_expire_days),
    )
    db.add(new_token)
    await db.flush()
    token_row.revoked_at = now
    token_row.replaced_by_token_id = new_token.id
    await db.commit()

    access_token, expires_in = create_access_token(account.id, account.system_role)
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        account=account_to_response(account),
    )


async def logout_session(db: AsyncSession, payload: AuthLogoutRequest) -> None:
    """Идемпотентно отзывает переданный refresh-токен."""
    token_hash = hash_token(payload.refresh_token)
    stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash, RefreshToken.revoked_at.is_(None)).with_for_update()
    token_row = (await db.execute(stmt)).scalar_one_or_none()
    if token_row is None:
        return
    token_row.revoked_at = datetime.now(UTC)
    await db.commit()


async def logout_all_sessions(db: AsyncSession, account: Account) -> None:
    """Отзывает все активные refresh-токены текущей учётной записи."""
    await revoke_all_account_refresh_tokens(db, account.id)
    await db.commit()


async def change_own_password(
    db: AsyncSession,
    account: Account,
    payload: AuthChangePasswordRequest,
) -> None:
    """Проверяет текущий пароль, сохраняет новый Argon2id-хэш и отзывает активные refresh-токены."""
    if not verify_password(payload.current_password, account.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Неверный текущий пароль",
        )
    account.password_hash = hash_password(payload.new_password)
    await revoke_all_account_refresh_tokens(db, account.id)
    await db.commit()


async def register_by_invite(db: AsyncSession, payload: AuthRegisterRequest) -> AuthTokenResponse:
    """Регистрирует активного сотрудника по одноразовому invite_token и выдаёт пару токенов."""
    token_hash = hash_token(payload.invite_token)
    stmt = select(AccountInvite).where(AccountInvite.token_hash == token_hash).with_for_update()
    invite = (await db.execute(stmt)).scalar_one_or_none()
    if invite is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Недействительный токен приглашения",
        )
    if invite.used_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Приглашение уже было использовано",
        )

    now = datetime.now(UTC)
    if invite.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Приглашение было отозвано",
        )
    if invite.expires_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Срок действия приглашения истёк",
        )

    employee = await lock_active_employee_or_error(
        db,
        invite.employee_id,
        inactive_detail=f"Регистрация невозможна: сотрудник id={invite.employee_id} архивирован",
    )
    await ensure_employee_has_no_account_conflict(db, employee)

    account = Account(
        employee_id=employee.id,
        email=employee.email.strip().lower(),
        password_hash=hash_password(payload.password),
        system_role=invite.system_role,
        is_active=True,
        last_login_at=now,
        employee=employee,
    )
    db.add(account)
    await db.flush()
    invite.used_at = now
    return await issue_auth_tokens(db, account, now=now)

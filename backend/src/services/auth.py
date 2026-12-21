from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from src.config import settings
from src.models.account import Account, AccountInvite, AccountScopeGroup, RefreshToken
from src.schemas.auth import (
    AuthChangePasswordRequest,
    AuthLoginRequest,
    AuthLogoutRequest,
    AuthRefreshRequest,
    AuthRegisterRequest,
    AuthTokenResponse,
)
from src.services.accounts import (
    account_to_response as account_to_response,
)
from src.services.accounts import (
    ensure_employee_has_no_account_conflict,
)
from src.services.accounts import (
    revoke_all_account_refresh_tokens as revoke_all_account_refresh_tokens,
)
from src.services.employees import lock_active_employee_or_error
from src.services.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)


async def _issue_token_pair(
    db: AsyncSession,
    account: Account,
    *,
    now: datetime,
    replaced_token: RefreshToken | None = None,
) -> AuthTokenResponse:
    """Создаёт и сохраняет refresh-токен (с опциональной ротацией), выпускает JWT и формирует AuthTokenResponse."""
    raw_refresh = generate_refresh_token()
    refresh_row = RefreshToken(
        account_id=account.id,
        token_hash=hash_token(raw_refresh),
        expires_at=now + timedelta(days=settings.refresh_token_expire_days),
    )
    db.add(refresh_row)
    if replaced_token is not None:
        await db.flush()
        replaced_token.revoked_at = now
        replaced_token.replaced_by_token_id = refresh_row.id
    await db.commit()
    if replaced_token is None:
        # Явно перечитываем scope_groups: после обычного db.refresh() коллекция сбрасывается в unloaded (MissingGreenlet в async).
        await db.refresh(account, attribute_names=["last_login_at", "created_at", "updated_at", "scope_groups"])
    access_token, expires_in = create_access_token(account.id, account.system_role)
    return AuthTokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        expires_in=expires_in,
        account=account_to_response(account),
    )


async def issue_auth_tokens(db: AsyncSession, account: Account, *, now: datetime | None = None) -> AuthTokenResponse:
    """Создаёт новую пару access/refresh токенов, сохраняет хэш refresh-токена и фиксирует изменения."""
    current_time = now if now is not None else datetime.now(UTC)
    return await _issue_token_pair(db, account, now=current_time)


async def login_account(db: AsyncSession, payload: AuthLoginRequest) -> AuthTokenResponse:
    """Аутентифицирует учётную запись по email и паролю и выдаёт пару токенов."""
    stmt = (
        select(Account)
        .options(joinedload(Account.employee), selectinload(Account.scope_groups))
        .where(func.lower(Account.email) == str(payload.email))
    )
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
        .options(joinedload(Account.employee), selectinload(Account.scope_groups))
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

    return await _issue_token_pair(db, account, now=now, replaced_token=token_row)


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
    stmt = (
        select(AccountInvite)
        .options(selectinload(AccountInvite.scope_groups))
        .where(AccountInvite.token_hash == token_hash)
        .with_for_update()
    )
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
        responsibility_scope=invite.responsibility_scope,
        scope_department_id=invite.scope_department_id,
        last_login_at=now,
        employee=employee,
        scope_groups=[AccountScopeGroup(control_group_id=item.control_group_id) for item in invite.scope_groups],
    )
    db.add(account)
    await db.flush()
    invite.used_at = now
    return await issue_auth_tokens(db, account, now=now)

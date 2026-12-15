from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from src.config import settings
from src.models.account import Account, AccountInvite
from src.models.employee import Employee
from src.schemas.accounts import (
    AccountInviteCreate,
    AccountInviteCreatedResponse,
    AccountInviteListResponse,
    AccountInviteResponse,
    InviteStatus,
    InviteStatusFilter,
)
from src.services.employees import lock_active_employee_or_error
from src.services.security import generate_invite_token, hash_token


def compute_invite_status(invite: AccountInvite, *, now: datetime | None = None) -> InviteStatus:
    """Вычисляет текущий статус приглашения: used, revoked, expired или pending."""
    current_time = now if now is not None else datetime.now(UTC)
    if invite.used_at is not None:
        return "used"
    if invite.revoked_at is not None:
        return "revoked"
    if invite.expires_at <= current_time:
        return "expired"
    return "pending"


def invite_to_response(invite: AccountInvite, *, now: datetime | None = None) -> AccountInviteResponse:
    """Преобразует ORM-модель AccountInvite (с загруженным employee) в AccountInviteResponse."""
    return AccountInviteResponse(
        id=invite.id,
        employee_id=invite.employee_id,
        employee_full_name=invite.employee.full_name,
        employee_email=invite.employee.email,
        system_role=invite.system_role,
        status=compute_invite_status(invite, now=now),
        created_by_account_id=invite.created_by_account_id,
        expires_at=invite.expires_at,
        used_at=invite.used_at,
        revoked_at=invite.revoked_at,
        created_at=invite.created_at,
    )


async def ensure_employee_has_no_account_conflict(db: AsyncSession, employee: Employee) -> None:
    """Проверяет отсутствие учётной записи по employee_id или LOWER(employee.email), иначе 409 Conflict."""
    normalized_email = employee.email.strip().lower()
    stmt = select(Account).where(
        or_(
            Account.employee_id == employee.id,
            func.lower(Account.email) == normalized_email,
        )
    )
    existing = (await db.execute(stmt)).scalars().first()
    if existing is None:
        return
    if existing.employee_id == employee.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"У сотрудника id={employee.id} уже есть учётная запись",
        )
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"Учётная запись с email {normalized_email!r} уже существует",
    )


async def create_account_invite(
    db: AsyncSession,
    payload: AccountInviteCreate,
    *,
    created_by: Account,
) -> AccountInviteCreatedResponse:
    """Создаёт одноразовое приглашение на регистрацию, отзывая предыдущие ожидающие приглашения сотрудника."""
    employee = await lock_active_employee_or_error(
        db,
        payload.employee_id,
        inactive_detail=f"Нельзя выпустить приглашение для архивного сотрудника id={payload.employee_id}",
    )
    await ensure_employee_has_no_account_conflict(db, employee)

    now = datetime.now(UTC)
    await db.execute(
        update(AccountInvite)
        .where(
            AccountInvite.employee_id == employee.id,
            AccountInvite.used_at.is_(None),
            AccountInvite.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )

    raw_token = generate_invite_token()
    invite = AccountInvite(
        employee_id=employee.id,
        system_role=payload.system_role,
        token_hash=hash_token(raw_token),
        created_by_account_id=created_by.id,
        expires_at=now + timedelta(hours=settings.invite_token_expire_hours),
        employee=employee,
    )
    db.add(invite)
    await db.commit()
    await db.refresh(invite)
    base = invite_to_response(invite, now=now)
    return AccountInviteCreatedResponse(**base.model_dump(), invite_token=raw_token)


def _build_invite_filter_conditions(
    employee_id: int | None,
    status_filter: InviteStatusFilter,
    now: datetime,
) -> list[ColumnElement[bool]]:
    """Формирует SQL-условия фильтрации приглашений по сотруднику и вычисляемому статусу."""
    conditions: list[ColumnElement[bool]] = []
    if employee_id is not None:
        conditions.append(AccountInvite.employee_id == employee_id)

    if status_filter == "used":
        conditions.append(AccountInvite.used_at.is_not(None))
    elif status_filter == "revoked":
        conditions.extend([AccountInvite.used_at.is_(None), AccountInvite.revoked_at.is_not(None)])
    elif status_filter == "expired":
        conditions.extend(
            [
                AccountInvite.used_at.is_(None),
                AccountInvite.revoked_at.is_(None),
                AccountInvite.expires_at <= now,
            ]
        )
    elif status_filter == "pending":
        conditions.extend(
            [
                AccountInvite.used_at.is_(None),
                AccountInvite.revoked_at.is_(None),
                AccountInvite.expires_at > now,
            ]
        )
    return conditions


async def list_account_invites(
    db: AsyncSession,
    *,
    employee_id: int | None = None,
    status_filter: InviteStatusFilter = "all",
    limit: int = 50,
    offset: int = 0,
) -> AccountInviteListResponse:
    """Возвращает пагинированный список приглашений с фильтрацией по сотруднику и статусу."""
    now = datetime.now(UTC)
    conditions = _build_invite_filter_conditions(employee_id, status_filter, now)

    total_stmt = select(func.count()).select_from(AccountInvite).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    items_stmt = (
        select(AccountInvite)
        .options(joinedload(AccountInvite.employee))
        .where(*conditions)
        .order_by(AccountInvite.created_at.desc(), AccountInvite.id.desc())
        .limit(limit)
        .offset(offset)
    )
    invites = (await db.execute(items_stmt)).scalars().all()
    return AccountInviteListResponse(
        items=[invite_to_response(item, now=now) for item in invites],
        total=total,
        limit=limit,
        offset=offset,
    )


async def revoke_account_invite(db: AsyncSession, invite_id: int) -> None:
    """Отзывает активное приглашение по ID (404 если не найдено, 409 если уже не активно)."""
    stmt = select(AccountInvite).where(AccountInvite.id == invite_id).with_for_update()
    invite = (await db.execute(stmt)).scalar_one_or_none()
    if invite is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Приглашение с id={invite_id} не найдено",
        )

    now = datetime.now(UTC)
    invite_status = compute_invite_status(invite, now=now)
    if invite_status == "used":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя отозвать уже использованное приглашение",
        )
    if invite_status == "revoked":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Приглашение уже отозвано",
        )
    if invite_status == "expired":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Срок действия приглашения уже истёк",
        )

    invite.revoked_at = now
    await db.commit()

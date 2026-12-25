from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from src.config import settings
from src.models.account import (
    Account,
    AccountInvite,
    AccountInviteScopeGroup,
    AccountScopeGroup,
    RefreshToken,
    ResponsibilityScope,
    SystemRole,
)
from src.models.control_group import ControlGroup
from src.models.department import Department
from src.models.employee import Employee
from src.routers._helpers import escape_like_pattern
from src.schemas.accounts import (
    AccountCreate,
    AccountInviteCreate,
    AccountInviteCreatedResponse,
    AccountInviteListResponse,
    AccountInviteResponse,
    AccountListResponse,
    AccountResetPasswordRequest,
    AccountUpdate,
    InviteStatus,
    InviteStatusFilter,
)
from src.schemas.auth import AccountResponse
from src.schemas.errors import validation_error_item
from src.services.employees import lock_active_employee_or_error
from src.services.security import generate_invite_token, hash_password, hash_token


def account_to_response(account: Account) -> AccountResponse:
    """Преобразует ORM-модель Account (с загруженными employee и scope_groups) в AccountResponse."""
    employee = account.employee
    return AccountResponse(
        id=account.id,
        employee_id=account.employee_id,
        employee_full_name=employee.full_name if employee is not None else None,
        email=account.email,
        system_role=account.system_role,
        is_active=account.is_active,
        responsibility_scope=account.responsibility_scope,
        scope_department_id=account.scope_department_id,
        scope_group_ids=sorted(item.control_group_id for item in account.scope_groups),
        last_login_at=account.last_login_at,
        created_at=account.created_at,
        updated_at=account.updated_at,
    )


_SCOPE_FIELDS: frozenset[str] = frozenset({"responsibility_scope", "scope_department_id", "scope_group_ids"})


def _scope_validation_error(field: str, message: str) -> HTTPException:
    """Формирует 422-ошибку валидации поля области ответственности."""
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail=[validation_error_item(("body", field), message)],
    )


async def _reload_account(db: AsyncSession, account_id: int) -> Account:
    """Загружает учётную запись с employee и scope_groups для сериализации в ответ."""
    stmt = (
        select(Account)
        .options(joinedload(Account.employee), selectinload(Account.scope_groups))
        .where(Account.id == account_id)
        .execution_options(populate_existing=True)
    )
    return (await db.execute(stmt)).scalar_one()


def _validate_fixed_role_scope(
    *,
    expected_scope: ResponsibilityScope,
    role_label: str,
    fields: set[str],
    requested_scope: ResponsibilityScope | None,
    requested_department_id: int | None,
    requested_group_ids: list[int] | None,
) -> tuple[ResponsibilityScope, int | None, list[int]]:
    """Проверяет фиксированную область ответственности для ролей employee (none) и admin (all)."""
    if "responsibility_scope" in fields and requested_scope != expected_scope:
        raise _scope_validation_error(
            "responsibility_scope",
            f"Для роли «{role_label}» допустима только область ответственности '{expected_scope.value}'",
        )
    if "scope_department_id" in fields and requested_department_id is not None:
        raise _scope_validation_error(
            "scope_department_id",
            f"Для роли «{role_label}» нельзя указывать подразделение области ответственности",
        )
    if "scope_group_ids" in fields and requested_group_ids:
        raise _scope_validation_error(
            "scope_group_ids",
            f"Для роли «{role_label}» нельзя указывать контрольные группы области ответственности",
        )
    return expected_scope, None, []


async def _resolve_scope_for_role(
    db: AsyncSession,
    *,
    target_role: SystemRole,
    fields: set[str],
    requested_scope: ResponsibilityScope | None,
    requested_department_id: int | None,
    requested_group_ids: list[int] | None,
    current_scope: ResponsibilityScope | None = None,
    current_department_id: int | None = None,
    current_group_ids: list[int] | None = None,
) -> tuple[ResponsibilityScope, int | None, list[int]]:
    """Вычисляет и валидирует область ответственности учётной записи или приглашения для целевой роли."""
    if target_role == SystemRole.EMPLOYEE:
        return _validate_fixed_role_scope(
            expected_scope=ResponsibilityScope.NONE,
            role_label="Сотрудник",
            fields=fields,
            requested_scope=requested_scope,
            requested_department_id=requested_department_id,
            requested_group_ids=requested_group_ids,
        )

    if target_role == SystemRole.ADMIN:
        return _validate_fixed_role_scope(
            expected_scope=ResponsibilityScope.ALL,
            role_label="Администратор",
            fields=fields,
            requested_scope=requested_scope,
            requested_department_id=requested_department_id,
            requested_group_ids=requested_group_ids,
        )

    if "responsibility_scope" in fields:
        if requested_scope is None:
            raise _scope_validation_error(
                "responsibility_scope",
                "Поле responsibility_scope не может быть null",
            )
        scope_kind = requested_scope
    else:
        scope_kind = current_scope if current_scope is not None else ResponsibilityScope.NONE

    if scope_kind == ResponsibilityScope.NONE:
        raise _scope_validation_error(
            "responsibility_scope",
            "Нельзя выдать роль «Руководитель» без области ответственности",
        )
    if scope_kind == ResponsibilityScope.ALL:
        return ResponsibilityScope.ALL, None, []

    if scope_kind == ResponsibilityScope.DEPARTMENT:
        if "scope_department_id" in fields:
            department_id = requested_department_id
        else:
            department_id = current_department_id if current_scope == ResponsibilityScope.DEPARTMENT else None
        if department_id is None:
            raise _scope_validation_error(
                "scope_department_id",
                "Выберите подразделение для области ответственности",
            )
        department = (
            await db.execute(select(Department).where(Department.id == department_id).with_for_update(read=True))
        ).scalar_one_or_none()
        if department is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Подразделение с id={department_id} не найдено",
            )
        if not department.is_active:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Подразделение с id={department_id} находится в архиве",
            )
        return ResponsibilityScope.DEPARTMENT, department_id, []

    if "scope_group_ids" in fields:
        group_ids = requested_group_ids or []
    else:
        group_ids = list(current_group_ids or ()) if current_scope == ResponsibilityScope.GROUPS else []
    target_group_ids = sorted(set(group_ids))
    if not target_group_ids:
        raise _scope_validation_error(
            "scope_group_ids",
            "Выберите хотя бы одну контрольную группу для области ответственности",
        )
    groups = (
        (
            await db.execute(
                select(ControlGroup)
                .where(ControlGroup.id.in_(target_group_ids))
                .order_by(ControlGroup.id.asc())
                .with_for_update(read=True)
            )
        )
        .scalars()
        .all()
    )
    found = {group.id: group for group in groups}
    missing_ids = [group_id for group_id in target_group_ids if group_id not in found]
    if missing_ids:
        missing_str = ", ".join(str(group_id) for group_id in missing_ids)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Контрольные группы с id=[{missing_str}] не найдены",
        )
    archived_ids = [group_id for group_id in target_group_ids if not found[group_id].is_active]
    if archived_ids:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Контрольная группа с id={archived_ids[0]} находится в архиве",
        )
    return ResponsibilityScope.GROUPS, None, target_group_ids


def _sync_account_scope_groups(account: Account, target_group_ids: list[int]) -> None:
    """Синхронизирует коллекцию account.scope_groups с целевым списком контрольных групп."""
    target = set(target_group_ids)
    for item in list(account.scope_groups):
        if item.control_group_id not in target:
            account.scope_groups.remove(item)
    existing = {item.control_group_id for item in account.scope_groups}
    for group_id in target_group_ids:
        if group_id not in existing:
            account.scope_groups.append(AccountScopeGroup(control_group_id=group_id))


async def revoke_all_account_refresh_tokens(
    db: AsyncSession,
    account_id: int,
    *,
    revoked_at: datetime | None = None,
) -> int:
    """Отзывает все активные refresh-токены учётной записи (без commit) и возвращает число отозванных."""
    current_time = revoked_at if revoked_at is not None else datetime.now(UTC)
    stmt = (
        update(RefreshToken)
        .where(RefreshToken.account_id == account_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=current_time)
        .returning(RefreshToken.id)
    )
    revoked_ids = (await db.execute(stmt)).scalars().all()
    return len(revoked_ids)


def _build_account_filter_conditions(
    *,
    employee_id: int | None = None,
    system_role: SystemRole | None = None,
    is_active: bool | None = None,
    q: str | None = None,
) -> tuple[list[ColumnElement[bool]], bool]:
    """Формирует SQL-условия фильтрации учётных записей и флаг необходимости outerjoin(Employee)."""
    conditions: list[ColumnElement[bool]] = []
    if employee_id is not None:
        conditions.append(Account.employee_id == employee_id)
    if system_role is not None:
        conditions.append(Account.system_role == system_role)
    if is_active is not None:
        conditions.append(Account.is_active.is_(is_active))

    needs_employee_join = False
    if q is not None:
        normalized_q = q.strip()
        if normalized_q:
            needs_employee_join = True
            pattern = f"%{escape_like_pattern(normalized_q)}%"
            full_name_expr = func.concat_ws(" ", Employee.last_name, Employee.first_name, Employee.middle_name)
            conditions.append(
                or_(
                    Account.email.ilike(pattern, escape="\\"),
                    Employee.last_name.ilike(pattern, escape="\\"),
                    Employee.first_name.ilike(pattern, escape="\\"),
                    Employee.middle_name.ilike(pattern, escape="\\"),
                    full_name_expr.ilike(pattern, escape="\\"),
                )
            )
    return conditions, needs_employee_join


async def list_accounts(
    db: AsyncSession,
    *,
    employee_id: int | None = None,
    system_role: SystemRole | None = None,
    is_active: bool | None = None,
    q: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> AccountListResponse:
    """Возвращает пагинированный список учётных записей с фильтрацией по сотруднику, роли, статусу и поиску."""
    conditions, needs_employee_join = _build_account_filter_conditions(
        employee_id=employee_id,
        system_role=system_role,
        is_active=is_active,
        q=q,
    )

    total_stmt = select(func.count()).select_from(Account)
    if needs_employee_join:
        total_stmt = total_stmt.outerjoin(Employee, Account.employee_id == Employee.id)
    total_stmt = total_stmt.where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    items_stmt = select(Account).options(joinedload(Account.employee), selectinload(Account.scope_groups))
    if needs_employee_join:
        items_stmt = items_stmt.outerjoin(Employee, Account.employee_id == Employee.id)
    items_stmt = (
        items_stmt.where(*conditions).order_by(func.lower(Account.email).asc(), Account.id.asc()).limit(limit).offset(offset)
    )
    accounts = (await db.execute(items_stmt)).scalars().all()
    return AccountListResponse(
        items=[account_to_response(item) for item in accounts],
        total=total,
        limit=limit,
        offset=offset,
    )


async def get_account_detail(db: AsyncSession, account_id: int) -> AccountResponse:
    """Возвращает карточку учётной записи по ID или выбрасывает 404 Not Found."""
    stmt = (
        select(Account).options(joinedload(Account.employee), selectinload(Account.scope_groups)).where(Account.id == account_id)
    )
    account = (await db.execute(stmt)).scalar_one_or_none()
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Учётная запись с id={account_id} не найдена",
        )
    return account_to_response(account)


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
    """Преобразует ORM-модель AccountInvite (с загруженными employee и scope_groups) в AccountInviteResponse."""
    return AccountInviteResponse(
        id=invite.id,
        employee_id=invite.employee_id,
        employee_full_name=invite.employee.full_name,
        employee_email=invite.employee.email,
        system_role=invite.system_role,
        responsibility_scope=invite.responsibility_scope,
        scope_department_id=invite.scope_department_id,
        scope_group_ids=sorted(item.control_group_id for item in invite.scope_groups),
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


async def revoke_pending_invites_for_employee(
    db: AsyncSession,
    employee_id: int,
    *,
    revoked_at: datetime | None = None,
) -> int:
    """Отзывает все неиспользованные и неотозванные приглашения сотрудника (без commit) и возвращает их число."""
    current_time = revoked_at if revoked_at is not None else datetime.now(UTC)
    stmt = (
        update(AccountInvite)
        .where(
            AccountInvite.employee_id == employee_id,
            AccountInvite.used_at.is_(None),
            AccountInvite.revoked_at.is_(None),
        )
        .values(revoked_at=current_time)
        .returning(AccountInvite.id)
    )
    revoked_ids = (await db.execute(stmt)).scalars().all()
    return len(revoked_ids)


async def ensure_email_available(db: AsyncSession, normalized_email: str) -> None:
    """Проверяет отсутствие учётной записи с указанным email (без учёта регистра), иначе 409 Conflict."""
    stmt = select(Account.id).where(func.lower(Account.email) == normalized_email)
    existing_id = (await db.execute(stmt)).scalar_one_or_none()
    if existing_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Учётная запись с email {normalized_email!r} уже существует",
        )


async def create_account(db: AsyncSession, payload: AccountCreate) -> AccountResponse:
    """Создаёт учётную запись напрямую администратором (для сотрудника или технического admin)."""
    now = datetime.now(UTC)
    employee: Employee | None = None

    if payload.employee_id is not None:
        employee = await lock_active_employee_or_error(
            db,
            payload.employee_id,
            inactive_detail=f"Нельзя создать учётную запись для архивного сотрудника id={payload.employee_id}",
        )
        await ensure_employee_has_no_account_conflict(db, employee)
        resolved_email = employee.email.strip().lower()
        if payload.email is not None and str(payload.email) != resolved_email:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body", "email"),
                        "Переданный email должен совпадать с email сотрудника",
                    )
                ],
            )
    else:
        if payload.system_role != SystemRole.ADMIN or payload.email is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body",),
                        "Без employee_id допустимо создание только роли admin с обязательным email",
                    )
                ],
            )
        resolved_email = str(payload.email).strip().lower()
        await ensure_email_available(db, resolved_email)

    target_scope, target_department_id, target_group_ids = await _resolve_scope_for_role(
        db,
        target_role=payload.system_role,
        fields=payload.model_fields_set,
        requested_scope=payload.responsibility_scope,
        requested_department_id=payload.scope_department_id,
        requested_group_ids=payload.scope_group_ids,
    )

    if employee is not None:
        await revoke_pending_invites_for_employee(db, employee.id, revoked_at=now)

    account = Account(
        employee_id=employee.id if employee is not None else None,
        email=resolved_email,
        password_hash=hash_password(payload.password),
        system_role=payload.system_role,
        is_active=True,
        responsibility_scope=target_scope,
        scope_department_id=target_department_id,
        employee=employee,
        scope_groups=[AccountScopeGroup(control_group_id=group_id) for group_id in target_group_ids],
    )
    db.add(account)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if employee is not None:
            await ensure_employee_has_no_account_conflict(db, employee)
        await ensure_email_available(db, resolved_email)
        raise exc
    account = await _reload_account(db, account.id)
    return account_to_response(account)


async def update_account(
    db: AsyncSession,
    account_id: int,
    payload: AccountUpdate,
    *,
    current_account: Account,
) -> AccountResponse:
    """Обновляет системную роль, активность и область ответственности учётной записи."""
    stmt = (
        select(Account)
        .options(joinedload(Account.employee), selectinload(Account.scope_groups))
        .where(Account.id == account_id)
        .with_for_update(of=Account)
    )
    account = (await db.execute(stmt)).scalar_one_or_none()
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Учётная запись с id={account_id} не найдена",
        )

    target_role = payload.system_role if payload.system_role is not None else account.system_role
    target_is_active = payload.is_active if payload.is_active is not None else account.is_active

    if account.id == current_account.id:
        if not target_is_active:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Нельзя заблокировать собственную учётную запись",
            )
        if target_role != SystemRole.ADMIN:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Нельзя понизить системную роль собственной учётной записи",
            )

    if account.employee_id is None and target_role != SystemRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя назначить роль ниже admin учётной записи без привязки к сотруднику",
        )

    if (
        payload.is_active is True
        and account.employee_id is not None
        and (account.employee is None or not account.employee.is_active)
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Нельзя разблокировать учётную запись архивного сотрудника id={account.employee_id}",
        )

    loses_active_admin = (
        account.system_role == SystemRole.ADMIN
        and account.is_active
        and (target_role != SystemRole.ADMIN or not target_is_active)
    )
    if loses_active_admin:
        active_admin_ids = (
            (
                await db.execute(
                    select(Account.id)
                    .where(Account.system_role == SystemRole.ADMIN, Account.is_active.is_(True))
                    .with_for_update()
                )
            )
            .scalars()
            .all()
        )
        if len(active_admin_ids) <= 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Нельзя заблокировать или понизить последнего активного администратора",
            )

    scope_touched = any(field in payload.model_fields_set for field in _SCOPE_FIELDS)
    if target_role == account.system_role and not scope_touched:
        target_scope = account.responsibility_scope
        target_department_id = account.scope_department_id
        target_group_ids = sorted(item.control_group_id for item in account.scope_groups)
    else:
        target_scope, target_department_id, target_group_ids = await _resolve_scope_for_role(
            db,
            target_role=target_role,
            fields=payload.model_fields_set,
            requested_scope=payload.responsibility_scope,
            requested_department_id=payload.scope_department_id,
            requested_group_ids=payload.scope_group_ids,
            current_scope=account.responsibility_scope,
            current_department_id=account.scope_department_id,
            current_group_ids=sorted(item.control_group_id for item in account.scope_groups),
        )

    account.system_role = target_role
    account.is_active = target_is_active
    account.responsibility_scope = target_scope
    account.scope_department_id = target_department_id
    _sync_account_scope_groups(account, target_group_ids)
    if not target_is_active:
        await revoke_all_account_refresh_tokens(db, account.id)

    await db.commit()
    account = await _reload_account(db, account.id)
    return account_to_response(account)


async def reset_account_password(
    db: AsyncSession,
    account_id: int,
    payload: AccountResetPasswordRequest,
) -> None:
    """Устанавливает новый пароль учётной записи и отзывает все её активные refresh-токены."""
    stmt = select(Account).where(Account.id == account_id).with_for_update()
    account = (await db.execute(stmt)).scalar_one_or_none()
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Учётная запись с id={account_id} не найдена",
        )
    account.password_hash = hash_password(payload.new_password)
    await revoke_all_account_refresh_tokens(db, account.id)
    await db.commit()


async def deactivate_account_and_invites_for_employee(db: AsyncSession, employee_id: int) -> bool:
    """Блокирует привязанную УЗ, отзывает её refresh-токены и pending-инвайты сотрудника (без commit)."""
    now = datetime.now(UTC)
    with db.no_autoflush:
        stmt = select(Account).where(Account.employee_id == employee_id).with_for_update()
        account = (await db.execute(stmt)).scalar_one_or_none()

        changed = False
        if account is not None:
            if account.is_active:
                account.is_active = False
                changed = True
            if await revoke_all_account_refresh_tokens(db, account.id, revoked_at=now) > 0:
                changed = True

        if await revoke_pending_invites_for_employee(db, employee_id, revoked_at=now) > 0:
            changed = True
    return changed


async def sync_linked_account_email(db: AsyncSession, employee_id: int, new_email: str) -> int | None:
    """Синхронизирует email связанной учётной записи (без commit) и возвращает её ID при наличии."""
    with db.no_autoflush:
        stmt = select(Account).where(Account.employee_id == employee_id).with_for_update()
        account = (await db.execute(stmt)).scalar_one_or_none()
        if account is None:
            return None
        account.email = new_email.strip().lower()
        return account.id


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

    target_scope, target_department_id, target_group_ids = await _resolve_scope_for_role(
        db,
        target_role=payload.system_role,
        fields=payload.model_fields_set,
        requested_scope=payload.responsibility_scope,
        requested_department_id=payload.scope_department_id,
        requested_group_ids=payload.scope_group_ids,
    )

    now = datetime.now(UTC)
    await revoke_pending_invites_for_employee(db, employee.id, revoked_at=now)

    raw_token = generate_invite_token()
    invite = AccountInvite(
        employee_id=employee.id,
        system_role=payload.system_role,
        responsibility_scope=target_scope,
        scope_department_id=target_department_id,
        token_hash=hash_token(raw_token),
        created_by_account_id=created_by.id,
        expires_at=now + timedelta(hours=settings.invite_token_expire_hours),
        employee=employee,
        scope_groups=[AccountInviteScopeGroup(control_group_id=group_id) for group_id in target_group_ids],
    )
    db.add(invite)
    await db.commit()
    await db.refresh(invite, attribute_names=["created_at", "scope_groups"])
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
        .options(joinedload(AccountInvite.employee), selectinload(AccountInvite.scope_groups))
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

from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import ColumnElement, exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.routers._helpers import (
    commit_or_conflict,
    ensure_patch_fields_not_null,
    group_roles_by_parent,
)
from src.schemas.common import EntityStatusFilter
from src.schemas.employee import (
    EmployeeCreate,
    EmployeeDetailResponse,
    EmployeeGroupAssignmentResponse,
    EmployeeListResponse,
    EmployeePublicDetailResponse,
    EmployeePublicResponse,
    EmployeeResponse,
    EmployeeUpdate,
    ResponsibleManagersResponse,
)
from src.services.accounts import deactivate_account_and_invites_for_employee, sync_linked_account_email
from src.services.departments import resolve_employee_department
from src.services.employees import (
    EMPLOYEE_ORDER_BY,
    build_employee_filter_conditions,
    get_employee_or_404,
    lock_employee_or_404,
)
from src.services.notifications import reconcile_collision_notifications
from src.services.positions import resolve_employee_position
from src.services.scope import (
    employee_id_in_set_condition,
    ensure_employee_in_strict_scope,
    ensure_employee_visible_in_directory,
    ensure_group_in_scope,
    get_responsible_managers_response,
    resolve_access_scope,
)
from src.services.vacation_requests import cancel_pending_requests_for_employee

router = APIRouter(prefix="/api/v1/employees", tags=["employees"])


async def _commit_employee_or_conflict(
    db: AsyncSession,
    employee: Employee,
    *,
    before_commit: Callable[[], Awaitable[None]] | None = None,
    linked_account_id: int | None = None,
) -> EmployeeResponse:
    """Фиксирует изменения сотрудника и преобразует конфликт уникальности email/tab_number (включая accounts) в 409."""
    conflict_checks: list[tuple[ColumnElement[bool], str]] = [
        (
            func.lower(Employee.email) == employee.email.lower(),
            f"Сотрудник с email {employee.email!r} уже существует",
        ),
    ]
    if employee.tab_number is not None:
        conflict_checks.append(
            (
                func.lower(Employee.tab_number) == employee.tab_number.lower(),
                f"Сотрудник с табельным номером {employee.tab_number!r} уже существует",
            )
        )
    normalized_email = employee.email.strip().lower()
    try:
        saved = await commit_or_conflict(
            db,
            employee,
            id_column=Employee.id,
            conflict_checks=conflict_checks,
            before_commit=before_commit,
        )
    except IntegrityError as exc:
        if linked_account_id is not None:
            account_conflict = (
                await db.execute(
                    select(Account.id)
                    .where(func.lower(Account.email) == normalized_email, Account.id != linked_account_id)
                    .limit(1)
                )
            ).scalar_one_or_none()
            if account_conflict is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Учётная запись с email {normalized_email!r} уже существует",
                ) from exc
        raise
    return EmployeeResponse.model_validate(saved)


@router.get("", response_model=EmployeeListResponse)
async def list_employees(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    department: Annotated[str | None, Query()] = None,
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    role_id: Annotated[int | None, Query(ge=1)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EmployeeListResponse:
    """Возвращает пагинированный список сотрудников с учётом области ответственности и приватности employee."""
    scope = await resolve_access_scope(db, current_account)
    if control_group_id is not None:
        ensure_group_in_scope(scope, control_group_id)

    conditions = build_employee_filter_conditions(
        status_filter,
        q,
        department=department,
        hr_search_employee_id=scope.own_employee_id,
        restrict_hr_search=scope.is_employee,
    )
    scope_condition = employee_id_in_set_condition(Employee.id, scope.colleague_employee_ids)
    if scope_condition is not None:
        conditions.append(scope_condition)

    if control_group_id is not None or role_id is not None:
        assignment_conditions: list[ColumnElement[bool]] = [
            GroupRoleAssignment.employee_id == Employee.id,
        ]
        if control_group_id is not None:
            assignment_conditions.append(GroupRoleAssignment.control_group_id == control_group_id)
        if role_id is not None:
            assignment_conditions.append(GroupRoleAssignment.role_id == role_id)
        conditions.append(exists(select(1).where(*assignment_conditions)))

    total_stmt = select(func.count()).select_from(Employee).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    items_stmt = select(Employee).where(*conditions).order_by(*EMPLOYEE_ORDER_BY).limit(limit).offset(offset)
    employees = (await db.execute(items_stmt)).scalars().all()
    items: list[EmployeeResponse | EmployeePublicResponse] = [
        (
            EmployeeResponse.model_validate(item)
            if not scope.is_employee or item.id == scope.own_employee_id
            else EmployeePublicResponse.model_validate(item)
        )
        for item in employees
    ]
    return EmployeeListResponse(items=items, total=total, limit=limit, offset=offset)


@router.get("/{employee_id}", response_model=EmployeeDetailResponse | EmployeePublicDetailResponse)
async def get_employee(
    employee_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    include_archived: Annotated[bool, Query()] = False,
) -> EmployeeDetailResponse | EmployeePublicDetailResponse:
    """Возвращает детальную карточку сотрудника (усечённую для коллег роли employee)."""
    employee = await get_employee_or_404(db, employee_id)
    scope = await resolve_access_scope(db, current_account)
    ensure_employee_visible_in_directory(scope, employee_id)

    group_conditions: list[ColumnElement[bool]] = [GroupRoleAssignment.employee_id == employee_id]
    group_scope_cond = employee_id_in_set_condition(ControlGroup.id, scope.group_ids)
    if group_scope_cond is not None:
        group_conditions.append(group_scope_cond)
    if not include_archived:
        group_conditions.append(ControlGroup.is_active.is_(True))

    stmt = (
        select(ControlGroup, Role)
        .join(GroupRoleAssignment, GroupRoleAssignment.control_group_id == ControlGroup.id)
        .join(Role, Role.id == GroupRoleAssignment.role_id)
        .where(*group_conditions)
        .order_by(
            func.lower(ControlGroup.name).asc(),
            ControlGroup.id.asc(),
            func.lower(Role.name).asc(),
            Role.id.asc(),
        )
    )
    rows = (await db.execute(stmt)).all()

    control_groups = [
        EmployeeGroupAssignmentResponse(
            control_group_id=group.id,
            control_group_name=group.name,
            control_group_is_active=group.is_active,
            roles=roles,
        )
        for group, roles in group_roles_by_parent(rows)
    ]

    if not scope.is_employee or employee.id == scope.own_employee_id:
        base = EmployeeResponse.model_validate(employee)
        return EmployeeDetailResponse(**base.model_dump(), control_groups=control_groups)
    public_base = EmployeePublicResponse.model_validate(employee)
    return EmployeePublicDetailResponse(**public_base.model_dump(), control_groups=control_groups)


@router.get("/{employee_id}/responsible-managers", response_model=ResponsibleManagersResponse)
async def get_employee_responsible_managers(
    employee_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ResponsibleManagersResponse:
    """Возвращает динамически вычисленных ответственных руководителей сотрудника (groups -> department -> all -> admin)."""
    scope = await resolve_access_scope(db, current_account)
    if scope.is_employee:
        ensure_employee_in_strict_scope(scope, employee_id)
    else:
        await get_employee_or_404(db, employee_id)
        ensure_employee_in_strict_scope(scope, employee_id)
    return await get_responsible_managers_response(db, employee_id, viewer=current_account)


@router.post(
    "",
    response_model=EmployeeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def create_employee(
    payload: EmployeeCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeResponse:
    """Создаёт нового сотрудника в справочнике."""
    dept_id: int | None = None
    dept_name: str | None = None
    if "department_id" in payload.model_fields_set or "department" in payload.model_fields_set:
        dept_id, dept_name = await resolve_employee_department(
            db,
            department_id_provided="department_id" in payload.model_fields_set,
            department_id=payload.department_id,
            department_name_provided="department" in payload.model_fields_set,
            department_name=payload.department,
        )

    pos_id: int | None = None
    pos_name: str | None = None
    if "position_id" in payload.model_fields_set or "position" in payload.model_fields_set:
        pos_id, pos_name = await resolve_employee_position(
            db,
            position_id_provided="position_id" in payload.model_fields_set,
            position_id=payload.position_id,
            position_name_provided="position" in payload.model_fields_set,
            position_name=payload.position,
        )

    employee = Employee(
        last_name=payload.last_name,
        first_name=payload.first_name,
        middle_name=payload.middle_name,
        email=str(payload.email),
        tab_number=payload.tab_number,
        department_id=dept_id,
        department=dept_name,
        position_id=pos_id,
        position=pos_name,
        annual_vacation_days=payload.annual_vacation_days,
    )
    db.add(employee)
    return await _commit_employee_or_conflict(db, employee)


@router.patch(
    "/{employee_id}",
    response_model=EmployeeResponse,
)
async def update_employee(
    employee_id: Annotated[int, Path(ge=1)],
    payload: EmployeeUpdate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeResponse:
    """Частично обновляет данные сотрудника или изменяет статус активности."""
    employee = await lock_employee_or_404(db, employee_id)
    ensure_patch_fields_not_null(payload, ("last_name", "first_name", "email", "is_active", "annual_vacation_days"))

    department_id_provided = "department_id" in payload.model_fields_set
    department_name_provided = "department" in payload.model_fields_set
    resolved_department: tuple[int | None, str | None] | None = None
    if department_id_provided or department_name_provided:
        resolved_department = await resolve_employee_department(
            db,
            department_id_provided=department_id_provided,
            department_id=payload.department_id,
            department_name_provided=department_name_provided,
            department_name=payload.department,
        )

    position_id_provided = "position_id" in payload.model_fields_set
    position_name_provided = "position" in payload.model_fields_set
    resolved_position: tuple[int | None, str | None] | None = None
    if position_id_provided or position_name_provided:
        resolved_position = await resolve_employee_position(
            db,
            position_id_provided=position_id_provided,
            position_id=payload.position_id,
            position_name_provided=position_name_provided,
            position_name=payload.position,
        )

    target_is_active = payload.is_active if payload.is_active is not None else employee.is_active
    if not target_is_active:
        await cancel_pending_requests_for_employee(db, employee.id, actor_account_id=current_account.id)
        await deactivate_account_and_invites_for_employee(db, employee.id)

    if payload.last_name is not None:
        employee.last_name = payload.last_name
    if payload.first_name is not None:
        employee.first_name = payload.first_name
    if "middle_name" in payload.model_fields_set:
        employee.middle_name = payload.middle_name
    if "tab_number" in payload.model_fields_set:
        employee.tab_number = payload.tab_number
    if resolved_department is not None:
        employee.department_id, employee.department = resolved_department
    if resolved_position is not None:
        employee.position_id, employee.position = resolved_position
    linked_account_id: int | None = None
    if payload.email is not None:
        employee.email = str(payload.email)
        linked_account_id = await sync_linked_account_email(db, employee.id, employee.email)
    if payload.is_active is not None:
        employee.is_active = payload.is_active
    if payload.annual_vacation_days is not None:
        employee.annual_vacation_days = payload.annual_vacation_days

    async def _reconcile_employee() -> None:
        await reconcile_collision_notifications(db, employee_id=employee.id)

    before_commit = _reconcile_employee if payload.is_active is not None else None
    return await _commit_employee_or_conflict(
        db,
        employee,
        before_commit=before_commit,
        linked_account_id=linked_account_id,
    )


@router.delete(
    "/{employee_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def archive_employee(
    employee_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Мягко архивирует сотрудника (is_active = false) с автоотменой pending-заявок и блокировкой УЗ/инвайтов."""
    employee = await lock_employee_or_404(db, employee_id)
    was_active = employee.is_active
    if was_active:
        employee.is_active = False
    cancelled_count = await cancel_pending_requests_for_employee(db, employee.id, actor_account_id=current_account.id)
    account_or_invites_changed = await deactivate_account_and_invites_for_employee(db, employee.id)
    if was_active:
        await reconcile_collision_notifications(db, employee_id=employee.id)
    if was_active or cancelled_count > 0 or account_or_invites_changed:
        await db.commit()

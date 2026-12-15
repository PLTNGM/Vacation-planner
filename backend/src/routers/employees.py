from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import ColumnElement, exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.routers._helpers import (
    ensure_patch_fields_not_null,
    group_roles_by_parent,
)
from src.schemas.common import EntityStatusFilter
from src.schemas.employee import (
    EmployeeCreate,
    EmployeeDetailResponse,
    EmployeeGroupAssignmentResponse,
    EmployeeListResponse,
    EmployeeResponse,
    EmployeeUpdate,
)
from src.services.employees import (
    EMPLOYEE_ORDER_BY,
    build_employee_filter_conditions,
    get_employee_or_404,
    lock_employee_or_404,
)
from src.services.notifications import reconcile_collision_notifications
from src.services.vacation_requests import cancel_pending_requests_for_employee

router = APIRouter(prefix="/api/v1/employees", tags=["employees"])


async def _commit_employee_or_conflict(
    db: AsyncSession,
    employee: Employee,
    *,
    before_commit: Callable[[], Awaitable[None]] | None = None,
) -> EmployeeResponse:
    """Фиксирует изменения сотрудника и преобразует конфликт уникальности email или tab_number в 409 Conflict."""
    exclude_id = employee.id
    email_value = employee.email
    tab_number_value = employee.tab_number
    try:
        if before_commit is not None:
            await before_commit()
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        conflict_checks: list[tuple[ColumnElement[bool], str]] = [
            (
                func.lower(Employee.email) == email_value.lower(),
                f"Сотрудник с email {email_value!r} уже существует",
            ),
        ]
        if tab_number_value is not None:
            conflict_checks.append(
                (
                    func.lower(Employee.tab_number) == tab_number_value.lower(),
                    f"Сотрудник с табельным номером {tab_number_value!r} уже существует",
                )
            )
        for condition, conflict_detail in conflict_checks:
            stmt = select(Employee.id).where(condition)
            if exclude_id is not None:
                stmt = stmt.where(Employee.id != exclude_id)
            if (await db.execute(stmt.limit(1))).scalar_one_or_none() is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=conflict_detail,
                ) from exc
        raise
    await db.refresh(employee)
    return EmployeeResponse.model_validate(employee)


@router.get("", response_model=EmployeeListResponse)
async def list_employees(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    department: Annotated[str | None, Query()] = None,
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    role_id: Annotated[int | None, Query(ge=1)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EmployeeListResponse:
    """Возвращает пагинированный список сотрудников с фильтрацией по статусу, подразделению, поиску, группе и роли."""
    conditions = build_employee_filter_conditions(status_filter, q, department=department)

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
    return EmployeeListResponse(
        items=[EmployeeResponse.model_validate(item) for item in employees],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{employee_id}", response_model=EmployeeDetailResponse)
async def get_employee(
    employee_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
    include_archived: Annotated[bool, Query()] = False,
) -> EmployeeDetailResponse:
    """Возвращает детальную карточку сотрудника по ID с перечнем контрольных групп и ролей."""
    employee = await get_employee_or_404(db, employee_id)

    stmt = (
        select(ControlGroup, Role)
        .join(GroupRoleAssignment, GroupRoleAssignment.control_group_id == ControlGroup.id)
        .join(Role, Role.id == GroupRoleAssignment.role_id)
        .where(GroupRoleAssignment.employee_id == employee_id)
    )
    if not include_archived:
        stmt = stmt.where(ControlGroup.is_active.is_(True))
    stmt = stmt.order_by(
        func.lower(ControlGroup.name).asc(),
        ControlGroup.id.asc(),
        func.lower(Role.name).asc(),
        Role.id.asc(),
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

    base = EmployeeResponse.model_validate(employee)
    return EmployeeDetailResponse(**base.model_dump(), control_groups=control_groups)


@router.post("", response_model=EmployeeResponse, status_code=status.HTTP_201_CREATED)
async def create_employee(
    payload: EmployeeCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeResponse:
    """Создаёт нового сотрудника в справочнике."""
    employee = Employee(
        last_name=payload.last_name,
        first_name=payload.first_name,
        middle_name=payload.middle_name,
        email=str(payload.email),
        tab_number=payload.tab_number,
        department=payload.department,
        position=payload.position,
        annual_vacation_days=payload.annual_vacation_days,
    )
    db.add(employee)
    return await _commit_employee_or_conflict(db, employee)


@router.patch("/{employee_id}", response_model=EmployeeResponse)
async def update_employee(
    employee_id: Annotated[int, Path(ge=1)],
    payload: EmployeeUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeResponse:
    """Частично обновляет данные сотрудника или изменяет статус активности."""
    employee = await lock_employee_or_404(db, employee_id)
    ensure_patch_fields_not_null(payload, ("last_name", "first_name", "email", "is_active", "annual_vacation_days"))

    target_is_active = payload.is_active if payload.is_active is not None else employee.is_active
    if not target_is_active:
        await cancel_pending_requests_for_employee(db, employee.id)

    if payload.last_name is not None:
        employee.last_name = payload.last_name
    if payload.first_name is not None:
        employee.first_name = payload.first_name
    if "middle_name" in payload.model_fields_set:
        employee.middle_name = payload.middle_name
    if "tab_number" in payload.model_fields_set:
        employee.tab_number = payload.tab_number
    if "department" in payload.model_fields_set:
        employee.department = payload.department
    if "position" in payload.model_fields_set:
        employee.position = payload.position
    if payload.email is not None:
        employee.email = str(payload.email)
    if payload.is_active is not None:
        employee.is_active = payload.is_active
    if payload.annual_vacation_days is not None:
        employee.annual_vacation_days = payload.annual_vacation_days

    async def _reconcile_employee() -> None:
        await reconcile_collision_notifications(db, employee_id=employee.id)

    before_commit = _reconcile_employee if payload.is_active is not None else None
    return await _commit_employee_or_conflict(db, employee, before_commit=before_commit)


@router.delete("/{employee_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_employee(
    employee_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Мягко архивирует сотрудника (is_active = false) с автоотменой pending-заявок, идемпотентно возвращая 204."""
    employee = await lock_employee_or_404(db, employee_id)
    was_active = employee.is_active
    if was_active:
        employee.is_active = False
    cancelled_count = await cancel_pending_requests_for_employee(db, employee.id)
    if was_active:
        await reconcile_collision_notifications(db, employee_id=employee.id)
    if was_active or cancelled_count > 0:
        await db.commit()

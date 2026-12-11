from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status
from sqlalchemy import ColumnElement, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.routers._helpers import (
    commit_or_conflict,
    ensure_patch_fields_not_null,
    escape_like_pattern,
    get_entity_or_404,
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
from src.services.vacation_balances import lock_employee_or_404
from src.services.vacation_requests import cancel_pending_requests_for_employee

router = APIRouter(prefix="/api/v1/employees", tags=["employees"])

EMPLOYEE_ORDER_BY = (
    Employee.last_name.asc(),
    Employee.first_name.asc(),
    func.coalesce(Employee.middle_name, "").asc(),
    Employee.id.asc(),
)


def build_employee_filter_conditions(
    status_filter: EntityStatusFilter,
    q: str | None,
) -> list[ColumnElement[bool]]:
    """Формирует SQL-условия фильтрации сотрудников по статусу активности и строке поиска q."""
    conditions: list[ColumnElement[bool]] = []
    if status_filter == "active":
        conditions.append(Employee.is_active.is_(True))
    elif status_filter == "archived":
        conditions.append(Employee.is_active.is_(False))

    if q is not None:
        normalized_q = q.strip()
        if normalized_q:
            pattern = f"%{escape_like_pattern(normalized_q)}%"
            full_name_expr = func.concat_ws(" ", Employee.last_name, Employee.first_name, Employee.middle_name)
            conditions.append(
                or_(
                    Employee.last_name.ilike(pattern, escape="\\"),
                    Employee.first_name.ilike(pattern, escape="\\"),
                    Employee.middle_name.ilike(pattern, escape="\\"),
                    Employee.email.ilike(pattern, escape="\\"),
                    full_name_expr.ilike(pattern, escape="\\"),
                )
            )
    return conditions


async def get_employee_or_404(db: AsyncSession, employee_id: int) -> Employee:
    """Возвращает сотрудника по ID или выбрасывает 404 Not Found."""
    return await get_entity_or_404(db, Employee, employee_id, f"Сотрудник с id={employee_id} не найден")


async def _commit_employee_or_conflict(db: AsyncSession, employee: Employee) -> EmployeeResponse:
    """Фиксирует изменения сотрудника и преобразует конфликт уникальности email в 409 Conflict."""
    saved = await commit_or_conflict(
        db,
        employee,
        id_column=Employee.id,
        unique_column=Employee.email,
        unique_value=employee.email,
        conflict_detail=f"Сотрудник с email {employee.email!r} уже существует",
    )
    return EmployeeResponse.model_validate(saved)


@router.get("", response_model=EmployeeListResponse)
async def list_employees(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    role_id: Annotated[int | None, Query(ge=1)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EmployeeListResponse:
    """Возвращает пагинированный список сотрудников с фильтрацией по статусу, поиску, группе и роли."""
    conditions = build_employee_filter_conditions(status_filter, q)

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
    employee = await get_employee_or_404(db, employee_id)
    ensure_patch_fields_not_null(payload, ("last_name", "first_name", "email", "is_active", "annual_vacation_days"))

    if payload.last_name is not None:
        employee.last_name = payload.last_name
    if payload.first_name is not None:
        employee.first_name = payload.first_name
    if "middle_name" in payload.model_fields_set:
        employee.middle_name = payload.middle_name
    if payload.email is not None:
        employee.email = str(payload.email)
    if payload.is_active is not None:
        employee.is_active = payload.is_active
    if payload.annual_vacation_days is not None:
        employee.annual_vacation_days = payload.annual_vacation_days

    return await _commit_employee_or_conflict(db, employee)


@router.delete("/{employee_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_employee(
    employee_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Мягко архивирует сотрудника (is_active = false) с автоотменой pending-заявок, идемпотентно возвращая 204."""
    employee = await lock_employee_or_404(db, employee_id)
    if employee.is_active:
        employee.is_active = False
        await cancel_pending_requests_for_employee(db, employee.id)
        await db.commit()

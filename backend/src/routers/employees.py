from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import ColumnElement, exists, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.schemas.employee import (
    EmployeeCreate,
    EmployeeDetailResponse,
    EmployeeGroupAssignmentResponse,
    EmployeeListResponse,
    EmployeeResponse,
    EmployeeUpdate,
    EntityStatusFilter,
)
from src.schemas.errors import ValidationErrorItem, validation_error_item
from src.schemas.role import RoleBriefResponse

router = APIRouter(prefix="/api/v1/employees", tags=["employees"])


def _escape_like_pattern(value: str) -> str:
    """Экранирует спецсимволы LIKE/ILIKE для безопасного поиска подстроки."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def _get_employee_or_404(db: AsyncSession, employee_id: int) -> Employee:
    """Возвращает сотрудника по ID или выбрасывает 404 Not Found."""
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Сотрудник с id={employee_id} не найден",
        )
    return employee


async def _commit_employee_or_conflict(db: AsyncSession, employee: Employee) -> EmployeeResponse:
    """Фиксирует изменения сотрудника и преобразует конфликт уникальности email в 409 Conflict."""
    email = employee.email
    exclude_id: int | None = employee.id
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        stmt = select(Employee.id).where(func.lower(Employee.email) == email.lower())
        if exclude_id is not None:
            stmt = stmt.where(Employee.id != exclude_id)
        conflict_id = (await db.execute(stmt.limit(1))).scalar_one_or_none()
        if conflict_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Сотрудник с email {email!r} уже существует",
            ) from exc
        raise
    await db.refresh(employee)
    return EmployeeResponse.model_validate(employee)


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
    conditions: list[ColumnElement[bool]] = []
    if status_filter == "active":
        conditions.append(Employee.is_active.is_(True))
    elif status_filter == "archived":
        conditions.append(Employee.is_active.is_(False))

    if control_group_id is not None or role_id is not None:
        assignment_conditions: list[ColumnElement[bool]] = [
            GroupRoleAssignment.employee_id == Employee.id,
        ]
        if control_group_id is not None:
            assignment_conditions.append(GroupRoleAssignment.control_group_id == control_group_id)
        if role_id is not None:
            assignment_conditions.append(GroupRoleAssignment.role_id == role_id)
        conditions.append(exists(select(1).where(*assignment_conditions)))

    if q is not None:
        normalized_q = q.strip()
        if normalized_q:
            pattern = f"%{_escape_like_pattern(normalized_q)}%"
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

    total_stmt = select(func.count()).select_from(Employee).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    items_stmt = (
        select(Employee)
        .where(*conditions)
        .order_by(
            Employee.last_name.asc(),
            Employee.first_name.asc(),
            func.coalesce(Employee.middle_name, "").asc(),
            Employee.id.asc(),
        )
        .limit(limit)
        .offset(offset)
    )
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
    employee = await _get_employee_or_404(db, employee_id)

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

    groups_by_id: dict[int, ControlGroup] = {}
    roles_by_group_id: dict[int, list[RoleBriefResponse]] = {}
    for group, role in rows:
        if group.id not in groups_by_id:
            groups_by_id[group.id] = group
            roles_by_group_id[group.id] = []
        roles_by_group_id[group.id].append(RoleBriefResponse.model_validate(role))

    control_groups = [
        EmployeeGroupAssignmentResponse(
            control_group_id=group.id,
            control_group_name=group.name,
            control_group_is_active=group.is_active,
            roles=roles_by_group_id[group.id],
        )
        for group in groups_by_id.values()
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
    )
    db.add(employee)
    return await _commit_employee_or_conflict(db, employee)


_REQUIRED_PATCH_FIELDS: tuple[str, ...] = ("last_name", "first_name", "email", "is_active")


@router.patch("/{employee_id}", response_model=EmployeeResponse)
async def update_employee(
    employee_id: Annotated[int, Path(ge=1)],
    payload: EmployeeUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeResponse:
    """Частично обновляет данные сотрудника или изменяет статус активности."""
    employee = await _get_employee_or_404(db, employee_id)
    fields = payload.model_fields_set

    errors: list[ValidationErrorItem] = [
        validation_error_item(("body", field_name), f"Поле {field_name} не может быть null")
        for field_name in _REQUIRED_PATCH_FIELDS
        if field_name in fields and getattr(payload, field_name) is None
    ]
    if errors:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=errors)

    if payload.last_name is not None:
        employee.last_name = payload.last_name
    if payload.first_name is not None:
        employee.first_name = payload.first_name
    if "middle_name" in fields:
        employee.middle_name = payload.middle_name
    if payload.email is not None:
        employee.email = str(payload.email)
    if payload.is_active is not None:
        employee.is_active = payload.is_active

    return await _commit_employee_or_conflict(db, employee)


@router.delete("/{employee_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_employee(
    employee_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Мягко архивирует сотрудника (is_active = false), идемпотентно возвращая 204."""
    employee = await _get_employee_or_404(db, employee_id)
    if employee.is_active:
        employee.is_active = False
        await db.commit()

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import ColumnElement, case, delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.schemas.control_group import (
    ControlGroupCreate,
    ControlGroupDetailResponse,
    ControlGroupListItemResponse,
    ControlGroupListResponse,
    ControlGroupMemberResponse,
    ControlGroupResponse,
    ControlGroupUpdate,
    EntityStatusFilter,
    MemberRolesUpdate,
    RoleCoverageSummaryResponse,
)
from src.schemas.errors import validation_error_item
from src.schemas.role import RoleBriefResponse

router = APIRouter(prefix="/api/v1/control-groups", tags=["control-groups"])

DEFAULT_PAGE_LIMIT = 50
MAX_PAGE_LIMIT = 200


def _escape_ilike(pattern: str) -> str:
    """Экранирует спецсимволы LIKE/ILIKE (\\, %, _) для безопасного поиска подстроки."""
    return pattern.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def _get_control_group_or_404(db: AsyncSession, group_id: int) -> ControlGroup:
    """Возвращает контрольную группу по ID или выбрасывает 404 Not Found."""
    group = await db.get(ControlGroup, group_id)
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Контрольная группа с id={group_id} не найдена",
        )
    return group


async def _get_employee_or_404(db: AsyncSession, employee_id: int) -> Employee:
    """Возвращает сотрудника по ID или выбрасывает 404 Not Found."""
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Сотрудник с id={employee_id} не найден",
        )
    return employee


async def _commit_control_group_or_conflict(db: AsyncSession, group: ControlGroup) -> ControlGroupResponse:
    """Фиксирует изменения контрольной группы и преобразует конфликт уникальности имени в 409 Conflict."""
    name = group.name
    exclude_id: int | None = group.id
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        stmt = select(ControlGroup.id).where(func.lower(ControlGroup.name) == name.lower())
        if exclude_id is not None:
            stmt = stmt.where(ControlGroup.id != exclude_id)
        conflict_id = (await db.execute(stmt.limit(1))).scalar_one_or_none()
        if conflict_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Контрольная группа с названием {name!r} уже существует",
            ) from exc
        raise
    await db.refresh(group)
    return ControlGroupResponse.model_validate(group)


@router.get("", response_model=ControlGroupListResponse)
async def list_control_groups(
    db: Annotated[AsyncSession, Depends(get_db)],
    group_status: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_LIMIT)] = DEFAULT_PAGE_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ControlGroupListResponse:
    """Возвращает пагинированный список контрольных групп с фильтрацией по статусу и названию."""
    conditions: list[ColumnElement[bool]] = []
    if group_status == "active":
        conditions.append(ControlGroup.is_active.is_(True))
    elif group_status == "archived":
        conditions.append(ControlGroup.is_active.is_(False))

    if q is not None:
        search = q.strip()
        if search:
            conditions.append(ControlGroup.name.ilike(f"%{_escape_ilike(search)}%", escape="\\"))

    total_stmt = select(func.count(ControlGroup.id)).where(*conditions)
    total = (await db.execute(total_stmt)).scalar_one()

    items_stmt = (
        select(ControlGroup)
        .where(*conditions)
        .order_by(func.lower(ControlGroup.name).asc(), ControlGroup.id.asc())
        .limit(limit)
        .offset(offset)
    )
    groups = (await db.execute(items_stmt)).scalars().all()
    counts_by_group: dict[int, int] = {}
    if groups:
        group_ids = [group.id for group in groups]
        counts_stmt = (
            select(
                GroupRoleAssignment.control_group_id,
                func.count(func.distinct(GroupRoleAssignment.employee_id)),
            )
            .join(Employee, Employee.id == GroupRoleAssignment.employee_id)
            .where(
                GroupRoleAssignment.control_group_id.in_(group_ids),
                Employee.is_active.is_(True),
            )
            .group_by(GroupRoleAssignment.control_group_id)
        )
        counts_by_group = {int(group_id): int(active_count) for group_id, active_count in (await db.execute(counts_stmt)).all()}

    items = [
        ControlGroupListItemResponse(
            id=group.id,
            name=group.name,
            description=group.description,
            is_active=group.is_active,
            created_at=group.created_at,
            updated_at=group.updated_at,
            active_members_count=counts_by_group.get(group.id, 0),
        )
        for group in groups
    ]
    return ControlGroupListResponse(items=items, total=total, limit=limit, offset=offset)


@router.get("/{group_id}", response_model=ControlGroupDetailResponse)
async def get_control_group(
    group_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
    include_archived: Annotated[bool, Query()] = False,
) -> ControlGroupDetailResponse:
    """Возвращает детальную карточку контрольной группы с участниками и ролевой сводкой."""
    group = await _get_control_group_or_404(db, group_id)

    members_stmt = (
        select(Employee, Role)
        .join(GroupRoleAssignment, GroupRoleAssignment.employee_id == Employee.id)
        .join(Role, Role.id == GroupRoleAssignment.role_id)
        .where(GroupRoleAssignment.control_group_id == group_id)
    )
    if not include_archived:
        members_stmt = members_stmt.where(Employee.is_active.is_(True))
    members_stmt = members_stmt.order_by(
        Employee.last_name.asc(),
        Employee.first_name.asc(),
        func.coalesce(Employee.middle_name, "").asc(),
        Employee.id.asc(),
        func.lower(Role.name).asc(),
        Role.id.asc(),
    )
    member_rows = (await db.execute(members_stmt)).all()

    roles_by_employee_id: dict[int, list[RoleBriefResponse]] = {}
    employees_by_id: dict[int, Employee] = {}
    for employee, role in member_rows:
        if employee.id not in employees_by_id:
            employees_by_id[employee.id] = employee
            roles_by_employee_id[employee.id] = []
        roles_by_employee_id[employee.id].append(RoleBriefResponse.model_validate(role))

    members = [
        ControlGroupMemberResponse(
            employee_id=emp.id,
            last_name=emp.last_name,
            first_name=emp.first_name,
            middle_name=emp.middle_name,
            full_name=emp.full_name,
            email=emp.email,
            is_active=emp.is_active,
            roles=roles_by_employee_id[emp.id],
        )
        for emp in employees_by_id.values()
    ]

    summary_stmt = (
        select(
            Role,
            func.count(func.distinct(case((Employee.is_active.is_(True), Employee.id), else_=None))),
        )
        .join(GroupRoleAssignment, GroupRoleAssignment.role_id == Role.id)
        .join(Employee, Employee.id == GroupRoleAssignment.employee_id)
        .where(GroupRoleAssignment.control_group_id == group_id)
    )
    if not include_archived:
        summary_stmt = summary_stmt.where(Employee.is_active.is_(True))
    summary_stmt = summary_stmt.group_by(Role.id).order_by(func.lower(Role.name).asc(), Role.id.asc())
    summary_rows = (await db.execute(summary_stmt)).all()
    role_summary = [
        RoleCoverageSummaryResponse(
            role=RoleBriefResponse.model_validate(role),
            active_employees_count=int(active_count),
        )
        for role, active_count in summary_rows
    ]

    return ControlGroupDetailResponse(
        id=group.id,
        name=group.name,
        description=group.description,
        is_active=group.is_active,
        created_at=group.created_at,
        updated_at=group.updated_at,
        members=members,
        role_summary=role_summary,
    )


@router.post("", response_model=ControlGroupResponse, status_code=status.HTTP_201_CREATED)
async def create_control_group(
    payload: ControlGroupCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupResponse:
    """Создаёт новую контрольную группу в справочнике."""
    group = ControlGroup(name=payload.name, description=payload.description)
    db.add(group)
    return await _commit_control_group_or_conflict(db, group)


@router.patch("/{group_id}", response_model=ControlGroupResponse)
async def update_control_group(
    group_id: Annotated[int, Path(ge=1)],
    payload: ControlGroupUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupResponse:
    """Частично обновляет или реактивирует контрольную группу."""
    group = await _get_control_group_or_404(db, group_id)
    fields = payload.model_fields_set

    if "name" in fields:
        if payload.name is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[validation_error_item(("body", "name"), "Поле name не может быть null")],
            )
        group.name = payload.name

    if "description" in fields:
        group.description = payload.description

    if "is_active" in fields:
        if payload.is_active is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[validation_error_item(("body", "is_active"), "Поле is_active не может быть null")],
            )
        group.is_active = payload.is_active

    return await _commit_control_group_or_conflict(db, group)


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_control_group(
    group_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Мягко архивирует контрольную группу (is_active = false), идемпотентно возвращая 204 No Content."""
    group = await _get_control_group_or_404(db, group_id)
    if group.is_active:
        group.is_active = False
        await db.commit()


@router.put("/{group_id}/members/{employee_id}/roles", response_model=ControlGroupMemberResponse)
async def set_member_roles(
    group_id: Annotated[int, Path(ge=1)],
    employee_id: Annotated[int, Path(ge=1)],
    payload: MemberRolesUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupMemberResponse:
    """Назначает или заменяет набор ролей сотрудника в контрольной группе."""
    group = await _get_control_group_or_404(db, group_id)
    employee = await _get_employee_or_404(db, employee_id)

    roles_stmt = select(Role).where(Role.id.in_(payload.role_ids)).order_by(func.lower(Role.name).asc(), Role.id.asc())
    roles = (await db.execute(roles_stmt)).scalars().all()
    if len(roles) != len(payload.role_ids):
        found_ids = {role.id for role in roles}
        missing_ids = sorted(set(payload.role_ids) - found_ids)
        missing_str = ", ".join(str(role_id) for role_id in missing_ids)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Роли с id=[{missing_str}] не найдены",
        )

    if not group.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Контрольная группа с id={group_id} находится в архиве",
        )
    if not employee.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Сотрудник с id={employee_id} находится в архиве",
        )

    existing_stmt = select(GroupRoleAssignment.role_id).where(
        GroupRoleAssignment.control_group_id == group_id,
        GroupRoleAssignment.employee_id == employee_id,
    )
    existing_role_ids = set((await db.execute(existing_stmt)).scalars().all())
    target_role_ids = set(payload.role_ids)

    to_delete = existing_role_ids - target_role_ids
    to_add = target_role_ids - existing_role_ids

    if to_delete:
        await db.execute(
            delete(GroupRoleAssignment).where(
                GroupRoleAssignment.control_group_id == group_id,
                GroupRoleAssignment.employee_id == employee_id,
                GroupRoleAssignment.role_id.in_(to_delete),
            )
        )
    for role_id in sorted(to_add):
        db.add(
            GroupRoleAssignment(
                control_group_id=group_id,
                employee_id=employee_id,
                role_id=role_id,
            )
        )
    if to_delete or to_add:
        await db.commit()

    return ControlGroupMemberResponse(
        employee_id=employee.id,
        last_name=employee.last_name,
        first_name=employee.first_name,
        middle_name=employee.middle_name,
        full_name=employee.full_name,
        email=employee.email,
        is_active=employee.is_active,
        roles=[RoleBriefResponse.model_validate(role) for role in roles],
    )


@router.delete("/{group_id}/members/{employee_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_group_member(
    group_id: Annotated[int, Path(ge=1)],
    employee_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Исключает сотрудника из контрольной группы, удаляя все его роли в ней."""
    await _get_control_group_or_404(db, group_id)
    await _get_employee_or_404(db, employee_id)

    deleted_role_ids = (
        (
            await db.execute(
                delete(GroupRoleAssignment)
                .where(
                    GroupRoleAssignment.control_group_id == group_id,
                    GroupRoleAssignment.employee_id == employee_id,
                )
                .returning(GroupRoleAssignment.role_id)
            )
        )
        .scalars()
        .all()
    )
    if not deleted_role_ids:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Сотрудник с id={employee_id} не состоит в контрольной группе id={group_id}",
        )
    await db.commit()

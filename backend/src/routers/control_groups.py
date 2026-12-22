from collections.abc import Awaitable, Callable
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import ColumnElement, case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account
from src.models.audit_event import ControlGroupEventType
from src.models.calendar import MAX_YEAR, MIN_YEAR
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
from src.schemas.audit import ControlGroupEventResponse
from src.schemas.collisions import QueryActiveVacationStatus
from src.schemas.common import EntityStatusFilter
from src.schemas.control_group import (
    ControlGroupCreate,
    ControlGroupDetailResponse,
    ControlGroupListItemResponse,
    ControlGroupListResponse,
    ControlGroupMemberPublicResponse,
    ControlGroupMemberResponse,
    ControlGroupResponse,
    ControlGroupUpdate,
    MemberRolesUpdate,
    RoleCoverageSummaryResponse,
)
from src.schemas.gantt import ControlGroupGanttResponse
from src.schemas.role import RoleBriefResponse
from src.services.audit import list_control_group_history, record_control_group_event
from src.services.collisions import normalize_active_statuses
from src.services.employees import get_employee_or_404
from src.services.gantt import get_control_group_gantt
from src.services.notifications import reconcile_collision_notifications
from src.services.scope import (
    employee_id_in_set_condition,
    ensure_group_in_scope,
    resolve_access_scope,
)

router = APIRouter(prefix="/api/v1/control-groups", tags=["control-groups"])

DEFAULT_PAGE_LIMIT = 50
MAX_PAGE_LIMIT = 200


async def _get_control_group_or_404(db: AsyncSession, group_id: int) -> ControlGroup:
    """Возвращает контрольную группу по ID или выбрасывает 404 Not Found."""
    return await get_entity_or_404(db, ControlGroup, group_id, f"Контрольная группа с id={group_id} не найдена")


async def _lock_control_group_or_404(db: AsyncSession, group_id: int) -> ControlGroup:
    """Блокирует строку контрольной группы (FOR UPDATE) или выбрасывает 404 Not Found."""
    stmt = select(ControlGroup).where(ControlGroup.id == group_id).with_for_update()
    group = (await db.execute(stmt)).scalar_one_or_none()
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Контрольная группа с id={group_id} не найдена",
        )
    return group


async def _commit_control_group_or_conflict(
    db: AsyncSession,
    group: ControlGroup,
    *,
    before_commit: Callable[[], Awaitable[None]] | None = None,
) -> ControlGroupResponse:
    """Фиксирует изменения контрольной группы и преобразует конфликт уникальности имени в 409 Conflict."""
    saved = await commit_or_conflict(
        db,
        group,
        id_column=ControlGroup.id,
        unique_column=ControlGroup.name,
        unique_value=group.name,
        conflict_detail=f"Контрольная группа с названием {group.name!r} уже существует",
        before_commit=before_commit,
    )
    return ControlGroupResponse.model_validate(saved)


@router.get("", response_model=ControlGroupListResponse)
async def list_control_groups(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    group_status: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_LIMIT)] = DEFAULT_PAGE_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ControlGroupListResponse:
    """Возвращает пагинированный список контрольных групп с учётом области ответственности и роли employee."""
    scope = await resolve_access_scope(db, current_account)
    conditions: list[ColumnElement[bool]] = []
    scope_cond = employee_id_in_set_condition(ControlGroup.id, scope.group_ids)
    if scope_cond is not None:
        conditions.append(scope_cond)
    if group_status == "active":
        conditions.append(ControlGroup.is_active.is_(True))
    elif group_status == "archived":
        conditions.append(ControlGroup.is_active.is_(False))

    if q is not None:
        search = q.strip()
        if search:
            conditions.append(ControlGroup.name.ilike(f"%{escape_like_pattern(search)}%", escape="\\"))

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
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    include_archived: Annotated[bool, Query()] = False,
) -> ControlGroupDetailResponse:
    """Возвращает детальную карточку контрольной группы с участниками и ролевой сводкой."""
    group = await _get_control_group_or_404(db, group_id)
    scope = await resolve_access_scope(db, current_account)
    ensure_group_in_scope(scope, group_id)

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

    members: list[ControlGroupMemberResponse | ControlGroupMemberPublicResponse] = []
    for emp, roles in group_roles_by_parent(member_rows):
        hide_email = (scope.is_employee and emp.id != scope.own_employee_id) or (
            scope.is_department_scoped_manager
            and scope.department_ids is not None
            and emp.department_id not in scope.department_ids
        )
        if hide_email:
            members.append(
                ControlGroupMemberPublicResponse(
                    employee_id=emp.id,
                    last_name=emp.last_name,
                    first_name=emp.first_name,
                    middle_name=emp.middle_name,
                    full_name=emp.full_name,
                    is_active=emp.is_active,
                    roles=roles,
                )
            )
        else:
            members.append(
                ControlGroupMemberResponse(
                    employee_id=emp.id,
                    last_name=emp.last_name,
                    first_name=emp.first_name,
                    middle_name=emp.middle_name,
                    full_name=emp.full_name,
                    email=emp.email,
                    is_active=emp.is_active,
                    roles=roles,
                )
            )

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


@router.get("/{group_id}/gantt", response_model=ControlGroupGanttResponse)
async def get_control_group_gantt_endpoint(
    group_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int, Query(ge=MIN_YEAR, le=MAX_YEAR)],
    statuses: Annotated[list[QueryActiveVacationStatus] | None, Query(alias="status")] = None,
) -> ControlGroupGanttResponse:
    """Возвращает годовую сводку диаграммы Ганта контрольной группы с учётом области доступа и приватности."""
    await _get_control_group_or_404(db, group_id)
    scope = await resolve_access_scope(db, current_account)
    ensure_group_in_scope(scope, group_id)
    return await get_control_group_gantt(
        db,
        group_id,
        year=year,
        statuses=normalize_active_statuses(statuses),
        scope=scope,
        status_explicit=statuses is not None,
    )


@router.get("/{group_id}/history", response_model=list[ControlGroupEventResponse])
async def list_control_group_history_endpoint(
    group_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ControlGroupEventResponse]:
    """Возвращает историю событий контрольной группы (manager в scope или admin)."""
    await _get_control_group_or_404(db, group_id)
    scope = await resolve_access_scope(db, current_account)
    return await list_control_group_history(db, group_id, viewer=current_account, scope=scope)


@router.post(
    "",
    response_model=ControlGroupResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_control_group(
    payload: ControlGroupCreate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupResponse:
    """Создаёт новую контрольную группу в справочнике."""
    group = ControlGroup(name=payload.name, description=payload.description)
    db.add(group)

    async def _record_created() -> None:
        await db.flush()
        record_control_group_event(
            db,
            control_group_id=group.id,
            event_type=ControlGroupEventType.CREATED,
            actor_account_id=current_account.id,
            payload={
                "name": group.name,
                "description": group.description,
                "is_active": group.is_active,
            },
        )

    return await _commit_control_group_or_conflict(db, group, before_commit=_record_created)


@router.patch(
    "/{group_id}",
    response_model=ControlGroupResponse,
)
async def update_control_group(
    group_id: Annotated[int, Path(ge=1)],
    payload: ControlGroupUpdate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupResponse:
    """Частично обновляет или реактивирует контрольную группу."""
    group = await _lock_control_group_or_404(db, group_id)
    ensure_patch_fields_not_null(payload, ("name", "is_active"))

    old_name = group.name
    old_description = group.description
    old_is_active = group.is_active

    if payload.name is not None:
        group.name = payload.name
    if "description" in payload.model_fields_set:
        group.description = payload.description
    if payload.is_active is not None:
        group.is_active = payload.is_active

    non_archive_changes: dict[str, dict[str, Any]] = {}
    if group.name != old_name:
        non_archive_changes["name"] = {"old": old_name, "new": group.name}
    if group.description != old_description:
        non_archive_changes["description"] = {"old": old_description, "new": group.description}
    archived_transition = old_is_active and not group.is_active
    if group.is_active != old_is_active and not archived_transition:
        non_archive_changes["is_active"] = {"old": old_is_active, "new": group.is_active}

    async def _before_commit() -> None:
        if payload.is_active is not None:
            await reconcile_collision_notifications(db, control_group_ids=(group.id,))
        if non_archive_changes:
            record_control_group_event(
                db,
                control_group_id=group.id,
                event_type=ControlGroupEventType.UPDATED,
                actor_account_id=current_account.id,
                payload={"changes": non_archive_changes},
            )
        if archived_transition:
            record_control_group_event(
                db,
                control_group_id=group.id,
                event_type=ControlGroupEventType.ARCHIVED,
                actor_account_id=current_account.id,
                payload={
                    "name": group.name,
                    "changes": {"is_active": {"old": True, "new": False}},
                },
            )

    before_commit: Callable[[], Awaitable[None]] | None = (
        _before_commit if (payload.is_active is not None or non_archive_changes or archived_transition) else None
    )
    return await _commit_control_group_or_conflict(db, group, before_commit=before_commit)


@router.delete(
    "/{group_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def archive_control_group(
    group_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Мягко архивирует контрольную группу (is_active = false), идемпотентно возвращая 204 No Content."""
    group = await _lock_control_group_or_404(db, group_id)
    if group.is_active:
        group.is_active = False
        record_control_group_event(
            db,
            control_group_id=group.id,
            event_type=ControlGroupEventType.ARCHIVED,
            actor_account_id=current_account.id,
            payload={
                "name": group.name,
                "changes": {"is_active": {"old": True, "new": False}},
            },
        )
        await reconcile_collision_notifications(db, control_group_ids=(group.id,))
        await db.commit()


@router.put(
    "/{group_id}/members/{employee_id}/roles",
    response_model=ControlGroupMemberResponse,
)
async def set_member_roles(
    group_id: Annotated[int, Path(ge=1)],
    employee_id: Annotated[int, Path(ge=1)],
    payload: MemberRolesUpdate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupMemberResponse:
    """Назначает или заменяет набор ролей сотрудника в контрольной группе."""
    group = await _lock_control_group_or_404(db, group_id)
    employee = await get_employee_or_404(db, employee_id)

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
        all_role_ids = existing_role_ids | target_role_ids
        role_rows = (await db.execute(select(Role.id, Role.name).where(Role.id.in_(all_role_ids)))).all()
        role_names_by_id = {int(role_id): str(role_name) for role_id, role_name in role_rows}
        if not existing_role_ids:
            record_control_group_event(
                db,
                control_group_id=group_id,
                event_type=ControlGroupEventType.MEMBER_ADDED,
                actor_account_id=current_account.id,
                payload={
                    "employee_id": employee.id,
                    "employee_full_name": employee.full_name,
                    "role_ids": sorted(target_role_ids),
                    "role_names": [role_names_by_id[role_id] for role_id in sorted(target_role_ids)],
                },
            )
        else:
            record_control_group_event(
                db,
                control_group_id=group_id,
                event_type=ControlGroupEventType.ROLE_CHANGED,
                actor_account_id=current_account.id,
                payload={
                    "employee_id": employee.id,
                    "employee_full_name": employee.full_name,
                    "old_role_ids": sorted(existing_role_ids),
                    "new_role_ids": sorted(target_role_ids),
                    "old_role_names": [role_names_by_id[role_id] for role_id in sorted(existing_role_ids)],
                    "new_role_names": [role_names_by_id[role_id] for role_id in sorted(target_role_ids)],
                    "added_role_ids": sorted(to_add),
                    "removed_role_ids": sorted(to_delete),
                },
            )
        await reconcile_collision_notifications(db, control_group_ids=(group_id,))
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


@router.delete(
    "/{group_id}/members/{employee_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_group_member(
    group_id: Annotated[int, Path(ge=1)],
    employee_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Исключает сотрудника из контрольной группы, удаляя все его роли в ней."""
    await _lock_control_group_or_404(db, group_id)
    employee = await get_employee_or_404(db, employee_id)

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
    record_control_group_event(
        db,
        control_group_id=group_id,
        event_type=ControlGroupEventType.MEMBER_REMOVED,
        actor_account_id=current_account.id,
        payload={
            "employee_id": employee.id,
            "employee_full_name": employee.full_name,
            "removed_role_ids": sorted(int(role_id) for role_id in deleted_role_ids),
        },
    )
    await reconcile_collision_notifications(db, control_group_ids=(group_id,))
    await db.commit()

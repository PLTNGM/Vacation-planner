from collections import defaultdict
from collections.abc import Sequence
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.calendar import DayType
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from src.routers._helpers import get_entity_or_404, group_roles_by_parent
from src.schemas.collisions import CollisionIntervalResponse
from src.schemas.gantt import ControlGroupGanttResponse, GanttMemberResponse, GanttVacationBarResponse
from src.schemas.role import RoleBriefResponse
from src.services.collisions import (
    DEFAULT_ACTIVE_STATUSES,
    CollisionRequestInput,
    GroupRoleMemberInfo,
    compute_collisions_from_data,
    count_working_days,
    load_calendar_day_types,
)
from src.services.compliance import evaluate_employees_compliance
from src.services.employees import EMPLOYEE_ORDER_BY


def _empty_gantt_response(
    group: ControlGroup,
    *,
    year: int,
    statuses: list[VacationRequestStatus],
) -> ControlGroupGanttResponse:
    """Формирует пустой ответ диаграммы Ганта для группы без отображаемых участников."""
    return ControlGroupGanttResponse(
        control_group_id=group.id,
        control_group_name=group.name,
        is_active=group.is_active,
        year=year,
        statuses=statuses,
        members=[],
        collisions=[],
    )


def _compute_gantt_collisions(
    group: ControlGroup,
    included_members: Sequence[tuple[Employee, list[RoleBriefResponse]]],
    visible_requests: Sequence[VacationRequest],
    day_types_by_date: dict[date, DayType],
    *,
    year_start: date,
    year_end: date,
) -> list[CollisionIntervalResponse]:
    """Рассчитывает коллизии взаимозаменяемости по активным участникам группы за выбранный год."""
    if not group.is_active or not visible_requests:
        return []

    active_role_members: list[GroupRoleMemberInfo] = []
    active_employee_ids: set[int] = set()
    for emp, roles in included_members:
        if not emp.is_active:
            continue
        active_employee_ids.add(emp.id)
        sort_key = (emp.last_name, emp.first_name, emp.middle_name or "", emp.id)
        for role in roles:
            active_role_members.append(
                GroupRoleMemberInfo(
                    control_group_id=group.id,
                    control_group_name=group.name,
                    role_id=role.id,
                    role_name=role.name,
                    role_color=role.color,
                    employee_id=emp.id,
                    employee_full_name=emp.full_name,
                    employee_sort_key=sort_key,
                )
            )

    if not active_role_members:
        return []

    collision_requests = [
        CollisionRequestInput(
            request_id=req.id,
            employee_id=req.employee_id,
            start_date=req.start_date,
            end_date=req.end_date,
            status=req.status,
        )
        for req in visible_requests
        if req.employee_id in active_employee_ids
    ]
    return compute_collisions_from_data(
        members=active_role_members,
        requests=collision_requests,
        day_types_by_date=day_types_by_date,
        range_start=year_start,
        range_end=year_end,
    )


async def get_control_group_gantt(
    db: AsyncSession,
    group_id: int,
    *,
    year: int,
    statuses: Sequence[VacationRequestStatus] = DEFAULT_ACTIVE_STATUSES,
) -> ControlGroupGanttResponse:
    """Строит годовую сводку диаграммы Ганта контрольной группы с отпусками, коллизиями и диагностикой ТК/ЛНД."""
    group = await get_entity_or_404(
        db,
        ControlGroup,
        group_id,
        f"Контрольная группа с id={group_id} не найдена",
    )
    normalized_statuses = list(dict.fromkeys(statuses)) or list(DEFAULT_ACTIVE_STATUSES)
    effective_statuses = (
        tuple(normalized_statuses)
        if group.is_active
        else tuple(item for item in normalized_statuses if item == VacationRequestStatus.APPROVED)
    )
    effective_status_set = set(effective_statuses)

    member_rows = (
        await db.execute(
            select(Employee, Role)
            .join(GroupRoleAssignment, GroupRoleAssignment.employee_id == Employee.id)
            .join(Role, Role.id == GroupRoleAssignment.role_id)
            .where(GroupRoleAssignment.control_group_id == group_id)
            .order_by(*EMPLOYEE_ORDER_BY, Role.id.asc())
        )
    ).all()
    grouped_members: list[tuple[Employee, list[RoleBriefResponse]]] = group_roles_by_parent(member_rows)
    if not grouped_members:
        return _empty_gantt_response(group, year=year, statuses=list(effective_statuses))

    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)
    all_employee_ids = [emp.id for emp, _ in grouped_members]
    query_statuses = effective_status_set | {VacationRequestStatus.APPROVED}

    requests_rows = (
        (
            await db.execute(
                select(VacationRequest)
                .where(
                    VacationRequest.employee_id.in_(all_employee_ids),
                    VacationRequest.status.in_(query_statuses),
                    VacationRequest.start_date <= year_end,
                    VacationRequest.end_date >= year_start,
                )
                .order_by(VacationRequest.start_date.asc(), VacationRequest.id.asc())
            )
        )
        .scalars()
        .all()
    )

    requests_by_employee: dict[int, list[VacationRequest]] = defaultdict(list)
    approved_employee_ids: set[int] = set()
    for req in requests_rows:
        requests_by_employee[req.employee_id].append(req)
        if req.status == VacationRequestStatus.APPROVED:
            approved_employee_ids.add(req.employee_id)

    included_members = [
        (emp, roles) for emp, roles in grouped_members if (group.is_active and emp.is_active) or (emp.id in approved_employee_ids)
    ]
    if not included_members:
        return _empty_gantt_response(group, year=year, statuses=list(effective_statuses))

    included_employees = [emp for emp, _ in included_members]
    visible_requests = [
        req for emp in included_employees for req in requests_by_employee.get(emp.id, ()) if req.status in effective_status_set
    ]

    if visible_requests:
        cal_start = min(year_start, *(req.start_date for req in visible_requests))
        cal_end = max(year_end, *(req.end_date for req in visible_requests))
        day_types_by_date = await load_calendar_day_types(db, cal_start, cal_end)
    else:
        day_types_by_date = {}

    compliance_by_employee = await evaluate_employees_compliance(
        db,
        included_employees,
        year=year,
        statuses=effective_statuses,
    )
    collisions = _compute_gantt_collisions(
        group,
        included_members,
        visible_requests,
        day_types_by_date,
        year_start=year_start,
        year_end=year_end,
    )

    members_response = [
        GanttMemberResponse(
            employee_id=emp.id,
            full_name=emp.full_name,
            is_active=emp.is_active,
            primary_color=roles[0].color,
            roles=roles,
            vacations=[
                GanttVacationBarResponse(
                    request_id=req.id,
                    start_date=req.start_date,
                    end_date=req.end_date,
                    display_start_date=max(req.start_date, year_start),
                    display_end_date=min(req.end_date, year_end),
                    status=req.status,
                    calendar_days=req.calendar_days,
                    vacation_days=req.vacation_days,
                    excluded_holidays=req.excluded_holidays,
                    working_days=count_working_days(req.start_date, req.end_date, day_types_by_date),
                    unverified_years=list(req.unverified_years),
                )
                for req in requests_by_employee.get(emp.id, ())
                if req.status in effective_status_set
            ],
            compliance=compliance_by_employee[emp.id],
        )
        for emp, roles in included_members
    ]

    return ControlGroupGanttResponse(
        control_group_id=group.id,
        control_group_name=group.name,
        is_active=group.is_active,
        year=year,
        statuses=list(effective_statuses),
        members=members_response,
        collisions=collisions,
    )

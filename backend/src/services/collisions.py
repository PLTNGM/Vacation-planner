from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.calendar import CalendarDay, DayType
from src.models.control_group import ControlGroup
from src.models.employee import Employee, format_full_name
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.routers._helpers import get_entity_or_404
from src.schemas.collisions import (
    ActiveVacationStatus,
    CollisionIntervalResponse,
    CollisionKind,
    CollisionParticipantResponse,
    CollisionSeverity,
    QueryActiveVacationStatus,
)
from src.services.scope import AccessScope

DEFAULT_ACTIVE_STATUSES: tuple[VacationRequestStatus, ...] = (
    VacationRequestStatus.PENDING,
    VacationRequestStatus.REVISION,
    VacationRequestStatus.APPROVED,
)
_CROSS_DEPT_VISIBLE_STATUSES: frozenset[VacationRequestStatus] = frozenset(
    {VacationRequestStatus.PENDING, VacationRequestStatus.APPROVED}
)


def normalize_active_statuses(
    statuses: Sequence[ActiveVacationStatus | QueryActiveVacationStatus] | None,
) -> tuple[VacationRequestStatus, ...]:
    """Нормализует список активных статусов заявок (пустой или None означает pending, revision и approved)."""
    if not statuses:
        return DEFAULT_ACTIVE_STATUSES
    seen: list[VacationRequestStatus] = []
    for item in statuses:
        mapped = VacationRequestStatus(item)
        if mapped not in seen:
            seen.append(mapped)
    return tuple(seen)


_WORKING_DAY_EXCEPTION_TYPES: frozenset[DayType] = frozenset({DayType.WORKING_DAY, DayType.SHORTENED})


@dataclass(frozen=True, slots=True)
class GroupRoleMemberInfo:
    """Сведения об активном участнике роли в активной контрольной группе."""

    control_group_id: int
    control_group_name: str
    role_id: int
    role_name: str
    role_color: str
    employee_id: int
    employee_full_name: str
    employee_sort_key: tuple[str, str, str, int]


@dataclass(frozen=True, slots=True)
class CollisionRequestInput:
    """Данные периода заявки на отпуск, участвующего в расчёте коллизий."""

    request_id: int
    employee_id: int
    start_date: date
    end_date: date
    status: VacationRequestStatus
    period_id: int | None = None

    @property
    def identity_key(self) -> tuple[int, int]:
        """Уникальный ключ периода внутри sweep-line (не схлопывает разные периоды одной заявки)."""
        return (self.request_id, self.period_id if self.period_id is not None else 0)


def is_working_day(day: date, day_types_by_date: Mapping[date, DayType]) -> bool:
    """Определяет, является ли дата рабочим днём по производственному календарю."""
    day_type = day_types_by_date.get(day)
    if day_type is not None:
        return day_type in _WORKING_DAY_EXCEPTION_TYPES
    return day.weekday() < 5


def count_working_days(
    start_date: date,
    end_date: date,
    day_types_by_date: Mapping[date, DayType],
) -> int:
    """Подсчитывает количество рабочих дней на отрезке [start_date, end_date]."""
    if start_date > end_date:
        return 0
    count = 0
    current = start_date
    while current <= end_date:
        if is_working_day(current, day_types_by_date):
            count += 1
        current += timedelta(days=1)
    return count


async def load_calendar_day_types(
    db: AsyncSession,
    start_date: date,
    end_date: date,
) -> dict[date, DayType]:
    """Загружает исключения производственного календаря за отрезок [start_date, end_date]."""
    if start_date > end_date:
        return {}
    rows = await db.execute(
        select(CalendarDay.day_date, CalendarDay.day_type).where(
            CalendarDay.day_date >= start_date,
            CalendarDay.day_date <= end_date,
        )
    )
    return {day_date: day_type for day_date, day_type in rows.all()}


async def load_group_role_members(
    db: AsyncSession,
    *,
    control_group_ids: Sequence[int] | None = None,
) -> list[GroupRoleMemberInfo]:
    """Загружает активных участников активных контрольных групп с их ролями одним запросом."""
    stmt = (
        select(
            ControlGroup.id,
            ControlGroup.name,
            Role.id,
            Role.name,
            Role.color,
            Employee.id,
            Employee.last_name,
            Employee.first_name,
            Employee.middle_name,
        )
        .join(GroupRoleAssignment, GroupRoleAssignment.control_group_id == ControlGroup.id)
        .join(Role, Role.id == GroupRoleAssignment.role_id)
        .join(Employee, Employee.id == GroupRoleAssignment.employee_id)
        .where(
            ControlGroup.is_active.is_(True),
            Employee.is_active.is_(True),
        )
    )
    if control_group_ids is not None:
        if not control_group_ids:
            return []
        stmt = stmt.where(ControlGroup.id.in_(control_group_ids))

    rows = (await db.execute(stmt)).all()
    members: list[GroupRoleMemberInfo] = []
    for group_id, group_name, role_id, role_name, role_color, emp_id, last_name, first_name, middle_name in rows:
        members.append(
            GroupRoleMemberInfo(
                control_group_id=group_id,
                control_group_name=group_name,
                role_id=role_id,
                role_name=role_name,
                role_color=role_color,
                employee_id=emp_id,
                employee_full_name=format_full_name(last_name, first_name, middle_name),
                employee_sort_key=(last_name, first_name, middle_name or "", emp_id),
            )
        )
    return members


async def load_active_vacation_requests(
    db: AsyncSession,
    *,
    employee_ids: Sequence[int],
    statuses: Sequence[VacationRequestStatus] = DEFAULT_ACTIVE_STATUSES,
    range_start: date | None = None,
    range_end: date | None = None,
) -> list[CollisionRequestInput]:
    """Загружает периоды заявок на отпуск для указанных сотрудников и статусов одним запросом."""
    if not employee_ids or not statuses:
        return []
    stmt = (
        select(
            VacationRequest.id,
            VacationRequestPeriod.id,
            VacationRequest.employee_id,
            VacationRequestPeriod.start_date,
            VacationRequestPeriod.end_date,
            VacationRequest.status,
        )
        .join(VacationRequestPeriod, VacationRequestPeriod.request_id == VacationRequest.id)
        .where(
            VacationRequest.employee_id.in_(set(employee_ids)),
            VacationRequest.status.in_(set(statuses)),
        )
    )
    if range_start is not None:
        stmt = stmt.where(VacationRequestPeriod.end_date >= range_start)
    if range_end is not None:
        stmt = stmt.where(VacationRequestPeriod.start_date <= range_end)

    rows = (await db.execute(stmt)).all()
    return [
        CollisionRequestInput(
            request_id=request_id,
            period_id=period_id,
            employee_id=employee_id,
            start_date=start_date,
            end_date=end_date,
            status=request_status,
        )
        for request_id, period_id, employee_id, start_date, end_date, request_status in rows
    ]


def _scan_working_span(
    seg_start: date,
    seg_end: date,
    day_types_by_date: Mapping[date, DayType],
) -> tuple[date, date, int] | None:
    """Возвращает (first_work_day, last_work_day, working_days_count) на отрезке или None."""
    first_work_day: date | None = None
    last_work_day: date | None = None
    working_days_count = 0
    current = seg_start
    while current <= seg_end:
        if is_working_day(current, day_types_by_date):
            if first_work_day is None:
                first_work_day = current
            last_work_day = current
            working_days_count += 1
        current += timedelta(days=1)
    if first_work_day is None or last_work_day is None:
        return None
    return first_work_day, last_work_day, working_days_count


def _has_only_non_working_days_between(
    start_exclusive: date,
    end_exclusive: date,
    day_types_by_date: Mapping[date, DayType],
) -> bool:
    """Проверяет, что все календарные дни строго между двумя датами нерабочие."""
    current = start_exclusive + timedelta(days=1)
    while current < end_exclusive:
        if is_working_day(current, day_types_by_date):
            return False
        current += timedelta(days=1)
    return True


def _participant_identity_keys(interval: CollisionIntervalResponse) -> list[tuple[int, int | None, int | None]]:
    """Возвращает упорядоченный список ключей (employee_id, request_id, period_id) участников интервала."""
    return [(participant.employee_id, participant.request_id, participant.period_id) for participant in interval.participants]


def _merge_adjacent_role_intervals(
    intervals: Sequence[CollisionIntervalResponse],
    day_types_by_date: Mapping[date, DayType],
) -> list[CollisionIntervalResponse]:
    """Склеивает соседние интервалы с одинаковым составом и типом, разделённые только нерабочими днями."""
    merged: list[CollisionIntervalResponse] = []
    for interval in intervals:
        if not merged:
            merged.append(interval)
            continue
        prev = merged[-1]
        if (
            prev.control_group_id == interval.control_group_id
            and prev.role_id == interval.role_id
            and prev.kind == interval.kind
            and prev.severity == interval.severity
            and _participant_identity_keys(prev) == _participant_identity_keys(interval)
            and _has_only_non_working_days_between(prev.end_date, interval.start_date, day_types_by_date)
        ):
            merged[-1] = prev.model_copy(
                update={
                    "end_date": interval.end_date,
                    "working_days_count": prev.working_days_count + interval.working_days_count,
                }
            )
        else:
            merged.append(interval)
    return merged


def _build_role_collision_intervals(
    member_map: Mapping[int, GroupRoleMemberInfo],
    requests_by_employee: Mapping[int, Sequence[CollisionRequestInput]],
    day_types_by_date: Mapping[date, DayType],
) -> list[CollisionIntervalResponse]:
    """Строит интервалы коллизий для одной пары (control_group_id, role_id)."""
    active_role_members_count = len(member_map)
    if active_role_members_count == 0:
        return []

    events_by_date: dict[date, list[tuple[int, CollisionRequestInput]]] = defaultdict(list)
    for emp_id in member_map:
        for req in requests_by_employee.get(emp_id, ()):
            events_by_date[req.start_date].append((1, req))
            events_by_date[req.end_date + timedelta(days=1)].append((-1, req))

    if not events_by_date:
        return []

    sorted_dates = sorted(events_by_date)
    active_by_emp: dict[int, dict[tuple[int, int], CollisionRequestInput]] = {}
    sample_member = next(iter(member_map.values()))
    role_intervals: list[CollisionIntervalResponse] = []

    for idx, event_date in enumerate(sorted_dates):
        for delta, req in events_by_date[event_date]:
            if delta > 0:
                active_by_emp.setdefault(req.employee_id, {})[req.identity_key] = req
            else:
                emp_reqs = active_by_emp.get(req.employee_id)
                if emp_reqs is not None:
                    emp_reqs.pop(req.identity_key, None)
                    if not emp_reqs:
                        del active_by_emp[req.employee_id]

        if idx + 1 >= len(sorted_dates) or len(active_by_emp) != active_role_members_count:
            continue

        seg_end = sorted_dates[idx + 1] - timedelta(days=1)
        working_span = _scan_working_span(event_date, seg_end, day_types_by_date)
        if working_span is None:
            continue

        first_work_day, last_work_day, working_days_count = working_span
        ordered_members = sorted((member_map[emp_id] for emp_id in active_by_emp), key=lambda m: m.employee_sort_key)

        participants: list[CollisionParticipantResponse] = []
        has_pending = False
        for member in ordered_members:
            for req in sorted(active_by_emp[member.employee_id].values(), key=lambda r: r.identity_key):
                if req.status in (VacationRequestStatus.PENDING, VacationRequestStatus.REVISION):
                    has_pending = True
                participants.append(
                    CollisionParticipantResponse(
                        employee_id=member.employee_id,
                        full_name=member.employee_full_name,
                        request_id=req.request_id,
                        period_id=req.period_id,
                        request_status=req.status,
                    )
                )

        kind: CollisionKind = "no_backup" if active_role_members_count == 1 else "collision"
        severity: CollisionSeverity = (
            "warning" if active_role_members_count == 1 else ("potential" if has_pending else "confirmed")
        )
        role_intervals.append(
            CollisionIntervalResponse(
                control_group_id=sample_member.control_group_id,
                control_group_name=sample_member.control_group_name,
                role_id=sample_member.role_id,
                role_name=sample_member.role_name,
                role_color=sample_member.role_color,
                kind=kind,
                severity=severity,
                start_date=first_work_day,
                end_date=last_work_day,
                working_days_count=working_days_count,
                active_role_members_count=active_role_members_count,
                participants=participants,
            )
        )

    return _merge_adjacent_role_intervals(role_intervals, day_types_by_date)


def compute_collisions_from_data(
    *,
    members: Sequence[GroupRoleMemberInfo],
    requests: Sequence[CollisionRequestInput],
    day_types_by_date: Mapping[date, DayType],
    range_start: date | None = None,
    range_end: date | None = None,
) -> list[CollisionIntervalResponse]:
    """Вычисляет интервалы коллизий и предупреждений без обращений к БД."""
    if not members or not requests:
        return []

    members_by_group_role: dict[tuple[int, int], dict[int, GroupRoleMemberInfo]] = defaultdict(dict)
    for member in members:
        members_by_group_role[(member.control_group_id, member.role_id)][member.employee_id] = member

    requests_by_employee: dict[int, list[CollisionRequestInput]] = defaultdict(list)
    for req in requests:
        eff_start = max(req.start_date, range_start) if range_start is not None else req.start_date
        eff_end = min(req.end_date, range_end) if range_end is not None else req.end_date
        if eff_start <= eff_end:
            requests_by_employee[req.employee_id].append(
                CollisionRequestInput(
                    request_id=req.request_id,
                    period_id=req.period_id,
                    employee_id=req.employee_id,
                    start_date=eff_start,
                    end_date=eff_end,
                    status=req.status,
                )
            )

    intervals: list[CollisionIntervalResponse] = []
    for member_map in members_by_group_role.values():
        intervals.extend(_build_role_collision_intervals(member_map, requests_by_employee, day_types_by_date))

    intervals.sort(key=lambda item: (item.start_date, item.end_date, item.control_group_id, item.role_id))
    return intervals


def redact_collisions_for_scope(
    intervals: Sequence[CollisionIntervalResponse],
    scope: AccessScope | None,
) -> list[CollisionIntervalResponse]:
    """Скрывает request_id/period_id и помечает is_read_only участников вне дерева подразделений manager(department)."""
    if scope is None or not scope.is_department_scoped_manager or scope.employee_ids is None:
        return list(intervals)
    allowed_ids = scope.employee_ids
    return [
        interval.model_copy(
            update={
                "participants": [
                    participant.model_copy(update={"request_id": None, "period_id": None, "is_read_only": True})
                    if participant.employee_id not in allowed_ids
                    else participant
                    for participant in interval.participants
                ]
            }
        )
        for interval in intervals
    ]


async def calculate_collisions(
    db: AsyncSession,
    *,
    control_group_ids: Sequence[int] | None = None,
    range_start: date | None = None,
    range_end: date | None = None,
    statuses: Sequence[VacationRequestStatus] = DEFAULT_ACTIVE_STATUSES,
    scope: AccessScope | None = None,
) -> list[CollisionIntervalResponse]:
    """Загружает данные без N+1 запросов и рассчитывает коллизии взаимозаменяемости."""
    members = await load_group_role_members(db, control_group_ids=control_group_ids)
    if not members:
        return []

    employee_ids = sorted({member.employee_id for member in members})
    requests = await load_active_vacation_requests(
        db,
        employee_ids=employee_ids,
        statuses=statuses,
        range_start=range_start,
        range_end=range_end,
    )
    if scope is not None and scope.is_department_scoped_manager and scope.employee_ids is not None:
        allowed_ids = scope.employee_ids
        requests = [req for req in requests if req.employee_id in allowed_ids or req.status in _CROSS_DEPT_VISIBLE_STATUSES]
    if not requests:
        return []

    eff_start = range_start if range_start is not None else min(req.start_date for req in requests)
    eff_end = range_end if range_end is not None else max(req.end_date for req in requests)
    day_types_by_date = await load_calendar_day_types(db, eff_start, eff_end)

    intervals = compute_collisions_from_data(
        members=members,
        requests=requests,
        day_types_by_date=day_types_by_date,
        range_start=range_start,
        range_end=range_end,
    )
    return redact_collisions_for_scope(intervals, scope)


def _filter_collision_intervals(
    intervals: list[CollisionIntervalResponse],
    *,
    employee_id: int | None = None,
    kind: CollisionKind | None = None,
    severity: CollisionSeverity | None = None,
) -> list[CollisionIntervalResponse]:
    """Применяет пост-фильтры к рассчитанному списку интервалов коллизий."""
    if employee_id is None and kind is None and severity is None:
        return intervals
    return [
        item
        for item in intervals
        if (kind is None or item.kind == kind)
        and (severity is None or item.severity == severity)
        and (employee_id is None or any(p.employee_id == employee_id for p in item.participants))
    ]


async def get_group_collisions(
    db: AsyncSession,
    group_id: int,
    *,
    range_start: date,
    range_end: date,
    statuses: Sequence[VacationRequestStatus] = DEFAULT_ACTIVE_STATUSES,
    kind: CollisionKind | None = None,
    severity: CollisionSeverity | None = None,
    scope: AccessScope | None = None,
) -> list[CollisionIntervalResponse]:
    """Возвращает коллизии взаимозаменяемости и предупреждения для контрольной группы за период."""
    group = await get_entity_or_404(
        db,
        ControlGroup,
        group_id,
        f"Контрольная группа с id={group_id} не найдена",
    )
    if not group.is_active:
        return []

    intervals = await calculate_collisions(
        db,
        control_group_ids=(group_id,),
        range_start=range_start,
        range_end=range_end,
        statuses=statuses,
        scope=scope,
    )
    return _filter_collision_intervals(intervals, kind=kind, severity=severity)


async def list_summary_collisions(
    db: AsyncSession,
    *,
    range_start: date,
    range_end: date,
    control_group_id: int | None = None,
    allowed_control_group_ids: Sequence[int] | None = None,
    employee_id: int | None = None,
    kind: CollisionKind | None = None,
    severity: CollisionSeverity | None = None,
    scope: AccessScope | None = None,
) -> list[CollisionIntervalResponse]:
    """Возвращает сводный список коллизий и предупреждений по доступным активным контрольным группам."""
    group_ids: Sequence[int] | None
    if allowed_control_group_ids is not None:
        group_ids = allowed_control_group_ids
    elif control_group_id is not None:
        group_ids = (control_group_id,)
    else:
        group_ids = None
    intervals = await calculate_collisions(
        db,
        control_group_ids=group_ids,
        range_start=range_start,
        range_end=range_end,
        statuses=DEFAULT_ACTIVE_STATUSES,
        scope=scope,
    )
    return _filter_collision_intervals(
        intervals,
        employee_id=employee_id,
        kind=kind,
        severity=severity,
    )


async def get_active_control_group_ids_for_employee(
    db: AsyncSession,
    employee_id: int,
) -> list[int]:
    """Возвращает идентификаторы всех активных контрольных групп, в которых состоит сотрудник."""
    stmt = (
        select(GroupRoleAssignment.control_group_id)
        .join(ControlGroup, ControlGroup.id == GroupRoleAssignment.control_group_id)
        .where(
            GroupRoleAssignment.employee_id == employee_id,
            ControlGroup.is_active.is_(True),
        )
        .distinct()
    )
    return list((await db.execute(stmt)).scalars().all())


async def load_active_member_ids_in_groups(
    db: AsyncSession,
    control_group_ids: Sequence[int],
) -> list[int]:
    """Возвращает отсортированный список ID активных сотрудников, входящих в указанные группы."""
    if not control_group_ids:
        return []
    stmt = (
        select(GroupRoleAssignment.employee_id)
        .join(Employee, Employee.id == GroupRoleAssignment.employee_id)
        .where(
            GroupRoleAssignment.control_group_id.in_(control_group_ids),
            Employee.is_active.is_(True),
        )
        .distinct()
        .order_by(GroupRoleAssignment.employee_id.asc())
    )
    return list((await db.execute(stmt)).scalars().all())


async def _load_simulation_context(
    db: AsyncSession,
    *,
    control_group_ids: Sequence[int],
    start_date: date,
    end_date: date,
    statuses: Sequence[VacationRequestStatus],
    exclude_request_id: int | None = None,
) -> tuple[list[GroupRoleMemberInfo], list[CollisionRequestInput], dict[date, DayType]]:
    """Загружает участников групп, существующие заявки и исключения календаря для симуляции."""
    if not control_group_ids:
        return [], [], {}

    members = await load_group_role_members(db, control_group_ids=control_group_ids)
    if not members:
        return [], [], {}

    member_ids = sorted({member.employee_id for member in members})
    db_requests = await load_active_vacation_requests(
        db,
        employee_ids=member_ids,
        statuses=statuses,
        range_start=start_date,
        range_end=end_date,
    )
    if exclude_request_id is not None:
        db_requests = [req for req in db_requests if req.request_id != exclude_request_id]
    day_types_by_date = await load_calendar_day_types(db, start_date, end_date)
    return members, db_requests, day_types_by_date


def _simulate_intervals_for_virtual_requests(
    *,
    members: Sequence[GroupRoleMemberInfo],
    base_requests: Sequence[CollisionRequestInput],
    day_types_by_date: Mapping[date, DayType],
    virtual_requests: Sequence[CollisionRequestInput],
) -> list[CollisionIntervalResponse]:
    """Моделирует коллизии с добавленными виртуальными периодами и оставляет интервалы с их участием."""
    if not virtual_requests:
        return []
    virtual_request_ids = {req.request_id for req in virtual_requests}
    range_start = min(req.start_date for req in virtual_requests)
    range_end = max(req.end_date for req in virtual_requests)
    intervals = compute_collisions_from_data(
        members=members,
        requests=[*base_requests, *virtual_requests],
        day_types_by_date=day_types_by_date,
        range_start=range_start,
        range_end=range_end,
    )
    return [
        interval
        for interval in intervals
        if any(participant.request_id in virtual_request_ids for participant in interval.participants)
    ]


def _find_blocking_confirmed_from_data(
    *,
    members: Sequence[GroupRoleMemberInfo],
    base_requests: Sequence[CollisionRequestInput],
    day_types_by_date: Mapping[date, DayType],
    request_id: int,
    employee_id: int,
    periods: Sequence[tuple[date, date, int | None]],
    check_today: date,
) -> list[CollisionIntervalResponse]:
    """Моделирует утверждение периодов заявки по загруженным данным и отбирает актуальные confirmed-коллизии."""
    active_periods = [(start, end, pid) for start, end, pid in periods if end >= check_today]
    if not members or not active_periods:
        return []

    approved_base_requests = [req for req in base_requests if req.status == VacationRequestStatus.APPROVED]
    virtual_requests = [
        CollisionRequestInput(
            request_id=request_id,
            period_id=pid if pid is not None else -(idx + 1),
            employee_id=employee_id,
            start_date=start,
            end_date=end,
            status=VacationRequestStatus.APPROVED,
        )
        for idx, (start, end, pid) in enumerate(active_periods)
    ]
    intervals = _simulate_intervals_for_virtual_requests(
        members=members,
        base_requests=approved_base_requests,
        day_types_by_date=day_types_by_date,
        virtual_requests=virtual_requests,
    )
    return [
        interval
        for interval in intervals
        if interval.kind == "collision" and interval.severity == "confirmed" and interval.end_date >= check_today
    ]


async def find_blocking_confirmed_collisions(
    db: AsyncSession,
    *,
    request_id: int,
    employee_id: int,
    periods: Sequence[tuple[date, date, int | None]],
    control_group_ids: Sequence[int],
    today: date | None = None,
) -> list[CollisionIntervalResponse]:
    """Возвращает подтверждённые актуальные коллизии (end_date >= today) при утверждении multi-period заявки."""
    check_today = today or date.today()
    active_periods = [(start, end, pid) for start, end, pid in periods if end >= check_today]
    if not control_group_ids or not active_periods:
        return []

    range_start = min(start for start, _, _ in active_periods)
    range_end = max(end for _, end, _ in active_periods)
    members, base_requests, day_types_by_date = await _load_simulation_context(
        db,
        control_group_ids=control_group_ids,
        start_date=range_start,
        end_date=range_end,
        statuses=(VacationRequestStatus.APPROVED,),
        exclude_request_id=request_id,
    )
    return _find_blocking_confirmed_from_data(
        members=members,
        base_requests=base_requests,
        day_types_by_date=day_types_by_date,
        request_id=request_id,
        employee_id=employee_id,
        periods=active_periods,
        check_today=check_today,
    )


async def preview_collisions_for_request(
    db: AsyncSession,
    *,
    employee_id: int,
    periods: Sequence[tuple[date, date]],
    target_status: VacationRequestStatus,
    exclude_request_id: int | None = None,
    today: date | None = None,
) -> tuple[list[CollisionIntervalResponse], bool]:
    """Выполняет dry-run симуляцию коллизий по набору периодов и проверяет риск блокировки approve."""
    if not periods:
        return [], False
    active_group_ids = await get_active_control_group_ids_for_employee(db, employee_id)
    if not active_group_ids:
        return [], False

    range_start = min(start for start, _ in periods)
    range_end = max(end for _, end in periods)
    members, base_requests, day_types_by_date = await _load_simulation_context(
        db,
        control_group_ids=active_group_ids,
        start_date=range_start,
        end_date=range_end,
        statuses=DEFAULT_ACTIVE_STATUSES,
        exclude_request_id=exclude_request_id,
    )
    if not members:
        return [], False

    virtual_request_id = exclude_request_id if exclude_request_id is not None else 0
    virtual_requests = [
        CollisionRequestInput(
            request_id=virtual_request_id,
            period_id=-(idx + 1),
            employee_id=employee_id,
            start_date=start,
            end_date=end,
            status=target_status,
        )
        for idx, (start, end) in enumerate(periods)
    ]
    collisions = _simulate_intervals_for_virtual_requests(
        members=members,
        base_requests=base_requests,
        day_types_by_date=day_types_by_date,
        virtual_requests=virtual_requests,
    )

    blocking_intervals = _find_blocking_confirmed_from_data(
        members=members,
        base_requests=base_requests,
        day_types_by_date=day_types_by_date,
        request_id=virtual_request_id,
        employee_id=employee_id,
        periods=[(start, end, -(idx + 1)) for idx, (start, end) in enumerate(periods)],
        check_today=today or date.today(),
    )
    return collisions, bool(blocking_intervals)

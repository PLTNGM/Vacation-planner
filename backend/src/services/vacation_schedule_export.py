from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import ColumnElement, String, cast, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.models.vacation_balance import BalanceEntryType, VacationBalanceEntry
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.routers._helpers import get_entity_or_404
from src.schemas.reports import ReportTemplate
from src.services.employees import (
    EMPLOYEE_ORDER_BY,
    build_department_filter_condition,
    normalize_department_filter,
)
from src.services.scope import employee_id_in_set_condition
from src.services.vacation_balances import compute_available_balance, get_balance_aggregates
from src.services.vacation_schedule_xlsx import (
    ALL_FILTER_LABEL as ALL_FILTER_LABEL,
)
from src.services.vacation_schedule_xlsx import (
    NO_DEPARTMENT_LABEL as NO_DEPARTMENT_LABEL,
)
from src.services.vacation_schedule_xlsx import (
    REQUEST_STATUS_LABELS as REQUEST_STATUS_LABELS,
)
from src.services.vacation_schedule_xlsx import (
    SCHEDULE_HEADERS as SCHEDULE_HEADERS,
)
from src.services.vacation_schedule_xlsx import (
    SCHEDULE_SHEET_NAME as SCHEDULE_SHEET_NAME,
)
from src.services.vacation_schedule_xlsx import (
    SUMMARY_DEPARTMENT_HEADERS as SUMMARY_DEPARTMENT_HEADERS,
)
from src.services.vacation_schedule_xlsx import (
    SUMMARY_SHEET_NAME as SUMMARY_SHEET_NAME,
)
from src.services.vacation_schedule_xlsx import (
    VACATION_TYPE_LABEL as VACATION_TYPE_LABEL,
)
from src.services.vacation_schedule_xlsx import (
    XLSX_MEDIA_TYPE as XLSX_MEDIA_TYPE,
)
from src.services.vacation_schedule_xlsx import (
    SummaryDepartmentRow as SummaryDepartmentRow,
)
from src.services.vacation_schedule_xlsx import (
    SummaryEmployeeRow as SummaryEmployeeRow,
)
from src.services.vacation_schedule_xlsx import (
    VacationScheduleExportData as VacationScheduleExportData,
)
from src.services.vacation_schedule_xlsx import (
    VacationScheduleExportRow as VacationScheduleExportRow,
)
from src.services.vacation_schedule_xlsx import (
    render_vacation_schedule_t7_xlsx,
    render_vacation_schedule_xlsx,
)


@dataclass(slots=True)
class _DepartmentSummaryAccumulator:
    """Накопитель агрегированных показателей отпусков по подразделению."""

    employee_ids: set[int] = field(default_factory=set)
    request_count: int = 0
    calendar_days: int = 0
    vacation_days: int = 0

    def add(self, row: VacationScheduleExportRow) -> None:
        """Добавляет данные строки графика в счётчики подразделения."""
        self.employee_ids.add(row.employee_id)
        self.request_count += 1
        self.calendar_days += row.calendar_days
        self.vacation_days += row.vacation_days


@dataclass(slots=True)
class _EmployeeSummaryAccumulator:
    """Накопитель агрегированных показателей отпусков по сотруднику."""

    first_row: VacationScheduleExportRow
    request_count: int = 0
    calendar_days: int = 0
    vacation_days: int = 0

    def add(self, row: VacationScheduleExportRow) -> None:
        """Добавляет данные строки графика в счётчики сотрудника."""
        self.request_count += 1
        self.calendar_days += row.calendar_days
        self.vacation_days += row.vacation_days


def normalize_export_statuses(
    statuses: Sequence[VacationRequestStatus] | None,
) -> tuple[VacationRequestStatus, ...]:
    """Нормализует список статусов заявок (пустой или None -> только approved; без дубликатов)."""
    if not statuses:
        return (VacationRequestStatus.APPROVED,)
    return tuple(dict.fromkeys(statuses))


async def _load_active_groups_display_map(
    db: AsyncSession,
    employee_ids: Sequence[int],
) -> dict[int, str]:
    """Пакетно загружает активные контрольные группы и роли сотрудников и сериализует их в строку."""
    if not employee_ids:
        return {}

    rows = (
        await db.execute(
            select(
                GroupRoleAssignment.employee_id,
                ControlGroup.id,
                ControlGroup.name,
                Role.name,
            )
            .join(ControlGroup, ControlGroup.id == GroupRoleAssignment.control_group_id)
            .join(Role, Role.id == GroupRoleAssignment.role_id)
            .where(
                GroupRoleAssignment.employee_id.in_(employee_ids),
                ControlGroup.is_active.is_(True),
            )
            .order_by(
                GroupRoleAssignment.employee_id.asc(),
                func.lower(ControlGroup.name).asc(),
                ControlGroup.id.asc(),
                func.lower(Role.name).asc(),
                Role.id.asc(),
            )
        )
    ).all()

    grouped: dict[int, dict[int, tuple[str, list[str]]]] = defaultdict(dict)
    for employee_id, group_id, group_name, role_name in rows:
        emp_groups = grouped[employee_id]
        entry = emp_groups.get(group_id)
        if entry is None:
            entry = (group_name, [])
            emp_groups[group_id] = entry
        entry[1].append(role_name)

    return {
        employee_id: "; ".join(f"{group_name} ({', '.join(role_names)})" for group_name, role_names in emp_groups.values())
        for employee_id, emp_groups in grouped.items()
    }


async def _load_annual_accruals_map(
    db: AsyncSession,
    employee_ids: Sequence[int],
    year: int,
) -> dict[int, int]:
    """Пакетно загружает сумму годовых начислений отпускных дней за указанный год."""
    if not employee_ids:
        return {}

    rows = (
        await db.execute(
            select(
                VacationBalanceEntry.employee_id,
                func.coalesce(func.sum(VacationBalanceEntry.days_delta), 0),
            )
            .where(
                VacationBalanceEntry.employee_id.in_(employee_ids),
                VacationBalanceEntry.entry_type == BalanceEntryType.ANNUAL_ACCRUAL,
                VacationBalanceEntry.accrual_year == year,
            )
            .group_by(VacationBalanceEntry.employee_id)
        )
    ).all()
    return {int(emp_id): int(days_delta) for emp_id, days_delta in rows}


async def load_vacation_schedule_export_data(
    db: AsyncSession,
    *,
    year: int,
    control_group_id: int | None = None,
    department: str | None = None,
    statuses: Sequence[VacationRequestStatus] | None = None,
    allowed_employee_ids: frozenset[int] | None = None,
    exclude_drafts: bool = False,
) -> VacationScheduleExportData:
    """Пакетно загружает отфильтрованные заявки, сотрудников, их группы/роли, начисления и балансы без N+1."""
    control_group_name: str | None = None
    if control_group_id is not None:
        group = await get_entity_or_404(
            db,
            ControlGroup,
            control_group_id,
            f"Контрольная группа с id={control_group_id} не найдена",
        )
        control_group_name = group.name

    normalized_statuses = normalize_export_statuses(statuses)
    normalized_department = normalize_department_filter(department)

    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)

    conditions: list[ColumnElement[bool]] = [
        VacationRequest.status.in_(normalized_statuses),
        VacationRequestPeriod.start_date <= year_end,
        VacationRequestPeriod.end_date >= year_start,
    ]
    if exclude_drafts:
        conditions.append(cast(VacationRequest.status, String) != "draft")
    emp_scope_cond = employee_id_in_set_condition(Employee.id, allowed_employee_ids)
    if emp_scope_cond is not None:
        conditions.append(emp_scope_cond)
    if control_group_id is not None:
        conditions.append(
            exists(
                select(1).where(
                    GroupRoleAssignment.employee_id == Employee.id,
                    GroupRoleAssignment.control_group_id == control_group_id,
                )
            )
        )
    department_condition = build_department_filter_condition(normalized_department)
    if department_condition is not None:
        conditions.append(department_condition)

    stmt = (
        select(VacationRequest, VacationRequestPeriod, Employee)
        .join(VacationRequestPeriod, VacationRequestPeriod.request_id == VacationRequest.id)
        .join(Employee, Employee.id == VacationRequest.employee_id)
        .where(*conditions)
        .order_by(
            func.lower(Employee.department).asc().nulls_last(),
            *EMPLOYEE_ORDER_BY,
            VacationRequestPeriod.start_date.asc(),
            VacationRequest.id.asc(),
            VacationRequestPeriod.id.asc(),
        )
    )
    request_rows = (await db.execute(stmt)).all()

    employee_ids = list(dict.fromkeys(employee.id for _, _, employee in request_rows))
    groups_display_by_emp = await _load_active_groups_display_map(db, employee_ids)
    annual_accruals_by_emp = await _load_annual_accruals_map(db, employee_ids, year)
    balance_aggregates_by_emp = await get_balance_aggregates(db, employee_ids)
    available_balances_by_emp = {
        emp_id: compute_available_balance(balance_aggregates_by_emp.get(emp_id)) for emp_id in employee_ids
    }

    export_rows = [
        VacationScheduleExportRow(
            employee_id=employee.id,
            tab_number=employee.tab_number,
            last_name=employee.last_name,
            first_name=employee.first_name,
            middle_name=employee.middle_name,
            full_name=employee.full_name,
            department=employee.department,
            position=employee.position,
            is_active=employee.is_active,
            annual_vacation_days=employee.annual_vacation_days,
            control_groups_display=groups_display_by_emp.get(employee.id, ""),
            start_date=period.start_date,
            end_date=period.end_date,
            calendar_days=period.calendar_days,
            vacation_days=period.vacation_days,
            excluded_holidays=period.excluded_holidays,
            status=request.status,
            comment=request.comment,
        )
        for request, period, employee in request_rows
    ]

    return VacationScheduleExportData(
        year=year,
        statuses=normalized_statuses,
        control_group_name=control_group_name,
        department=normalized_department,
        rows=export_rows,
        annual_accruals_by_employee=annual_accruals_by_emp,
        available_balances_by_employee=available_balances_by_emp,
    )


def _build_department_summary_rows(rows: Sequence[VacationScheduleExportRow]) -> list[SummaryDepartmentRow]:
    """Агрегирует выборку первого листа по подразделениям с «Без подразделения» в конце."""
    grouped: dict[str | None, _DepartmentSummaryAccumulator] = {}
    for item in rows:
        acc = grouped.get(item.department)
        if acc is None:
            acc = _DepartmentSummaryAccumulator()
            grouped[item.department] = acc
        acc.add(item)

    sorted_depts = sorted(
        grouped.keys(),
        key=lambda dept: (dept is None, (dept or "").lower(), dept or ""),
    )
    return [
        SummaryDepartmentRow(
            department_label=dept if dept is not None else NO_DEPARTMENT_LABEL,
            employee_count=len(grouped[dept].employee_ids),
            request_count=grouped[dept].request_count,
            calendar_days=grouped[dept].calendar_days,
            vacation_days=grouped[dept].vacation_days,
        )
        for dept in sorted_depts
    ]


def _build_employee_summary_rows(data: VacationScheduleExportData) -> list[SummaryEmployeeRow]:
    """Агрегирует выборку первого листа по сотрудникам в том же порядке сортировки."""
    grouped: dict[int, _EmployeeSummaryAccumulator] = {}
    for item in data.rows:
        acc = grouped.get(item.employee_id)
        if acc is None:
            acc = _EmployeeSummaryAccumulator(first_row=item)
            grouped[item.employee_id] = acc
        acc.add(item)

    return [
        SummaryEmployeeRow(
            tab_number=acc.first_row.tab_number,
            full_name=acc.first_row.full_name,
            department=acc.first_row.department,
            position=acc.first_row.position,
            is_active=acc.first_row.is_active,
            request_count=acc.request_count,
            calendar_days=acc.calendar_days,
            vacation_days=acc.vacation_days,
            annual_vacation_days=acc.first_row.annual_vacation_days,
            accrued_days=data.annual_accruals_by_employee.get(emp_id, 0),
            available_balance=data.available_balances_by_employee.get(emp_id, 0),
        )
        for emp_id, acc in grouped.items()
    ]


def build_vacation_schedule_xlsx(
    data: VacationScheduleExportData,
    *,
    template: ReportTemplate = ReportTemplate.ZUP_3_1,
) -> bytes:
    """Формирует бинарный `.xlsx`-файл по выбранному шаблону (`1c-zup-3.1` или `t-7`)."""
    if template == ReportTemplate.T_7:
        return render_vacation_schedule_t7_xlsx(data.rows)
    department_rows = _build_department_summary_rows(data.rows)
    employee_rows = _build_employee_summary_rows(data)
    return render_vacation_schedule_xlsx(
        data,
        department_rows=department_rows,
        employee_rows=employee_rows,
    )


async def export_vacation_schedule_xlsx(
    db: AsyncSession,
    *,
    year: int,
    control_group_id: int | None = None,
    department: str | None = None,
    statuses: Sequence[VacationRequestStatus] | None = None,
    allowed_employee_ids: frozenset[int] | None = None,
    exclude_drafts: bool = False,
    template: ReportTemplate = ReportTemplate.ZUP_3_1,
) -> bytes:
    """Загружает данные графика отпусков и генерирует `.xlsx`-книгу."""
    data = await load_vacation_schedule_export_data(
        db,
        year=year,
        control_group_id=control_group_id,
        department=department,
        statuses=statuses,
        allowed_employee_ids=allowed_employee_ids,
        exclude_drafts=exclude_drafts,
    )
    return build_vacation_schedule_xlsx(data, template=template)

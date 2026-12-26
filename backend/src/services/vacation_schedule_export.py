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
from src.schemas.reports import (
    FormatIssueField,
    ReportTemplate,
    VacationScheduleFormatCheckItem,
    VacationScheduleFormatCheckResponse,
    VacationScheduleFormatIssue,
)
from src.services.employees import (
    EMPLOYEE_ORDER_BY,
    build_department_filter_condition,
    normalize_department_filter,
)
from src.services.scope import employee_id_in_set_condition, is_draft_status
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
    if exclude_drafts:
        normalized_statuses = tuple(item for item in normalized_statuses if not is_draft_status(item))
    normalized_department = normalize_department_filter(department)

    if not normalized_statuses:
        return VacationScheduleExportData(
            year=year,
            statuses=normalized_statuses,
            control_group_name=control_group_name,
            department=normalized_department,
            rows=[],
        )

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
            request_id=request.id,
            period_id=period.id,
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


_HR_FIELD_LABELS: dict[FormatIssueField, str] = {
    "tab_number": "табельный номер",
    "department": "подразделение",
    "position": "должность",
}


def _row_hr_values(row: VacationScheduleExportRow) -> tuple[tuple[FormatIssueField, str, str | None], ...]:
    """Возвращает проверяемые кадровые поля строки в порядке шаблона 1С."""
    return (
        ("tab_number", _HR_FIELD_LABELS["tab_number"], row.tab_number),
        ("department", _HR_FIELD_LABELS["department"], row.department),
        ("position", _HR_FIELD_LABELS["position"], row.position),
    )


def build_vacation_schedule_1c_format_check(
    data: VacationScheduleExportData,
) -> VacationScheduleFormatCheckResponse:
    """Выполняет сверку выборки графика отпусков с форматом 1С: ЗУП 3.1."""
    columns_count = len(SCHEDULE_HEADERS)
    issues: list[VacationScheduleFormatIssue] = []
    missing_counts: dict[FormatIssueField, int] = dict.fromkeys(_HR_FIELD_LABELS, 0)
    bad_periods_count = 0
    unknown_statuses_seen: dict[str, None] = {}
    for row in data.rows:
        row_key = f"{row.request_id}-{row.period_id}"
        for field_name, field_label, value in _row_hr_values(row):
            if not value or not value.strip():
                missing_counts[field_name] += 1
                issues.append(
                    VacationScheduleFormatIssue(
                        row_key=row_key,
                        employee_name=row.full_name,
                        field=field_name,
                        field_label=field_label,
                    )
                )
        if row.start_date > row.end_date or row.calendar_days <= 0 or row.vacation_days < 0 or row.excluded_holidays < 0:
            bad_periods_count += 1
        if row.status not in REQUEST_STATUS_LABELS:
            unknown_statuses_seen.setdefault(str(row.status), None)

    hr_summary_parts = [
        f"{label} — {missing_counts[name]}" for name, label in _HR_FIELD_LABELS.items() if missing_counts[name] > 0
    ]
    hr_detail = (
        f"Не заполнено: {', '.join(hr_summary_parts)}"
        if hr_summary_parts
        else "Табельный номер, подразделение и должность заполнены у всех строк"
    )
    periods_detail = (
        f"Проверьте {bad_periods_count} строк с некорректными датами или днями"
        if bad_periods_count > 0
        else "Даты в формате ДД.ММ.ГГГГ, дни — целые числа"
    )
    statuses_detail = (
        f"Неизвестный статус заявки: {', '.join(unknown_statuses_seen)}"
        if unknown_statuses_seen
        else f"Вид отпуска «{VACATION_TYPE_LABEL}» · статусы переводятся в подписи 1С"
    )
    checks: list[VacationScheduleFormatCheckItem] = [
        VacationScheduleFormatCheckItem(
            id="structure",
            label="Структура и заголовки",
            status="ok",
            detail=f"Лист «{SCHEDULE_SHEET_NAME}»: {columns_count} колонок в порядке шаблона · лист «{SUMMARY_SHEET_NAME}»",
        ),
        VacationScheduleFormatCheckItem(
            id="hr",
            label="Кадровые поля",
            status="warning" if issues else "ok",
            detail=hr_detail,
        ),
        VacationScheduleFormatCheckItem(
            id="periods",
            label="Периоды и дни",
            status="warning" if bad_periods_count > 0 else "ok",
            detail=periods_detail,
        ),
        VacationScheduleFormatCheckItem(
            id="statuses",
            label="Статусы и вид отпуска",
            status="warning" if unknown_statuses_seen else "ok",
            detail=statuses_detail,
        ),
    ]
    return VacationScheduleFormatCheckResponse(
        columns_count=columns_count,
        sheets=[SCHEDULE_SHEET_NAME, SUMMARY_SHEET_NAME],
        rows_count=len(data.rows),
        issues_count=len(issues),
        is_ok=all(check.status == "ok" for check in checks),
        issues=issues,
        checks=checks,
    )

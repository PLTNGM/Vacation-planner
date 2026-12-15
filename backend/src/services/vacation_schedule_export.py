from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from io import BytesIO

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy import ColumnElement, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.models.vacation_balance import BalanceEntryType, VacationBalanceEntry
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from src.routers._helpers import get_entity_or_404
from src.services.employees import EMPLOYEE_ORDER_BY
from src.services.vacation_balances import compute_available_balance, get_balance_aggregates

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
SCHEDULE_SHEET_NAME = "График отпусков"
SUMMARY_SHEET_NAME = "Сводка"
VACATION_TYPE_LABEL = "Ежегодный оплачиваемый"
NO_DEPARTMENT_LABEL = "Без подразделения"
ALL_FILTER_LABEL = "Все"

SCHEDULE_HEADERS: tuple[str, ...] = (
    "Табельный номер",
    "ФИО",
    "Подразделение",
    "Должность",
    "Контрольные группы (роли)",
    "Вид отпуска",
    "Дата начала",
    "Дата окончания",
    "Календарных дней",
    "Списываемых дней",
    "Исключено праздников",
    "Статус заявки",
    "Статус сотрудника",
    "Комментарий",
)

SUMMARY_DEPARTMENT_HEADERS: tuple[str, ...] = (
    "Подразделение",
    "Сотрудников",
    "Заявок",
    "Календарных дней",
    "Списываемых дней",
)

REQUEST_STATUS_LABELS: dict[VacationRequestStatus, str] = {
    VacationRequestStatus.APPROVED: "Согласована",
    VacationRequestStatus.PENDING: "На согласовании",
    VacationRequestStatus.REJECTED: "Отклонена",
    VacationRequestStatus.CANCELLED: "Отменена",
}

_HEADER_FONT = Font(bold=True)
_HEADER_FILL = PatternFill(fill_type="solid", start_color="D9E1F2", end_color="D9E1F2")
_HEADER_ALIGNMENT = Alignment(horizontal="left", vertical="center", wrap_text=True)

_COLUMN_WIDTHS: tuple[int, ...] = (18, 30, 24, 24, 36, 24, 14, 15, 17, 17, 20, 18, 18, 32)
_SUMMARY_COLUMN_WIDTHS: tuple[int, ...] = (22, 30, 24, 24, 20, 14, 18, 18, 16, 18, 26)


@dataclass(frozen=True, slots=True)
class VacationScheduleExportRow:
    """Строка плоской таблицы графика отпусков для выгрузки в Excel и 1С."""

    employee_id: int
    tab_number: str | None
    full_name: str
    department: str | None
    position: str | None
    is_active: bool
    annual_vacation_days: int
    control_groups_display: str
    start_date: date
    end_date: date
    calendar_days: int
    vacation_days: int
    excluded_holidays: int
    status: VacationRequestStatus
    comment: str | None


@dataclass(frozen=True, slots=True)
class SummaryDepartmentRow:
    """Агрегированная строка сводки по подразделению."""

    department_label: str
    employee_count: int
    request_count: int
    calendar_days: int
    vacation_days: int


@dataclass(frozen=True, slots=True)
class SummaryEmployeeRow:
    """Агрегированная строка сводки по сотруднику."""

    tab_number: str | None
    full_name: str
    department: str | None
    position: str | None
    is_active: bool
    request_count: int
    calendar_days: int
    vacation_days: int
    annual_vacation_days: int
    accrued_days: int
    available_balance: int


@dataclass(frozen=True, slots=True)
class VacationScheduleExportData:
    """Подготовленные данные для генерации `.xlsx`-книги графика отпусков."""

    year: int
    statuses: tuple[VacationRequestStatus, ...]
    control_group_name: str | None
    department: str | None
    rows: list[VacationScheduleExportRow]
    annual_accruals_by_employee: dict[int, int] = field(default_factory=dict)
    available_balances_by_employee: dict[int, int] = field(default_factory=dict)
    generated_at: datetime = field(default_factory=lambda: datetime.now(UTC))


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
    normalized_department = department.strip() if department is not None else None
    if normalized_department == "":
        normalized_department = None

    year_start = date(year, 1, 1)
    year_end = date(year, 12, 31)

    conditions: list[ColumnElement[bool]] = [
        VacationRequest.status.in_(normalized_statuses),
        VacationRequest.start_date <= year_end,
        VacationRequest.end_date >= year_start,
    ]
    if control_group_id is not None:
        conditions.append(
            exists(
                select(1).where(
                    GroupRoleAssignment.employee_id == Employee.id,
                    GroupRoleAssignment.control_group_id == control_group_id,
                )
            )
        )
    if normalized_department is not None:
        conditions.append(func.lower(Employee.department) == normalized_department.lower())

    stmt = (
        select(VacationRequest, Employee)
        .join(Employee, Employee.id == VacationRequest.employee_id)
        .where(*conditions)
        .order_by(
            func.lower(Employee.department).asc().nulls_last(),
            *EMPLOYEE_ORDER_BY,
            VacationRequest.start_date.asc(),
            VacationRequest.id.asc(),
        )
    )
    request_rows = (await db.execute(stmt)).all()

    employee_ids = list(dict.fromkeys(employee.id for _, employee in request_rows))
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
            full_name=employee.full_name,
            department=employee.department,
            position=employee.position,
            is_active=employee.is_active,
            annual_vacation_days=employee.annual_vacation_days,
            control_groups_display=groups_display_by_emp.get(employee.id, ""),
            start_date=request.start_date,
            end_date=request.end_date,
            calendar_days=request.calendar_days,
            vacation_days=request.vacation_days,
            excluded_holidays=request.excluded_holidays,
            status=request.status,
            comment=request.comment,
        )
        for request, employee in request_rows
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


def _employee_status_label(is_active: bool) -> str:
    """Возвращает текстовое представление статуса активности сотрудника."""
    return "Активен" if is_active else "В архиве"


def _style_header_row(ws: Worksheet, row_idx: int, col_count: int) -> None:
    """Оформляет строку заголовков таблицы стандартным шрифтом, заливкой и выравниванием."""
    ws.row_dimensions[row_idx].height = 28
    for col_idx in range(1, col_count + 1):
        header_cell = ws.cell(row=row_idx, column=col_idx)
        header_cell.font = _HEADER_FONT
        header_cell.fill = _HEADER_FILL
        header_cell.alignment = _HEADER_ALIGNMENT


def _write_schedule_sheet(ws: Worksheet, rows: Sequence[VacationScheduleExportRow]) -> None:
    """Заполняет машиночитаемый лист «График отпусков» без объединённых ячеек и подитогов."""
    ws.title = SCHEDULE_SHEET_NAME
    ws.append(list(SCHEDULE_HEADERS))
    _style_header_row(ws, 1, len(SCHEDULE_HEADERS))

    for col_idx, width in enumerate(_COLUMN_WIDTHS, start=1):
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    for row_idx, item in enumerate(rows, start=2):
        ws.append(
            [
                item.tab_number or "",
                item.full_name,
                item.department or "",
                item.position or "",
                item.control_groups_display,
                VACATION_TYPE_LABEL,
                item.start_date,
                item.end_date,
                item.calendar_days,
                item.vacation_days,
                item.excluded_holidays,
                REQUEST_STATUS_LABELS[item.status],
                _employee_status_label(item.is_active),
                item.comment or "",
            ]
        )
        ws.cell(row=row_idx, column=1).number_format = "@"
        ws.cell(row=row_idx, column=7).number_format = "DD.MM.YYYY"
        ws.cell(row=row_idx, column=8).number_format = "DD.MM.YYYY"
        ws.cell(row=row_idx, column=9).number_format = "0"
        ws.cell(row=row_idx, column=10).number_format = "0"
        ws.cell(row=row_idx, column=11).number_format = "0"

    ws.freeze_panes = "A2"
    last_row = len(rows) + 1
    ws.auto_filter.ref = f"A1:N{last_row}"


def _build_department_summary_rows(rows: Sequence[VacationScheduleExportRow]) -> list[SummaryDepartmentRow]:
    """Агрегирует выборку первого листа по подразделениям с «Без подразделения» в конце."""
    grouped: dict[str | None, tuple[set[int], int, int, int]] = {}
    for item in rows:
        emp_ids, req_count, cal_days, vac_days = grouped.get(item.department, (set(), 0, 0, 0))
        emp_ids.add(item.employee_id)
        grouped[item.department] = (
            emp_ids,
            req_count + 1,
            cal_days + item.calendar_days,
            vac_days + item.vacation_days,
        )

    sorted_depts = sorted(
        grouped.keys(),
        key=lambda dept: (dept is None, (dept or "").lower(), dept or ""),
    )
    return [
        SummaryDepartmentRow(
            department_label=dept if dept is not None else NO_DEPARTMENT_LABEL,
            employee_count=len(grouped[dept][0]),
            request_count=grouped[dept][1],
            calendar_days=grouped[dept][2],
            vacation_days=grouped[dept][3],
        )
        for dept in sorted_depts
    ]


def _build_employee_summary_rows(data: VacationScheduleExportData) -> list[SummaryEmployeeRow]:
    """Агрегирует выборку первого листа по сотрудникам в том же порядке сортировки."""
    grouped: dict[int, tuple[VacationScheduleExportRow, int, int, int]] = {}
    for item in data.rows:
        existing = grouped.get(item.employee_id)
        if existing is None:
            grouped[item.employee_id] = (item, 1, item.calendar_days, item.vacation_days)
        else:
            first_row, req_count, cal_days, vac_days = existing
            grouped[item.employee_id] = (
                first_row,
                req_count + 1,
                cal_days + item.calendar_days,
                vac_days + item.vacation_days,
            )

    return [
        SummaryEmployeeRow(
            tab_number=first_row.tab_number,
            full_name=first_row.full_name,
            department=first_row.department,
            position=first_row.position,
            is_active=first_row.is_active,
            request_count=req_count,
            calendar_days=cal_days,
            vacation_days=vac_days,
            annual_vacation_days=first_row.annual_vacation_days,
            accrued_days=data.annual_accruals_by_employee.get(emp_id, 0),
            available_balance=data.available_balances_by_employee.get(emp_id, 0),
        )
        for emp_id, (first_row, req_count, cal_days, vac_days) in grouped.items()
    ]


def _write_summary_sheet(ws: Worksheet, data: VacationScheduleExportData) -> None:
    """Заполняет лист «Сводка» параметрами выгрузки, итогами по подразделениям и сотрудникам."""
    ws.title = SUMMARY_SHEET_NAME

    metadata_rows: list[tuple[str, str | int]] = [
        ("Год", data.year),
        ("Статусы заявок", ", ".join(REQUEST_STATUS_LABELS[s] for s in data.statuses)),
        ("Контрольная группа", data.control_group_name or ALL_FILTER_LABEL),
        ("Подразделение", data.department or ALL_FILTER_LABEL),
        ("Сформировано", data.generated_at.astimezone(UTC).strftime("%Y-%m-%d %H:%M UTC")),
    ]
    for row_idx, (label, value) in enumerate(metadata_rows, start=1):
        ws.append([label, value])
        ws.cell(row=row_idx, column=1).font = _HEADER_FONT
    ws.cell(row=1, column=2).number_format = "0"

    ws.append([])
    dept_title_row = ws.max_row + 1
    ws.append(["По подразделениям"])
    ws.cell(row=dept_title_row, column=1).font = _HEADER_FONT

    dept_header_row = ws.max_row + 1
    ws.append(list(SUMMARY_DEPARTMENT_HEADERS))
    _style_header_row(ws, dept_header_row, len(SUMMARY_DEPARTMENT_HEADERS))

    for dept_item in _build_department_summary_rows(data.rows):
        row_idx = ws.max_row + 1
        ws.append(
            [
                dept_item.department_label,
                dept_item.employee_count,
                dept_item.request_count,
                dept_item.calendar_days,
                dept_item.vacation_days,
            ]
        )
        for col_idx in range(2, 6):
            ws.cell(row=row_idx, column=col_idx).number_format = "0"

    ws.append([])
    emp_title_row = ws.max_row + 1
    ws.append(["По сотрудникам"])
    ws.cell(row=emp_title_row, column=1).font = _HEADER_FONT

    employee_headers: tuple[str, ...] = (
        "Табельный номер",
        "ФИО",
        "Подразделение",
        "Должность",
        "Статус сотрудника",
        "Заявок",
        "Календарных дней",
        "Списываемых дней",
        "Годовая норма",
        f"Начислено за {data.year}",
        "Текущий доступный баланс",
    )
    emp_header_row = ws.max_row + 1
    ws.append(list(employee_headers))
    _style_header_row(ws, emp_header_row, len(employee_headers))

    for emp_item in _build_employee_summary_rows(data):
        row_idx = ws.max_row + 1
        ws.append(
            [
                emp_item.tab_number or "",
                emp_item.full_name,
                emp_item.department or "",
                emp_item.position or "",
                _employee_status_label(emp_item.is_active),
                emp_item.request_count,
                emp_item.calendar_days,
                emp_item.vacation_days,
                emp_item.annual_vacation_days,
                emp_item.accrued_days,
                emp_item.available_balance,
            ]
        )
        ws.cell(row=row_idx, column=1).number_format = "@"
        for col_idx in range(6, 12):
            ws.cell(row=row_idx, column=col_idx).number_format = "0"

    for col_idx, width in enumerate(_SUMMARY_COLUMN_WIDTHS, start=1):
        ws.column_dimensions[get_column_letter(col_idx)].width = width


def build_vacation_schedule_xlsx(data: VacationScheduleExportData) -> bytes:
    """Формирует бинарный `.xlsx`-файл с листами «График отпусков» и «Сводка»."""
    wb = openpyxl.Workbook()
    ws_schedule = wb.active
    assert ws_schedule is not None
    _write_schedule_sheet(ws_schedule, data.rows)

    ws_summary = wb.create_sheet(title=SUMMARY_SHEET_NAME)
    _write_summary_sheet(ws_summary, data)

    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


async def export_vacation_schedule_xlsx(
    db: AsyncSession,
    *,
    year: int,
    control_group_id: int | None = None,
    department: str | None = None,
    statuses: Sequence[VacationRequestStatus] | None = None,
) -> bytes:
    """Загружает данные графика отпусков и генерирует `.xlsx`-книгу."""
    data = await load_vacation_schedule_export_data(
        db,
        year=year,
        control_group_id=control_group_id,
        department=department,
        statuses=statuses,
    )
    return build_vacation_schedule_xlsx(data)

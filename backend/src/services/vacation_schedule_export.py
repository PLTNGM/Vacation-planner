from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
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
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from src.routers._helpers import get_entity_or_404
from src.services.employees import EMPLOYEE_ORDER_BY

XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
SCHEDULE_SHEET_NAME = "График отпусков"
VACATION_TYPE_LABEL = "Ежегодный оплачиваемый"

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


@dataclass(frozen=True, slots=True)
class VacationScheduleExportRow:
    """Строка плоской таблицы графика отпусков для выгрузки в Excel и 1С."""

    employee_id: int
    tab_number: str | None
    full_name: str
    department: str | None
    position: str | None
    is_active: bool
    control_groups_display: str
    start_date: date
    end_date: date
    calendar_days: int
    vacation_days: int
    excluded_holidays: int
    status: VacationRequestStatus
    comment: str | None


@dataclass(frozen=True, slots=True)
class VacationScheduleExportData:
    """Подготовленные данные для генерации `.xlsx`-книги графика отпусков."""

    year: int
    statuses: tuple[VacationRequestStatus, ...]
    control_group_name: str | None
    department: str | None
    rows: list[VacationScheduleExportRow]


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


async def load_vacation_schedule_export_data(
    db: AsyncSession,
    *,
    year: int,
    control_group_id: int | None = None,
    department: str | None = None,
    statuses: Sequence[VacationRequestStatus] | None = None,
) -> VacationScheduleExportData:
    """Пакетно загружает отфильтрованные заявки, сотрудников и их активные группы/роли без N+1."""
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

    export_rows = [
        VacationScheduleExportRow(
            employee_id=employee.id,
            tab_number=employee.tab_number,
            full_name=employee.full_name,
            department=employee.department,
            position=employee.position,
            is_active=employee.is_active,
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
    )


def _write_schedule_sheet(ws: Worksheet, rows: Sequence[VacationScheduleExportRow]) -> None:
    """Заполняет машиночитаемый лист «График отпусков» без объединённых ячеек и подитогов."""
    ws.title = SCHEDULE_SHEET_NAME
    ws.append(list(SCHEDULE_HEADERS))
    ws.row_dimensions[1].height = 28

    for col_idx, width in enumerate(_COLUMN_WIDTHS, start=1):
        header_cell = ws.cell(row=1, column=col_idx)
        header_cell.font = _HEADER_FONT
        header_cell.fill = _HEADER_FILL
        header_cell.alignment = _HEADER_ALIGNMENT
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
                "Активен" if item.is_active else "В архиве",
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


def build_vacation_schedule_xlsx(data: VacationScheduleExportData) -> bytes:
    """Формирует бинарный `.xlsx`-файл с листом «График отпусков»."""
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    _write_schedule_sheet(ws, data.rows)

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

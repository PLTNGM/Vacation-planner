from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from io import BytesIO

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.worksheet import Worksheet

from src.models.vacation_request import VacationRequestStatus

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
    VacationRequestStatus.DRAFT: "Черновик",
    VacationRequestStatus.PENDING: "На согласовании",
    VacationRequestStatus.REVISION: "На доработке",
    VacationRequestStatus.APPROVED: "Согласована",
    VacationRequestStatus.REJECTED: "Отклонена",
    VacationRequestStatus.WITHDRAWN: "Отозвана",
    VacationRequestStatus.CANCELLED: "Отменена",
}

_HEADER_FONT = Font(bold=True)
_HEADER_FILL = PatternFill(fill_type="solid", start_color="D9E1F2", end_color="D9E1F2")
_HEADER_ALIGNMENT = Alignment(horizontal="left", vertical="center", wrap_text=True)
_T7_HEADER_ALIGNMENT = Alignment(horizontal="center", vertical="center", wrap_text=True)
_THIN_SIDE = Side(style="thin", color="000000")
_TABLE_BORDER = Border(left=_THIN_SIDE, right=_THIN_SIDE, top=_THIN_SIDE, bottom=_THIN_SIDE)

_COLUMN_WIDTHS: tuple[int, ...] = (18, 30, 24, 24, 36, 24, 14, 15, 17, 17, 20, 18, 18, 32)
_SUMMARY_COLUMN_WIDTHS: tuple[int, ...] = (22, 30, 24, 24, 20, 14, 18, 18, 16, 18, 26)
_T7_COLUMN_WIDTHS: tuple[int, ...] = (18, 22, 26, 30, 14, 14, 10, 32)
_T7_MERGED_HEADERS: tuple[str, ...] = ("A1:A2", "B1:B2", "C1:C2", "D1:D2", "E1:G1", "H1:H2")


@dataclass(frozen=True, slots=True)
class VacationScheduleExportRow:
    """Строка плоской таблицы графика отпусков для выгрузки в Excel и 1С."""

    request_id: int
    period_id: int
    employee_id: int
    tab_number: str | None
    last_name: str
    first_name: str
    middle_name: str | None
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


def _write_summary_sheet(
    ws: Worksheet,
    data: VacationScheduleExportData,
    *,
    department_rows: Sequence[SummaryDepartmentRow],
    employee_rows: Sequence[SummaryEmployeeRow],
) -> None:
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

    for dept_item in department_rows:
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

    for emp_item in employee_rows:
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


def _save_workbook(wb: openpyxl.Workbook) -> bytes:
    """Сериализует книгу openpyxl в байтовое представление `.xlsx`."""
    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


def render_vacation_schedule_xlsx(
    data: VacationScheduleExportData,
    *,
    department_rows: Sequence[SummaryDepartmentRow],
    employee_rows: Sequence[SummaryEmployeeRow],
) -> bytes:
    """Формирует бинарный `.xlsx`-файл с листами «График отпусков» и «Сводка»."""
    wb = openpyxl.Workbook()
    ws_schedule = wb.active
    assert ws_schedule is not None
    _write_schedule_sheet(ws_schedule, data.rows)

    ws_summary = wb.create_sheet(title=SUMMARY_SHEET_NAME)
    _write_summary_sheet(
        ws_summary,
        data,
        department_rows=department_rows,
        employee_rows=employee_rows,
    )

    return _save_workbook(wb)


def _write_t7_header(ws: Worksheet) -> None:
    """Формирует двустрочную шапку унифицированной формы № Т-7 с границами на всех ячейках."""
    ws.cell(row=1, column=1, value="Табельный номер")
    ws.cell(row=1, column=2, value="Фамилия И.О.")
    ws.cell(row=1, column=3, value="Структурное подразделение")
    ws.cell(row=1, column=4, value="Должность (специальность, профессия)")
    ws.cell(row=1, column=5, value="Отпуск")
    ws.cell(row=1, column=8, value="Примечание")
    ws.cell(row=2, column=5, value="с")
    ws.cell(row=2, column=6, value="по")
    ws.cell(row=2, column=7, value="дней")

    for cell_range in _T7_MERGED_HEADERS:
        ws.merge_cells(cell_range)

    ws.row_dimensions[1].height = 28
    ws.row_dimensions[2].height = 22
    for row_idx in (1, 2):
        for col_idx in range(1, 9):
            cell = ws.cell(row=row_idx, column=col_idx)
            cell.font = _HEADER_FONT
            cell.fill = _HEADER_FILL
            cell.alignment = _T7_HEADER_ALIGNMENT
            cell.border = _TABLE_BORDER

    for col_idx, width in enumerate(_T7_COLUMN_WIDTHS, start=1):
        ws.column_dimensions[get_column_letter(col_idx)].width = width


def _format_short_name(item: VacationScheduleExportRow) -> str:
    """Форматирует ФИО в виде 'Фамилия И.О.' (или 'Фамилия И.' без отчества)."""
    clean_last = item.last_name.strip()
    clean_first = item.first_name.strip()
    clean_middle = item.middle_name.strip() if item.middle_name else ""
    initials = ""
    if clean_first:
        initials += f"{clean_first[0].upper()}."
    if clean_middle:
        initials += f"{clean_middle[0].upper()}."
    if initials:
        return f"{clean_last} {initials}"
    return clean_last


def render_vacation_schedule_t7_xlsx(rows: Sequence[VacationScheduleExportRow]) -> bytes:
    """Формирует бинарный `.xlsx`-файл печатной формы № Т-7 с одним листом «График отпусков»."""
    wb = openpyxl.Workbook()
    ws = wb.active
    assert ws is not None
    ws.title = SCHEDULE_SHEET_NAME
    _write_t7_header(ws)

    for row_idx, item in enumerate(rows, start=3):
        values: list[str | date | int] = [
            item.tab_number or "",
            _format_short_name(item),
            item.department or "",
            item.position or "",
            item.start_date,
            item.end_date,
            item.calendar_days,
            item.comment or "",
        ]
        for col_idx, value in enumerate(values, start=1):
            cell = ws.cell(row=row_idx, column=col_idx, value=value)
            cell.border = _TABLE_BORDER
        ws.cell(row=row_idx, column=1).number_format = "@"
        ws.cell(row=row_idx, column=5).number_format = "DD.MM.YYYY"
        ws.cell(row=row_idx, column=6).number_format = "DD.MM.YYYY"
        ws.cell(row=row_idx, column=7).number_format = "0"

    ws.freeze_panes = "A3"
    last_row = len(rows) + 2
    ws.auto_filter.ref = f"A2:H{last_row}"

    return _save_workbook(wb)

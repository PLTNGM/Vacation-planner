from enum import StrEnum
from typing import Literal

from pydantic import BaseModel


class ReportTemplate(StrEnum):
    """Код шаблона выгрузки графика отпусков в Excel."""

    ZUP_3_1 = "1c-zup-3.1"
    T_7 = "t-7"


FormatCheckStatus = Literal["ok", "warning"]
FormatCheckId = Literal["structure", "hr", "periods", "statuses"]
FormatIssueField = Literal["tab_number", "department", "position"]


class VacationScheduleFormatIssue(BaseModel):
    """Пропуск кадрового поля в строке выгрузки графика отпусков для 1С."""

    row_key: str
    employee_name: str
    field: FormatIssueField
    field_label: str


class VacationScheduleFormatCheckItem(BaseModel):
    """Результат отдельной проверки совместимости выборки с форматом 1С: ЗУП 3.1."""

    id: FormatCheckId
    label: str
    status: FormatCheckStatus
    detail: str


class VacationScheduleFormatCheckResponse(BaseModel):
    """Результат серверной сверки выборки отчёта с форматом 1С: ЗУП 3.1."""

    columns_count: int
    sheets: list[str]
    rows_count: int
    issues_count: int
    is_ok: bool
    issues: list[VacationScheduleFormatIssue]
    checks: list[VacationScheduleFormatCheckItem]

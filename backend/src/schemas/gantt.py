from datetime import date

from pydantic import BaseModel

from src.models.vacation_request import VacationRequestStatus
from src.schemas.collisions import CollisionIntervalResponse
from src.schemas.compliance import EmployeeComplianceResponse
from src.schemas.role import RoleBriefResponse


class GanttVacationBarResponse(BaseModel):
    """Полоса периода отпуска сотрудника на диаграмме Ганта за выбранный календарный год."""

    request_id: int
    period_id: int
    start_date: date
    end_date: date
    display_start_date: date
    display_end_date: date
    status: VacationRequestStatus
    calendar_days: int
    vacation_days: int
    excluded_holidays: int
    working_days: int
    unverified_years: list[int]


class GanttMemberResponse(BaseModel):
    """Строка сотрудника на диаграмме Ганта контрольной группы."""

    employee_id: int
    full_name: str
    is_active: bool
    primary_color: str
    roles: list[RoleBriefResponse]
    vacations: list[GanttVacationBarResponse]
    compliance: EmployeeComplianceResponse | None = None
    is_read_only: bool = False


class ControlGroupGanttResponse(BaseModel):
    """Годовая сводка диаграммы Ганта контрольной группы."""

    control_group_id: int
    control_group_name: str
    is_active: bool
    year: int
    statuses: list[VacationRequestStatus]
    members: list[GanttMemberResponse]
    collisions: list[CollisionIntervalResponse]

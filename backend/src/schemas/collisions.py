from datetime import date
from typing import Literal

from pydantic import BaseModel

from src.models.vacation_request import VacationRequestStatus

CollisionKind = Literal["collision", "no_backup"]
CollisionSeverity = Literal["potential", "confirmed", "warning"]
ActiveVacationStatus = Literal["pending", "approved"]
QueryActiveVacationStatus = Literal["pending", "revision", "approved"]


class CollisionParticipantResponse(BaseModel):
    """Участник коллизии или предупреждения об отсутствии дублёра."""

    employee_id: int
    full_name: str
    request_id: int | None = None
    period_id: int | None = None
    request_status: VacationRequestStatus
    is_read_only: bool = False


class CollisionIntervalResponse(BaseModel):
    """Интервал коллизии взаимозаменяемости или предупреждения об отсутствии дублёра."""

    control_group_id: int
    control_group_name: str
    role_id: int
    role_name: str
    role_color: str
    kind: CollisionKind
    severity: CollisionSeverity
    start_date: date
    end_date: date
    working_days_count: int
    active_role_members_count: int
    participants: list[CollisionParticipantResponse]

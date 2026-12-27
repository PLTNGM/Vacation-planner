from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel

from src.models.audit_event import ControlGroupEventType, VacationRequestEventType

AuditScope = Literal["request", "group", "campaign"]

AuditEventType = Literal[
    "created",
    "submitted",
    "resubmitted",
    "period_changed",
    "message",
    "comment",
    "returned",
    "approved",
    "approved_with_reason",
    "rejected",
    "withdrawn",
    "approval_cancelled",
    "cancelled",
    "updated",
    "archived",
    "member_added",
    "member_removed",
    "role_changed",
    "published",
    "completed",
    "reminded",
]


class VacationRequestEventResponse(BaseModel):
    """Событие истории и аудита заявки на отпуск."""

    id: int
    request_id: int
    event_type: VacationRequestEventType
    actor_account_id: int | None
    actor_display_name: str | None
    comment: str | None
    payload: dict[str, Any]
    is_draft_event: bool
    created_at: datetime


class ControlGroupEventResponse(BaseModel):
    """Событие истории и аудита контрольной группы."""

    id: int
    control_group_id: int
    event_type: ControlGroupEventType
    actor_account_id: int | None
    actor_display_name: str | None
    payload: dict[str, Any]
    created_at: datetime


class AuditProtocolItemResponse(BaseModel):
    """Единая запись протокола аудита по заявкам, контрольным группам и кампаниям."""

    id: int
    scope: AuditScope
    entity_id: int
    entity_title: str | None
    event_type: str
    actor_account_id: int | None
    actor_display_name: str | None
    comment: str | None
    payload: dict[str, Any]
    is_draft_event: bool
    created_at: datetime


class AuditProtocolResponse(BaseModel):
    """Пагинированный ответ единого протокола аудита (schema_version 1.0)."""

    schema_version: Literal["1.0"] = "1.0"
    items: list[AuditProtocolItemResponse]
    total: int
    limit: int
    offset: int

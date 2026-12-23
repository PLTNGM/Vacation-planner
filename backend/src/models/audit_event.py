from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Integer,
    desc,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import String

from src.db import Base
from src.models.account import Account
from src.models.control_group import ControlGroup
from src.models.vacation_request import VacationRequest


class VacationRequestEventType(StrEnum):
    """Тип события в истории и аудите заявки на отпуск."""

    CREATED = "created"
    SUBMITTED = "submitted"
    RESUBMITTED = "resubmitted"
    PERIOD_CHANGED = "period_changed"
    MESSAGE = "message"
    COMMENT = "comment"
    RETURNED = "returned"
    APPROVED = "approved"
    APPROVED_WITH_REASON = "approved_with_reason"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"
    APPROVAL_CANCELLED = "approval_cancelled"
    CANCELLED = "cancelled"


class ControlGroupEventType(StrEnum):
    """Тип события в истории и аудите контрольной группы."""

    CREATED = "created"
    UPDATED = "updated"
    ARCHIVED = "archived"
    MEMBER_ADDED = "member_added"
    MEMBER_REMOVED = "member_removed"
    ROLE_CHANGED = "role_changed"


_REQUEST_EVENT_TYPE_CHECK_SQL = (
    "event_type IN ('created', 'submitted', 'resubmitted', 'period_changed', 'message', 'comment', "
    "'returned', 'approved', 'approved_with_reason', 'rejected', 'withdrawn', 'approval_cancelled', 'cancelled')"
)
_GROUP_EVENT_TYPE_CHECK_SQL = "event_type IN ('created', 'updated', 'archived', 'member_added', 'member_removed', 'role_changed')"


class VacationRequestEvent(Base):
    """Неизменяемое событие истории и аудита заявки на отпуск."""

    __tablename__ = "vacation_request_events"
    __table_args__ = (
        CheckConstraint(_REQUEST_EVENT_TYPE_CHECK_SQL, name="ck_vacation_request_events_event_type_valid"),
        CheckConstraint("comment IS NULL OR btrim(comment) <> ''", name="ck_vacation_request_events_comment_non_empty"),
        Index("ix_vacation_request_events_request_created_id", "request_id", desc("created_at"), desc("id")),
        Index("ix_vacation_request_events_created_id", desc("created_at"), desc("id")),
        Index("ix_vacation_request_events_actor_account_id", "actor_account_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    request_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("vacation_requests.id", ondelete="CASCADE"),
        nullable=False,
    )
    event_type: Mapped[VacationRequestEventType] = mapped_column(
        Enum(
            VacationRequestEventType,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=30,
            name="vacation_request_event_type",
        ),
        nullable=False,
    )
    actor_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    comment: Mapped[str | None] = mapped_column(String(800), nullable=True)
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    is_draft_event: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    request: Mapped[VacationRequest] = relationship(VacationRequest, foreign_keys=[request_id])
    actor_account: Mapped[Account | None] = relationship(Account, foreign_keys=[actor_account_id])


class ControlGroupEvent(Base):
    """Неизменяемое событие истории и аудита контрольной группы."""

    __tablename__ = "control_group_events"
    __table_args__ = (
        CheckConstraint(_GROUP_EVENT_TYPE_CHECK_SQL, name="ck_control_group_events_event_type_valid"),
        Index("ix_control_group_events_group_created_id", "control_group_id", desc("created_at"), desc("id")),
        Index("ix_control_group_events_created_id", desc("created_at"), desc("id")),
        Index("ix_control_group_events_actor_account_id", "actor_account_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    control_group_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("control_groups.id", ondelete="CASCADE"),
        nullable=False,
    )
    event_type: Mapped[ControlGroupEventType] = mapped_column(
        Enum(
            ControlGroupEventType,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=30,
            name="control_group_event_type",
        ),
        nullable=False,
    )
    actor_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    control_group: Mapped[ControlGroup] = relationship(ControlGroup, foreign_keys=[control_group_id])
    actor_account: Mapped[Account | None] = relationship(Account, foreign_keys=[actor_account_id])

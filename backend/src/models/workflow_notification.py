from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    desc,
    func,
)
from sqlalchemy import (
    text as sa_text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base
from src.models.account import Account


class WorkflowNotificationType(StrEnum):
    """Типы событийных уведомлений для всех системных ролей (16 значений по контракту web/ и спеки)."""

    REQUEST_APPROVED = "request_approved"
    REQUEST_RETURNED = "request_returned"
    REQUEST_REJECTED = "request_rejected"
    REQUEST_COMMENT = "request_comment"
    MANAGER_MESSAGE = "manager_message"
    REQUEST_SUBMITTED = "request_submitted"
    EMPLOYEE_REPLY = "employee_reply"
    COLLISION_IN_GROUP = "collision_in_group"
    PROBLEM_GROUP = "problem_group"
    CAMPAIGN_STARTED = "campaign_started"
    CAMPAIGN_PUBLISHED = "campaign_published"
    CAMPAIGN_COMPLETED = "campaign_completed"
    CAMPAIGN_REMINDER = "campaign_reminder"
    DEADLINE_APPROACHING = "deadline_approaching"
    IMPORT_COMPLETED = "import_completed"
    IMPORT_FAILED = "import_failed"


WORKFLOW_NOTIFICATION_TYPE_VALUES: tuple[str, ...] = tuple(item.value for item in WorkflowNotificationType)
_TYPE_CHECK_SQL = "type IN (" + ", ".join(f"'{value}'" for value in WORKFLOW_NOTIFICATION_TYPE_VALUES) + ")"


class WorkflowNotification(Base):
    """Событийное уведомление учётной записи для единой ленты /api/v1/notifications/feed."""

    __tablename__ = "workflow_notifications"
    __table_args__ = (
        CheckConstraint(_TYPE_CHECK_SQL, name="ck_workflow_notifications_type_valid"),
        CheckConstraint("btrim(title) <> ''", name="ck_workflow_notifications_title_non_empty"),
        CheckConstraint("btrim(text) <> ''", name="ck_workflow_notifications_text_non_empty"),
        CheckConstraint(
            "(is_read = false AND read_at IS NULL) OR (is_read = true AND read_at IS NOT NULL)",
            name="ck_workflow_notifications_read_consistency",
        ),
        Index(
            "uq_workflow_notifications_dedup",
            "recipient_account_id",
            "dedup_key",
            unique=True,
            postgresql_where=sa_text("dedup_key IS NOT NULL"),
        ),
        Index(
            "ix_workflow_notifications_recipient_read_created_id",
            "recipient_account_id",
            "is_read",
            desc("created_at"),
            desc("id"),
        ),
        Index(
            "ix_workflow_notifications_actor_account_id",
            "actor_account_id",
            postgresql_where=sa_text("actor_account_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    recipient_account_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    actor_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    type: Mapped[WorkflowNotificationType] = mapped_column(
        Enum(
            WorkflowNotificationType,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=40,
            name="workflow_notification_type",
        ),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    text: Mapped[str] = mapped_column(String(800), nullable=False)
    link: Mapped[str | None] = mapped_column(String(300), nullable=True)
    is_read: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa_text("false"),
    )
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    dedup_key: Mapped[str | None] = mapped_column(String(160), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    recipient_account: Mapped[Account] = relationship(Account, foreign_keys=[recipient_account_id])
    actor_account: Mapped[Account | None] = relationship(Account, foreign_keys=[actor_account_id])

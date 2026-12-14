from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    desc,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from src.db import Base


class NotificationSeverity(StrEnum):
    """Степень подтверждения коллизии в уведомлении."""

    POTENTIAL = "potential"
    CONFIRMED = "confirmed"


class NotificationStatus(StrEnum):
    """Статус актуальности уведомления о коллизии."""

    ACTIVE = "active"
    RESOLVED = "resolved"


class CollisionNotification(Base):
    """Внутреннее уведомление сотрудника о коллизии взаимозаменяемости."""

    __tablename__ = "collision_notifications"
    __table_args__ = (
        CheckConstraint("collision_start_date <= collision_end_date", name="ck_collision_notifications_date_order"),
        CheckConstraint("btrim(message) <> ''", name="ck_collision_notifications_message_non_empty"),
        CheckConstraint(
            "(status = 'active' AND resolved_at IS NULL) OR (status = 'resolved' AND resolved_at IS NOT NULL)",
            name="ck_collision_notifications_resolved_consistency",
        ),
        Index(
            "ix_collision_notifications_recipient_status",
            "recipient_employee_id",
            "status",
            "read_at",
            desc("created_at"),
            desc("id"),
        ),
        Index(
            "ix_collision_notifications_group_role_status",
            "control_group_id",
            "role_id",
            "status",
            "collision_start_date",
            "collision_end_date",
        ),
        Index("ix_collision_notifications_sender_id", "sender_employee_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    recipient_employee_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
    )
    sender_employee_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=True,
    )
    control_group_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("control_groups.id", ondelete="RESTRICT"),
        nullable=False,
    )
    role_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("roles.id", ondelete="RESTRICT"),
        nullable=False,
    )
    collision_start_date: Mapped[date] = mapped_column(Date, nullable=False)
    collision_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    severity: Mapped[NotificationSeverity] = mapped_column(
        Enum(
            NotificationSeverity,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="collision_notification_severity",
        ),
        nullable=False,
    )
    status: Mapped[NotificationStatus] = mapped_column(
        Enum(
            NotificationStatus,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="collision_notification_status",
        ),
        nullable=False,
        default=NotificationStatus.ACTIVE,
        server_default=text("'active'"),
    )
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

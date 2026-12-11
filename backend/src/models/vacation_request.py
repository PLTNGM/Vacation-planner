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
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from src.db import Base


class VacationRequestStatus(StrEnum):
    """Статус жизненного цикла заявки на отпуск."""

    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    CANCELLED = "cancelled"


class VacationRequest(Base):
    """Заявка сотрудника на отпуск за один непрерывный календарный период."""

    __tablename__ = "vacation_requests"
    __table_args__ = (
        CheckConstraint("start_date <= end_date", name="ck_vacation_requests_date_order"),
        CheckConstraint("calendar_days >= 1", name="ck_vacation_requests_calendar_days_positive"),
        CheckConstraint("vacation_days >= 1", name="ck_vacation_requests_vacation_days_positive"),
        CheckConstraint("excluded_holidays >= 0", name="ck_vacation_requests_excluded_holidays_non_negative"),
        CheckConstraint("comment IS NULL OR btrim(comment) <> ''", name="ck_vacation_requests_comment_non_empty"),
        CheckConstraint("reviewer_id IS NULL OR reviewer_id <> employee_id", name="ck_vacation_requests_reviewer_ne_employee"),
        CheckConstraint(
            "decision_comment IS NULL OR btrim(decision_comment) <> ''",
            name="ck_vacation_requests_decision_comment_non_empty",
        ),
        Index(
            "ix_vacation_requests_employee_status_dates",
            "employee_id",
            "status",
            "start_date",
            "end_date",
        ),
        Index(
            "ix_vacation_requests_status_start_id",
            "status",
            "start_date",
            "id",
        ),
        Index(
            "ix_vacation_requests_reviewer_id",
            "reviewer_id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    status: Mapped[VacationRequestStatus] = mapped_column(
        Enum(
            VacationRequestStatus,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="vacation_request_status",
        ),
        nullable=False,
        default=VacationRequestStatus.PENDING,
        server_default=text("'pending'"),
    )
    calendar_days: Mapped[int] = mapped_column(Integer, nullable=False)
    vacation_days: Mapped[int] = mapped_column(Integer, nullable=False)
    excluded_holidays: Mapped[int] = mapped_column(Integer, nullable=False)
    unverified_years: Mapped[list[int]] = mapped_column(
        ARRAY(Integer),
        nullable=False,
        default=list,
        server_default=text("'{}'::integer[]"),
    )
    comment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    reviewer_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_comment: Mapped[str | None] = mapped_column(String(500), nullable=True)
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

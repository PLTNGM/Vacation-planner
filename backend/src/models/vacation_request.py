from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Integer,
    SmallInteger,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base


class VacationRequestStatus(StrEnum):
    """Канонический статус жизненного цикла заявки на отпуск."""

    DRAFT = "draft"
    PENDING = "pending"
    REVISION = "revision"
    APPROVED = "approved"
    REJECTED = "rejected"
    WITHDRAWN = "withdrawn"
    CANCELLED = "cancelled"


_STATUS_CHECK_SQL = "status IN ('draft', 'pending', 'revision', 'approved', 'rejected', 'withdrawn', 'cancelled')"


class VacationRequestPeriod(Base):
    """Отдельный непрерывный период внутри заявки на отпуск."""

    __tablename__ = "vacation_request_periods"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="ck_vacation_request_periods_date_order"),
        CheckConstraint("calendar_days >= 1", name="ck_vacation_request_periods_calendar_days_positive"),
        CheckConstraint("vacation_days >= 1", name="ck_vacation_request_periods_vacation_days_positive"),
        CheckConstraint("excluded_holidays >= 0", name="ck_vacation_request_periods_excluded_holidays_non_negative"),
        CheckConstraint(
            "revision_note IS NULL OR btrim(revision_note) <> ''",
            name="ck_vacation_request_periods_revision_note_non_empty",
        ),
        Index(
            "ix_vacation_request_periods_request_start_id",
            "request_id",
            "start_date",
            "id",
        ),
        Index(
            "ix_vacation_request_periods_dates",
            "start_date",
            "end_date",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    request_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("vacation_requests.id", ondelete="CASCADE"),
        nullable=False,
    )
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    calendar_days: Mapped[int] = mapped_column(Integer, nullable=False)
    vacation_days: Mapped[int] = mapped_column(Integer, nullable=False)
    excluded_holidays: Mapped[int] = mapped_column(Integer, nullable=False)
    unverified_years: Mapped[list[int]] = mapped_column(
        ARRAY(Integer),
        nullable=False,
        default=list,
        server_default=text("'{}'::integer[]"),
    )
    needs_revision: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    revision_note: Mapped[str | None] = mapped_column(String(800), nullable=True)
    sort_order: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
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

    request: Mapped["VacationRequest"] = relationship(back_populates="periods")


class VacationRequest(Base):
    """Шапка multi-period заявки сотрудника на отпуск за год планирования."""

    __tablename__ = "vacation_requests"
    __table_args__ = (
        CheckConstraint("planning_year BETWEEN 1900 AND 2100", name="ck_vacation_requests_planning_year_range"),
        CheckConstraint(_STATUS_CHECK_SQL, name="ck_vacation_requests_status_valid"),
        CheckConstraint("total_calendar_days >= 1", name="ck_vacation_requests_total_calendar_days_positive"),
        CheckConstraint("total_vacation_days >= 1", name="ck_vacation_requests_total_vacation_days_positive"),
        CheckConstraint("total_excluded_holidays >= 0", name="ck_vacation_requests_total_excluded_holidays_non_negative"),
        CheckConstraint("comment IS NULL OR btrim(comment) <> ''", name="ck_vacation_requests_comment_non_empty"),
        CheckConstraint("reviewer_id IS NULL OR reviewer_id <> employee_id", name="ck_vacation_requests_reviewer_ne_employee"),
        CheckConstraint(
            "decision_comment IS NULL OR btrim(decision_comment) <> ''",
            name="ck_vacation_requests_decision_comment_non_empty",
        ),
        Index(
            "ix_vacation_requests_employee_year_status",
            "employee_id",
            "planning_year",
            "status",
        ),
        Index(
            "ix_vacation_requests_status_year_id",
            "status",
            "planning_year",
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
    planning_year: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    status: Mapped[VacationRequestStatus] = mapped_column(
        Enum(
            VacationRequestStatus,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="vacation_request_status",
        ),
        nullable=False,
        default=VacationRequestStatus.DRAFT,
        server_default=text("'draft'"),
    )
    total_calendar_days: Mapped[int] = mapped_column(Integer, nullable=False)
    total_vacation_days: Mapped[int] = mapped_column(Integer, nullable=False)
    total_excluded_holidays: Mapped[int] = mapped_column(Integer, nullable=False)
    unverified_years: Mapped[list[int]] = mapped_column(
        ARRAY(Integer),
        nullable=False,
        default=list,
        server_default=text("'{}'::integer[]"),
    )
    comment: Mapped[str | None] = mapped_column(String(800), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reviewer_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=True,
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decision_comment: Mapped[str | None] = mapped_column(String(800), nullable=True)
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

    periods: Mapped[list[VacationRequestPeriod]] = relationship(
        back_populates="request",
        order_by=lambda: (VacationRequestPeriod.start_date.asc(), VacationRequestPeriod.id.asc()),
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

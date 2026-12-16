from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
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
from sqlalchemy.orm import Mapped, mapped_column

from src.db import Base
from src.models.calendar import MAX_YEAR, MIN_YEAR


class BalanceEntryType(StrEnum):
    """Тип операции в журнале баланса отпускных дней."""

    ANNUAL_ACCRUAL = "annual_accrual"
    MANUAL_ADJUSTMENT = "manual_adjustment"
    VACATION_DEDUCTION = "vacation_deduction"
    VACATION_REFUND = "vacation_refund"


class VacationBalanceEntry(Base):
    """Append-only запись операции баланса отпускных дней сотрудника."""

    __tablename__ = "vacation_balance_entries"
    __table_args__ = (
        CheckConstraint(
            f"(entry_type = 'annual_accrual' AND accrual_year BETWEEN {MIN_YEAR} AND {MAX_YEAR}) "
            "OR (entry_type <> 'annual_accrual' AND accrual_year IS NULL)",
            name="ck_vacation_balance_entries_accrual_year_consistency",
        ),
        CheckConstraint(
            "(entry_type = 'annual_accrual' AND days_delta >= 0) "
            "OR (entry_type = 'manual_adjustment' AND days_delta <> 0) "
            "OR (entry_type = 'vacation_deduction' AND days_delta < 0) "
            "OR (entry_type = 'vacation_refund' AND days_delta > 0)",
            name="ck_vacation_balance_entries_days_delta_by_type",
        ),
        CheckConstraint(
            "(entry_type IN ('vacation_deduction', 'vacation_refund') AND vacation_request_id IS NOT NULL) "
            "OR (entry_type IN ('annual_accrual', 'manual_adjustment') AND vacation_request_id IS NULL)",
            name="ck_vacation_balance_entries_vacation_request_consistency",
        ),
        CheckConstraint(
            "comment IS NULL OR btrim(comment) <> ''",
            name="ck_vacation_balance_entries_comment_non_empty",
        ),
        Index(
            "uq_vacation_balance_entries_employee_accrual_year",
            "employee_id",
            "accrual_year",
            unique=True,
            postgresql_where=text("entry_type = 'annual_accrual'"),
        ),
        Index(
            "uq_vacation_balance_entries_request_type",
            "vacation_request_id",
            "entry_type",
            unique=True,
            postgresql_where=text("vacation_request_id IS NOT NULL"),
        ),
        Index(
            "ix_vacation_balance_entries_employee_created_id",
            "employee_id",
            "created_at",
            "id",
        ),
        Index(
            "ix_vacation_balance_entries_created_by_employee_id",
            "created_by_employee_id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
    )
    entry_type: Mapped[BalanceEntryType] = mapped_column(
        Enum(
            BalanceEntryType,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=30,
            name="balance_entry_type",
        ),
        nullable=False,
    )
    days_delta: Mapped[int] = mapped_column(Integer, nullable=False)
    accrual_year: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    vacation_request_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("vacation_requests.id", ondelete="RESTRICT"),
        nullable=True,
    )
    comment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by_employee_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

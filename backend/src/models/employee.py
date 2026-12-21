from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from src.db import Base


def format_full_name(last_name: str, first_name: str, middle_name: str | None) -> str:
    """Форматирует полное ФИО в виде 'Фамилия Имя[ Отчество]'."""
    if middle_name:
        return f"{last_name} {first_name} {middle_name}"
    return f"{last_name} {first_name}"


class Employee(Base):
    """Сотрудник штата или проектной команды для планирования отпусков."""

    __tablename__ = "employees"
    __table_args__ = (
        CheckConstraint("btrim(last_name) <> ''", name="ck_employees_last_name_non_empty"),
        CheckConstraint("btrim(first_name) <> ''", name="ck_employees_first_name_non_empty"),
        CheckConstraint("middle_name IS NULL OR btrim(middle_name) <> ''", name="ck_employees_middle_name_non_empty"),
        CheckConstraint("btrim(email) <> ''", name="ck_employees_email_non_empty"),
        CheckConstraint("tab_number IS NULL OR btrim(tab_number) <> ''", name="ck_employees_tab_number_non_empty"),
        CheckConstraint("department IS NULL OR btrim(department) <> ''", name="ck_employees_department_non_empty"),
        CheckConstraint("position IS NULL OR btrim(position) <> ''", name="ck_employees_position_non_empty"),
        CheckConstraint(
            "annual_vacation_days BETWEEN 0 AND 366",
            name="ck_employees_annual_vacation_days_range",
        ),
        Index("ix_employees_is_active_name", "is_active", "last_name", "first_name", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    middle_name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    tab_number: Mapped[str | None] = mapped_column(String(50), nullable=True)
    department_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=True,
    )
    department: Mapped[str | None] = mapped_column(String(150), nullable=True)
    position_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("positions.id", ondelete="RESTRICT"),
        nullable=True,
    )
    position: Mapped[str | None] = mapped_column(String(150), nullable=True)
    annual_vacation_days: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=28,
        server_default=text("28"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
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

    @property
    def full_name(self) -> str:
        """Возвращает полное ФИО в формате 'Фамилия Имя[ Отчество]'."""
        return format_full_name(self.last_name, self.first_name, self.middle_name)


Index("uq_employees_lower_email", func.lower(Employee.email), unique=True)
Index(
    "uq_employees_lower_tab_number",
    func.lower(Employee.tab_number),
    unique=True,
    postgresql_where=text("tab_number IS NOT NULL"),
)
Index(
    "ix_employees_lower_department",
    func.lower(Employee.department),
    postgresql_where=text("department IS NOT NULL"),
)
Index(
    "ix_employees_department_id",
    Employee.department_id,
    postgresql_where=text("department_id IS NOT NULL"),
)
Index(
    "ix_employees_position_id",
    Employee.position_id,
    postgresql_where=text("position_id IS NOT NULL"),
)

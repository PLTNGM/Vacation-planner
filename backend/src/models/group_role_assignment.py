from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.role import Role


class GroupRoleAssignment(Base):
    """Ролевая матрица: привязка сотрудника и функциональной роли к контрольной группе."""

    __tablename__ = "group_role_assignments"
    __table_args__ = (
        Index("ix_group_role_assignments_employee_id", "employee_id", "control_group_id"),
        Index("ix_group_role_assignments_role_id", "role_id"),
    )

    control_group_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("control_groups.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    employee_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    role_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("roles.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    control_group: Mapped[ControlGroup] = relationship(ControlGroup)
    employee: Mapped[Employee] = relationship(Employee)
    role: Mapped[Role] = relationship(Role)

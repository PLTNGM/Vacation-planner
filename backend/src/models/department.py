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


class Department(Base):
    """Справочник организационно-штатных подразделений компании."""

    __tablename__ = "departments"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="ck_departments_name_non_empty"),
        CheckConstraint("parent_id IS NULL OR parent_id <> id", name="ck_departments_not_self_parent"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    parent_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=True,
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


Index("uq_departments_lower_name", func.lower(Department.name), unique=True)
Index(
    "ix_departments_parent_id",
    Department.parent_id,
    postgresql_where=text("parent_id IS NOT NULL"),
)
Index(
    "ix_departments_is_active_name",
    Department.is_active,
    func.lower(Department.name),
    Department.id,
)

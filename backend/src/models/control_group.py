from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Identity, Index, Integer, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from src.db import Base


class ControlGroup(Base):
    """Справочник контрольных групп для планирования и визуализации графиков отпусков."""

    __tablename__ = "control_groups"
    __table_args__ = (
        CheckConstraint("btrim(name) <> ''", name="ck_control_groups_name_non_empty"),
        CheckConstraint(
            "description IS NULL OR btrim(description) <> ''",
            name="ck_control_groups_description_non_empty",
        ),
        Index("ix_control_groups_is_active_name", "is_active", "name", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("true"), default=True)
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


Index("uq_control_groups_lower_name", func.lower(ControlGroup.name), unique=True)

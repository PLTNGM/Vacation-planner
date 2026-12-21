from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Identity,
    Index,
    Integer,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from src.db import Base


class Position(Base):
    """Плоский справочник должностей компании."""

    __tablename__ = "positions"
    __table_args__ = (CheckConstraint("btrim(name) <> ''", name="ck_positions_name_non_empty"),)

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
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


Index("uq_positions_lower_name", func.lower(Position.name), unique=True)
Index(
    "ix_positions_is_active_name",
    Position.is_active,
    func.lower(Position.name),
    Position.id,
)

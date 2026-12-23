from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    Integer,
    SmallInteger,
    String,
    desc,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base
from src.models.account import Account
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.control_group import ControlGroup

DEFAULT_EXPORT_TEMPLATE = "1С: ЗУП 3.1"


class ExportJournal(Base):
    """Запись серверного журнала метаданных выгрузок графика отпусков в Excel для 1С."""

    __tablename__ = "export_journal"
    __table_args__ = (
        CheckConstraint(f"year BETWEEN {MIN_YEAR} AND {MAX_YEAR}", name="ck_export_journal_year_range"),
        CheckConstraint("file_size >= 0", name="ck_export_journal_file_size_non_negative"),
        CheckConstraint("btrim(user_name) <> ''", name="ck_export_journal_user_name_non_empty"),
        CheckConstraint("department IS NULL OR btrim(department) <> ''", name="ck_export_journal_department_non_empty"),
        CheckConstraint("btrim(status_filter) <> ''", name="ck_export_journal_status_filter_non_empty"),
        CheckConstraint("btrim(file_name) <> ''", name="ck_export_journal_file_name_non_empty"),
        Index("ix_export_journal_created_at_id", desc("created_at"), desc("id")),
        Index("ix_export_journal_year_created", "year", desc("created_at"), desc("id")),
        Index(
            "ix_export_journal_control_group_id",
            "control_group_id",
            postgresql_where=text("control_group_id IS NOT NULL"),
        ),
        Index(
            "ix_export_journal_user_account_id",
            "user_account_id",
            postgresql_where=text("user_account_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    user_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    user_name: Mapped[str] = mapped_column(String(255), nullable=False)
    year: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    department: Mapped[str | None] = mapped_column(String(150), nullable=True)
    control_group_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("control_groups.id", ondelete="SET NULL"),
        nullable=True,
    )
    control_group_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    status_filter: Mapped[str] = mapped_column(String(100), nullable=False)
    template: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default=DEFAULT_EXPORT_TEMPLATE,
        server_default=text(f"'{DEFAULT_EXPORT_TEMPLATE}'"),
    )
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    download_url: Mapped[str | None] = mapped_column(String(500), nullable=True)

    user_account: Mapped[Account | None] = relationship(Account, foreign_keys=[user_account_id])
    control_group: Mapped[ControlGroup | None] = relationship(ControlGroup, foreign_keys=[control_group_id])


Index(
    "ix_export_journal_lower_department",
    func.lower(ExportJournal.department),
    postgresql_where=text("department IS NOT NULL"),
)

from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    CheckConstraint,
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
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base
from src.models.account import Account


class EmployeeImportStatus(StrEnum):
    """Статус сессии массового импорта сотрудников."""

    PREVIEW = "preview"
    COMPLETED = "completed"
    FAILED = "failed"


class EmployeeImportMode(StrEnum):
    """Режим применения строк при подтверждении массового импорта сотрудников."""

    ADD = "add"
    UPDATE = "update"
    MERGE = "merge"


_STATUS_CHECK_SQL = "status IN (" + ", ".join(f"'{item.value}'" for item in EmployeeImportStatus) + ")"
_MODE_CHECK_SQL = "mode IS NULL OR mode IN (" + ", ".join(f"'{item.value}'" for item in EmployeeImportMode) + ")"
_STATE_CONSISTENCY_CHECK_SQL = (
    "(status = 'preview' AND mode IS NULL AND confirmed_at IS NULL "
    "AND parsed_rows IS NOT NULL AND protocol_rows IS NULL) "
    "OR "
    "(status IN ('completed', 'failed') AND mode IS NOT NULL AND confirmed_at IS NOT NULL "
    "AND parsed_rows IS NULL AND protocol_rows IS NOT NULL)"
)


class EmployeeImport(Base):
    """Сессия двухшагового массового импорта сотрудников из Excel/CSV (без хранения сырых файлов)."""

    __tablename__ = "employee_imports"
    __table_args__ = (
        CheckConstraint(_STATUS_CHECK_SQL, name="ck_employee_imports_status_valid"),
        CheckConstraint(_MODE_CHECK_SQL, name="ck_employee_imports_mode_valid"),
        CheckConstraint("btrim(file_name) <> ''", name="ck_employee_imports_file_name_non_empty"),
        CheckConstraint("file_size >= 0", name="ck_employee_imports_file_size_non_negative"),
        CheckConstraint("total_rows >= 0", name="ck_employee_imports_total_rows_non_negative"),
        CheckConstraint("created_count >= 0", name="ck_employee_imports_created_count_non_negative"),
        CheckConstraint("updated_count >= 0", name="ck_employee_imports_updated_count_non_negative"),
        CheckConstraint("unchanged_count >= 0", name="ck_employee_imports_unchanged_count_non_negative"),
        CheckConstraint("skipped_count >= 0", name="ck_employee_imports_skipped_count_non_negative"),
        CheckConstraint("error_count >= 0", name="ck_employee_imports_error_count_non_negative"),
        CheckConstraint(
            "error_message IS NULL OR btrim(error_message) <> ''",
            name="ck_employee_imports_error_message_non_empty",
        ),
        CheckConstraint("btrim(created_by_name) <> ''", name="ck_employee_imports_created_by_name_non_empty"),
        CheckConstraint(
            "confirmed_by_name IS NULL OR btrim(confirmed_by_name) <> ''",
            name="ck_employee_imports_confirmed_by_name_non_empty",
        ),
        CheckConstraint(_STATE_CONSISTENCY_CHECK_SQL, name="ck_employee_imports_state_consistency"),
        Index("ix_employee_imports_created_at_id", desc("created_at"), desc("id")),
        Index("ix_employee_imports_status_created_at", "status", desc("created_at")),
        Index(
            "ix_employee_imports_created_by_account_id",
            "created_by_account_id",
            postgresql_where=text("created_by_account_id IS NOT NULL"),
        ),
        Index(
            "ix_employee_imports_confirmed_by_account_id",
            "confirmed_by_account_id",
            postgresql_where=text("confirmed_by_account_id IS NOT NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    status: Mapped[EmployeeImportStatus] = mapped_column(
        Enum(
            EmployeeImportStatus,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="employee_import_status",
        ),
        nullable=False,
        default=EmployeeImportStatus.PREVIEW,
        server_default=text("'preview'"),
    )
    mode: Mapped[EmployeeImportMode | None] = mapped_column(
        Enum(
            EmployeeImportMode,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="employee_import_mode",
        ),
        nullable=True,
    )
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    total_rows: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    created_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    updated_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    unchanged_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    skipped_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    error_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))
    ignored_columns: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    created_departments: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    created_positions: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    parsed_rows: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True), nullable=True)
    protocol_rows: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True), nullable=True)
    error_message: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_by_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_by_name: Mapped[str] = mapped_column(String(255), nullable=False)
    confirmed_by_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    confirmed_by_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    created_by_account: Mapped[Account | None] = relationship(Account, foreign_keys=[created_by_account_id])
    confirmed_by_account: Mapped[Account | None] = relationship(Account, foreign_keys=[confirmed_by_account_id])

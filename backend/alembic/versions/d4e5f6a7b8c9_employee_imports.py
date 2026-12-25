"""Добавлена таблица employee_imports для двухшагового импорта сотрудников

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-12-25 19:45:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d4e5f6a7b8c9"
down_revision: str | Sequence[str] | None = "c3d4e5f6a7b8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_STATUS_VALUES: tuple[str, ...] = ("preview", "completed", "failed")
_MODE_VALUES: tuple[str, ...] = ("add", "update", "merge")
_STATUS_CHECK_SQL = "status IN ('preview', 'completed', 'failed')"
_MODE_CHECK_SQL = "mode IS NULL OR mode IN ('add', 'update', 'merge')"
_STATE_CONSISTENCY_CHECK_SQL = (
    "(status = 'preview' AND mode IS NULL AND confirmed_at IS NULL "
    "AND parsed_rows IS NOT NULL AND protocol_rows IS NULL) "
    "OR "
    "(status IN ('completed', 'failed') AND mode IS NOT NULL AND confirmed_at IS NOT NULL "
    "AND parsed_rows IS NULL AND protocol_rows IS NOT NULL)"
)


def upgrade() -> None:
    """Создаёт таблицу employee_imports с ограничениями согласованности состояний и индексами."""
    op.create_table(
        "employee_imports",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                *_STATUS_VALUES,
                name="employee_import_status",
                native_enum=False,
                length=20,
            ),
            server_default=sa.text("'preview'"),
            nullable=False,
        ),
        sa.Column(
            "mode",
            sa.Enum(
                *_MODE_VALUES,
                name="employee_import_mode",
                native_enum=False,
                length=20,
            ),
            nullable=True,
        ),
        sa.Column("file_name", sa.String(length=255), nullable=False),
        sa.Column("file_size", sa.Integer(), nullable=False),
        sa.Column("total_rows", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("created_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("updated_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("unchanged_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("skipped_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("error_count", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column(
            "ignored_columns",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_departments",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_positions",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("parsed_rows", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("protocol_rows", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("error_message", sa.String(length=500), nullable=True),
        sa.Column("created_by_account_id", sa.Integer(), nullable=True),
        sa.Column("created_by_name", sa.String(length=255), nullable=False),
        sa.Column("confirmed_by_account_id", sa.Integer(), nullable=True),
        sa.Column("confirmed_by_name", sa.String(length=255), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(_STATUS_CHECK_SQL, name="ck_employee_imports_status_valid"),
        sa.CheckConstraint(_MODE_CHECK_SQL, name="ck_employee_imports_mode_valid"),
        sa.CheckConstraint("btrim(file_name) <> ''", name="ck_employee_imports_file_name_non_empty"),
        sa.CheckConstraint("file_size >= 0", name="ck_employee_imports_file_size_non_negative"),
        sa.CheckConstraint("total_rows >= 0", name="ck_employee_imports_total_rows_non_negative"),
        sa.CheckConstraint("created_count >= 0", name="ck_employee_imports_created_count_non_negative"),
        sa.CheckConstraint("updated_count >= 0", name="ck_employee_imports_updated_count_non_negative"),
        sa.CheckConstraint("unchanged_count >= 0", name="ck_employee_imports_unchanged_count_non_negative"),
        sa.CheckConstraint("skipped_count >= 0", name="ck_employee_imports_skipped_count_non_negative"),
        sa.CheckConstraint("error_count >= 0", name="ck_employee_imports_error_count_non_negative"),
        sa.CheckConstraint(
            "error_message IS NULL OR btrim(error_message) <> ''",
            name="ck_employee_imports_error_message_non_empty",
        ),
        sa.CheckConstraint("btrim(created_by_name) <> ''", name="ck_employee_imports_created_by_name_non_empty"),
        sa.CheckConstraint(
            "confirmed_by_name IS NULL OR btrim(confirmed_by_name) <> ''",
            name="ck_employee_imports_confirmed_by_name_non_empty",
        ),
        sa.CheckConstraint(_STATE_CONSISTENCY_CHECK_SQL, name="ck_employee_imports_state_consistency"),
        sa.ForeignKeyConstraint(["confirmed_by_account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["created_by_account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_employee_imports_created_at_id",
        "employee_imports",
        [sa.desc("created_at"), sa.desc("id")],
        unique=False,
    )
    op.create_index(
        "ix_employee_imports_status_created_at",
        "employee_imports",
        ["status", sa.desc("created_at")],
        unique=False,
    )
    op.create_index(
        "ix_employee_imports_created_by_account_id",
        "employee_imports",
        ["created_by_account_id"],
        unique=False,
        postgresql_where=sa.text("created_by_account_id IS NOT NULL"),
    )
    op.create_index(
        "ix_employee_imports_confirmed_by_account_id",
        "employee_imports",
        ["confirmed_by_account_id"],
        unique=False,
        postgresql_where=sa.text("confirmed_by_account_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Удаляет таблицу employee_imports и все её индексы."""
    op.drop_index("ix_employee_imports_confirmed_by_account_id", table_name="employee_imports")
    op.drop_index("ix_employee_imports_created_by_account_id", table_name="employee_imports")
    op.drop_index("ix_employee_imports_status_created_at", table_name="employee_imports")
    op.drop_index("ix_employee_imports_created_at_id", table_name="employee_imports")
    op.drop_table("employee_imports")

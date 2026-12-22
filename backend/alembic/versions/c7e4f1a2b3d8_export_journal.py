"""Серверный журнал выгрузок Excel для 1С

Revision ID: c7e4f1a2b3d8
Revises: b9c4d3e2f1a0
Create Date: 2026-12-22 23:06:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c7e4f1a2b3d8"
down_revision: str | Sequence[str] | None = "b9c4d3e2f1a0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Создаёт таблицу export_journal для хранения метаданных серверных выгрузок Excel."""
    op.create_table(
        "export_journal",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("user_account_id", sa.Integer(), nullable=True),
        sa.Column("user_name", sa.String(length=255), nullable=False),
        sa.Column("year", sa.SmallInteger(), nullable=False),
        sa.Column("department", sa.String(length=150), nullable=True),
        sa.Column("control_group_id", sa.Integer(), nullable=True),
        sa.Column("control_group_name", sa.String(length=150), nullable=True),
        sa.Column("status_filter", sa.String(length=50), nullable=False),
        sa.Column(
            "template",
            sa.String(length=50),
            server_default=sa.text("'1С: ЗУП 3.1'"),
            nullable=False,
        ),
        sa.Column("file_name", sa.String(length=255), nullable=False),
        sa.Column("file_size", sa.Integer(), nullable=False),
        sa.Column("download_url", sa.String(length=500), nullable=True),
        sa.CheckConstraint("year BETWEEN 1900 AND 2100", name="ck_export_journal_year_range"),
        sa.CheckConstraint("file_size >= 0", name="ck_export_journal_file_size_non_negative"),
        sa.CheckConstraint("btrim(user_name) <> ''", name="ck_export_journal_user_name_non_empty"),
        sa.CheckConstraint("department IS NULL OR btrim(department) <> ''", name="ck_export_journal_department_non_empty"),
        sa.CheckConstraint("btrim(status_filter) <> ''", name="ck_export_journal_status_filter_non_empty"),
        sa.CheckConstraint("btrim(file_name) <> ''", name="ck_export_journal_file_name_non_empty"),
        sa.ForeignKeyConstraint(["control_group_id"], ["control_groups.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_export_journal_created_at_id",
        "export_journal",
        [sa.desc("created_at"), sa.desc("id")],
        unique=False,
    )
    op.create_index(
        "ix_export_journal_year_created",
        "export_journal",
        ["year", sa.desc("created_at"), sa.desc("id")],
        unique=False,
    )
    op.create_index(
        "ix_export_journal_control_group_id",
        "export_journal",
        ["control_group_id"],
        unique=False,
        postgresql_where=sa.text("control_group_id IS NOT NULL"),
    )
    op.create_index(
        "ix_export_journal_user_account_id",
        "export_journal",
        ["user_account_id"],
        unique=False,
        postgresql_where=sa.text("user_account_id IS NOT NULL"),
    )
    op.create_index(
        "ix_export_journal_lower_department",
        "export_journal",
        [sa.text("lower(department)")],
        unique=False,
        postgresql_where=sa.text("department IS NOT NULL"),
    )


def downgrade() -> None:
    """Удаляет таблицу export_journal и связанные индексы."""
    op.drop_index("ix_export_journal_lower_department", table_name="export_journal")
    op.drop_index("ix_export_journal_user_account_id", table_name="export_journal")
    op.drop_index("ix_export_journal_control_group_id", table_name="export_journal")
    op.drop_index("ix_export_journal_year_created", table_name="export_journal")
    op.drop_index("ix_export_journal_created_at_id", table_name="export_journal")
    op.drop_table("export_journal")

"""Сохранение статистики последнего импорта XML в calendar_years.

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-27 00:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "e5f6a7b8c9d0"
down_revision: str | None = "d4e5f6a7b8c9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_STAT_COLUMNS: tuple[str, ...] = (
    "last_import_created",
    "last_import_updated",
    "last_import_deleted",
    "last_import_skipped_manual",
)


def upgrade() -> None:
    for column_name in _STAT_COLUMNS:
        op.add_column("calendar_years", sa.Column(column_name, sa.Integer(), nullable=True))
    for column_name in _STAT_COLUMNS:
        op.create_check_constraint(
            f"ck_calendar_years_{column_name}_non_negative",
            "calendar_years",
            f"{column_name} IS NULL OR {column_name} >= 0",
        )


def downgrade() -> None:
    for column_name in reversed(_STAT_COLUMNS):
        op.drop_constraint(f"ck_calendar_years_{column_name}_non_negative", "calendar_years", type_="check")
    for column_name in reversed(_STAT_COLUMNS):
        op.drop_column("calendar_years", column_name)

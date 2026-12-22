"""Расширена колонка export_journal.status_filter до VARCHAR(100)

Revision ID: a1b2c3d4e5f6
Revises: f4a5b6c7d8e9
Create Date: 2026-12-23 00:05:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a1b2c3d4e5f6"
down_revision: str | Sequence[str] | None = "f4a5b6c7d8e9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Расширяет колонку export_journal.status_filter с VARCHAR(50) до VARCHAR(100)."""
    op.alter_column(
        "export_journal",
        "status_filter",
        existing_type=sa.String(length=50),
        type_=sa.String(length=100),
        existing_nullable=False,
    )


def downgrade() -> None:
    """Сужает колонку export_journal.status_filter обратно до VARCHAR(50)."""
    op.alter_column(
        "export_journal",
        "status_filter",
        existing_type=sa.String(length=100),
        type_=sa.String(length=50),
        existing_nullable=False,
    )

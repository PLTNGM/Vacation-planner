"""разрешает повторные списания и возвраты дней по одной заявке

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-12-23 13:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3d4e5f6a7b8"
down_revision: str | Sequence[str] | None = "b2c3d4e5f6a7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Заменяет уникальный индекс (request_id, entry_type) на обычный для циклов approved -> revision -> approved."""
    op.drop_index("uq_vacation_balance_entries_request_type", table_name="vacation_balance_entries")
    op.create_index(
        "ix_vacation_balance_entries_request_type",
        "vacation_balance_entries",
        ["vacation_request_id", "entry_type"],
        unique=False,
        postgresql_where=sa.text("vacation_request_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Возвращает уникальность пары (request_id, entry_type); падает, если в таблице уже есть дубли."""
    op.drop_index("ix_vacation_balance_entries_request_type", table_name="vacation_balance_entries")
    op.create_index(
        "uq_vacation_balance_entries_request_type",
        "vacation_balance_entries",
        ["vacation_request_id", "entry_type"],
        unique=True,
        postgresql_where=sa.text("vacation_request_id IS NOT NULL"),
    )

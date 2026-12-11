"""добавлена привязка операций баланса к заявкам на отпуск

Revision ID: 9cdb23de86ee
Revises: a8edc7f57fae
Create Date: 2026-12-11 13:40:04.338224

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "9cdb23de86ee"
down_revision: str | Sequence[str] | None = "a8edc7f57fae"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

FK_VACATION_REQUEST_NAME = "fk_vacation_balance_entries_vacation_request_id"
CK_VACATION_REQUEST_CONSISTENCY = "ck_vacation_balance_entries_vacation_request_consistency"
UQ_REQUEST_TYPE_INDEX = "uq_vacation_balance_entries_request_type"


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("vacation_balance_entries", sa.Column("vacation_request_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        FK_VACATION_REQUEST_NAME,
        "vacation_balance_entries",
        "vacation_requests",
        ["vacation_request_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_check_constraint(
        CK_VACATION_REQUEST_CONSISTENCY,
        "vacation_balance_entries",
        "(entry_type IN ('vacation_deduction', 'vacation_refund') AND vacation_request_id IS NOT NULL) "
        "OR (entry_type IN ('annual_accrual', 'manual_adjustment') AND vacation_request_id IS NULL)",
    )
    op.create_index(
        UQ_REQUEST_TYPE_INDEX,
        "vacation_balance_entries",
        ["vacation_request_id", "entry_type"],
        unique=True,
        postgresql_where=sa.text("vacation_request_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        UQ_REQUEST_TYPE_INDEX,
        table_name="vacation_balance_entries",
        postgresql_where=sa.text("vacation_request_id IS NOT NULL"),
    )
    op.drop_constraint(CK_VACATION_REQUEST_CONSISTENCY, "vacation_balance_entries", type_="check")
    op.drop_constraint(FK_VACATION_REQUEST_NAME, "vacation_balance_entries", type_="foreignkey")
    op.drop_column("vacation_balance_entries", "vacation_request_id")

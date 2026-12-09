"""добавлена таблица сотрудников

Revision ID: 682194aba6b1
Revises: 3f50d14da71c
Create Date: 2026-12-09 14:50:06.911628

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "682194aba6b1"
down_revision: str | Sequence[str] | None = "3f50d14da71c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "employees",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("last_name", sa.String(length=100), nullable=False),
        sa.Column("first_name", sa.String(length=100), nullable=False),
        sa.Column("middle_name", sa.String(length=100), nullable=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("btrim(last_name) <> ''", name="ck_employees_last_name_non_empty"),
        sa.CheckConstraint("btrim(first_name) <> ''", name="ck_employees_first_name_non_empty"),
        sa.CheckConstraint("middle_name IS NULL OR btrim(middle_name) <> ''", name="ck_employees_middle_name_non_empty"),
        sa.CheckConstraint("btrim(email) <> ''", name="ck_employees_email_non_empty"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_employees_is_active_name", "employees", ["is_active", "last_name", "first_name", "id"], unique=False)
    op.create_index("uq_employees_lower_email", "employees", [sa.literal_column("lower(email)")], unique=True)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("uq_employees_lower_email", table_name="employees")
    op.drop_index("ix_employees_is_active_name", table_name="employees")
    op.drop_table("employees")

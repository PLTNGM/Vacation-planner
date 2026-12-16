"""добавлены кадровые реквизиты сотрудников

Revision ID: 9b88f2ddb0f8
Revises: a56f16d5fc60
Create Date: 2026-12-15 14:19:21.247173

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "9b88f2ddb0f8"
down_revision: str | Sequence[str] | None = "a56f16d5fc60"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("employees", sa.Column("tab_number", sa.String(length=50), nullable=True))
    op.add_column("employees", sa.Column("department", sa.String(length=150), nullable=True))
    op.add_column("employees", sa.Column("position", sa.String(length=150), nullable=True))
    op.create_check_constraint(
        "ck_employees_tab_number_non_empty",
        "employees",
        "tab_number IS NULL OR btrim(tab_number) <> ''",
    )
    op.create_check_constraint(
        "ck_employees_department_non_empty",
        "employees",
        "department IS NULL OR btrim(department) <> ''",
    )
    op.create_check_constraint(
        "ck_employees_position_non_empty",
        "employees",
        "position IS NULL OR btrim(position) <> ''",
    )
    op.create_index(
        "uq_employees_lower_tab_number",
        "employees",
        [sa.literal_column("lower(tab_number)")],
        unique=True,
        postgresql_where=sa.text("tab_number IS NOT NULL"),
    )
    op.create_index(
        "ix_employees_lower_department",
        "employees",
        [sa.literal_column("lower(department)")],
        unique=False,
        postgresql_where=sa.text("department IS NOT NULL"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(
        "ix_employees_lower_department",
        table_name="employees",
        postgresql_where=sa.text("department IS NOT NULL"),
    )
    op.drop_index(
        "uq_employees_lower_tab_number",
        table_name="employees",
        postgresql_where=sa.text("tab_number IS NOT NULL"),
    )
    op.drop_constraint("ck_employees_position_non_empty", "employees", type_="check")
    op.drop_constraint("ck_employees_department_non_empty", "employees", type_="check")
    op.drop_constraint("ck_employees_tab_number_non_empty", "employees", type_="check")
    op.drop_column("employees", "position")
    op.drop_column("employees", "department")
    op.drop_column("employees", "tab_number")

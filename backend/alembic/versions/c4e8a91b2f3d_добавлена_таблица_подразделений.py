"""добавлена таблица подразделений

Revision ID: c4e8a91b2f3d
Revises: 777769194709
Create Date: 2026-12-21 01:15:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c4e8a91b2f3d"
down_revision: str | Sequence[str] | None = "777769194709"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Создаёт таблицу departments, засевает её из employees.department и связывает employees.department_id."""
    op.create_table(
        "departments",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("parent_id", sa.Integer(), nullable=True),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_departments_name_non_empty"),
        sa.CheckConstraint("parent_id IS NULL OR parent_id <> id", name="ck_departments_not_self_parent"),
        sa.ForeignKeyConstraint(["parent_id"], ["departments.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "uq_departments_lower_name",
        "departments",
        [sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_index(
        "ix_departments_parent_id",
        "departments",
        ["parent_id"],
        unique=False,
        postgresql_where=sa.text("parent_id IS NOT NULL"),
    )
    op.create_index(
        "ix_departments_is_active_name",
        "departments",
        ["is_active", sa.literal_column("lower(name)"), "id"],
        unique=False,
    )

    op.execute(
        sa.text(
            """
            INSERT INTO departments (name, parent_id, is_active)
            SELECT DISTINCT ON (LOWER(btrim(department))) btrim(department), NULL, true
            FROM employees
            WHERE department IS NOT NULL AND btrim(department) <> ''
            ORDER BY LOWER(btrim(department)), id ASC
            """
        )
    )

    op.add_column("employees", sa.Column("department_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_employees_department_id_departments",
        "employees",
        "departments",
        ["department_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_employees_department_id",
        "employees",
        ["department_id"],
        unique=False,
        postgresql_where=sa.text("department_id IS NOT NULL"),
    )

    op.execute(
        sa.text(
            """
            UPDATE employees AS e
            SET department_id = d.id,
                department = d.name
            FROM departments AS d
            WHERE e.department IS NOT NULL
              AND btrim(e.department) <> ''
              AND LOWER(btrim(e.department)) = LOWER(d.name)
            """
        )
    )


def downgrade() -> None:
    """Удаляет связь employees.department_id и таблицу departments, сохраняя текстовое поле employees.department."""
    op.drop_index("ix_employees_department_id", table_name="employees")
    op.drop_constraint("fk_employees_department_id_departments", "employees", type_="foreignkey")
    op.drop_column("employees", "department_id")

    op.drop_index("ix_departments_is_active_name", table_name="departments")
    op.drop_index("ix_departments_parent_id", table_name="departments")
    op.drop_index("uq_departments_lower_name", table_name="departments")
    op.drop_table("departments")

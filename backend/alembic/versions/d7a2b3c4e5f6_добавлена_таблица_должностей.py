"""добавлена таблица должностей

Revision ID: d7a2b3c4e5f6
Revises: c4e8a91b2f3d
Create Date: 2026-12-21 15:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d7a2b3c4e5f6"
down_revision: str | Sequence[str] | None = "c4e8a91b2f3d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Создаёт таблицу positions, засевает её из employees.position и связывает employees.position_id."""
    op.create_table(
        "positions",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("btrim(name) <> ''", name="ck_positions_name_non_empty"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "uq_positions_lower_name",
        "positions",
        [sa.literal_column("lower(name)")],
        unique=True,
    )
    op.create_index(
        "ix_positions_is_active_name",
        "positions",
        ["is_active", sa.literal_column("lower(name)"), "id"],
        unique=False,
    )

    op.execute(
        sa.text(
            """
            INSERT INTO positions (name, is_active)
            SELECT DISTINCT ON (LOWER(btrim(position))) btrim(position), true
            FROM employees
            WHERE position IS NOT NULL AND btrim(position) <> ''
            ORDER BY LOWER(btrim(position)), id ASC
            """
        )
    )

    op.add_column("employees", sa.Column("position_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_employees_position_id_positions",
        "employees",
        "positions",
        ["position_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_employees_position_id",
        "employees",
        ["position_id"],
        unique=False,
        postgresql_where=sa.text("position_id IS NOT NULL"),
    )

    op.execute(
        sa.text(
            """
            UPDATE employees AS e
            SET position_id = p.id,
                position = p.name
            FROM positions AS p
            WHERE e.position IS NOT NULL
              AND btrim(e.position) <> ''
              AND LOWER(btrim(e.position)) = LOWER(p.name)
            """
        )
    )


def downgrade() -> None:
    """Удаляет связь employees.position_id и таблицу positions, сохраняя текстовое поле employees.position."""
    op.drop_index("ix_employees_position_id", table_name="employees")
    op.drop_constraint("fk_employees_position_id_positions", "employees", type_="foreignkey")
    op.drop_column("employees", "position_id")

    op.drop_index("ix_positions_is_active_name", table_name="positions")
    op.drop_index("uq_positions_lower_name", table_name="positions")
    op.drop_table("positions")

"""Область ответственности учётных записей

Revision ID: a8f3c2d1e4b5
Revises: d7a2b3c4e5f6
Create Date: 2026-12-21 16:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a8f3c2d1e4b5"
down_revision: str | Sequence[str] | None = "d7a2b3c4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Добавляет область ответственности учётной записи и привязку к контрольным группам."""
    op.add_column(
        "accounts",
        sa.Column(
            "responsibility_scope",
            sa.Enum(
                "none",
                "all",
                "department",
                "groups",
                name="responsibility_scope",
                native_enum=False,
                length=20,
            ),
            server_default=sa.text("'none'"),
            nullable=False,
        ),
    )
    op.add_column("accounts", sa.Column("scope_department_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_accounts_scope_department_id_departments",
        "accounts",
        "departments",
        ["scope_department_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_accounts_scope_department_id",
        "accounts",
        ["scope_department_id"],
        unique=False,
        postgresql_where=sa.text("scope_department_id IS NOT NULL"),
    )
    op.create_check_constraint(
        "ck_accounts_scope_department_consistency",
        "accounts",
        "(responsibility_scope = 'department' AND scope_department_id IS NOT NULL) "
        "OR (responsibility_scope <> 'department' AND scope_department_id IS NULL)",
    )
    op.execute(sa.text("UPDATE accounts SET responsibility_scope = 'all' WHERE system_role IN ('admin', 'manager')"))

    op.create_table(
        "account_scope_groups",
        sa.Column("account_id", sa.Integer(), nullable=False),
        sa.Column("control_group_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["control_group_id"], ["control_groups.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("account_id", "control_group_id"),
    )
    op.create_index(
        "ix_account_scope_groups_control_group_id",
        "account_scope_groups",
        ["control_group_id"],
        unique=False,
    )


def downgrade() -> None:
    """Удаляет область ответственности учётных записей и привязку к контрольным группам."""
    op.drop_index("ix_account_scope_groups_control_group_id", table_name="account_scope_groups")
    op.drop_table("account_scope_groups")
    op.drop_constraint("ck_accounts_scope_department_consistency", "accounts", type_="check")
    op.drop_index("ix_accounts_scope_department_id", table_name="accounts")
    op.drop_constraint("fk_accounts_scope_department_id_departments", "accounts", type_="foreignkey")
    op.drop_column("accounts", "scope_department_id")
    op.drop_column("accounts", "responsibility_scope")

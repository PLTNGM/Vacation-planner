"""Область ответственности приглашений и ограничения роль-область

Revision ID: b9c4d3e2f1a0
Revises: a8f3c2d1e4b5
Create Date: 2026-12-21 23:20:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b9c4d3e2f1a0"
down_revision: str | Sequence[str] | None = "a8f3c2d1e4b5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_ROLE_SCOPE_CHECK_SQL = (
    "(system_role = 'employee' AND responsibility_scope = 'none') "
    "OR (system_role = 'admin' AND responsibility_scope = 'all') "
    "OR (system_role = 'manager' AND responsibility_scope IN ('all', 'department', 'groups'))"
)
_SCOPE_DEPT_CHECK_SQL = (
    "(responsibility_scope = 'department' AND scope_department_id IS NOT NULL) "
    "OR (responsibility_scope <> 'department' AND scope_department_id IS NULL)"
)


def upgrade() -> None:
    """Добавляет область ответственности для инвайтов и ограничения согласованности role <-> scope."""
    # Приводим существующие строки accounts к инварианту перед включением CHECK.
    op.execute(
        sa.text(
            "DELETE FROM account_scope_groups "
            "WHERE account_id IN (SELECT id FROM accounts WHERE system_role IN ('employee', 'admin'))"
        )
    )
    op.execute(
        sa.text(
            "UPDATE accounts SET responsibility_scope = 'none', scope_department_id = NULL "
            "WHERE system_role = 'employee' AND (responsibility_scope <> 'none' OR scope_department_id IS NOT NULL)"
        )
    )
    op.execute(
        sa.text(
            "UPDATE accounts SET responsibility_scope = 'all', scope_department_id = NULL "
            "WHERE system_role = 'admin' AND (responsibility_scope <> 'all' OR scope_department_id IS NOT NULL)"
        )
    )
    op.execute(
        sa.text(
            "UPDATE accounts SET responsibility_scope = 'all', scope_department_id = NULL "
            "WHERE system_role = 'manager' AND responsibility_scope = 'none'"
        )
    )
    op.create_check_constraint("ck_accounts_role_scope_consistency", "accounts", _ROLE_SCOPE_CHECK_SQL)

    op.add_column(
        "account_invites",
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
    op.add_column("account_invites", sa.Column("scope_department_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_account_invites_scope_department_id_departments",
        "account_invites",
        "departments",
        ["scope_department_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_account_invites_scope_department_id",
        "account_invites",
        ["scope_department_id"],
        unique=False,
        postgresql_where=sa.text("scope_department_id IS NOT NULL"),
    )
    op.execute(sa.text("UPDATE account_invites SET responsibility_scope = 'all' WHERE system_role IN ('admin', 'manager')"))
    op.create_check_constraint("ck_account_invites_scope_department_consistency", "account_invites", _SCOPE_DEPT_CHECK_SQL)
    op.create_check_constraint("ck_account_invites_role_scope_consistency", "account_invites", _ROLE_SCOPE_CHECK_SQL)

    op.create_table(
        "account_invite_scope_groups",
        sa.Column("invite_id", sa.Integer(), nullable=False),
        sa.Column("control_group_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["invite_id"], ["account_invites.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["control_group_id"], ["control_groups.id"], ondelete="RESTRICT"),
        sa.PrimaryKeyConstraint("invite_id", "control_group_id"),
    )
    op.create_index(
        "ix_account_invite_scope_groups_control_group_id",
        "account_invite_scope_groups",
        ["control_group_id"],
        unique=False,
    )


def downgrade() -> None:
    """Удаляет область ответственности инвайтов и ограничения согласованности role <-> scope."""
    op.drop_index("ix_account_invite_scope_groups_control_group_id", table_name="account_invite_scope_groups")
    op.drop_table("account_invite_scope_groups")
    op.drop_constraint("ck_account_invites_role_scope_consistency", "account_invites", type_="check")
    op.drop_constraint("ck_account_invites_scope_department_consistency", "account_invites", type_="check")
    op.drop_index("ix_account_invites_scope_department_id", table_name="account_invites")
    op.drop_constraint("fk_account_invites_scope_department_id_departments", "account_invites", type_="foreignkey")
    op.drop_column("account_invites", "scope_department_id")
    op.drop_column("account_invites", "responsibility_scope")
    op.drop_constraint("ck_accounts_role_scope_consistency", "accounts", type_="check")

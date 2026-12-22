"""Добавлена таблица request_messages для переписки и возвратов на доработку

Revision ID: d2e3f4a5b6c7
Revises: c1d2e3f4a5b6
Create Date: 2026-12-22 23:35:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d2e3f4a5b6c7"
down_revision: str | Sequence[str] | None = "c1d2e3f4a5b6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_AUTHOR_ROLE_CHECK_SQL = "author_role IN ('employee', 'manager', 'admin', 'system')"
_KIND_CHECK_SQL = "kind IN ('message', 'revision', 'comment')"


def upgrade() -> None:
    """Создаёт таблицу request_messages без поля read_at с ON DELETE SET NULL на period_id и author_account_id."""
    op.create_table(
        "request_messages",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("request_id", sa.Integer(), nullable=False),
        sa.Column("period_id", sa.Integer(), nullable=True),
        sa.Column("author_account_id", sa.Integer(), nullable=True),
        sa.Column(
            "author_role",
            sa.Enum(
                "employee",
                "manager",
                "admin",
                "system",
                name="request_message_author_role",
                native_enum=False,
                length=20,
            ),
            nullable=False,
        ),
        sa.Column(
            "kind",
            sa.Enum(
                "message",
                "revision",
                "comment",
                name="request_message_kind",
                native_enum=False,
                length=20,
            ),
            nullable=False,
        ),
        sa.Column("reason", sa.String(length=50), nullable=True),
        sa.Column("text", sa.String(length=800), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(_AUTHOR_ROLE_CHECK_SQL, name="ck_request_messages_author_role_valid"),
        sa.CheckConstraint(_KIND_CHECK_SQL, name="ck_request_messages_kind_valid"),
        sa.CheckConstraint("btrim(text) <> ''", name="ck_request_messages_text_non_empty"),
        sa.ForeignKeyConstraint(["author_account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["period_id"], ["vacation_request_periods.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["request_id"], ["vacation_requests.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_request_messages_request_created_id",
        "request_messages",
        ["request_id", "created_at", "id"],
        unique=False,
    )


def downgrade() -> None:
    """Удаляет таблицу request_messages и её индекс."""
    op.drop_index("ix_request_messages_request_created_id", table_name="request_messages")
    op.drop_table("request_messages")

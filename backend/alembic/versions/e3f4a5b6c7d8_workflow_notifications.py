"""Добавлена таблица workflow_notifications для событийных уведомлений и единой ленты

Revision ID: e3f4a5b6c7d8
Revises: d2e3f4a5b6c7
Create Date: 2026-12-22 23:45:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e3f4a5b6c7d8"
down_revision: str | Sequence[str] | None = "d2e3f4a5b6c7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_WORKFLOW_NOTIFICATION_TYPES: tuple[str, ...] = (
    "request_approved",
    "request_returned",
    "request_rejected",
    "request_comment",
    "manager_message",
    "request_submitted",
    "employee_reply",
    "collision_in_group",
    "problem_group",
    "campaign_started",
    "campaign_published",
    "campaign_completed",
    "deadline_approaching",
    "import_completed",
    "import_failed",
)
_TYPE_CHECK_SQL = "type IN (" + ", ".join(f"'{value}'" for value in _WORKFLOW_NOTIFICATION_TYPES) + ")"


def upgrade() -> None:
    """Создаёт таблицу workflow_notifications с частичным уникальным индексом дедупликации."""
    op.create_table(
        "workflow_notifications",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("recipient_account_id", sa.Integer(), nullable=False),
        sa.Column("actor_account_id", sa.Integer(), nullable=True),
        sa.Column(
            "type",
            sa.Enum(
                *_WORKFLOW_NOTIFICATION_TYPES,
                name="workflow_notification_type",
                native_enum=False,
                length=40,
            ),
            nullable=False,
        ),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("text", sa.String(length=800), nullable=False),
        sa.Column("link", sa.String(length=300), nullable=True),
        sa.Column("is_read", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("dedup_key", sa.String(length=160), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(_TYPE_CHECK_SQL, name="ck_workflow_notifications_type_valid"),
        sa.CheckConstraint("btrim(title) <> ''", name="ck_workflow_notifications_title_non_empty"),
        sa.CheckConstraint("btrim(text) <> ''", name="ck_workflow_notifications_text_non_empty"),
        sa.CheckConstraint(
            "(is_read = false AND read_at IS NULL) OR (is_read = true AND read_at IS NOT NULL)",
            name="ck_workflow_notifications_read_consistency",
        ),
        sa.ForeignKeyConstraint(["actor_account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["recipient_account_id"], ["accounts.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "uq_workflow_notifications_dedup",
        "workflow_notifications",
        ["recipient_account_id", "dedup_key"],
        unique=True,
        postgresql_where=sa.text("dedup_key IS NOT NULL"),
    )
    op.create_index(
        "ix_workflow_notifications_recipient_read_created_id",
        "workflow_notifications",
        ["recipient_account_id", "is_read", sa.desc("created_at"), sa.desc("id")],
        unique=False,
    )
    op.create_index(
        "ix_workflow_notifications_actor_account_id",
        "workflow_notifications",
        ["actor_account_id"],
        unique=False,
        postgresql_where=sa.text("actor_account_id IS NOT NULL"),
    )


def downgrade() -> None:
    """Удаляет таблицу workflow_notifications и все её индексы."""
    op.drop_index("ix_workflow_notifications_actor_account_id", table_name="workflow_notifications")
    op.drop_index("ix_workflow_notifications_recipient_read_created_id", table_name="workflow_notifications")
    op.drop_index("uq_workflow_notifications_dedup", table_name="workflow_notifications")
    op.drop_table("workflow_notifications")

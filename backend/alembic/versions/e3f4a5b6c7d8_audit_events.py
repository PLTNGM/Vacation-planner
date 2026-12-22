"""Добавлены таблицы vacation_request_events и control_group_events для истории и протокола аудита

Revision ID: e3f4a5b6c7d8
Revises: d2e3f4a5b6c7
Create Date: 2026-12-22 23:45:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e3f4a5b6c7d8"
down_revision: str | Sequence[str] | None = "d2e3f4a5b6c7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_REQUEST_EVENT_TYPES = (
    "created",
    "submitted",
    "resubmitted",
    "period_changed",
    "message",
    "comment",
    "returned",
    "approved",
    "approved_with_reason",
    "rejected",
    "withdrawn",
    "approval_cancelled",
    "cancelled",
)
_GROUP_EVENT_TYPES = (
    "created",
    "updated",
    "archived",
    "member_added",
    "member_removed",
    "role_changed",
)
_REQUEST_EVENT_TYPE_CHECK_SQL = (
    "event_type IN ('created', 'submitted', 'resubmitted', 'period_changed', 'message', 'comment', "
    "'returned', 'approved', 'approved_with_reason', 'rejected', 'withdrawn', 'approval_cancelled', 'cancelled')"
)
_GROUP_EVENT_TYPE_CHECK_SQL = "event_type IN ('created', 'updated', 'archived', 'member_added', 'member_removed', 'role_changed')"


def upgrade() -> None:
    """Создаёт таблицы vacation_request_events и control_group_events с индексами истории и аудита."""
    op.create_table(
        "vacation_request_events",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("request_id", sa.Integer(), nullable=False),
        sa.Column(
            "event_type",
            sa.Enum(*_REQUEST_EVENT_TYPES, name="vacation_request_event_type", native_enum=False, length=30),
            nullable=False,
        ),
        sa.Column("actor_account_id", sa.Integer(), nullable=True),
        sa.Column("comment", sa.String(length=800), nullable=True),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("is_draft_event", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(_REQUEST_EVENT_TYPE_CHECK_SQL, name="ck_vacation_request_events_event_type_valid"),
        sa.CheckConstraint("comment IS NULL OR btrim(comment) <> ''", name="ck_vacation_request_events_comment_non_empty"),
        sa.ForeignKeyConstraint(["actor_account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["request_id"], ["vacation_requests.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_vacation_request_events_request_created_id",
        "vacation_request_events",
        ["request_id", sa.literal_column("created_at DESC"), sa.literal_column("id DESC")],
        unique=False,
    )
    op.create_index(
        "ix_vacation_request_events_created_id",
        "vacation_request_events",
        [sa.literal_column("created_at DESC"), sa.literal_column("id DESC")],
        unique=False,
    )
    op.create_index(
        "ix_vacation_request_events_actor_account_id",
        "vacation_request_events",
        ["actor_account_id"],
        unique=False,
    )

    op.create_table(
        "control_group_events",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("control_group_id", sa.Integer(), nullable=False),
        sa.Column(
            "event_type",
            sa.Enum(*_GROUP_EVENT_TYPES, name="control_group_event_type", native_enum=False, length=30),
            nullable=False,
        ),
        sa.Column("actor_account_id", sa.Integer(), nullable=True),
        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(_GROUP_EVENT_TYPE_CHECK_SQL, name="ck_control_group_events_event_type_valid"),
        sa.ForeignKeyConstraint(["actor_account_id"], ["accounts.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["control_group_id"], ["control_groups.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_control_group_events_group_created_id",
        "control_group_events",
        ["control_group_id", sa.literal_column("created_at DESC"), sa.literal_column("id DESC")],
        unique=False,
    )
    op.create_index(
        "ix_control_group_events_created_id",
        "control_group_events",
        [sa.literal_column("created_at DESC"), sa.literal_column("id DESC")],
        unique=False,
    )
    op.create_index(
        "ix_control_group_events_actor_account_id",
        "control_group_events",
        ["actor_account_id"],
        unique=False,
    )


def downgrade() -> None:
    """Удаляет таблицы control_group_events и vacation_request_events и их индексы."""
    op.drop_index("ix_control_group_events_actor_account_id", table_name="control_group_events")
    op.drop_index("ix_control_group_events_created_id", table_name="control_group_events")
    op.drop_index("ix_control_group_events_group_created_id", table_name="control_group_events")
    op.drop_table("control_group_events")

    op.drop_index("ix_vacation_request_events_actor_account_id", table_name="vacation_request_events")
    op.drop_index("ix_vacation_request_events_created_id", table_name="vacation_request_events")
    op.drop_index("ix_vacation_request_events_request_created_id", table_name="vacation_request_events")
    op.drop_table("vacation_request_events")

"""Добавлена рассылка напоминаний кампании, CHECK на event_type и тип campaign_reminder.

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-27 12:25:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "f6a7b8c9d0e1"
down_revision: str | None = "e5f6a7b8c9d0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_CAMPAIGN_EVENT_TYPES: tuple[str, ...] = (
    "created",
    "updated",
    "published",
    "completed",
    "reminded",
)
_CAMPAIGN_EVENT_TYPE_CHECK_SQL = "event_type IN (" + ", ".join(f"'{value}'" for value in _CAMPAIGN_EVENT_TYPES) + ")"

_OLD_WORKFLOW_NOTIFICATION_TYPES: tuple[str, ...] = (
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
_NEW_WORKFLOW_NOTIFICATION_TYPES: tuple[str, ...] = (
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
    "campaign_reminder",
    "deadline_approaching",
    "import_completed",
    "import_failed",
)
_OLD_TYPE_CHECK_SQL = "type IN (" + ", ".join(f"'{value}'" for value in _OLD_WORKFLOW_NOTIFICATION_TYPES) + ")"
_NEW_TYPE_CHECK_SQL = "type IN (" + ", ".join(f"'{value}'" for value in _NEW_WORKFLOW_NOTIFICATION_TYPES) + ")"


def upgrade() -> None:
    """Добавляет last_reminder_at, CHECK на event_type и расширяет ck_workflow_notifications_type_valid."""
    op.add_column("planning_campaigns", sa.Column("last_reminder_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "ck_planning_campaign_events_event_type_valid",
        "planning_campaign_events",
        _CAMPAIGN_EVENT_TYPE_CHECK_SQL,
    )
    op.drop_constraint("ck_workflow_notifications_type_valid", "workflow_notifications", type_="check")
    op.create_check_constraint(
        "ck_workflow_notifications_type_valid",
        "workflow_notifications",
        _NEW_TYPE_CHECK_SQL,
    )


def downgrade() -> None:
    """Откатывает last_reminder_at, CHECK на event_type и возвращает прежний список типов уведомлений."""
    op.drop_constraint("ck_workflow_notifications_type_valid", "workflow_notifications", type_="check")
    op.create_check_constraint(
        "ck_workflow_notifications_type_valid",
        "workflow_notifications",
        _OLD_TYPE_CHECK_SQL,
    )
    op.drop_constraint("ck_planning_campaign_events_event_type_valid", "planning_campaign_events", type_="check")
    op.drop_column("planning_campaigns", "last_reminder_at")

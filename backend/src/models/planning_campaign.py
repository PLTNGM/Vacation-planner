from datetime import date, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Integer,
    SmallInteger,
    String,
    desc,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base
from src.models.account import Account
from src.models.calendar import MAX_YEAR, MIN_YEAR


class CampaignStatus(StrEnum):
    """Статус жизненного цикла кампании планирования отпусков."""

    DRAFT = "draft"
    ACTIVE = "active"
    DONE = "done"


class CampaignEventType(StrEnum):
    """Тип события аудита в истории кампании планирования."""

    CREATED = "created"
    UPDATED = "updated"
    PUBLISHED = "published"
    COMPLETED = "completed"
    REMINDED = "reminded"


CAMPAIGN_EVENT_TYPE_VALUES: tuple[str, ...] = tuple(item.value for item in CampaignEventType)
_EVENT_TYPE_CHECK_SQL = "event_type IN (" + ", ".join(f"'{value}'" for value in CAMPAIGN_EVENT_TYPE_VALUES) + ")"


class PlanningCampaign(Base):
    """Ежегодная кампания планирования и согласования отпусков на один календарный год."""

    __tablename__ = "planning_campaigns"
    __table_args__ = (
        CheckConstraint(f"year BETWEEN {MIN_YEAR} AND {MAX_YEAR}", name="ck_planning_campaigns_year_range"),
        CheckConstraint("intake_start_date <= intake_end_date", name="ck_planning_campaigns_intake_order"),
        CheckConstraint("approval_start_date <= approval_end_date", name="ck_planning_campaigns_approval_order"),
        CheckConstraint("approval_start_date >= intake_end_date", name="ck_planning_campaigns_stages_order"),
        CheckConstraint("EXTRACT(YEAR FROM approval_end_date) <= year", name="ck_planning_campaigns_approval_end_year"),
        CheckConstraint("min_continuous_days BETWEEN 1 AND 366", name="ck_planning_campaigns_min_continuous_days"),
        CheckConstraint("max_periods BETWEEN 1 AND 50", name="ck_planning_campaigns_max_periods"),
        CheckConstraint(
            "(status = 'draft' AND published_at IS NULL AND completed_at IS NULL) "
            "OR (status = 'active' AND published_at IS NOT NULL AND completed_at IS NULL) "
            "OR (status = 'done' AND published_at IS NOT NULL AND completed_at IS NOT NULL AND completed_at >= published_at)",
            name="ck_planning_campaigns_status_timestamps",
        ),
        Index("uq_planning_campaigns_year", "year", unique=True),
        Index(
            "uq_planning_campaigns_single_active",
            "status",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
        Index("ix_planning_campaigns_status_year", "status", desc("year"), desc("id")),
        Index("ix_planning_campaigns_responsible_account_id", "responsible_account_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    year: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    status: Mapped[CampaignStatus] = mapped_column(
        Enum(
            CampaignStatus,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="campaign_status",
        ),
        nullable=False,
        default=CampaignStatus.DRAFT,
        server_default=text("'draft'"),
    )
    intake_start_date: Mapped[date] = mapped_column(Date, nullable=False)
    intake_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    approval_start_date: Mapped[date] = mapped_column(Date, nullable=False)
    approval_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    min_continuous_days: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=14,
        server_default=text("14"),
    )
    max_periods: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=3,
        server_default=text("3"),
    )
    responsible_account_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="RESTRICT"),
        nullable=False,
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_reminder_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    responsible_account: Mapped[Account] = relationship(Account, foreign_keys=[responsible_account_id])
    events: Mapped[list["PlanningCampaignEvent"]] = relationship(
        "PlanningCampaignEvent",
        back_populates="campaign",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by=lambda: (PlanningCampaignEvent.created_at.desc(), PlanningCampaignEvent.id.desc()),
    )


class PlanningCampaignEvent(Base):
    """Запись журнала событий и изменений кампании планирования."""

    __tablename__ = "planning_campaign_events"
    __table_args__ = (
        CheckConstraint(_EVENT_TYPE_CHECK_SQL, name="ck_planning_campaign_events_event_type_valid"),
        CheckConstraint("comment IS NULL OR btrim(comment) <> ''", name="ck_planning_campaign_events_comment_non_empty"),
        Index("ix_planning_campaign_events_campaign_created", "campaign_id", desc("created_at"), desc("id")),
        Index("ix_planning_campaign_events_actor_account_id", "actor_account_id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    campaign_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("planning_campaigns.id", ondelete="CASCADE"),
        nullable=False,
    )
    event_type: Mapped[CampaignEventType] = mapped_column(
        Enum(
            CampaignEventType,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="campaign_event_type",
        ),
        nullable=False,
    )
    actor_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    comment: Mapped[str | None] = mapped_column(String(500), nullable=True)
    changes: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    campaign: Mapped[PlanningCampaign] = relationship(PlanningCampaign, back_populates="events")
    actor_account: Mapped[Account | None] = relationship(Account, foreign_keys=[actor_account_id])

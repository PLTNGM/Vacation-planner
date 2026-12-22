"""Multi-period заявки на отпуск и 7-статусный жизненный цикл

Revision ID: c1d2e3f4a5b6
Revises: b9c4d3e2f1a0
Create Date: 2026-12-22 23:10:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c1d2e3f4a5b6"
down_revision: str | Sequence[str] | None = "b9c4d3e2f1a0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_STATUS_CHECK_SQL = "status IN ('draft', 'pending', 'revision', 'approved', 'rejected', 'withdrawn', 'cancelled')"


def upgrade() -> None:
    """Переводит vacation_requests на двухуровневую модель vacation_requests + vacation_request_periods."""
    op.add_column("vacation_requests", sa.Column("planning_year", sa.SmallInteger(), nullable=True))
    op.add_column("vacation_requests", sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("vacation_requests", sa.Column("total_calendar_days", sa.Integer(), nullable=True))
    op.add_column("vacation_requests", sa.Column("total_vacation_days", sa.Integer(), nullable=True))
    op.add_column("vacation_requests", sa.Column("total_excluded_holidays", sa.Integer(), nullable=True))

    op.alter_column(
        "vacation_requests",
        "comment",
        existing_type=sa.String(length=500),
        type_=sa.String(length=800),
        existing_nullable=True,
    )
    op.alter_column(
        "vacation_requests",
        "decision_comment",
        existing_type=sa.String(length=500),
        type_=sa.String(length=800),
        existing_nullable=True,
    )
    op.alter_column(
        "vacation_requests",
        "status",
        existing_type=sa.Enum(
            "pending",
            "approved",
            "rejected",
            "cancelled",
            name="vacation_request_status",
            native_enum=False,
            length=20,
        ),
        type_=sa.Enum(
            "draft",
            "pending",
            "revision",
            "approved",
            "rejected",
            "withdrawn",
            "cancelled",
            name="vacation_request_status",
            native_enum=False,
            length=20,
        ),
        server_default=sa.text("'draft'"),
        existing_nullable=False,
    )
    op.create_check_constraint("ck_vacation_requests_status_valid", "vacation_requests", _STATUS_CHECK_SQL)

    op.create_table(
        "vacation_request_periods",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("request_id", sa.Integer(), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("calendar_days", sa.Integer(), nullable=False),
        sa.Column("vacation_days", sa.Integer(), nullable=False),
        sa.Column("excluded_holidays", sa.Integer(), nullable=False),
        sa.Column(
            "unverified_years",
            postgresql.ARRAY(sa.Integer()),
            server_default=sa.text("'{}'::integer[]"),
            nullable=False,
        ),
        sa.Column("needs_revision", sa.Boolean(), server_default=sa.text("false"), nullable=False),
        sa.Column("revision_note", sa.String(length=800), nullable=True),
        sa.Column("sort_order", sa.SmallInteger(), server_default=sa.text("0"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("end_date >= start_date", name="ck_vacation_request_periods_date_order"),
        sa.CheckConstraint("calendar_days >= 1", name="ck_vacation_request_periods_calendar_days_positive"),
        sa.CheckConstraint("vacation_days >= 1", name="ck_vacation_request_periods_vacation_days_positive"),
        sa.CheckConstraint("excluded_holidays >= 0", name="ck_vacation_request_periods_excluded_holidays_non_negative"),
        sa.CheckConstraint(
            "revision_note IS NULL OR btrim(revision_note) <> ''",
            name="ck_vacation_request_periods_revision_note_non_empty",
        ),
        sa.ForeignKeyConstraint(["request_id"], ["vacation_requests.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_vacation_request_periods_request_start_id",
        "vacation_request_periods",
        ["request_id", "start_date", "id"],
        unique=False,
    )
    op.create_index(
        "ix_vacation_request_periods_dates",
        "vacation_request_periods",
        ["start_date", "end_date"],
        unique=False,
    )

    # Перенос существующих записей по схеме 1 -> 1+1 с сохранением id, status и ссылок из журнала баланса.
    op.execute(
        sa.text(
            "UPDATE vacation_requests "
            "SET planning_year = EXTRACT(YEAR FROM start_date)::smallint, "
            "    total_calendar_days = calendar_days, "
            "    total_vacation_days = vacation_days, "
            "    total_excluded_holidays = excluded_holidays, "
            "    submitted_at = created_at"
        )
    )
    op.execute(
        sa.text(
            "INSERT INTO vacation_request_periods ("
            "    request_id, start_date, end_date, calendar_days, vacation_days, "
            "    excluded_holidays, unverified_years, needs_revision, revision_note, "
            "    sort_order, created_at, updated_at"
            ") "
            "SELECT "
            "    id, start_date, end_date, calendar_days, vacation_days, "
            "    excluded_holidays, unverified_years, false, NULL, "
            "    0, created_at, updated_at "
            "FROM vacation_requests"
        )
    )

    op.alter_column("vacation_requests", "planning_year", existing_type=sa.SmallInteger(), nullable=False)
    op.alter_column("vacation_requests", "total_calendar_days", existing_type=sa.Integer(), nullable=False)
    op.alter_column("vacation_requests", "total_vacation_days", existing_type=sa.Integer(), nullable=False)
    op.alter_column("vacation_requests", "total_excluded_holidays", existing_type=sa.Integer(), nullable=False)

    op.create_check_constraint(
        "ck_vacation_requests_planning_year_range",
        "vacation_requests",
        "planning_year BETWEEN 1900 AND 2100",
    )
    op.create_check_constraint(
        "ck_vacation_requests_total_calendar_days_positive",
        "vacation_requests",
        "total_calendar_days >= 1",
    )
    op.create_check_constraint(
        "ck_vacation_requests_total_vacation_days_positive",
        "vacation_requests",
        "total_vacation_days >= 1",
    )
    op.create_check_constraint(
        "ck_vacation_requests_total_excluded_holidays_non_negative",
        "vacation_requests",
        "total_excluded_holidays >= 0",
    )

    op.drop_index("ix_vacation_requests_status_start_id", table_name="vacation_requests")
    op.drop_index("ix_vacation_requests_employee_status_dates", table_name="vacation_requests")
    op.drop_constraint("ck_vacation_requests_date_order", "vacation_requests", type_="check")
    op.drop_constraint("ck_vacation_requests_calendar_days_positive", "vacation_requests", type_="check")
    op.drop_constraint("ck_vacation_requests_vacation_days_positive", "vacation_requests", type_="check")
    op.drop_constraint("ck_vacation_requests_excluded_holidays_non_negative", "vacation_requests", type_="check")

    op.drop_column("vacation_requests", "excluded_holidays")
    op.drop_column("vacation_requests", "vacation_days")
    op.drop_column("vacation_requests", "calendar_days")
    op.drop_column("vacation_requests", "end_date")
    op.drop_column("vacation_requests", "start_date")

    op.create_index(
        "ix_vacation_requests_employee_year_status",
        "vacation_requests",
        ["employee_id", "planning_year", "status"],
        unique=False,
    )
    op.create_index(
        "ix_vacation_requests_status_year_id",
        "vacation_requests",
        ["status", "planning_year", "id"],
        unique=False,
    )


def downgrade() -> None:
    """Возвращает vacation_requests к плоской схеме с одним периодом на заявку."""
    op.drop_index("ix_vacation_requests_status_year_id", table_name="vacation_requests")
    op.drop_index("ix_vacation_requests_employee_year_status", table_name="vacation_requests")

    op.add_column("vacation_requests", sa.Column("start_date", sa.Date(), nullable=True))
    op.add_column("vacation_requests", sa.Column("end_date", sa.Date(), nullable=True))
    op.add_column("vacation_requests", sa.Column("calendar_days", sa.Integer(), nullable=True))
    op.add_column("vacation_requests", sa.Column("vacation_days", sa.Integer(), nullable=True))
    op.add_column("vacation_requests", sa.Column("excluded_holidays", sa.Integer(), nullable=True))

    op.execute(
        sa.text(
            "WITH first_period AS ("
            "    SELECT DISTINCT ON (request_id) "
            "        request_id, start_date, end_date, calendar_days, vacation_days, excluded_holidays "
            "    FROM vacation_request_periods "
            "    ORDER BY request_id, sort_order ASC, start_date ASC, id ASC"
            ") "
            "UPDATE vacation_requests AS vr "
            "SET start_date = fp.start_date, "
            "    end_date = fp.end_date, "
            "    calendar_days = fp.calendar_days, "
            "    vacation_days = fp.vacation_days, "
            "    excluded_holidays = fp.excluded_holidays "
            "FROM first_period AS fp "
            "WHERE vr.id = fp.request_id"
        )
    )

    op.alter_column("vacation_requests", "start_date", existing_type=sa.Date(), nullable=False)
    op.alter_column("vacation_requests", "end_date", existing_type=sa.Date(), nullable=False)
    op.alter_column("vacation_requests", "calendar_days", existing_type=sa.Integer(), nullable=False)
    op.alter_column("vacation_requests", "vacation_days", existing_type=sa.Integer(), nullable=False)
    op.alter_column("vacation_requests", "excluded_holidays", existing_type=sa.Integer(), nullable=False)

    op.create_check_constraint("ck_vacation_requests_date_order", "vacation_requests", "start_date <= end_date")
    op.create_check_constraint("ck_vacation_requests_calendar_days_positive", "vacation_requests", "calendar_days >= 1")
    op.create_check_constraint("ck_vacation_requests_vacation_days_positive", "vacation_requests", "vacation_days >= 1")
    op.create_check_constraint(
        "ck_vacation_requests_excluded_holidays_non_negative",
        "vacation_requests",
        "excluded_holidays >= 0",
    )

    op.create_index(
        "ix_vacation_requests_employee_status_dates",
        "vacation_requests",
        ["employee_id", "status", "start_date", "end_date"],
        unique=False,
    )
    op.create_index(
        "ix_vacation_requests_status_start_id",
        "vacation_requests",
        ["status", "start_date", "id"],
        unique=False,
    )

    op.drop_constraint("ck_vacation_requests_total_excluded_holidays_non_negative", "vacation_requests", type_="check")
    op.drop_constraint("ck_vacation_requests_total_vacation_days_positive", "vacation_requests", type_="check")
    op.drop_constraint("ck_vacation_requests_total_calendar_days_positive", "vacation_requests", type_="check")
    op.drop_constraint("ck_vacation_requests_planning_year_range", "vacation_requests", type_="check")

    op.drop_column("vacation_requests", "total_excluded_holidays")
    op.drop_column("vacation_requests", "total_vacation_days")
    op.drop_column("vacation_requests", "total_calendar_days")
    op.drop_column("vacation_requests", "submitted_at")
    op.drop_column("vacation_requests", "planning_year")

    op.drop_index("ix_vacation_request_periods_dates", table_name="vacation_request_periods")
    op.drop_index("ix_vacation_request_periods_request_start_id", table_name="vacation_request_periods")
    op.drop_table("vacation_request_periods")

    op.drop_constraint("ck_vacation_requests_status_valid", "vacation_requests", type_="check")
    op.alter_column(
        "vacation_requests",
        "status",
        existing_type=sa.Enum(
            "draft",
            "pending",
            "revision",
            "approved",
            "rejected",
            "withdrawn",
            "cancelled",
            name="vacation_request_status",
            native_enum=False,
            length=20,
        ),
        type_=sa.Enum(
            "pending",
            "approved",
            "rejected",
            "cancelled",
            name="vacation_request_status",
            native_enum=False,
            length=20,
        ),
        server_default=sa.text("'pending'"),
        existing_nullable=False,
    )
    op.alter_column(
        "vacation_requests",
        "decision_comment",
        existing_type=sa.String(length=800),
        type_=sa.String(length=500),
        existing_nullable=True,
    )
    op.alter_column(
        "vacation_requests",
        "comment",
        existing_type=sa.String(length=800),
        type_=sa.String(length=500),
        existing_nullable=True,
    )

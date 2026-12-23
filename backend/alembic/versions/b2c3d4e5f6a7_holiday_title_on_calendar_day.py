"""перенос названия праздника в день-исключение и удаление справочника holidays

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-23 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b2c3d4e5f6a7"
down_revision: str | Sequence[str] | None = "a1b2c3d4e5f6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Добавляет title дня-исключения, переносит названия праздников и удаляет таблицу holidays."""
    op.drop_constraint("ck_calendar_days_holiday_consistency", "calendar_days", type_="check")
    op.add_column("calendar_days", sa.Column("title", sa.String(length=255), nullable=True))
    op.execute(
        """
        UPDATE calendar_days AS cd
        SET title = h.title
        FROM holidays AS h
        WHERE cd.holiday_id = h.id
        """
    )
    op.drop_index("ix_calendar_days_holiday_id", table_name="calendar_days")
    op.drop_constraint("calendar_days_holiday_id_fkey", "calendar_days", type_="foreignkey")
    op.drop_column("calendar_days", "holiday_id")
    op.drop_index("uq_holidays_lower_title", table_name="holidays")
    op.drop_table("holidays")
    op.create_check_constraint(
        "ck_calendar_days_holiday_title_consistency",
        "calendar_days",
        "(day_type = 'holiday' AND title IS NOT NULL AND btrim(title) <> '') OR (day_type <> 'holiday' AND title IS NULL)",
    )


def downgrade() -> None:
    """Возвращает справочник holidays и holiday_id, восстанавливая связи по названиям праздников."""
    op.drop_constraint("ck_calendar_days_holiday_title_consistency", "calendar_days", type_="check")
    op.create_table(
        "holidays",
        sa.Column("id", sa.Integer(), sa.Identity(always=True), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.CheckConstraint("btrim(title) <> ''", name="ck_holidays_title_non_empty"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("uq_holidays_lower_title", "holidays", [sa.literal_column("lower(title)")], unique=True)
    op.add_column("calendar_days", sa.Column("holiday_id", sa.Integer(), nullable=True))
    op.execute(
        """
        INSERT INTO holidays (title)
        SELECT DISTINCT ON (lower(title)) title
        FROM calendar_days
        WHERE day_type = 'holiday' AND title IS NOT NULL AND btrim(title) <> ''
        ORDER BY lower(title), title
        """
    )
    op.execute(
        """
        UPDATE calendar_days AS cd
        SET holiday_id = h.id
        FROM holidays AS h
        WHERE cd.day_type = 'holiday' AND lower(h.title) = lower(cd.title)
        """
    )
    op.create_index("ix_calendar_days_holiday_id", "calendar_days", ["holiday_id"], unique=False)
    op.create_foreign_key(
        "calendar_days_holiday_id_fkey",
        "calendar_days",
        "holidays",
        ["holiday_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.drop_column("calendar_days", "title")
    op.create_check_constraint(
        "ck_calendar_days_holiday_consistency",
        "calendar_days",
        "(day_type = 'holiday' AND holiday_id IS NOT NULL) OR (day_type <> 'holiday' AND holiday_id IS NULL)",
    )

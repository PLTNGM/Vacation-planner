from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    Integer,
    SmallInteger,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from src.db import Base

MIN_YEAR = 1900
MAX_YEAR = 2100


class DayType(StrEnum):
    """Доменный тип дня-исключения производственного календаря."""

    HOLIDAY = "holiday"
    DAY_OFF = "day_off"
    SHORTENED = "shortened"
    WORKING_DAY = "working_day"


class DaySource(StrEnum):
    """Источник происхождения записи дня-исключения."""

    XML_IMPORT = "xml_import"
    MANUAL = "manual"


class CalendarYear(Base):
    """Метаданные ревизии производственного календаря за календарный год."""

    __tablename__ = "calendar_years"
    __table_args__ = (
        CheckConstraint(f"year BETWEEN {MIN_YEAR} AND {MAX_YEAR}", name="ck_calendar_years_year_range"),
        CheckConstraint(
            "last_import_created IS NULL OR last_import_created >= 0",
            name="ck_calendar_years_last_import_created_non_negative",
        ),
        CheckConstraint(
            "last_import_updated IS NULL OR last_import_updated >= 0",
            name="ck_calendar_years_last_import_updated_non_negative",
        ),
        CheckConstraint(
            "last_import_deleted IS NULL OR last_import_deleted >= 0",
            name="ck_calendar_years_last_import_deleted_non_negative",
        ),
        CheckConstraint(
            "last_import_skipped_manual IS NULL OR last_import_skipped_manual >= 0",
            name="ck_calendar_years_last_import_skipped_manual_non_negative",
        ),
    )

    year: Mapped[int] = mapped_column(SmallInteger, primary_key=True, autoincrement=False)
    xml_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    lang: Mapped[str | None] = mapped_column(String(10), nullable=True)
    country: Mapped[str | None] = mapped_column(String(10), nullable=True)
    imported_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    last_import_created: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_import_updated: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_import_deleted: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_import_skipped_manual: Mapped[int | None] = mapped_column(Integer, nullable=True)


class CalendarDay(Base):
    """Разреженная запись дня-исключения (отклонения от базовой пятидневки)."""

    __tablename__ = "calendar_days"
    __table_args__ = (
        CheckConstraint(
            "transferred_from IS NULL OR transferred_from <> day_date",
            name="ck_calendar_days_transferred_from_ne_day_date",
        ),
        CheckConstraint(
            "(day_type = 'holiday' AND title IS NOT NULL AND btrim(title) <> '') OR (day_type <> 'holiday' AND title IS NULL)",
            name="ck_calendar_days_holiday_title_consistency",
        ),
    )

    day_date: Mapped[date] = mapped_column(Date, primary_key=True)
    day_type: Mapped[DayType] = mapped_column(
        Enum(
            DayType,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="day_type",
        ),
        nullable=False,
    )
    title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    transferred_from: Mapped[date | None] = mapped_column(Date, nullable=True)
    source: Mapped[DaySource] = mapped_column(
        Enum(
            DaySource,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="day_source",
        ),
        nullable=False,
    )
    note: Mapped[str | None] = mapped_column(String(255), nullable=True)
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

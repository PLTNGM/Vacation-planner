from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from src.models.calendar import DaySource, DayType


class CalendarYearMetaResponse(BaseModel):
    """Схема метаданных ревизии календаря года."""

    model_config = ConfigDict(from_attributes=True)

    year: int
    xml_date: date | None
    lang: str | None
    country: str | None
    imported_at: datetime
    last_import_created: int | None = None
    last_import_updated: int | None = None
    last_import_deleted: int | None = None
    last_import_skipped_manual: int | None = None


class CalendarDayResponse(BaseModel):
    """Схема дня-исключения производственного календаря."""

    model_config = ConfigDict(from_attributes=True)

    day_date: date
    day_type: DayType
    title: str | None
    transferred_from: date | None
    source: DaySource
    note: str | None
    created_at: datetime
    updated_at: datetime


class CalendarDayCreate(BaseModel):
    """Схема ручного создания дня-исключения производственного календаря."""

    day_date: date
    day_type: DayType
    title: str | None = Field(default=None, max_length=255)
    transferred_from: date | None = None
    note: str | None = Field(default=None, max_length=255)


class CalendarDayUpdate(BaseModel):
    """Схема частичного обновления дня-исключения производственного календаря."""

    day_type: DayType | None = None
    title: str | None = Field(default=None, max_length=255)
    transferred_from: date | None = None
    note: str | None = Field(default=None, max_length=255)


class CalendarResponse(BaseModel):
    """Схема ответа чтения производственного календаря."""

    years: list[CalendarYearMetaResponse]
    days: list[CalendarDayResponse]


class CalendarImportResponse(BaseModel):
    """Схема результата импорта XML производственного календаря."""

    year: int
    xml_date: date | None
    imported_at: datetime
    overwrite_manual: bool
    created: int
    updated: int
    deleted: int
    skipped_manual: int
    skipped_manual_dates: list[date]

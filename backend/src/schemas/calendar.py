from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DayTypeLiteral = Literal["holiday", "day_off", "shortened", "working_day"]
DaySourceLiteral = Literal["xml_import", "manual"]


class _HolidayInput(BaseModel):
    """Общая схема валидации названия праздника."""

    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=255)


class HolidayCreate(_HolidayInput):
    """Схема создания праздника в справочнике."""


class HolidayUpdate(_HolidayInput):
    """Схема переименования праздника в справочнике."""


class HolidayResponse(BaseModel):
    """Схема праздника в ответе API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str


class CalendarYearMetaResponse(BaseModel):
    """Схема метаданных ревизии календаря года."""

    model_config = ConfigDict(from_attributes=True)

    year: int
    xml_date: date | None
    lang: str | None
    country: str | None
    imported_at: datetime


class CalendarDayResponse(BaseModel):
    """Схема дня-исключения производственного календаря."""

    model_config = ConfigDict(from_attributes=True)

    day_date: date
    day_type: DayTypeLiteral
    holiday: HolidayResponse | None
    transferred_from: date | None
    source: DaySourceLiteral
    note: str | None
    created_at: datetime
    updated_at: datetime


class CalendarDayCreate(BaseModel):
    """Схема ручного создания дня-исключения производственного календаря."""

    day_date: date
    day_type: DayTypeLiteral
    holiday_id: int | None = None
    transferred_from: date | None = None
    note: str | None = Field(default=None, max_length=255)


class CalendarDayUpdate(BaseModel):
    """Схема частичного обновления дня-исключения производственного календаря."""

    day_type: DayTypeLiteral | None = None
    holiday_id: int | None = None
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

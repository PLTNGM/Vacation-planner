from datetime import date
from typing import Self

from pydantic import BaseModel, Field, field_validator, model_validator

from src.models.calendar import MAX_YEAR, MIN_YEAR

MAX_PERIODS = 50
MAX_TOTAL_CALENDAR_DAYS = 3660


def validate_year_range(value: date) -> date:
    """Проверяет, что год даты входит в поддерживаемый диапазон календаря."""
    if not (MIN_YEAR <= value.year <= MAX_YEAR):
        raise ValueError(f"Год даты должен быть в диапазоне {MIN_YEAR}..{MAX_YEAR}")
    return value


class VacationPeriodInput(BaseModel):
    """Входной период отпуска (обе границы включительно)."""

    start_date: date
    end_date: date

    @property
    def calendar_days(self) -> int:
        """Возвращает календарную длительность периода в днях (обе границы включительно)."""
        return (self.end_date - self.start_date).days + 1

    @field_validator("start_date", "end_date")
    @classmethod
    def _validate_year_range(cls, value: date) -> date:
        """Проверяет, что год даты входит в поддерживаемый диапазон календаря."""
        return validate_year_range(value)

    @model_validator(mode="after")
    def _validate_date_order(self) -> Self:
        """Проверяет, что дата начала периода не позже даты окончания."""
        if self.start_date > self.end_date:
            raise ValueError("Дата начала start_date не может быть позже даты окончания end_date")
        return self


class VacationCalculateRequest(BaseModel):
    """Запрос расчёта отпускных дней для списка периодов отпуска."""

    periods: list[VacationPeriodInput] = Field(min_length=1, max_length=MAX_PERIODS)

    @field_validator("periods")
    @classmethod
    def _validate_no_overlaps(cls, periods: list[VacationPeriodInput]) -> list[VacationPeriodInput]:
        """Проверяет отсутствие пересечений и дубликатов среди периодов отпуска."""
        sorted_periods = sorted(periods, key=lambda period: (period.start_date, period.end_date))
        for prev, curr in zip(sorted_periods, sorted_periods[1:], strict=False):
            if curr.start_date <= prev.end_date:
                raise ValueError("Периоды отпуска не должны пересекаться или дублироваться")
        return periods

    @field_validator("periods")
    @classmethod
    def _validate_total_calendar_days(cls, periods: list[VacationPeriodInput]) -> list[VacationPeriodInput]:
        """Проверяет, что суммарная календарная длительность не превышает допустимый лимит."""
        total_days = sum(period.calendar_days for period in periods)
        if total_days > MAX_TOTAL_CALENDAR_DAYS:
            raise ValueError(f"Суммарная календарная длительность периодов не должна превышать {MAX_TOTAL_CALENDAR_DAYS} дней")
        return periods


class VacationPeriodResult(BaseModel):
    """Результат расчёта одного периода отпуска."""

    start_date: date
    end_date: date
    calendar_days: int
    vacation_days: int
    excluded_holidays: int


class VacationTotals(BaseModel):
    """Суммарные показатели по всем периодам отпуска в запросе."""

    calendar_days: int
    vacation_days: int
    excluded_holidays: int


class VacationCalculateResponse(BaseModel):
    """Ответ расчёта выбранных отпускных дней."""

    periods: list[VacationPeriodResult]
    total: VacationTotals
    unverified_years: list[int]

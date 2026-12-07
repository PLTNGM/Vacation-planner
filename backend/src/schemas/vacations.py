from datetime import date
from typing import Self

from pydantic import BaseModel, Field, field_validator, model_validator

from src.models.calendar import MAX_YEAR, MIN_YEAR


class VacationPeriodInput(BaseModel):
    """Входной период отпуска (обе границы включительно)."""

    start_date: date
    end_date: date

    @field_validator("start_date", "end_date")
    @classmethod
    def _validate_year_range(cls, value: date) -> date:
        """Проверяет, что год даты входит в поддерживаемый диапазон календаря."""
        if not (MIN_YEAR <= value.year <= MAX_YEAR):
            raise ValueError(f"Год даты должен быть в диапазоне {MIN_YEAR}..{MAX_YEAR}")
        return value

    @model_validator(mode="after")
    def _validate_date_order(self) -> Self:
        """Проверяет, что дата начала периода не позже даты окончания."""
        if self.start_date > self.end_date:
            raise ValueError("Дата начала start_date не может быть позже даты окончания end_date")
        return self


class VacationCalculateRequest(BaseModel):
    """Запрос расчёта отпускных дней для списка периодов отпуска."""

    periods: list[VacationPeriodInput] = Field(min_length=1)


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

from datetime import date, datetime
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator

from src.models.vacation_request import VacationRequestStatus
from src.schemas.common import normalize_optional_text
from src.schemas.vacations import MAX_TOTAL_CALENDAR_DAYS, VacationPeriodInput


class _VacationRequestCommentBase(BaseModel):
    """Общий базовый класс с нормализацией опционального комментария заявки."""

    model_config = ConfigDict(str_strip_whitespace=True)

    comment: str | None = Field(default=None, max_length=500)

    @field_validator("comment", mode="before")
    @classmethod
    def normalize_comment(cls, value: object) -> object:
        """Преобразует пустой комментарий в None."""
        return normalize_optional_text(value)


class VacationRequestCreate(VacationPeriodInput, _VacationRequestCommentBase):
    """Схема создания заявки на отпуск за один непрерывный период."""

    employee_id: StrictInt = Field(ge=1)

    @model_validator(mode="after")
    def _validate_max_calendar_days(self) -> Self:
        """Проверяет, что календарная длительность периода не превышает допустимый лимит."""
        if self.calendar_days > MAX_TOTAL_CALENDAR_DAYS:
            raise ValueError(f"Календарная длительность периода не должна превышать {MAX_TOTAL_CALENDAR_DAYS} дней")
        return self


class VacationRequestDecision(_VacationRequestCommentBase):
    """Схема решения по заявке на отпуск (утверждение или отклонение)."""

    reviewer_id: StrictInt | None = Field(default=None, ge=1)


class VacationRequestCancel(_VacationRequestCommentBase):
    """Схема отмены заявки на отпуск."""

    actor_employee_id: StrictInt | None = Field(default=None, ge=1)


class VacationRequestResponse(BaseModel):
    """Карточка заявки на отпуск в ответе API."""

    id: int
    employee_id: int
    employee_full_name: str
    start_date: date
    end_date: date
    status: VacationRequestStatus
    calendar_days: int
    vacation_days: int
    excluded_holidays: int
    unverified_years: list[int]
    comment: str | None
    reviewer_id: int | None
    reviewer_full_name: str | None
    reviewed_at: datetime | None
    decision_comment: str | None
    created_at: datetime
    updated_at: datetime


class VacationRequestListResponse(BaseModel):
    """Пагинированный список заявок на отпуск."""

    items: list[VacationRequestResponse]
    total: int
    limit: int
    offset: int

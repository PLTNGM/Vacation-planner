from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator

from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.vacation_balance import BalanceEntryType
from src.schemas.common import normalize_optional_text


class VacationBalanceSummaryResponse(BaseModel):
    """Сводка сквозного баланса отпускных дней сотрудника."""

    employee_id: int
    employee_full_name: str
    is_active: bool
    annual_vacation_days: int
    total_balance: int
    reserved_days: int
    available_balance: int
    used_days: int
    accrued_years: list[int]


class VacationBalanceEntryResponse(BaseModel):
    """Запись операции в журнале баланса отпускных дней."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    employee_id: int
    entry_type: BalanceEntryType
    days_delta: int
    accrual_year: int | None
    vacation_request_id: int | None
    comment: str | None
    created_by_employee_id: int | None
    created_by_employee_full_name: str | None
    created_at: datetime


class VacationBalanceAccrualCreate(BaseModel):
    """Схема точечного начисления годовой нормы отпуска за год."""

    model_config = ConfigDict(str_strip_whitespace=True)

    year: StrictInt = Field(ge=MIN_YEAR, le=MAX_YEAR)
    comment: str | None = Field(default=None, max_length=500)
    created_by_employee_id: StrictInt | None = Field(default=None, ge=1)

    @field_validator("comment", mode="before")
    @classmethod
    def normalize_comment(cls, value: object) -> object:
        """Преобразует пустой комментарий в None."""
        return normalize_optional_text(value)


class VacationBalanceAccrueYearRequest(VacationBalanceAccrualCreate):
    """Схема массового годового начисления активным сотрудникам."""


class VacationBalanceAccrueYearResponse(BaseModel):
    """Сводка результата массового годового начисления."""

    year: int
    accrued_count: int
    skipped_count: int
    accrued_employee_ids: list[int]
    skipped_employee_ids: list[int]


class VacationBalanceListResponse(BaseModel):
    """Пагинированный список сводок балансов сотрудников."""

    items: list[VacationBalanceSummaryResponse]
    total: int
    limit: int
    offset: int


class VacationBalanceAdjustmentCreate(BaseModel):
    """Схема ручной корректировки баланса отпускных дней."""

    model_config = ConfigDict(str_strip_whitespace=True)

    days_delta: StrictInt
    comment: str = Field(min_length=1, max_length=500)
    created_by_employee_id: StrictInt | None = Field(default=None, ge=1)

    @field_validator("days_delta")
    @classmethod
    def validate_non_zero_delta(cls, value: int) -> int:
        """Запрещает нулевое изменение баланса при ручной корректировке."""
        if value == 0:
            raise ValueError("Изменение баланса days_delta не может быть равно 0")
        return value


class VacationBalanceEntryListResponse(BaseModel):
    """Пагинированный список операций баланса сотрудника."""

    items: list[VacationBalanceEntryResponse]
    total: int
    limit: int
    offset: int

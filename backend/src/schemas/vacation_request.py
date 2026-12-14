from datetime import date, datetime
from typing import Self

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator

from src.models.vacation_request import VacationRequestStatus
from src.schemas.collisions import ActiveVacationStatus, CollisionIntervalResponse
from src.schemas.common import normalize_optional_text
from src.schemas.compliance import EmployeeComplianceResponse
from src.schemas.vacations import MAX_TOTAL_CALENDAR_DAYS, VacationPeriodInput, validate_year_range


class PeriodBoundsError(ValueError):
    """Ошибка валидации границ периода отпуска с признаком причины."""

    def __init__(self, message: str, *, is_date_order: bool = False) -> None:
        super().__init__(message)
        self.is_date_order = is_date_order


def validate_period_bounds(start_date: date, end_date: date) -> None:
    """Проверяет порядок дат и максимальную календарную длительность периода."""
    if start_date > end_date:
        raise PeriodBoundsError(
            "Дата начала start_date не может быть позже даты окончания end_date",
            is_date_order=True,
        )
    if (end_date - start_date).days + 1 > MAX_TOTAL_CALENDAR_DAYS:
        raise PeriodBoundsError(
            f"Календарная длительность периода не должна превышать {MAX_TOTAL_CALENDAR_DAYS} дней",
        )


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
        validate_period_bounds(self.start_date, self.end_date)
        return self


class VacationRequestUpdate(_VacationRequestCommentBase):
    """Схема частичного обновления заявки на отпуск в статусе pending."""

    start_date: date | None = None
    end_date: date | None = None

    @field_validator("start_date", "end_date")
    @classmethod
    def _validate_year_range(cls, value: date | None) -> date | None:
        """Проверяет, что год переданной даты входит в поддерживаемый диапазон календаря."""
        if value is not None:
            return validate_year_range(value)
        return None

    @model_validator(mode="after")
    def _validate_date_pair(self) -> Self:
        """Проверяет порядок и максимальную длительность периода при передаче обеих дат."""
        if self.start_date is not None and self.end_date is not None:
            validate_period_bounds(self.start_date, self.end_date)
        return self


class VacationRequestDecision(_VacationRequestCommentBase):
    """Схема решения по заявке на отпуск (утверждение или отклонение)."""

    reviewer_id: StrictInt | None = Field(default=None, ge=1)


class VacationRequestApproveDecision(VacationRequestDecision):
    """Схема утверждения заявки на отпуск с опциональным флагом force для обхода коллизий."""

    force: bool = False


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


class CollisionPreviewRequest(VacationPeriodInput):
    """Параметры dry-run предпросмотра коллизий и проверок ТК РФ / ЛНД для планируемой заявки."""

    employee_id: StrictInt = Field(ge=1)
    exclude_request_id: StrictInt | None = Field(default=None, ge=1)
    target_status: ActiveVacationStatus = "pending"

    @model_validator(mode="after")
    def _validate_max_calendar_days(self) -> Self:
        """Проверяет, что календарная длительность периода не превышает допустимый лимит."""
        validate_period_bounds(self.start_date, self.end_date)
        return self


class CollisionPreviewResponse(BaseModel):
    """Результат dry-run предпросмотра коллизий, риска блокировки approve и аудита ТК РФ / ЛНД."""

    collisions: list[CollisionIntervalResponse]
    would_block_approve: bool
    compliance_by_year: list[EmployeeComplianceResponse]

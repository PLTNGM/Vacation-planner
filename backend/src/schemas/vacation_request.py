from collections.abc import Sequence
from datetime import date, datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator

from src.models.request_message import RequestMessageAuthorRole, RequestMessageKind
from src.models.vacation_request import VacationRequestStatus
from src.schemas.collisions import ActiveVacationStatus, CollisionIntervalResponse
from src.schemas.common import normalize_optional_text
from src.schemas.compliance import EmployeeComplianceResponse
from src.schemas.vacations import MAX_PERIODS, MAX_TOTAL_CALENDAR_DAYS, VacationPeriodInput

MAX_COMMENT_LENGTH = 800

RevisionReasonCode = Literal["collision", "forbidden_dates", "min_continuous", "other"]

REVISION_REASON_LABELS: dict[RevisionReasonCode, str] = {
    "collision": "Коллизия взаимозаменяемости",
    "forbidden_dates": "Запретные даты",
    "min_continuous": "Не хватает непрерывной части",
    "other": "Другая причина",
}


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


def _validate_period_list_invariants(
    periods: Sequence[VacationPeriodInput],
    *,
    require_same_planning_year: bool,
) -> None:
    """Проверяет отсутствие самопересечений, общий лимит дней и единство года начала периодов."""
    sorted_periods = sorted(periods, key=lambda period: (period.start_date, period.end_date))
    for prev, curr in zip(sorted_periods, sorted_periods[1:], strict=False):
        if curr.start_date <= prev.end_date:
            raise ValueError("Периоды отпуска не должны пересекаться или дублироваться")

    total_days = sum(period.calendar_days for period in periods)
    if total_days > MAX_TOTAL_CALENDAR_DAYS:
        raise ValueError(f"Суммарная календарная длительность периодов не должна превышать {MAX_TOTAL_CALENDAR_DAYS} дней")

    if require_same_planning_year and len({period.start_date.year for period in periods}) > 1:
        raise ValueError("Все периоды одной заявки должны начинаться в одном году планирования")


class _VacationRequestCommentBase(BaseModel):
    """Общий базовый класс с нормализацией опционального комментария заявки."""

    model_config = ConfigDict(str_strip_whitespace=True)

    comment: str | None = Field(default=None, max_length=MAX_COMMENT_LENGTH)

    @field_validator("comment", mode="before")
    @classmethod
    def normalize_comment(cls, value: object) -> object:
        """Преобразует пустой комментарий в None."""
        return normalize_optional_text(value)


class VacationRequestPeriodInput(VacationPeriodInput):
    """Входной период отпуска для создания или предпросмотра заявки."""

    @model_validator(mode="after")
    def _validate_max_calendar_days(self) -> Self:
        """Проверяет, что календарная длительность периода не превышает допустимый лимит."""
        validate_period_bounds(self.start_date, self.end_date)
        return self


class VacationRequestPeriodPatchItem(VacationRequestPeriodInput):
    """Элемент списка периодов при обновлении заявки (upsert/diff по опциональному id)."""

    id: StrictInt | None = Field(default=None, ge=1)


class VacationRequestCreate(_VacationRequestCommentBase):
    """Схема создания multi-period черновика заявки на отпуск."""

    employee_id: StrictInt = Field(ge=1)
    periods: list[VacationRequestPeriodInput] = Field(min_length=1, max_length=MAX_PERIODS)

    @field_validator("periods")
    @classmethod
    def _validate_periods(cls, periods: list[VacationRequestPeriodInput]) -> list[VacationRequestPeriodInput]:
        """Проверяет самопересечения, лимит дней и принадлежность всех дат начала одному году."""
        _validate_period_list_invariants(periods, require_same_planning_year=True)
        return periods


class VacationRequestUpdate(_VacationRequestCommentBase):
    """Схема частичного обновления заявки на отпуск в статусах draft и revision."""

    periods: list[VacationRequestPeriodPatchItem] | None = Field(default=None, min_length=1, max_length=MAX_PERIODS)

    @field_validator("periods")
    @classmethod
    def _validate_periods(
        cls,
        periods: list[VacationRequestPeriodPatchItem] | None,
    ) -> list[VacationRequestPeriodPatchItem] | None:
        """Проверяет уникальность id, отсутствие самопересечений, лимит дней и единый planning_year."""
        if periods is None:
            return None
        seen_ids: set[int] = set()
        for item in periods:
            if item.id is not None:
                if item.id in seen_ids:
                    raise ValueError(f"Дублирующийся идентификатор периода id={item.id} в одном запросе")
                seen_ids.add(item.id)
        _validate_period_list_invariants(periods, require_same_planning_year=True)
        return periods


class VacationRequestSubmit(_VacationRequestCommentBase):
    """Схема отправки черновика или доработанной заявки на согласование."""


class VacationRequestDecision(_VacationRequestCommentBase):
    """Схема решения по заявке на отпуск (утверждение или отклонение)."""

    reviewer_id: StrictInt | None = Field(default=None, ge=1)


class VacationRequestApproveDecision(VacationRequestDecision):
    """Схема утверждения заявки на отпуск с опциональным флагом force для обхода коллизий."""

    force: bool = False


class VacationRequestReturn(VacationRequestDecision):
    """Схема возврата pending- или approved-заявки на доработку (R3/R5)."""

    reason: RevisionReasonCode
    period_ids: list[StrictInt] = Field(min_length=1)

    @field_validator("period_ids")
    @classmethod
    def _validate_period_ids(cls, period_ids: list[int]) -> list[int]:
        """Проверяет положительность и уникальность идентификаторов периодов в запросе."""
        seen: set[int] = set()
        for period_id in period_ids:
            if period_id < 1:
                raise ValueError("Идентификатор периода должен быть положительным целым числом")
            if period_id in seen:
                raise ValueError(f"Дублирующийся идентификатор периода id={period_id} в одном запросе")
            seen.add(period_id)
        return period_ids

    @model_validator(mode="after")
    def _require_comment_for_other_reason(self) -> Self:
        """Требует непустой комментарий при причине возврата 'other'."""
        if self.reason == "other" and self.comment is None:
            raise ValueError("Для причины 'other' комментарий обязателен")
        return self


class VacationRequestWithdraw(_VacationRequestCommentBase):
    """Схема отзыва заявки её владельцем (draft | pending | revision -> withdrawn)."""


class VacationRequestCancel(_VacationRequestCommentBase):
    """Схема отмены заявки на отпуск."""

    actor_employee_id: StrictInt | None = Field(default=None, ge=1)


class RequestMessageCreate(BaseModel):
    """Схема создания сообщения или комментария в ленте заявки."""

    model_config = ConfigDict(str_strip_whitespace=True)

    text: str = Field(min_length=1, max_length=MAX_COMMENT_LENGTH)
    period_id: StrictInt | None = Field(default=None, ge=1)
    kind: Literal["message", "comment"] = "message"


class RequestMessageResponse(BaseModel):
    """Сообщение ленты переписки по заявке на отпуск."""

    id: int
    request_id: int
    period_id: int | None
    author_account_id: int | None
    author_name: str
    author_role: RequestMessageAuthorRole
    kind: RequestMessageKind
    reason: str | None
    text: str
    created_at: datetime


class VacationRequestPeriodResponse(BaseModel):
    """Период отпуска внутри карточки заявки в ответе API."""

    id: int
    start_date: date
    end_date: date
    calendar_days: int
    vacation_days: int
    excluded_holidays: int
    unverified_years: list[int]
    needs_revision: bool
    revision_note: str | None
    sort_order: int


class VacationRequestResponse(BaseModel):
    """Карточка multi-period заявки на отпуск в ответе API."""

    id: int
    employee_id: int
    employee_full_name: str
    planning_year: int
    status: VacationRequestStatus
    periods: list[VacationRequestPeriodResponse]
    total_calendar_days: int
    total_vacation_days: int
    total_excluded_holidays: int
    unverified_years: list[int]
    comment: str | None
    submitted_at: datetime | None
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


class CollisionPreviewRequest(BaseModel):
    """Параметры dry-run предпросмотра коллизий и проверок ТК РФ / ЛНД для пакета периодов."""

    employee_id: StrictInt = Field(ge=1)
    periods: list[VacationRequestPeriodInput] = Field(min_length=1, max_length=MAX_PERIODS)
    exclude_request_id: StrictInt | None = Field(default=None, ge=1)
    target_status: ActiveVacationStatus = "pending"

    @field_validator("periods")
    @classmethod
    def _validate_periods(cls, periods: list[VacationRequestPeriodInput]) -> list[VacationRequestPeriodInput]:
        """Проверяет отсутствие самопересечений и общий лимит календарных дней."""
        _validate_period_list_invariants(periods, require_same_planning_year=False)
        return periods


class CollisionPreviewResponse(BaseModel):
    """Результат dry-run предпросмотра коллизий, риска блокировки approve и аудита ТК РФ / ЛНД."""

    collisions: list[CollisionIntervalResponse]
    would_block_approve: bool
    compliance_by_year: list[EmployeeComplianceResponse]

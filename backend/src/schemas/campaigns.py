from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StrictInt

from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.planning_campaign import CampaignEventType, CampaignStatus
from src.schemas.calendar import CalendarYearMetaResponse
from src.schemas.common import normalize_optional_text

OptionalComment = Annotated[
    Annotated[str, Field(max_length=500)] | None,
    BeforeValidator(normalize_optional_text),
]


class CampaignCreate(BaseModel):
    """Схема создания новой кампании планирования отпусков в статусе черновика."""

    year: StrictInt = Field(ge=MIN_YEAR, le=MAX_YEAR)
    intake_start_date: date
    intake_end_date: date
    approval_start_date: date
    approval_end_date: date
    min_continuous_days: StrictInt = Field(default=14, ge=1, le=366)
    max_periods: StrictInt = Field(default=3, ge=1, le=50)
    responsible_account_id: StrictInt | None = Field(default=None, ge=1)


class CampaignUpdate(BaseModel):
    """Схема частичного обновления параметров кампании планирования."""

    model_config = ConfigDict(str_strip_whitespace=True)

    year: StrictInt | None = Field(default=None, ge=MIN_YEAR, le=MAX_YEAR)
    intake_start_date: date | None = None
    intake_end_date: date | None = None
    approval_start_date: date | None = None
    approval_end_date: date | None = None
    min_continuous_days: StrictInt | None = Field(default=None, ge=1, le=366)
    max_periods: StrictInt | None = Field(default=None, ge=1, le=50)
    responsible_account_id: StrictInt | None = Field(default=None, ge=1)
    confirm_active_edit: bool = False
    comment: OptionalComment = None


class CampaignResponse(BaseModel):
    """Схема карточки кампании планирования в ответе API."""

    id: int
    year: int
    status: CampaignStatus
    intake_start_date: date
    intake_end_date: date
    approval_start_date: date
    approval_end_date: date
    min_continuous_days: int
    max_periods: int
    responsible_account_id: int
    responsible_display_name: str
    active_employees_total: int
    active_groups_total: int
    filled_employees_count: int
    progress_percent: float
    published_at: datetime | None
    completed_at: datetime | None
    last_reminder_at: datetime | None
    next_reminder_at: datetime | None
    created_at: datetime
    updated_at: datetime


class CampaignEventResponse(BaseModel):
    """Событие журнала изменений и жизненного цикла кампании планирования."""

    id: int
    event_type: CampaignEventType
    actor_account_id: int | None
    actor_display_name: str | None
    comment: str | None
    changes: dict[str, Any]
    created_at: datetime


class CampaignDetailResponse(CampaignResponse):
    """Детальная карточка кампании планирования с историей событий."""

    events: list[CampaignEventResponse]


class CampaignListResponse(BaseModel):
    """Пагинированный список кампаний планирования."""

    items: list[CampaignResponse]
    total: int
    limit: int
    offset: int


class CampaignPublicResponse(BaseModel):
    """Нечувствительная сводка активной кампании планирования для публичного экрана входа."""

    id: int
    year: int
    status: Literal["active"]
    intake_start_date: date
    intake_end_date: date
    approval_start_date: date
    approval_end_date: date


class CurrentPublicCampaignResponse(BaseModel):
    """Ответ публичного эндпоинта активной кампании планирования."""

    campaign: CampaignPublicResponse | None


class CampaignCurrentResponse(BaseModel):
    """Текущая активная кампания планирования с серверными агрегатами прогресса."""

    id: int
    year: int
    status: Literal["active"]
    intake_start_date: date
    intake_end_date: date
    approval_start_date: date
    approval_end_date: date
    min_continuous_days: int
    max_periods: int
    active_employees_total: int
    active_groups_total: int
    filled_employees_count: int
    progress_percent: float


class CurrentCampaignResponse(BaseModel):
    """Ответ эндпоинта текущей активной кампании планирования."""

    campaign: CampaignCurrentResponse | None


class CampaignPreviewGroupItem(BaseModel):
    """Срез готовности активной контрольной группы при предпросмотре публикации."""

    id: int
    name: str
    active_members_count: int
    roles_count: int


CampaignPreviewWarningCode = Literal["calendar_not_loaded", "unassigned_employees"]


class CampaignPreviewWarning(BaseModel):
    """Неблокирующее предупреждение готовности кампании к публикации."""

    code: CampaignPreviewWarningCode
    message: str
    count: int | None = None


class CampaignPreviewResponse(BaseModel):
    """Сводка готовности кампании планирования к публикации."""

    campaign: CampaignDetailResponse
    active_employees_total: int
    active_groups_total: int
    roles_count: int
    unassigned_employees_count: int
    calendar_loaded: bool
    calendar_edition: CalendarYearMetaResponse | None
    groups: list[CampaignPreviewGroupItem]
    other_active_campaign_year: int | None
    can_publish: bool
    blocking_reasons: list[str]
    warnings: list[CampaignPreviewWarning]


class CampaignLifecycleActionRequest(BaseModel):
    """Опциональное тело действий жизненного цикла кампании (публикация или завершение)."""

    model_config = ConfigDict(str_strip_whitespace=True)

    comment: OptionalComment = None


class CampaignReminderRequest(BaseModel):
    """Пустое тело запроса рассылки напоминаний (запрещает неожиданные поля)."""

    model_config = ConfigDict(extra="forbid")


class CampaignReminderResponse(BaseModel):
    """Результат массовой рассылки напоминаний участникам кампании планирования."""

    campaign_id: int
    reminded_count: int
    skipped_count: int
    last_reminder_at: datetime
    next_reminder_at: datetime


class CampaignReminderCooldownResponse(BaseModel):
    """Ответ 429 Too Many Requests при повторной рассылке до окончания суточного кулдауна."""

    detail: str
    next_reminder_at: datetime

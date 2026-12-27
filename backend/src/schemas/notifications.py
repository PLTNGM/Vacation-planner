from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StrictInt, field_validator, model_validator

from src.models.collision_notification import NotificationSeverity, NotificationStatus
from src.schemas.common import normalize_optional_text
from src.schemas.vacations import validate_year_range


class CollisionNotificationDispatchRequest(BaseModel):
    """Запрос на явную инициацию внутренних уведомлений по коллизиям контрольной группы."""

    model_config = ConfigDict(str_strip_whitespace=True)

    control_group_id: StrictInt = Field(ge=1)
    role_id: StrictInt | None = Field(default=None, ge=1)
    date_from: date | None = None
    date_to: date | None = None
    recipient_employee_ids: list[Annotated[StrictInt, Field(ge=1)]] | None = Field(default=None, min_length=1)
    sender_employee_id: StrictInt | None = Field(default=None, ge=1)
    message: str | None = Field(default=None, max_length=500)

    @field_validator("message", mode="before")
    @classmethod
    def _normalize_message(cls, value: object) -> object:
        """Преобразует пустой текст уведомления в None для автогенерации."""
        return normalize_optional_text(value)

    @field_validator("date_from", "date_to")
    @classmethod
    def _validate_date_year(cls, value: date | None) -> date | None:
        """Проверяет, что год даты фильтра входит в поддерживаемый диапазон календаря."""
        if value is not None:
            return validate_year_range(value)
        return None

    @model_validator(mode="after")
    def _validate_date_order(self) -> Self:
        """Проверяет корректность порядка границ периода фильтрации."""
        if self.date_from is not None and self.date_to is not None and self.date_from > self.date_to:
            raise ValueError("Дата начала date_from не может быть больше date_to")
        return self


class CollisionNotificationResponse(BaseModel):
    """Карточка внутреннего уведомления о коллизии взаимозаменяемости."""

    id: int
    recipient_employee_id: int
    recipient_full_name: str
    sender_employee_id: int | None
    sender_full_name: str | None
    control_group_id: int
    control_group_name: str
    role_id: int
    role_name: str
    role_color: str
    collision_start_date: date
    collision_end_date: date
    severity: NotificationSeverity
    status: NotificationStatus
    message: str
    is_read: bool
    read_at: datetime | None
    resolved_at: datetime | None
    created_at: datetime
    updated_at: datetime


class CollisionNotificationDispatchResponse(BaseModel):
    """Сводка результатов отправки уведомлений о коллизиях."""

    created: int
    updated: int
    skipped: int
    items: list[CollisionNotificationResponse]


class CollisionNotificationListResponse(BaseModel):
    """Пагинированный список внутренних уведомлений со счётчиком непрочитанных."""

    items: list[CollisionNotificationResponse]
    total: int
    unread_count: int
    limit: int
    offset: int


class NotificationReadAllRequest(BaseModel):
    """Запрос на массовую отметку уведомлений сотрудника прочитанными."""

    recipient_employee_id: StrictInt = Field(ge=1)
    control_group_id: StrictInt | None = Field(default=None, ge=1)


class NotificationReadAllResponse(BaseModel):
    """Результат массовой отметки уведомлений сотрудника прочитанными."""

    recipient_employee_id: int
    control_group_id: int | None
    updated_count: int


NotificationFeedSource = Literal["collision", "workflow"]
UnifiedNotificationType = Literal[
    "collision",
    "request_approved",
    "request_returned",
    "request_rejected",
    "request_comment",
    "manager_message",
    "request_submitted",
    "employee_reply",
    "collision_in_group",
    "problem_group",
    "campaign_started",
    "campaign_published",
    "campaign_completed",
    "campaign_reminder",
    "deadline_approaching",
    "import_completed",
    "import_failed",
]


class UnifiedNotificationItemResponse(BaseModel):
    """Элемент объединённой ленты уведомлений (/api/v1/notifications/feed)."""

    id: str
    source: NotificationFeedSource
    entity_id: int
    type: UnifiedNotificationType
    title: str
    text: str
    link: str | None
    is_read: bool
    created_at: datetime
    actor: str | None


class UnifiedNotificationFeedResponse(BaseModel):
    """Пагинированный ответ объединённой ленты уведомлений со счётчиком непрочитанных."""

    items: list[UnifiedNotificationItemResponse]
    total: int
    unread_count: int
    limit: int
    offset: int


class NotificationFeedReadAllResponse(BaseModel):
    """Результат массовой отметки всех непрочитанных уведомлений ленты текущего пользователя."""

    updated_count: int
    collision_updated_count: int
    workflow_updated_count: int

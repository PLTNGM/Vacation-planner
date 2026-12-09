from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from src.schemas.role import RoleBriefResponse

EntityStatusFilter = Literal["active", "archived", "all"]


class _ControlGroupInputBase(BaseModel):
    """Общие настройки и нормализация описания для входных схем контрольной группы."""

    model_config = ConfigDict(str_strip_whitespace=True)

    description: str | None = Field(default=None, max_length=255)

    @field_validator("description")
    @classmethod
    def _empty_description_to_none(cls, value: str | None) -> str | None:
        """Преобразует пустую после обрезки строку описания в None."""
        if value == "":
            return None
        return value


class ControlGroupCreate(_ControlGroupInputBase):
    """Схема создания контрольной группы."""

    name: str = Field(min_length=1, max_length=150)


class ControlGroupUpdate(_ControlGroupInputBase):
    """Схема частичного обновления контрольной группы."""

    name: str | None = Field(default=None, min_length=1, max_length=150)
    is_active: bool | None = None


class ControlGroupResponse(BaseModel):
    """Схема контрольной группы в ответе API."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class ControlGroupListItemResponse(ControlGroupResponse):
    """Элемент списка контрольных групп с числом активных участников."""

    active_members_count: int = 0


class ControlGroupListResponse(BaseModel):
    """Пагинированный список контрольных групп."""

    items: list[ControlGroupListItemResponse]
    total: int
    limit: int
    offset: int


class MemberRolesUpdate(BaseModel):
    """Схема назначения набора ролей сотрудника в контрольной группе."""

    role_ids: list[Annotated[int, Field(ge=1)]] = Field(min_length=1)

    @field_validator("role_ids")
    @classmethod
    def ensure_unique_role_ids(cls, value: list[int]) -> list[int]:
        """Запрещает дублирующиеся идентификаторы ролей."""
        if len(set(value)) != len(value):
            raise ValueError("Список role_ids не должен содержать дубликаты")
        return value


class ControlGroupMemberResponse(BaseModel):
    """Участник контрольной группы с назначенными ролями."""

    employee_id: int
    last_name: str
    first_name: str
    middle_name: str | None
    full_name: str
    email: str
    is_active: bool
    roles: list[RoleBriefResponse]


class RoleCoverageSummaryResponse(BaseModel):
    """Сводка укомплектованности роли в контрольной группе."""

    role: RoleBriefResponse
    active_employees_count: int


class ControlGroupDetailResponse(ControlGroupResponse):
    """Детальная карточка контрольной группы."""

    members: list[ControlGroupMemberResponse] = []
    role_summary: list[RoleCoverageSummaryResponse] = []

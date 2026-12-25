from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, StrictInt

from src.models.employee_import import EmployeeImportMode, EmployeeImportStatus


class EmployeeImportModeStats(BaseModel):
    """Прогноз распределения строк для одного режима импорта."""

    create: int
    update: int
    unchanged: int
    skip_by_mode: int
    error: int


class EmployeeImportErrorItem(BaseModel):
    """Запись об ошибке конкретной строки импортируемого файла."""

    row: int
    full_name: str
    tab_number: str | None
    problem: str


class EmployeeImportPreviewResponse(BaseModel):
    """Ответ предпросмотра массового импорта сотрудников (POST /preview)."""

    import_id: int
    status: Literal[EmployeeImportStatus.PREVIEW]
    file_name: str
    file_size: int
    total_rows: int
    new_rows: int
    existing_rows: int
    error_rows: int
    mode_stats: dict[EmployeeImportMode, EmployeeImportModeStats]
    ignored_columns: list[str]
    new_departments: list[str]
    new_positions: list[str]
    errors: list[EmployeeImportErrorItem]
    errors_truncated: bool
    created_at: datetime
    expires_at: datetime


class EmployeeImportConfirmRequest(BaseModel):
    """Запрос на подтверждение сессии массового импорта сотрудников (POST /confirm)."""

    import_id: StrictInt = Field(ge=1)
    mode: EmployeeImportMode


class EmployeeImportConfirmResponse(BaseModel):
    """Результат успешного подтверждения импорта сотрудников (POST /confirm)."""

    import_id: int
    status: Literal[EmployeeImportStatus.COMPLETED]
    mode: EmployeeImportMode
    total_rows: int
    created: int
    updated: int
    unchanged: int
    skipped_by_mode: int
    error_rows: int
    created_departments: list[str]
    created_positions: list[str]
    confirmed_at: datetime
    protocol_url: str


class EmployeeImportConflictResponse(BaseModel):
    """Ответ 409 Conflict при нулевом числе применённых строк (запись уже переведена в failed)."""

    detail: str
    import_id: int


class EmployeeImportListItemResponse(BaseModel):
    """Элемент пагинированного журнала сессий импорта (без parsed_rows и protocol_rows)."""

    id: int
    status: EmployeeImportStatus
    mode: EmployeeImportMode | None
    file_name: str
    file_size: int
    total_rows: int
    created_count: int
    updated_count: int
    unchanged_count: int
    skipped_count: int
    error_count: int
    error_message: str | None
    created_by_account_id: int | None
    created_by_name: str
    confirmed_by_account_id: int | None
    confirmed_by_name: str | None
    created_at: datetime
    expires_at: datetime
    confirmed_at: datetime | None
    protocol_url: str | None


class EmployeeImportListResponse(BaseModel):
    """Пагинированный список сессий массового импорта сотрудников."""

    items: list[EmployeeImportListItemResponse]
    total: int
    limit: int
    offset: int


class EmployeeImportDetailResponse(EmployeeImportListItemResponse):
    """Детальная карточка/сводка сессии массового импорта сотрудников."""

    ignored_columns: list[str]
    created_departments: list[str]
    created_positions: list[str]
    errors: list[EmployeeImportErrorItem]
    errors_truncated: bool

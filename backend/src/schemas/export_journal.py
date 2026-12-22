from datetime import datetime

from pydantic import BaseModel, ConfigDict


class ExportJournalEntryResponse(BaseModel):
    """Запись серверного журнала выгрузок Excel для 1С."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime
    user_account_id: int | None
    user_name: str
    year: int
    department: str | None
    control_group_id: int | None
    control_group_name: str | None
    status_filter: str
    template: str
    file_name: str
    file_size: int
    download_url: str | None


class ExportJournalListResponse(BaseModel):
    """Пагинированный список записей серверного журнала выгрузок Excel."""

    items: list[ExportJournalEntryResponse]
    total: int
    limit: int
    offset: int

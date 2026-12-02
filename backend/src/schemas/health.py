from typing import Literal

from pydantic import BaseModel


class HealthResponse(BaseModel):
    """Схема ответа проверки доступности сервиса."""

    status: Literal["ok"]


class DbHealthResponse(BaseModel):
    """Схема ответа проверки доступности сервиса и БД."""

    status: Literal["ok"]
    database: Literal["ok"]

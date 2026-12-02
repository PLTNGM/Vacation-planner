from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.schemas.health import DbHealthResponse, HealthResponse

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthResponse)
async def healthcheck() -> HealthResponse:
    """Проверка доступности сервиса."""
    return HealthResponse(status="ok")


@router.get("/health/db", response_model=DbHealthResponse)
async def db_healthcheck(db: Annotated[AsyncSession, Depends(get_db)]) -> DbHealthResponse:
    """Проверка соединения с базой данных PostgreSQL."""
    try:
        await db.execute(text("SELECT 1"))
    except (SQLAlchemyError, OSError) as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is unavailable",
        ) from exc
    return DbHealthResponse(status="ok", database="ok")

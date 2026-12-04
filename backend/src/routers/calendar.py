from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.db import get_db
from src.models.calendar import CalendarDay, CalendarYear
from src.schemas.calendar import CalendarDayResponse, CalendarImportResponse, CalendarResponse, CalendarYearMetaResponse
from src.services.calendar_import import CalendarXmlError, import_calendar_xml

router = APIRouter(prefix="/api/v1/calendar", tags=["calendar"])

MAX_IMPORT_FILE_SIZE_BYTES = 1_048_576


@router.post("/import", response_model=CalendarImportResponse)
async def import_calendar(
    file: Annotated[UploadFile, File(...)],
    db: Annotated[AsyncSession, Depends(get_db)],
    overwrite_manual: Annotated[bool, Query()] = False,
    expected_year: Annotated[int | None, Query(ge=1900, le=2100)] = None,
) -> CalendarImportResponse:
    """Импортирует производственный календарь за год из XML-файла формата xmlcalendar.ru."""
    xml_bytes = await file.read(MAX_IMPORT_FILE_SIZE_BYTES + 1)
    if len(xml_bytes) > MAX_IMPORT_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Размер загружаемого XML-файла превышает допустимый лимит 1 МБ",
        )
    try:
        return await import_calendar_xml(
            db,
            xml_bytes,
            overwrite_manual=overwrite_manual,
            expected_year=expected_year,
        )
    except CalendarXmlError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[issue.to_dict() for issue in exc.issues],
        ) from exc


@router.get("", response_model=CalendarResponse)
async def get_calendar(
    year: Annotated[int, Query(ge=1900, le=2100)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CalendarResponse:
    """Возвращает ревизию и исключения производственного календаря за указанный год."""
    year_result = await db.execute(select(CalendarYear).where(CalendarYear.year == year))
    years = [CalendarYearMetaResponse.model_validate(item) for item in year_result.scalars().all()]

    start_date = date(year, 1, 1)
    end_date = date(year, 12, 31)
    days_result = await db.execute(
        select(CalendarDay)
        .options(selectinload(CalendarDay.holiday))
        .where(CalendarDay.day_date >= start_date, CalendarDay.day_date <= end_date)
        .order_by(CalendarDay.day_date.asc())
    )
    days = [CalendarDayResponse.model_validate(item) for item in days_result.scalars().all()]

    return CalendarResponse(years=years, days=days)

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, UploadFile, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.db import get_db
from src.models.calendar import CalendarDay, CalendarYear, DaySource, DayType
from src.schemas.calendar import (
    CalendarDayResponse,
    CalendarImportResponse,
    CalendarResponse,
    CalendarYearMetaResponse,
    DaySourceLiteral,
    DayTypeLiteral,
)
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


def _query_validation_error(loc: list[str], msg: str) -> HTTPException:
    """Формирует 422-исключение валидации query-параметров в формате FastAPI."""
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail=[{"loc": loc, "msg": msg, "type": "value_error"}],
    )


def _resolve_calendar_bounds(
    year: int | None,
    date_from: date | None,
    date_to: date | None,
) -> tuple[date, date]:
    """Проверяет взаимоисключающие параметры периода и возвращает границы [start_date, end_date]."""
    has_range = date_from is not None or date_to is not None
    if year is not None:
        if has_range:
            raise _query_validation_error(["query", "year"], "Нельзя одновременно указывать year и date_from/date_to")
        return date(year, 1, 1), date(year, 12, 31)

    if date_from is None or date_to is None:
        raise _query_validation_error(["query"], "Необходимо указать либо year, либо оба параметра date_from и date_to")

    if date_from > date_to:
        raise _query_validation_error(["query", "date_from"], "Параметр date_from не может быть больше date_to")

    return date_from, date_to


@router.get("", response_model=CalendarResponse)
async def get_calendar(
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int | None, Query(ge=1900, le=2100)] = None,
    date_from: date | None = None,
    date_to: date | None = None,
    day_type: DayTypeLiteral | None = None,
    source: DaySourceLiteral | None = None,
) -> CalendarResponse:
    """Возвращает ревизии и исключения производственного календаря за год или диапазон дат."""
    start_date, end_date = _resolve_calendar_bounds(year, date_from, date_to)
    year_result = await db.execute(
        select(CalendarYear)
        .where(CalendarYear.year >= start_date.year, CalendarYear.year <= end_date.year)
        .order_by(CalendarYear.year.asc())
    )
    years = [CalendarYearMetaResponse.model_validate(item) for item in year_result.scalars().all()]

    days_stmt = (
        select(CalendarDay)
        .options(selectinload(CalendarDay.holiday))
        .where(CalendarDay.day_date >= start_date, CalendarDay.day_date <= end_date)
    )
    if day_type is not None:
        days_stmt = days_stmt.where(CalendarDay.day_type == DayType(day_type))
    if source is not None:
        days_stmt = days_stmt.where(CalendarDay.source == DaySource(source))

    days_result = await db.execute(days_stmt.order_by(CalendarDay.day_date.asc()))
    days = [CalendarDayResponse.model_validate(item) for item in days_result.scalars().all()]

    return CalendarResponse(years=years, days=days)


@router.delete("/years/{year}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_calendar_year(
    year: Annotated[int, Path(ge=1900, le=2100)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Полностью очищает ревизию и все исключения производственного календаря за указанный год."""
    deleted_year = (
        await db.execute(delete(CalendarYear).where(CalendarYear.year == year).returning(CalendarYear.year))
    ).scalar_one_or_none()
    deleted_days = (
        (
            await db.execute(
                delete(CalendarDay)
                .where(CalendarDay.day_date >= date(year, 1, 1), CalendarDay.day_date <= date(year, 12, 31))
                .returning(CalendarDay.day_date)
            )
        )
        .scalars()
        .all()
    )

    if deleted_year is None and not deleted_days:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Данные календаря за {year} год не найдены",
        )

    await db.commit()

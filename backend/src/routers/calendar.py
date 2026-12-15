from collections.abc import Sequence
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Path, Query, UploadFile, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.calendar import MAX_YEAR, MIN_YEAR, CalendarDay, CalendarYear, DaySource, DayType
from src.schemas.calendar import (
    CalendarDayResponse,
    CalendarImportResponse,
    CalendarResponse,
    CalendarYearMetaResponse,
)
from src.schemas.errors import validation_error_item
from src.services.calendar_import import CalendarXmlError, import_calendar_xml
from src.services.notifications import reconcile_collision_notifications

router = APIRouter(prefix="/api/v1/calendar", tags=["calendar"])

MAX_IMPORT_FILE_SIZE_BYTES = 1_048_576


def _resolve_query_or_form[T](
    field_name: str,
    query_value: T | None,
    form_value: T | None,
) -> T | None:
    """Возвращает значение параметра из query или form и отклоняет конфликт с кодом 422."""
    if query_value is not None and form_value is not None and query_value != form_value:
        raise _query_validation_error(
            ["query", field_name],
            f"Значение параметра {field_name} в query ({query_value!r}) не совпадает со значением в form ({form_value!r})",
        )
    return query_value if query_value is not None else form_value


@router.post(
    "/import",
    response_model=CalendarImportResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def import_calendar(
    file: Annotated[UploadFile, File(...)],
    db: Annotated[AsyncSession, Depends(get_db)],
    overwrite_manual_query: Annotated[bool | None, Query(alias="overwrite_manual")] = None,
    overwrite_manual_form: Annotated[bool | None, Form(alias="overwrite_manual")] = None,
    expected_year_query: Annotated[int | None, Query(alias="expected_year", ge=MIN_YEAR, le=MAX_YEAR)] = None,
    expected_year_form: Annotated[int | None, Form(alias="expected_year", ge=MIN_YEAR, le=MAX_YEAR)] = None,
) -> CalendarImportResponse:
    """Импортирует производственный календарь за год из XML-файла формата xmlcalendar.ru."""
    resolved_overwrite = _resolve_query_or_form("overwrite_manual", overwrite_manual_query, overwrite_manual_form)
    overwrite_manual = False if resolved_overwrite is None else resolved_overwrite
    expected_year = _resolve_query_or_form("expected_year", expected_year_query, expected_year_form)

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


def _query_validation_error(loc: Sequence[str | int], msg: str) -> HTTPException:
    """Формирует 422-исключение валидации параметров запроса в формате FastAPI."""
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail=[validation_error_item(loc, msg)],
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


@router.get(
    "",
    response_model=CalendarResponse,
    dependencies=[Depends(get_current_account)],
)
async def get_calendar(
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int | None, Query(ge=MIN_YEAR, le=MAX_YEAR)] = None,
    date_from: date | None = None,
    date_to: date | None = None,
    day_type: DayType | None = None,
    source: DaySource | None = None,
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
        days_stmt = days_stmt.where(CalendarDay.day_type == day_type)
    if source is not None:
        days_stmt = days_stmt.where(CalendarDay.source == source)

    days_result = await db.execute(days_stmt.order_by(CalendarDay.day_date.asc()))
    days = [CalendarDayResponse.model_validate(item) for item in days_result.scalars().all()]

    return CalendarResponse(years=years, days=days)


@router.delete(
    "/years/{year}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def delete_calendar_year(
    year: Annotated[int, Path(ge=MIN_YEAR, le=MAX_YEAR)],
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

    await reconcile_collision_notifications(db)
    await db.commit()

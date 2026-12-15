from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.calendar import CalendarDay, DaySource, DayType, Holiday
from src.schemas.calendar import CalendarDayCreate, CalendarDayResponse, CalendarDayUpdate
from src.schemas.errors import ValidationErrorItem, validation_error_item
from src.services.notifications import reconcile_collision_notifications

router = APIRouter(prefix="/api/v1/calendar/days", tags=["calendar"])


async def _validate_day_state(
    db: AsyncSession,
    *,
    day_date: date,
    day_type: DayType,
    holiday_id: int | None,
    transferred_from: date | None,
) -> None:
    """Проверяет доменные инварианты исключения календаря и существование holiday_id."""
    errors: list[ValidationErrorItem] = []
    weekday = day_date.weekday()

    if day_type is DayType.DAY_OFF and weekday >= 5:
        errors.append(validation_error_item(("body", "day_type"), "Тип day_off запрещён для субботы и воскресенья"))
    if day_type is DayType.WORKING_DAY and weekday < 5:
        errors.append(validation_error_item(("body", "day_type"), "Тип working_day запрещён для понедельника–пятницы"))

    if day_type is DayType.HOLIDAY and holiday_id is None:
        errors.append(validation_error_item(("body", "holiday_id"), "Для типа holiday необходимо указать holiday_id"))
    if day_type is not DayType.HOLIDAY and holiday_id is not None:
        errors.append(validation_error_item(("body", "holiday_id"), "Поле holiday_id допустимо только для типа holiday"))

    if transferred_from is not None and transferred_from == day_date:
        errors.append(
            validation_error_item(
                ("body", "transferred_from"),
                "Дата переноса transferred_from не может совпадать с day_date",
            )
        )

    if holiday_id is not None and day_type is DayType.HOLIDAY:
        holiday = await db.get(Holiday, holiday_id)
        if holiday is None:
            errors.append(validation_error_item(("body", "holiday_id"), f"Праздник с id={holiday_id} не найден"))

    if errors:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=errors)


async def _get_day_or_404(db: AsyncSession, day_date: date) -> CalendarDay:
    """Возвращает день-исключение с подгруженным праздником или выбрасывает 404 Not Found."""
    result = await db.execute(
        select(CalendarDay)
        .options(selectinload(CalendarDay.holiday))
        .where(CalendarDay.day_date == day_date)
        .execution_options(populate_existing=True)
    )
    day = result.scalar_one_or_none()
    if day is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Исключение календаря на дату {day_date.isoformat()} не найдено",
        )
    return day


@router.get(
    "/{day_date}",
    response_model=CalendarDayResponse,
    dependencies=[Depends(get_current_account)],
)
async def get_calendar_day(
    day_date: date,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CalendarDayResponse:
    """Возвращает данные дня-исключения производственного календаря по дате."""
    day = await _get_day_or_404(db, day_date)
    return CalendarDayResponse.model_validate(day)


@router.post(
    "",
    response_model=CalendarDayResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def create_calendar_day(
    payload: CalendarDayCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CalendarDayResponse:
    """Создаёт день-исключение производственного календаря вручную."""
    await _validate_day_state(
        db,
        day_date=payload.day_date,
        day_type=payload.day_type,
        holiday_id=payload.holiday_id,
        transferred_from=payload.transferred_from,
    )
    day = CalendarDay(
        day_date=payload.day_date,
        day_type=payload.day_type,
        holiday_id=payload.holiday_id,
        transferred_from=payload.transferred_from,
        source=DaySource.MANUAL,
        note=payload.note,
    )
    db.add(day)
    try:
        await db.flush()
        await reconcile_collision_notifications(db)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        existing = await db.get(CalendarDay, payload.day_date)
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Исключение календаря на дату {payload.day_date.isoformat()} уже существует",
            ) from exc
        raise
    created_day = await _get_day_or_404(db, payload.day_date)
    return CalendarDayResponse.model_validate(created_day)


@router.patch(
    "/{day_date}",
    response_model=CalendarDayResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def update_calendar_day(
    day_date: date,
    payload: CalendarDayUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CalendarDayResponse:
    """Частично обновляет день-исключение и принудительно помечает его как ручной."""
    day = await _get_day_or_404(db, day_date)
    fields = payload.model_fields_set

    if "day_type" in fields and payload.day_type is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(("body", "day_type"), "Поле day_type не может быть null")],
        )

    new_day_type = payload.day_type if payload.day_type is not None else day.day_type
    if "holiday_id" in fields:
        new_holiday_id = payload.holiday_id
    elif day.day_type is DayType.HOLIDAY and new_day_type is not DayType.HOLIDAY:
        new_holiday_id = None
    else:
        new_holiday_id = day.holiday_id

    new_transferred_from = payload.transferred_from if "transferred_from" in fields else day.transferred_from
    new_note = payload.note if "note" in fields else day.note

    await _validate_day_state(
        db,
        day_date=day_date,
        day_type=new_day_type,
        holiday_id=new_holiday_id,
        transferred_from=new_transferred_from,
    )

    day.day_type = new_day_type
    day.holiday_id = new_holiday_id
    day.transferred_from = new_transferred_from
    day.note = new_note
    day.source = DaySource.MANUAL

    await reconcile_collision_notifications(db)
    await db.commit()
    updated_day = await _get_day_or_404(db, day_date)
    return CalendarDayResponse.model_validate(updated_day)


@router.delete(
    "/{day_date}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def delete_calendar_day(
    day_date: date,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Физически удаляет день-исключение, возвращая дату к базовому правилу пятидневки."""
    day = await _get_day_or_404(db, day_date)
    await db.delete(day)
    await reconcile_collision_notifications(db)
    await db.commit()

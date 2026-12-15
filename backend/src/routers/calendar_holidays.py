from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.calendar import CalendarDay, Holiday
from src.schemas.calendar import HolidayCreate, HolidayResponse, HolidayUpdate

router = APIRouter(prefix="/api/v1/calendar/holidays", tags=["calendar"])


async def _get_holiday_or_404(db: AsyncSession, holiday_id: int) -> Holiday:
    """Возвращает праздник по ID или выбрасывает 404 Not Found."""
    holiday = await db.get(Holiday, holiday_id)
    if holiday is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Праздник с id={holiday_id} не найден",
        )
    return holiday


async def _commit_holiday_or_conflict(db: AsyncSession, holiday: Holiday) -> HolidayResponse:
    """Фиксирует изменения праздника и преобразует конфликт уникальности названия в 409 Conflict."""
    title = holiday.title
    exclude_id: int | None = holiday.id
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        stmt = select(Holiday.id).where(func.lower(Holiday.title) == title.lower())
        if exclude_id is not None:
            stmt = stmt.where(Holiday.id != exclude_id)
        conflict_id = (await db.execute(stmt.limit(1))).scalar_one_or_none()
        if conflict_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Праздник с названием {title!r} уже существует",
            ) from exc
        raise
    await db.refresh(holiday)
    return HolidayResponse.model_validate(holiday)


@router.get(
    "",
    response_model=list[HolidayResponse],
    dependencies=[Depends(get_current_account)],
)
async def list_holidays(db: Annotated[AsyncSession, Depends(get_db)]) -> list[HolidayResponse]:
    """Возвращает список всех праздников справочника, отсортированный по названию."""
    result = await db.execute(select(Holiday).order_by(Holiday.title.asc()))
    return [HolidayResponse.model_validate(item) for item in result.scalars().all()]


@router.post(
    "",
    response_model=HolidayResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def create_holiday(
    payload: HolidayCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> HolidayResponse:
    """Создаёт новый праздник в справочнике."""
    holiday = Holiday(title=payload.title)
    db.add(holiday)
    return await _commit_holiday_or_conflict(db, holiday)


@router.patch(
    "/{holiday_id}",
    response_model=HolidayResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def update_holiday(
    holiday_id: int,
    payload: HolidayUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> HolidayResponse:
    """Переименовывает существующий праздник справочника."""
    holiday = await _get_holiday_or_404(db, holiday_id)
    holiday.title = payload.title
    return await _commit_holiday_or_conflict(db, holiday)


@router.delete(
    "/{holiday_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def delete_holiday(
    holiday_id: int,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Удаляет праздник справочника, если на него нет ссылок в calendar_days."""
    holiday = await _get_holiday_or_404(db, holiday_id)
    await db.delete(holiday)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        in_use = (
            await db.execute(select(CalendarDay.day_date).where(CalendarDay.holiday_id == holiday_id).limit(1))
        ).scalar_one_or_none()
        if in_use is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Нельзя удалить праздник с id={holiday_id}: он используется в календаре",
            ) from exc
        raise

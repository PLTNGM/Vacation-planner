from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.position import Position
from src.routers._helpers import commit_or_conflict, ensure_patch_fields_not_null
from src.schemas.common import EntityStatusFilter
from src.schemas.position import PositionCreate, PositionResponse, PositionUpdate
from src.services.positions import (
    build_position_response,
    get_position_employees_count,
    get_position_or_404,
    list_positions_with_counts,
    sync_employees_position_name,
)

router = APIRouter(prefix="/api/v1/positions", tags=["positions"])


def _raise_delete_conflict(position: Position, employees_count: int) -> None:
    """Формирует понятную ошибку 409 при попытке удалить используемую должность."""
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"Нельзя удалить должность {position.name!r}: к ней привязано сотрудников: {employees_count}",
    )


@router.get(
    "",
    response_model=list[PositionResponse],
    dependencies=[Depends(get_current_account)],
)
async def list_positions(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EntityStatusFilter, Query(alias="status")] = "all",
) -> list[PositionResponse]:
    """Возвращает список должностей со счётчиками сотрудников."""
    return await list_positions_with_counts(db, status_filter)


@router.get(
    "/{position_id}",
    response_model=PositionResponse,
    dependencies=[Depends(get_current_account)],
)
async def get_position(
    position_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PositionResponse:
    """Возвращает карточку должности по идентификатору."""
    position = await get_position_or_404(db, position_id)
    return await build_position_response(db, position)


@router.post(
    "",
    response_model=PositionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def create_position(
    payload: PositionCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PositionResponse:
    """Создаёт новую должность в справочнике."""
    position = Position(
        name=payload.name,
        is_active=payload.is_active,
    )
    db.add(position)
    saved = await commit_or_conflict(
        db,
        position,
        id_column=Position.id,
        unique_column=Position.name,
        unique_value=position.name,
        conflict_detail=f"Должность с названием {position.name!r} уже существует",
    )
    return await build_position_response(db, saved)


@router.patch(
    "/{position_id}",
    response_model=PositionResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def update_position(
    position_id: Annotated[int, Path(ge=1)],
    payload: PositionUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PositionResponse:
    """Частично обновляет должность и синхронизирует employees.position при смене имени."""
    position = await get_position_or_404(db, position_id, for_update=True)
    ensure_patch_fields_not_null(payload, ("name", "is_active"))

    name_changed = False
    if payload.name is not None and payload.name != position.name:
        position.name = payload.name
        name_changed = True

    if payload.is_active is not None:
        position.is_active = payload.is_active

    async def _sync_employees() -> None:
        await sync_employees_position_name(db, position.id, position.name)

    saved = await commit_or_conflict(
        db,
        position,
        id_column=Position.id,
        unique_column=Position.name,
        unique_value=position.name,
        conflict_detail=f"Должность с названием {position.name!r} уже существует",
        before_commit=_sync_employees if name_changed else None,
    )
    return await build_position_response(db, saved)


@router.delete(
    "/{position_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def delete_position(
    position_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Физически удаляет должность при отсутствии привязанных сотрудников."""
    position = await get_position_or_404(db, position_id, for_update=True)
    employees_count = await get_position_employees_count(db, position.id)
    if employees_count > 0:
        _raise_delete_conflict(position, employees_count)

    await db.delete(position)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        employees_count = await get_position_employees_count(db, position_id)
        if employees_count > 0:
            _raise_delete_conflict(position, employees_count)
        raise exc

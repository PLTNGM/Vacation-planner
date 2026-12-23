from collections.abc import Sequence
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, require_role
from src.db import get_db
from src.models.account import Account
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.control_group import ControlGroup
from src.routers._helpers import get_entity_or_404
from src.schemas.collisions import (
    CollisionIntervalResponse,
    CollisionKind,
    CollisionSeverity,
    QueryActiveVacationStatus,
)
from src.schemas.errors import validation_error_item
from src.services.collisions import get_group_collisions, list_summary_collisions, normalize_active_statuses
from src.services.scope import (
    ensure_employee_in_strict_scope,
    ensure_group_in_scope,
    resolve_access_scope,
)

router = APIRouter(
    prefix="/api/v1",
    tags=["collisions"],
    dependencies=[Depends(require_role(SystemRole.MANAGER))],
)


def _query_validation_error(loc: Sequence[str | int], msg: str) -> HTTPException:
    """Формирует 422-исключение валидации параметров запроса в формате FastAPI."""
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail=[validation_error_item(loc, msg)],
    )


def _resolve_period_bounds(
    year: int | None,
    date_from: date | None,
    date_to: date | None,
) -> tuple[date, date]:
    """Проверяет взаимоисключающие параметры периода и возвращает границы [range_start, range_end]."""
    has_range = date_from is not None or date_to is not None
    if year is not None:
        if has_range:
            raise _query_validation_error(["query", "year"], "Нельзя одновременно указывать year и date_from/date_to")
        return date(year, 1, 1), date(year, 12, 31)

    if date_from is None or date_to is None:
        raise _query_validation_error(["query"], "Необходимо указать либо year, либо оба параметра date_from и date_to")

    if not (MIN_YEAR <= date_from.year <= MAX_YEAR):
        raise _query_validation_error(
            ["query", "date_from"],
            f"Год date_from должен быть в диапазоне {MIN_YEAR}..{MAX_YEAR}",
        )
    if not (MIN_YEAR <= date_to.year <= MAX_YEAR):
        raise _query_validation_error(
            ["query", "date_to"],
            f"Год date_to должен быть в диапазоне {MIN_YEAR}..{MAX_YEAR}",
        )
    if date_from > date_to:
        raise _query_validation_error(["query", "date_from"], "Параметр date_from не может быть больше date_to")

    return date_from, date_to


@router.get("/control-groups/{group_id}/collisions", response_model=list[CollisionIntervalResponse])
async def get_control_group_collisions_endpoint(
    group_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int | None, Query(ge=MIN_YEAR, le=MAX_YEAR)] = None,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    statuses: Annotated[list[QueryActiveVacationStatus] | None, Query(alias="status")] = None,
    kind: Annotated[CollisionKind | None, Query()] = None,
    severity: Annotated[CollisionSeverity | None, Query()] = None,
) -> list[CollisionIntervalResponse]:
    """Возвращает коллизии взаимозаменяемости и предупреждения для указанной контрольной группы в области ответственности."""
    await get_entity_or_404(db, ControlGroup, group_id, f"Контрольная группа с id={group_id} не найдена")
    scope = await resolve_access_scope(db, current_account)
    ensure_group_in_scope(scope, group_id)
    range_start, range_end = _resolve_period_bounds(year, date_from, date_to)
    return await get_group_collisions(
        db,
        group_id,
        range_start=range_start,
        range_end=range_end,
        statuses=normalize_active_statuses(statuses),
        kind=kind,
        severity=severity,
        scope=scope,
    )


@router.get("/collisions", response_model=list[CollisionIntervalResponse])
async def list_collisions_endpoint(
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int | None, Query(ge=MIN_YEAR, le=MAX_YEAR)] = None,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    employee_id: Annotated[int | None, Query(ge=1)] = None,
    kind: Annotated[CollisionKind | None, Query()] = None,
    severity: Annotated[CollisionSeverity | None, Query()] = None,
) -> list[CollisionIntervalResponse]:
    """Возвращает сводный список коллизий и предупреждений по контрольным группам области ответственности."""
    scope = await resolve_access_scope(db, current_account)
    if control_group_id is not None:
        if await db.get(ControlGroup, control_group_id) is not None:
            ensure_group_in_scope(scope, control_group_id)
        else:
            return []
    if employee_id is not None:
        ensure_employee_in_strict_scope(scope, employee_id)
    range_start, range_end = _resolve_period_bounds(year, date_from, date_to)
    allowed_group_ids = (
        (control_group_id,)
        if control_group_id is not None
        else (sorted(scope.group_ids) if scope.group_ids is not None else None)
    )
    if allowed_group_ids is not None and len(allowed_group_ids) == 0:
        return []
    return await list_summary_collisions(
        db,
        range_start=range_start,
        range_end=range_end,
        control_group_id=control_group_id,
        allowed_control_group_ids=allowed_group_ids,
        employee_id=employee_id,
        kind=kind,
        severity=severity,
        scope=scope,
    )

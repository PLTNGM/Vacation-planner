from datetime import date
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Path, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.vacation_request import VacationRequestStatus
from src.schemas.vacation_request import (
    CollisionPreviewRequest,
    CollisionPreviewResponse,
    VacationRequestApproveDecision,
    VacationRequestCancel,
    VacationRequestCreate,
    VacationRequestDecision,
    VacationRequestListResponse,
    VacationRequestResponse,
    VacationRequestUpdate,
)
from src.services.vacation_requests import (
    approve_vacation_request,
    cancel_vacation_request,
    create_vacation_request,
    get_vacation_request,
    list_vacation_requests,
    preview_vacation_request_collisions,
    reject_vacation_request,
    update_vacation_request,
)

router = APIRouter(prefix="/api/v1/vacation-requests", tags=["vacation-requests"])


@router.get("", response_model=VacationRequestListResponse)
async def list_vacation_requests_endpoint(
    db: Annotated[AsyncSession, Depends(get_db)],
    employee_id: Annotated[int | None, Query(ge=1)] = None,
    status_filter: Annotated[VacationRequestStatus | None, Query(alias="status")] = None,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> VacationRequestListResponse:
    """Возвращает пагинированный список заявок на отпуск с фильтрацией."""
    return await list_vacation_requests(
        db,
        employee_id=employee_id,
        status_filter=status_filter,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=VacationRequestResponse, status_code=status.HTTP_201_CREATED)
async def create_vacation_request_endpoint(
    payload: VacationRequestCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationRequestResponse:
    """Создаёт заявку на отпуск в статусе pending с расчётом снэпшота."""
    return await create_vacation_request(db, payload)


@router.post("/preview-collisions", response_model=CollisionPreviewResponse)
async def preview_vacation_request_collisions_endpoint(
    payload: CollisionPreviewRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionPreviewResponse:
    """Выполняет dry-run проверку коллизий, риска блокировки approve и правил ТК РФ / ЛНД."""
    return await preview_vacation_request_collisions(db, payload)


@router.get("/{request_id}", response_model=VacationRequestResponse)
async def get_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationRequestResponse:
    """Возвращает детальную карточку заявки на отпуск по идентификатору."""
    return await get_vacation_request(db, request_id)


@router.patch("/{request_id}", response_model=VacationRequestResponse)
async def update_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    payload: VacationRequestUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationRequestResponse:
    """Частично обновляет даты и/или комментарий pending-заявки на отпуск."""
    return await update_vacation_request(db, request_id, payload)


@router.post("/{request_id}/approve", response_model=VacationRequestResponse)
async def approve_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[VacationRequestApproveDecision | None, Body()] = None,
) -> VacationRequestResponse:
    """Утверждает заявку на отпуск в статусе pending со списанием дней в журнал баланса."""
    return await approve_vacation_request(db, request_id, payload or VacationRequestApproveDecision())


@router.post("/{request_id}/reject", response_model=VacationRequestResponse)
async def reject_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[VacationRequestDecision | None, Body()] = None,
) -> VacationRequestResponse:
    """Отклоняет заявку на отпуск в статусе pending с освобождением резерва."""
    return await reject_vacation_request(db, request_id, payload or VacationRequestDecision())


@router.post("/{request_id}/cancel", response_model=VacationRequestResponse)
async def cancel_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[VacationRequestCancel | None, Body()] = None,
) -> VacationRequestResponse:
    """Отменяет pending- или approved-заявку; при отмене approved возвращает дни в баланс."""
    return await cancel_vacation_request(db, request_id, payload or VacationRequestCancel())

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.vacation_request import VacationRequestStatus
from src.schemas.vacation_request import (
    VacationRequestCreate,
    VacationRequestListResponse,
    VacationRequestResponse,
)
from src.services.vacation_requests import (
    create_vacation_request,
    get_vacation_request,
    list_vacation_requests,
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


@router.get("/{request_id}", response_model=VacationRequestResponse)
async def get_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationRequestResponse:
    """Возвращает детальную карточку заявки на отпуск по идентификатору."""
    return await get_vacation_request(db, request_id)

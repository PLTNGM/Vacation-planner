from datetime import date
from typing import Annotated

from fastapi import APIRouter, Body, Depends, Path, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import get_current_account, require_role
from src.db import get_db
from src.models.account import Account, SystemRole
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.vacation_request import VacationRequestStatus
from src.routers._helpers import resolve_actor_field
from src.schemas.vacation_request import (
    CollisionPreviewRequest,
    CollisionPreviewResponse,
    VacationRequestApproveDecision,
    VacationRequestCancel,
    VacationRequestCreate,
    VacationRequestDecision,
    VacationRequestListResponse,
    VacationRequestResponse,
    VacationRequestSubmit,
    VacationRequestUpdate,
)
from src.services.scope import (
    ensure_employee_in_strict_scope,
    ensure_request_visible_to_viewer,
    resolve_access_scope,
    resolve_list_employee_filter,
)
from src.services.vacation_requests import (
    approve_vacation_request,
    cancel_vacation_request,
    create_vacation_request,
    delete_vacation_request,
    get_vacation_request,
    list_vacation_requests,
    preview_vacation_request_collisions,
    reject_vacation_request,
    submit_vacation_request,
    update_vacation_request,
)

router = APIRouter(prefix="/api/v1/vacation-requests", tags=["vacation-requests"], dependencies=[Depends(get_current_account)])


@router.get("", response_model=VacationRequestListResponse)
async def list_vacation_requests_endpoint(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    employee_id: Annotated[int | None, Query(ge=1)] = None,
    planning_year: Annotated[int | None, Query(ge=MIN_YEAR, le=MAX_YEAR)] = None,
    status_filter: Annotated[VacationRequestStatus | None, Query(alias="status")] = None,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> VacationRequestListResponse:
    """Возвращает пагинированный список заявок на отпуск с учётом области ответственности."""
    scope = await resolve_access_scope(db, current_account)
    scoped_employee_id = resolve_list_employee_filter(scope, employee_id)
    return await list_vacation_requests(
        db,
        employee_id=scoped_employee_id,
        allowed_employee_ids=scope.employee_ids,
        exclude_drafts=scope.role == SystemRole.MANAGER,
        planning_year=planning_year,
        status_filter=status_filter,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=VacationRequestResponse, status_code=status.HTTP_201_CREATED)
async def create_vacation_request_endpoint(
    payload: VacationRequestCreate,
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationRequestResponse:
    """Создаёт multi-period заявку на отпуск в статусе draft без резервирования баланса."""
    scope = await resolve_access_scope(db, current_account)
    ensure_employee_in_strict_scope(scope, payload.employee_id)
    return await create_vacation_request(db, payload)


@router.post("/preview-collisions", response_model=CollisionPreviewResponse)
async def preview_vacation_request_collisions_endpoint(
    payload: CollisionPreviewRequest,
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionPreviewResponse:
    """Выполняет dry-run проверку коллизий, риска блокировки approve и правил ТК РФ / ЛНД."""
    scope = await resolve_access_scope(db, current_account)
    ensure_employee_in_strict_scope(scope, payload.employee_id)
    return await preview_vacation_request_collisions(db, payload)


@router.get("/{request_id}", response_model=VacationRequestResponse)
async def get_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationRequestResponse:
    """Возвращает детальную карточку заявки на отпуск по идентификатору."""
    response = await get_vacation_request(db, request_id)
    scope = await resolve_access_scope(db, current_account)
    ensure_request_visible_to_viewer(scope, response.employee_id, response.status)
    return response


@router.patch("/{request_id}", response_model=VacationRequestResponse)
async def update_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    payload: VacationRequestUpdate,
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationRequestResponse:
    """Обновляет периоды (upsert/diff по id) и/или комментарий заявки в статусе draft или revision."""
    scope = await resolve_access_scope(db, current_account)
    return await update_vacation_request(
        db,
        request_id,
        payload,
        scope=scope,
    )


@router.delete("/{request_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Физически удаляет черновик заявки (draft)."""
    scope = await resolve_access_scope(db, current_account)
    await delete_vacation_request(db, request_id, scope=scope)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{request_id}/submit", response_model=VacationRequestResponse)
async def submit_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[VacationRequestSubmit | None, Body()] = None,
) -> VacationRequestResponse:
    """Отправляет заявку (draft/revision -> pending) с проверкой баланса, пересечений и правил кампании."""
    scope = await resolve_access_scope(db, current_account)
    return await submit_vacation_request(db, request_id, payload, scope=scope)


@router.post("/{request_id}/approve", response_model=VacationRequestResponse)
async def approve_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[VacationRequestApproveDecision | None, Body()] = None,
) -> VacationRequestResponse:
    """Утверждает заявку на отпуск в статусе pending со списанием дней в журнал баланса."""
    effective_payload = resolve_actor_field(payload or VacationRequestApproveDecision(), current_account, "reviewer_id")
    scope = await resolve_access_scope(db, current_account)
    return await approve_vacation_request(db, request_id, effective_payload, scope=scope)


@router.post("/{request_id}/reject", response_model=VacationRequestResponse)
async def reject_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[VacationRequestDecision | None, Body()] = None,
) -> VacationRequestResponse:
    """Отклоняет заявку на отпуск в статусе pending с освобождением резерва."""
    effective_payload = resolve_actor_field(payload or VacationRequestDecision(), current_account, "reviewer_id")
    scope = await resolve_access_scope(db, current_account)
    return await reject_vacation_request(db, request_id, effective_payload, scope=scope)


@router.post("/{request_id}/cancel", response_model=VacationRequestResponse)
async def cancel_vacation_request_endpoint(
    request_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[VacationRequestCancel | None, Body()] = None,
) -> VacationRequestResponse:
    """Отменяет pending-, revision- или approved-заявку; при отмене approved возвращает дни в баланс."""
    effective_payload = resolve_actor_field(payload or VacationRequestCancel(), current_account, "actor_employee_id")
    scope = await resolve_access_scope(db, current_account)
    return await cancel_vacation_request(
        db,
        request_id,
        effective_payload,
        scope=scope,
    )

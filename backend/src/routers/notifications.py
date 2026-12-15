from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account
from src.models.collision_notification import NotificationStatus
from src.schemas.notifications import (
    CollisionNotificationDispatchRequest,
    CollisionNotificationDispatchResponse,
    CollisionNotificationListResponse,
    CollisionNotificationResponse,
    NotificationReadAllRequest,
    NotificationReadAllResponse,
)
from src.services.notifications import (
    dispatch_collision_notifications,
    list_notifications,
    mark_all_notifications_read,
    mark_notification_read,
)

router = APIRouter(prefix="/api/v1/notifications", tags=["notifications"])


def _require_bound_employee_id(current_account: Account) -> int:
    """Возвращает employee_id учётной записи или выбрасывает 403 при отсутствии привязки."""
    if current_account.employee_id is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для выполнения операции",
        )
    return current_account.employee_id


@router.get("", response_model=CollisionNotificationListResponse)
async def list_notifications_endpoint(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    recipient_employee_id: Annotated[int | None, Query(ge=1)] = None,
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    status_filter: Annotated[NotificationStatus | None, Query(alias="status")] = None,
    is_read: Annotated[bool | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> CollisionNotificationListResponse:
    """Возвращает пагинированный список внутренних уведомлений о коллизиях."""
    effective_recipient_id = recipient_employee_id
    if current_account.system_role == SystemRole.EMPLOYEE:
        own_employee_id = _require_bound_employee_id(current_account)
        if effective_recipient_id is not None and effective_recipient_id != own_employee_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Сотрудник может просматривать только свои уведомления",
            )
        effective_recipient_id = own_employee_id

    return await list_notifications(
        db,
        recipient_employee_id=effective_recipient_id,
        control_group_id=control_group_id,
        status_filter=status_filter,
        is_read=is_read,
        limit=limit,
        offset=offset,
    )


def _resolve_dispatch_sender(
    payload: CollisionNotificationDispatchRequest,
    current_account: Account,
) -> CollisionNotificationDispatchRequest:
    """Проверяет и подставляет sender_employee_id в соответствии с системной ролью вызывающего."""
    if current_account.system_role == SystemRole.MANAGER:
        own_employee_id = _require_bound_employee_id(current_account)
        if payload.sender_employee_id is None:
            return payload.model_copy(update={"sender_employee_id": own_employee_id})
        if payload.sender_employee_id != own_employee_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Руководитель не может указывать чужой sender_employee_id",
            )
        return payload

    if "sender_employee_id" not in payload.model_fields_set and current_account.employee_id is not None:
        return payload.model_copy(update={"sender_employee_id": current_account.employee_id})
    return payload


@router.post("/collisions", response_model=CollisionNotificationDispatchResponse)
async def dispatch_collision_notifications_endpoint(
    payload: CollisionNotificationDispatchRequest,
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionNotificationDispatchResponse:
    """Инициирует отправку внутренних уведомлений по актуальным коллизиям контрольной группы."""
    effective_payload = _resolve_dispatch_sender(payload, current_account)
    return await dispatch_collision_notifications(db, effective_payload)


@router.post("/read-all", response_model=NotificationReadAllResponse)
async def mark_all_notifications_read_endpoint(
    payload: NotificationReadAllRequest,
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> NotificationReadAllResponse:
    """Массово отмечает все непрочитанные уведомления сотрудника прочитанными."""
    if current_account.system_role == SystemRole.EMPLOYEE:
        own_employee_id = _require_bound_employee_id(current_account)
        if payload.recipient_employee_id != own_employee_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Сотрудник может отмечать прочитанными только свои уведомления",
            )
    return await mark_all_notifications_read(db, payload)


@router.post("/{notification_id}/read", response_model=CollisionNotificationResponse)
async def mark_notification_read_endpoint(
    notification_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionNotificationResponse:
    """Идемпотентно отмечает уведомление прочитанным."""
    expected_recipient_employee_id = (
        _require_bound_employee_id(current_account) if current_account.system_role == SystemRole.EMPLOYEE else None
    )
    return await mark_notification_read(
        db,
        notification_id,
        expected_recipient_employee_id=expected_recipient_employee_id,
    )

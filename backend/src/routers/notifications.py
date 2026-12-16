from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account
from src.models.collision_notification import NotificationStatus
from src.routers._helpers import (
    ensure_employee_ownership,
    optional_employee_owner_scope,
    resolve_actor_field,
    resolve_scoped_employee_filter,
)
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
    effective_recipient_id = resolve_scoped_employee_filter(current_account, recipient_employee_id)
    return await list_notifications(
        db,
        recipient_employee_id=effective_recipient_id,
        control_group_id=control_group_id,
        status_filter=status_filter,
        is_read=is_read,
        limit=limit,
        offset=offset,
    )


@router.post("/collisions", response_model=CollisionNotificationDispatchResponse)
async def dispatch_collision_notifications_endpoint(
    payload: CollisionNotificationDispatchRequest,
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionNotificationDispatchResponse:
    """Инициирует отправку внутренних уведомлений по актуальным коллизиям контрольной группы."""
    effective_payload = resolve_actor_field(payload, current_account, "sender_employee_id")
    return await dispatch_collision_notifications(db, effective_payload)


@router.post("/read-all", response_model=NotificationReadAllResponse)
async def mark_all_notifications_read_endpoint(
    payload: NotificationReadAllRequest,
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> NotificationReadAllResponse:
    """Массово отмечает все непрочитанные уведомления сотрудника прочитанными."""
    ensure_employee_ownership(current_account, payload.recipient_employee_id)
    return await mark_all_notifications_read(db, payload)


@router.post("/{notification_id}/read", response_model=CollisionNotificationResponse)
async def mark_notification_read_endpoint(
    notification_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionNotificationResponse:
    """Идемпотентно отмечает уведомление прочитанным."""
    return await mark_notification_read(
        db,
        notification_id,
        expected_recipient_employee_id=optional_employee_owner_scope(current_account),
    )

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account
from src.models.collision_notification import NotificationStatus
from src.models.control_group import ControlGroup
from src.routers._helpers import (
    ensure_employee_ownership,
    get_entity_or_404,
    resolve_actor_field,
)
from src.schemas.notifications import (
    CollisionNotificationDispatchRequest,
    CollisionNotificationDispatchResponse,
    CollisionNotificationListResponse,
    CollisionNotificationResponse,
    NotificationFeedReadAllResponse,
    NotificationReadAllRequest,
    NotificationReadAllResponse,
    UnifiedNotificationFeedResponse,
    UnifiedNotificationItemResponse,
    UnifiedNotificationType,
)
from src.services.employees import get_employee_or_404
from src.services.notifications import (
    dispatch_collision_notifications,
    list_notifications,
    mark_all_notifications_read,
    mark_notification_read,
)
from src.services.scope import (
    ensure_employee_in_strict_scope,
    ensure_group_in_scope,
    resolve_access_scope,
    resolve_list_employee_filter,
)
from src.services.workflow_notifications import (
    get_notifications_feed,
    mark_all_feed_notifications_read,
    mark_feed_notification_read,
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
    """Возвращает пагинированный список внутренних уведомлений о коллизиях с учётом области доступа."""
    scope = await resolve_access_scope(db, current_account)
    effective_recipient_id = resolve_list_employee_filter(scope, recipient_employee_id)
    if control_group_id is not None and not scope.is_unrestricted and not scope.is_employee:
        ensure_group_in_scope(scope, control_group_id)
    allowed_group_ids = scope.group_ids if scope.is_groups_scoped_manager else None
    allowed_recipient_ids = scope.employee_ids if not scope.is_unrestricted and not scope.is_employee else None
    return await list_notifications(
        db,
        recipient_employee_id=effective_recipient_id,
        allowed_recipient_employee_ids=allowed_recipient_ids,
        allowed_control_group_ids=allowed_group_ids,
        control_group_id=control_group_id,
        status_filter=status_filter,
        is_read=is_read,
        limit=limit,
        offset=offset,
    )


@router.get("/feed", response_model=UnifiedNotificationFeedResponse)
async def get_notifications_feed_endpoint(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    is_read: Annotated[bool | None, Query()] = None,
    notification_type: Annotated[UnifiedNotificationType | None, Query(alias="type")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> UnifiedNotificationFeedResponse:
    """Возвращает объединённую ленту уведомлений текущего JWT-получателя (collision + workflow)."""
    return await get_notifications_feed(
        db,
        current_account,
        is_read=is_read,
        notification_type=notification_type,
        limit=limit,
        offset=offset,
    )


@router.post("/feed/read-all", response_model=NotificationFeedReadAllResponse)
async def mark_all_feed_notifications_read_endpoint(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> NotificationFeedReadAllResponse:
    """Отмечает прочитанными все непрочитанные уведомления текущего JWT-получателя в обеих таблицах."""
    return await mark_all_feed_notifications_read(db, current_account)


@router.post("/feed/{feed_id}/read", response_model=UnifiedNotificationItemResponse)
async def mark_feed_notification_read_endpoint(
    feed_id: Annotated[str, Path(min_length=3, max_length=40)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UnifiedNotificationItemResponse:
    """Идемпотентно отмечает запись ленты (col:<id> / wf:<id>) прочитанной строго для текущего JWT-получателя."""
    return await mark_feed_notification_read(db, current_account, feed_id)


@router.post("/collisions", response_model=CollisionNotificationDispatchResponse)
async def dispatch_collision_notifications_endpoint(
    payload: CollisionNotificationDispatchRequest,
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionNotificationDispatchResponse:
    """Инициирует отправку внутренних уведомлений по актуальным коллизиям контрольной группы."""
    effective_payload = resolve_actor_field(payload, current_account, "sender_employee_id")
    scope = await resolve_access_scope(db, current_account)
    await get_entity_or_404(
        db,
        ControlGroup,
        effective_payload.control_group_id,
        f"Контрольная группа с id={effective_payload.control_group_id} не найдена",
    )
    ensure_group_in_scope(scope, effective_payload.control_group_id)
    if effective_payload.recipient_employee_ids is not None and not scope.is_unrestricted:
        for emp_id in effective_payload.recipient_employee_ids:
            ensure_employee_in_strict_scope(scope, emp_id)
    return await dispatch_collision_notifications(
        db,
        effective_payload,
        allowed_recipient_employee_ids=scope.employee_ids if not scope.is_unrestricted else None,
        actor_account_id=current_account.id,
    )


@router.post("/read-all", response_model=NotificationReadAllResponse)
async def mark_all_notifications_read_endpoint(
    payload: NotificationReadAllRequest,
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> NotificationReadAllResponse:
    """Массово отмечает все непрочитанные уведомления сотрудника прочитанными."""
    ensure_employee_ownership(current_account, payload.recipient_employee_id)
    scope = await resolve_access_scope(db, current_account)
    if not scope.is_unrestricted and not scope.is_employee:
        await get_employee_or_404(db, payload.recipient_employee_id)
        ensure_employee_in_strict_scope(scope, payload.recipient_employee_id)
        if payload.control_group_id is not None:
            await get_entity_or_404(
                db,
                ControlGroup,
                payload.control_group_id,
                f"Контрольная группа с id={payload.control_group_id} не найдена",
            )
            ensure_group_in_scope(scope, payload.control_group_id)
    return await mark_all_notifications_read(db, payload)


@router.post("/{notification_id}/read", response_model=CollisionNotificationResponse)
async def mark_notification_read_endpoint(
    notification_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollisionNotificationResponse:
    """Идемпотентно отмечает уведомление прочитанным."""
    scope = await resolve_access_scope(db, current_account)
    return await mark_notification_read(
        db,
        notification_id,
        scope=scope,
    )

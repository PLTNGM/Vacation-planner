from collections.abc import Sequence
from datetime import UTC, date, datetime

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, Select, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.models.account import SystemRole
from src.models.collision_notification import (
    CollisionNotification,
    NotificationSeverity,
    NotificationStatus,
)
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.models.workflow_notification import WorkflowNotificationType
from src.routers._helpers import get_entity_or_404
from src.schemas.collisions import CollisionIntervalResponse
from src.schemas.notifications import (
    CollisionNotificationDispatchRequest,
    CollisionNotificationDispatchResponse,
    CollisionNotificationListResponse,
    CollisionNotificationResponse,
    NotificationReadAllRequest,
    NotificationReadAllResponse,
)
from src.services.collisions import calculate_collisions
from src.services.employees import get_employee_or_404
from src.services.scope import (
    AccessScope,
    employee_id_in_set_condition,
    ensure_employee_in_strict_scope,
    ensure_group_in_scope,
)
from src.services.workflow_notifications import (
    emit_workflow_notifications,
    find_active_account_ids_by_roles,
    resolve_responsible_recipient_ids_for_group,
)


def _notification_overlaps_interval(
    notification: CollisionNotification,
    interval: CollisionIntervalResponse,
) -> bool:
    """Проверяет пересечение дат уведомления с интервалом коллизии."""
    return notification.collision_start_date <= interval.end_date and notification.collision_end_date >= interval.start_date


def _build_default_notification_message(
    *,
    group_name: str,
    role_name: str,
    start_date: date,
    end_date: date,
) -> str:
    """Формирует автогенерируемый текст уведомления о коллизии по шаблону спецификации."""
    return (
        f"Коллизия в группе «{group_name}» по роли «{role_name}» "
        f"с {start_date.isoformat()} по {end_date.isoformat()}: необходимо согласовать перенос дат отпуска."
    )


def build_notification_response(
    notification: CollisionNotification,
    recipient: Employee,
    sender: Employee | None,
    control_group: ControlGroup,
    role: Role,
) -> CollisionNotificationResponse:
    """Собирает схему ответа карточки уведомления о коллизии."""
    return CollisionNotificationResponse(
        id=notification.id,
        recipient_employee_id=notification.recipient_employee_id,
        recipient_full_name=recipient.full_name,
        sender_employee_id=notification.sender_employee_id,
        sender_full_name=sender.full_name if sender is not None else None,
        control_group_id=notification.control_group_id,
        control_group_name=control_group.name,
        role_id=notification.role_id,
        role_name=role.name,
        role_color=role.color,
        collision_start_date=notification.collision_start_date,
        collision_end_date=notification.collision_end_date,
        severity=notification.severity,
        status=notification.status,
        message=notification.message,
        is_read=notification.read_at is not None,
        read_at=notification.read_at,
        resolved_at=notification.resolved_at,
        created_at=notification.created_at,
        updated_at=notification.updated_at,
    )


def _notification_detail_select() -> Select[CollisionNotification, Employee, Employee, ControlGroup, Role]:
    """Возвращает базовый запрос выборки уведомлений со связанными сущностями без N+1."""
    recipient_alias = aliased(Employee)
    sender_alias = aliased(Employee)
    return (
        select(CollisionNotification, recipient_alias, sender_alias, ControlGroup, Role)
        .join(recipient_alias, recipient_alias.id == CollisionNotification.recipient_employee_id)
        .outerjoin(sender_alias, sender_alias.id == CollisionNotification.sender_employee_id)
        .join(ControlGroup, ControlGroup.id == CollisionNotification.control_group_id)
        .join(Role, Role.id == CollisionNotification.role_id)
    )


async def _load_notification_responses_by_ids(
    db: AsyncSession,
    notification_ids: Sequence[int],
) -> list[CollisionNotificationResponse]:
    """Загружает детальные ответы уведомлений по списку ID с сохранением порядка."""
    if not notification_ids:
        return []
    rows = (await db.execute(_notification_detail_select().where(CollisionNotification.id.in_(notification_ids)))).all()
    by_id = {
        notification.id: build_notification_response(notification, recipient, sender, group, role)
        for notification, recipient, sender, group, role in rows
    }
    return [by_id[notification_id] for notification_id in notification_ids if notification_id in by_id]


async def _lock_group_for_dispatch(db: AsyncSession, group_id: int) -> ControlGroup:
    """Блокирует контрольную группу для дедупликации уведомлений или выбрасывает 404/409."""
    stmt = select(ControlGroup).where(ControlGroup.id == group_id).with_for_update()
    group = (await db.execute(stmt)).scalar_one_or_none()
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Контрольная группа с id={group_id} не найдена",
        )
    if not group.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Контрольная группа с id={group_id} находится в архиве",
        )
    return group


async def _validate_dispatch_inputs(
    db: AsyncSession,
    payload: CollisionNotificationDispatchRequest,
    *,
    today: date,
) -> tuple[ControlGroup, set[int] | None]:
    """Проверяет существование, активность сущностей и актуальность диапазона при отправке."""
    group = await _lock_group_for_dispatch(db, payload.control_group_id)

    if payload.role_id is not None:
        await get_entity_or_404(db, Role, payload.role_id, f"Роль с id={payload.role_id} не найдена")

    if payload.sender_employee_id is not None:
        sender = await get_employee_or_404(
            db,
            payload.sender_employee_id,
            not_found_detail=f"Отправитель с id={payload.sender_employee_id} не найден",
        )
        if not sender.is_active:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Отправитель с id={payload.sender_employee_id} находится в архиве",
            )

    allowed_recipient_ids: set[int] | None = None
    if payload.recipient_employee_ids is not None:
        unique_ids = list(dict.fromkeys(payload.recipient_employee_ids))
        recipients = (await db.execute(select(Employee).where(Employee.id.in_(unique_ids)))).scalars().all()
        by_id = {emp.id: emp for emp in recipients}
        missing = [emp_id for emp_id in unique_ids if emp_id not in by_id]
        if missing:
            missing_str = ", ".join(str(emp_id) for emp_id in missing)
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Получатели с id=[{missing_str}] не найдены",
            )
        archived = [emp_id for emp_id in unique_ids if not by_id[emp_id].is_active]
        if archived:
            archived_str = ", ".join(str(emp_id) for emp_id in archived)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Отправка уведомлений запрещена для архивных получателей id=[{archived_str}]",
            )
        allowed_recipient_ids = set(unique_ids)

    if payload.date_to is not None and payload.date_to < today:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нельзя отправлять уведомления о коллизиях за полностью прошедший период (date_to < today)",
        )

    return group, allowed_recipient_ids


def _filter_dispatch_intervals(
    intervals: Sequence[CollisionIntervalResponse],
    *,
    payload: CollisionNotificationDispatchRequest,
    today: date,
) -> list[CollisionIntervalResponse]:
    """Отбирает актуальные error-коллизии, подходящие под фильтры отправки."""
    matched: list[CollisionIntervalResponse] = []
    for interval in intervals:
        if interval.kind != "collision":
            continue
        if interval.end_date < today:
            continue
        if payload.role_id is not None and interval.role_id != payload.role_id:
            continue
        if payload.date_from is not None and interval.end_date < payload.date_from:
            continue
        if payload.date_to is not None and interval.start_date > payload.date_to:
            continue
        matched.append(interval)
    return matched


async def dispatch_collision_notifications(
    db: AsyncSession,
    payload: CollisionNotificationDispatchRequest,
    *,
    allowed_recipient_employee_ids: frozenset[int] | None = None,
    actor_account_id: int | None = None,
) -> CollisionNotificationDispatchResponse:
    """Создаёт или дедуплицирует внутренние уведомления по актуальным error-коллизиям группы."""
    today = date.today()
    group, allowed_recipient_ids = await _validate_dispatch_inputs(db, payload, today=today)
    if allowed_recipient_employee_ids is not None:
        allowed_recipient_ids = (
            allowed_recipient_ids & allowed_recipient_employee_ids
            if allowed_recipient_ids is not None
            else set(allowed_recipient_employee_ids)
        )

    all_intervals = await calculate_collisions(db, control_group_ids=(group.id,))
    target_intervals = _filter_dispatch_intervals(all_intervals, payload=payload, today=today)
    if not target_intervals:
        return CollisionNotificationDispatchResponse(created=0, updated=0, skipped=0, items=[])

    existing_active = (
        (
            await db.execute(
                select(CollisionNotification)
                .where(
                    CollisionNotification.control_group_id == group.id,
                    CollisionNotification.status == NotificationStatus.ACTIVE,
                )
                .order_by(CollisionNotification.collision_start_date.asc(), CollisionNotification.id.asc())
                .with_for_update()
            )
        )
        .scalars()
        .all()
    )

    active_by_key: dict[tuple[int, int], list[CollisionNotification]] = {}
    for notif in existing_active:
        active_by_key.setdefault((notif.recipient_employee_id, notif.role_id), []).append(notif)

    now = datetime.now(UTC)
    touched_notifications: list[CollisionNotification] = []
    seen_existing_ids: set[int] = set()
    created_count = 0
    updated_count = 0
    skipped_count = 0

    for interval in target_intervals:
        seen_recipients_in_interval: set[int] = set()
        for participant in interval.participants:
            recipient_id = participant.employee_id
            if recipient_id in seen_recipients_in_interval:
                continue
            seen_recipients_in_interval.add(recipient_id)

            if allowed_recipient_ids is not None and recipient_id not in allowed_recipient_ids:
                continue

            candidates = active_by_key.get((recipient_id, interval.role_id), [])
            overlapping = next(
                (notif for notif in candidates if _notification_overlaps_interval(notif, interval)),
                None,
            )
            new_severity = NotificationSeverity(interval.severity)

            if overlapping is not None:
                if overlapping.id in seen_existing_ids:
                    skipped_count += 1
                    continue
                seen_existing_ids.add(overlapping.id)
                overlapping.collision_start_date = interval.start_date
                overlapping.collision_end_date = interval.end_date
                overlapping.severity = new_severity
                if payload.sender_employee_id is not None:
                    overlapping.sender_employee_id = payload.sender_employee_id
                if payload.message is not None:
                    overlapping.message = payload.message
                overlapping.updated_at = now
                updated_count += 1
                touched_notifications.append(overlapping)
            else:
                text_message = payload.message or _build_default_notification_message(
                    group_name=interval.control_group_name,
                    role_name=interval.role_name,
                    start_date=interval.start_date,
                    end_date=interval.end_date,
                )
                notif = CollisionNotification(
                    recipient_employee_id=recipient_id,
                    sender_employee_id=payload.sender_employee_id,
                    control_group_id=interval.control_group_id,
                    role_id=interval.role_id,
                    collision_start_date=interval.start_date,
                    collision_end_date=interval.end_date,
                    severity=new_severity,
                    status=NotificationStatus.ACTIVE,
                    message=text_message,
                    created_at=now,
                    updated_at=now,
                )
                db.add(notif)
                active_by_key.setdefault((recipient_id, interval.role_id), []).append(notif)
                touched_notifications.append(notif)
                created_count += 1

    if touched_notifications:
        manager_recipient_ids = await resolve_responsible_recipient_ids_for_group(db, group.id)
        if manager_recipient_ids:
            intervals_count = len(target_intervals)
            await emit_workflow_notifications(
                db,
                recipient_account_ids=manager_recipient_ids,
                notification_type=WorkflowNotificationType.COLLISION_IN_GROUP,
                title=f"Коллизия в группе «{group.name}»",
                notification_text=(
                    payload.message or f"Зафиксированы пересечения отпусков ({intervals_count}) в группе «{group.name}»."
                ),
                actor_account_id=actor_account_id,
                link=f"/admin/graphics?group_id={group.id}",
            )

        confirmed_intervals = [interval for interval in target_intervals if interval.severity == "confirmed"]
        if confirmed_intervals:
            admin_recipient_ids = await find_active_account_ids_by_roles(db, (SystemRole.ADMIN,))
            if admin_recipient_ids:
                for year in sorted({interval.start_date.year for interval in confirmed_intervals}):
                    year_count = sum(1 for interval in confirmed_intervals if interval.start_date.year == year)
                    await emit_workflow_notifications(
                        db,
                        recipient_account_ids=admin_recipient_ids,
                        notification_type=WorkflowNotificationType.PROBLEM_GROUP,
                        title=f"Проблемная группа «{group.name}» ({year})",
                        notification_text=(
                            f"В группе «{group.name}» обнаружены подтверждённые коллизии ({year_count}) за {year} год."
                        ),
                        actor_account_id=actor_account_id,
                        link=f"/admin/graphics?group_id={group.id}",
                        dedup_key=f"problem_group:{group.id}:{year}",
                    )

    await db.commit()
    item_ids = [notif.id for notif in touched_notifications]
    items = await _load_notification_responses_by_ids(db, item_ids)
    return CollisionNotificationDispatchResponse(
        created=created_count,
        updated=updated_count,
        skipped=skipped_count,
        items=items,
    )


async def list_notifications(
    db: AsyncSession,
    *,
    recipient_employee_id: int | None,
    allowed_recipient_employee_ids: frozenset[int] | None = None,
    allowed_control_group_ids: frozenset[int] | None = None,
    control_group_id: int | None,
    status_filter: NotificationStatus | None,
    is_read: bool | None,
    limit: int,
    offset: int,
) -> CollisionNotificationListResponse:
    """Возвращает пагинированный список уведомлений с фильтрами, scope и счётчиком непрочитанных."""
    conditions: list[ColumnElement[bool]] = []
    rec_scope_cond = employee_id_in_set_condition(
        CollisionNotification.recipient_employee_id,
        allowed_recipient_employee_ids,
    )
    if rec_scope_cond is not None:
        conditions.append(rec_scope_cond)
    grp_scope_cond = employee_id_in_set_condition(
        CollisionNotification.control_group_id,
        allowed_control_group_ids,
    )
    if grp_scope_cond is not None:
        conditions.append(grp_scope_cond)
    if recipient_employee_id is not None:
        conditions.append(CollisionNotification.recipient_employee_id == recipient_employee_id)
    if control_group_id is not None:
        conditions.append(CollisionNotification.control_group_id == control_group_id)
    if status_filter is not None:
        conditions.append(CollisionNotification.status == status_filter)
    if is_read is True:
        conditions.append(CollisionNotification.read_at.is_not(None))
    elif is_read is False:
        conditions.append(CollisionNotification.read_at.is_(None))

    total_stmt = select(func.count(CollisionNotification.id)).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    unread_stmt = select(func.count(CollisionNotification.id)).where(
        *conditions,
        CollisionNotification.read_at.is_(None),
    )
    unread_count = int((await db.execute(unread_stmt)).scalar_one())

    items_stmt = (
        _notification_detail_select()
        .where(*conditions)
        .order_by(
            CollisionNotification.status.asc(),
            CollisionNotification.created_at.desc(),
            CollisionNotification.id.desc(),
        )
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(items_stmt)).all()
    items = [
        build_notification_response(notification, recipient, sender, group, role)
        for notification, recipient, sender, group, role in rows
    ]
    return CollisionNotificationListResponse(
        items=items,
        total=total,
        unread_count=unread_count,
        limit=limit,
        offset=offset,
    )


async def mark_notification_read(
    db: AsyncSession,
    notification_id: int,
    *,
    scope: AccessScope | None = None,
    expected_recipient_employee_id: int | None = None,
) -> CollisionNotificationResponse:
    """Идемпотентно отмечает уведомление прочитанным, сохраняя статус active/resolved."""
    row = (await db.execute(_notification_detail_select().where(CollisionNotification.id == notification_id))).one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Уведомление с id={notification_id} не найдено",
        )
    notification, recipient, sender, group, role = row
    if scope is not None and not scope.is_unrestricted:
        if scope.is_groups_scoped_manager:
            ensure_group_in_scope(scope, notification.control_group_id)
        else:
            ensure_employee_in_strict_scope(scope, notification.recipient_employee_id)
    elif expected_recipient_employee_id is not None and notification.recipient_employee_id != expected_recipient_employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Сотрудник может отмечать прочитанными только свои уведомления",
        )
    if notification.read_at is None:
        now = datetime.now(UTC)
        notification.read_at = now
        notification.updated_at = now
        await db.commit()
        await db.refresh(notification)
    return build_notification_response(notification, recipient, sender, group, role)


async def mark_all_notifications_read(
    db: AsyncSession,
    payload: NotificationReadAllRequest,
) -> NotificationReadAllResponse:
    """Массово отмечает непрочитанные уведомления сотрудника прочитанными."""
    await get_employee_or_404(db, payload.recipient_employee_id)
    if payload.control_group_id is not None:
        await get_entity_or_404(
            db,
            ControlGroup,
            payload.control_group_id,
            f"Контрольная группа с id={payload.control_group_id} не найдена",
        )

    now = datetime.now(UTC)
    stmt = (
        update(CollisionNotification)
        .where(
            CollisionNotification.recipient_employee_id == payload.recipient_employee_id,
            CollisionNotification.read_at.is_(None),
        )
        .values(read_at=now, updated_at=now)
    )
    if payload.control_group_id is not None:
        stmt = stmt.where(CollisionNotification.control_group_id == payload.control_group_id)

    updated_ids = (await db.execute(stmt.returning(CollisionNotification.id))).scalars().all()
    if updated_ids:
        await db.commit()
    return NotificationReadAllResponse(
        recipient_employee_id=payload.recipient_employee_id,
        control_group_id=payload.control_group_id,
        updated_count=len(updated_ids),
    )


async def reconcile_collision_notifications(
    db: AsyncSession,
    *,
    control_group_ids: Sequence[int] | None = None,
    employee_id: int | None = None,
) -> None:
    """Синхронно актуализирует или переводит в resolved активные уведомления в текущей транзакции."""
    await db.flush()

    stmt = select(CollisionNotification).where(CollisionNotification.status == NotificationStatus.ACTIVE)
    if employee_id is not None:
        group_ids_for_emp = select(GroupRoleAssignment.control_group_id).where(GroupRoleAssignment.employee_id == employee_id)
        stmt = stmt.where(
            or_(
                CollisionNotification.recipient_employee_id == employee_id,
                CollisionNotification.control_group_id.in_(group_ids_for_emp),
            )
        )
    elif control_group_ids is not None:
        unique_group_ids = set(control_group_ids)
        if not unique_group_ids:
            return
        stmt = stmt.where(CollisionNotification.control_group_id.in_(unique_group_ids))

    active_notifications = (await db.execute(stmt.order_by(CollisionNotification.id.asc()).with_for_update())).scalars().all()
    if not active_notifications:
        return

    affected_group_ids = sorted({notif.control_group_id for notif in active_notifications})
    intervals = await calculate_collisions(db, control_group_ids=affected_group_ids)

    today = date.today()
    now = datetime.now(UTC)
    intervals_by_key: dict[tuple[int, int, int], list[CollisionIntervalResponse]] = {}
    for interval in intervals:
        if interval.kind != "collision" or interval.end_date < today:
            continue
        seen_participants: set[int] = set()
        for participant in interval.participants:
            if participant.employee_id in seen_participants:
                continue
            seen_participants.add(participant.employee_id)
            key = (participant.employee_id, interval.control_group_id, interval.role_id)
            intervals_by_key.setdefault(key, []).append(interval)

    for notif in active_notifications:
        candidates = intervals_by_key.get(
            (notif.recipient_employee_id, notif.control_group_id, notif.role_id),
            [],
        )
        matching = next(
            (interval for interval in candidates if _notification_overlaps_interval(notif, interval)),
            None,
        )
        if matching is not None:
            new_severity = NotificationSeverity(matching.severity)
            if (
                notif.collision_start_date != matching.start_date
                or notif.collision_end_date != matching.end_date
                or notif.severity != new_severity
            ):
                notif.collision_start_date = matching.start_date
                notif.collision_end_date = matching.end_date
                notif.severity = new_severity
                notif.updated_at = now
        else:
            notif.status = NotificationStatus.RESOLVED
            notif.resolved_at = now
            notif.updated_at = now

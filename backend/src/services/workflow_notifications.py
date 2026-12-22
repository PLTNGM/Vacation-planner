import re
from collections.abc import Sequence
from datetime import UTC, date, datetime
from typing import cast

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, Integer, String, Subquery, exists, func, literal, select, text, union_all, update
from sqlalchemy import cast as sa_cast
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, joinedload

from src.models.account import Account, SystemRole
from src.models.collision_notification import CollisionNotification
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.planning_campaign import CampaignStatus, PlanningCampaign
from src.models.role import Role
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from src.models.workflow_notification import WorkflowNotification, WorkflowNotificationType
from src.schemas.errors import validation_error_item
from src.schemas.notifications import (
    NotificationFeedReadAllResponse,
    NotificationFeedSource,
    UnifiedNotificationFeedResponse,
    UnifiedNotificationItemResponse,
    UnifiedNotificationType,
)
from src.services.campaigns import resolve_account_display_name
from src.services.scope import (
    employee_id_in_set_condition,
    resolve_access_scope,
    resolve_responsible_manager_accounts,
    resolve_responsible_manager_accounts_for_group,
)

DEADLINE_WINDOW_DAYS = 3
_MAX_TITLE_LEN = 200
_MAX_TEXT_LEN = 800
_MAX_LINK_LEN = 300
_MAX_PG_INT = 2_147_483_647
_FEED_ID_RE = re.compile(r"^(col|wf):([1-9][0-9]*)$")

_OPEN_EMPLOYEE_REQUEST_STATUSES = (
    VacationRequestStatus.PENDING,
    VacationRequestStatus.APPROVED,
)


def _clamp_required(value: str, limit: int, fallback: str) -> str:
    """Нормализует обязательный текст уведомления и ограничивает его длиной колонки БД."""
    normalized = value.strip()
    if not normalized:
        return fallback[:limit]
    if len(normalized) <= limit:
        return normalized
    return normalized[: limit - 1].rstrip() + "…"


def _clamp_optional(value: str | None, limit: int) -> str | None:
    """Нормализует необязательное строковое поле (например, link) под ограничение колонки."""
    if value is None:
        return None
    normalized = value.strip()
    if not normalized:
        return None
    return normalized[:limit]


def format_feed_id(source: NotificationFeedSource, entity_id: int) -> str:
    """Формирует составной строковый идентификатор записи единой ленты (col:<id> / wf:<id>)."""
    prefix = "col" if source == "collision" else "wf"
    return f"{prefix}:{entity_id}"


def parse_feed_id(feed_id: str) -> tuple[NotificationFeedSource, int]:
    """Разбирает составной идентификатор ленты или выбрасывает 422 при невалидном формате."""
    match = _FEED_ID_RE.fullmatch(feed_id)
    if match is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[
                validation_error_item(
                    ("path", "feed_id"),
                    "Некорректный формат идентификатора уведомления (ожидается 'col:<id>' или 'wf:<id>')",
                )
            ],
        )
    entity_id = int(match.group(2))
    if entity_id > _MAX_PG_INT:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[
                validation_error_item(
                    ("path", "feed_id"),
                    "Идентификатор уведомления превышает допустимый диапазон",
                )
            ],
        )
    source: NotificationFeedSource = "collision" if match.group(1) == "col" else "workflow"
    return source, entity_id


def _is_account_effectively_active(account: Account) -> bool:
    """Проверяет активность аккаунта и связанного сотрудника (если он указан)."""
    if not account.is_active:
        return False
    return account.employee_id is None or (account.employee is not None and account.employee.is_active)


async def find_active_employee_account_id(db: AsyncSession, employee_id: int) -> int | None:
    """Возвращает ID активной учётной записи сотрудника или None, если аккаунт отсутствует/архивирован."""
    stmt = (
        select(Account)
        .options(joinedload(Account.employee))
        .where(Account.employee_id == employee_id, Account.is_active.is_(True))
        .limit(1)
    )
    account = (await db.execute(stmt)).scalar_one_or_none()
    if account is None or not _is_account_effectively_active(account):
        return None
    return account.id


async def find_active_account_ids_by_roles(
    db: AsyncSession,
    roles: Sequence[SystemRole],
) -> list[int]:
    """Возвращает отсортированный список ID фактически активных аккаунтов указанных системных ролей."""
    if not roles:
        return []
    stmt = (
        select(Account)
        .options(joinedload(Account.employee))
        .where(Account.is_active.is_(True), Account.system_role.in_(tuple(roles)))
        .order_by(Account.id.asc())
    )
    accounts = (await db.execute(stmt)).scalars().all()
    return [acc.id for acc in accounts if _is_account_effectively_active(acc)]


async def resolve_responsible_recipient_ids_for_employee(
    db: AsyncSession,
    employee_id: int,
    *,
    exclude_account_id: int | None = None,
) -> list[int]:
    """Возвращает ID аккаунтов ответственных руководителей сотрудника (фоллбэк на активных admin)."""
    _, accounts = await resolve_responsible_manager_accounts(db, employee_id=employee_id)
    return [acc.id for acc in accounts if exclude_account_id is None or acc.id != exclude_account_id]


async def resolve_responsible_recipient_ids_for_group(
    db: AsyncSession,
    control_group_id: int,
    *,
    exclude_account_id: int | None = None,
) -> list[int]:
    """Возвращает ID аккаунтов ответственных руководителей контрольной группы (фоллбэк на активных admin)."""
    _, accounts = await resolve_responsible_manager_accounts_for_group(db, control_group_id)
    return [acc.id for acc in accounts if exclude_account_id is None or acc.id != exclude_account_id]


async def emit_workflow_notifications(
    db: AsyncSession,
    *,
    recipient_account_ids: Sequence[int],
    notification_type: WorkflowNotificationType,
    title: str,
    notification_text: str,
    actor_account_id: int | None = None,
    link: str | None = None,
    dedup_key: str | None = None,
) -> int:
    """Добавляет событийные уведомления в текущую транзакцию (с ON CONFLICT DO NOTHING при dedup_key)."""
    unique_recipients = list(dict.fromkeys(recipient_account_ids))
    if not unique_recipients:
        return 0

    safe_title = _clamp_required(title, _MAX_TITLE_LEN, notification_type.value)
    safe_text = _clamp_required(notification_text, _MAX_TEXT_LEN, safe_title)
    safe_link = _clamp_optional(link, _MAX_LINK_LEN)
    safe_dedup = _clamp_optional(dedup_key, 160)

    if safe_dedup is None:
        for recipient_id in unique_recipients:
            db.add(
                WorkflowNotification(
                    recipient_account_id=recipient_id,
                    actor_account_id=actor_account_id,
                    type=notification_type,
                    title=safe_title,
                    text=safe_text,
                    link=safe_link,
                    dedup_key=None,
                )
            )
        return len(unique_recipients)

    rows = [
        {
            "recipient_account_id": recipient_id,
            "actor_account_id": actor_account_id,
            "type": notification_type,
            "title": safe_title,
            "text": safe_text,
            "link": safe_link,
            "dedup_key": safe_dedup,
        }
        for recipient_id in unique_recipients
    ]
    insert_stmt = (
        pg_insert(WorkflowNotification)
        .values(rows)
        .on_conflict_do_nothing(
            index_elements=["recipient_account_id", "dedup_key"],
            index_where=text("dedup_key IS NOT NULL"),
        )
        .returning(WorkflowNotification.id)
    )
    inserted_ids = (await db.execute(insert_stmt)).scalars().all()
    return len(inserted_ids)


def _format_days_left(days_left: int) -> str:
    """Форматирует остаток календарных дней до дедлайна по-русски."""
    if days_left <= 0:
        return "сегодня"
    if days_left == 1:
        return "через 1 день"
    return f"через {days_left} дн."


async def ensure_deadline_approaching_notifications(
    db: AsyncSession,
    current_account: Account,
    *,
    today: date | None = None,
) -> bool:
    """Лениво материализует напоминание deadline_approaching для аккаунта с открытым действием."""
    campaign = (
        await db.execute(select(PlanningCampaign).where(PlanningCampaign.status == CampaignStatus.ACTIVE).limit(1))
    ).scalar_one_or_none()
    if campaign is None:
        return False

    check_today = today or date.today()

    if current_account.system_role == SystemRole.EMPLOYEE:
        days_left = (campaign.intake_end_date - check_today).days
        if not (0 <= days_left <= DEADLINE_WINDOW_DAYS) or current_account.employee_id is None:
            return False

        has_open_request = (
            await db.execute(
                select(
                    exists().where(
                        VacationRequest.employee_id == current_account.employee_id,
                        VacationRequest.planning_year == campaign.year,
                        VacationRequest.status.in_(_OPEN_EMPLOYEE_REQUEST_STATUSES),
                    )
                )
            )
        ).scalar_one()
        if has_open_request:
            return False

        inserted = await emit_workflow_notifications(
            db,
            recipient_account_ids=(current_account.id,),
            notification_type=WorkflowNotificationType.DEADLINE_APPROACHING,
            title=f"Приближается дедлайн подачи заявок ({campaign.year})",
            notification_text=(
                f"Приём заявок за {campaign.year} год завершается {_format_days_left(days_left)} "
                f"({campaign.intake_end_date.isoformat()}). Отправьте график отпусков на согласование."
            ),
            link="/dashboard",
            dedup_key=f"deadline:{campaign.id}:intake_end",
        )
        return inserted > 0

    if current_account.system_role in (SystemRole.MANAGER, SystemRole.ADMIN):
        days_left = (campaign.approval_end_date - check_today).days
        if not (0 <= days_left <= DEADLINE_WINDOW_DAYS):
            return False

        scope = await resolve_access_scope(db, current_account)
        pending_conditions: list[ColumnElement[bool]] = [
            VacationRequest.planning_year == campaign.year,
            VacationRequest.status == VacationRequestStatus.PENDING,
        ]
        scope_cond = employee_id_in_set_condition(VacationRequest.employee_id, scope.employee_ids)
        if scope_cond is not None:
            pending_conditions.append(scope_cond)

        has_pending_in_scope = (await db.execute(select(exists().where(*pending_conditions)))).scalar_one()
        if not has_pending_in_scope:
            return False

        inserted = await emit_workflow_notifications(
            db,
            recipient_account_ids=(current_account.id,),
            notification_type=WorkflowNotificationType.DEADLINE_APPROACHING,
            title=f"Приближается дедлайн согласования ({campaign.year})",
            notification_text=(
                f"Согласование заявок за {campaign.year} год завершается {_format_days_left(days_left)} "
                f"({campaign.approval_end_date.isoformat()}). В вашей области ответственности остались нерассмотренные заявки."
            ),
            link="/admin/approvals",
            dedup_key=f"deadline:{campaign.id}:approval_end",
        )
        return inserted > 0

    return False


async def _load_actor_display_names(
    db: AsyncSession,
    actor_account_ids: Sequence[int],
    *,
    viewer: Account,
) -> dict[int, str]:
    """Пакетно загружает отображаемые имена авторов workflow-уведомлений с защитой email технического admin."""
    unique_ids = list(dict.fromkeys(actor_account_ids))
    if not unique_ids:
        return {}
    stmt = select(Account).options(joinedload(Account.employee)).where(Account.id.in_(unique_ids))
    accounts = (await db.execute(stmt)).scalars().all()
    return {acc.id: resolve_account_display_name(acc, viewer=viewer) for acc in accounts}


async def _load_employee_full_names(
    db: AsyncSession,
    employee_ids: Sequence[int],
) -> dict[int, str]:
    """Пакетно загружает ФИО сотрудников (отправителей collision_notifications) без N+1."""
    unique_ids = list(dict.fromkeys(employee_ids))
    if not unique_ids:
        return {}
    stmt = select(Employee).where(Employee.id.in_(unique_ids))
    employees = (await db.execute(stmt)).scalars().all()
    return {emp.id: emp.full_name for emp in employees}


def _build_feed_union_query(current_account: Account) -> Subquery:
    """Строит UNION ALL запрос поверх collision_notifications и workflow_notifications для JWT-получателя."""
    workflow_select = select(
        literal("workflow").label("source"),
        WorkflowNotification.id.label("entity_id"),
        sa_cast(WorkflowNotification.type, String).label("type"),
        WorkflowNotification.title.label("title"),
        WorkflowNotification.text.label("text"),
        WorkflowNotification.link.label("link"),
        WorkflowNotification.is_read.label("is_read"),
        WorkflowNotification.created_at.label("created_at"),
        sa_cast(literal(None), Integer).label("sender_employee_id"),
        WorkflowNotification.actor_account_id.label("actor_account_id"),
    ).where(WorkflowNotification.recipient_account_id == current_account.id)

    if current_account.employee_id is None:
        return workflow_select.subquery("notification_feed")

    collision_select = (
        select(
            literal("collision").label("source"),
            CollisionNotification.id.label("entity_id"),
            literal("collision").label("type"),
            (ControlGroup.name + literal(" · ") + Role.name).label("title"),
            CollisionNotification.message.label("text"),
            (literal("/admin/graphics?group_id=") + sa_cast(CollisionNotification.control_group_id, String)).label("link"),
            CollisionNotification.read_at.is_not(None).label("is_read"),
            CollisionNotification.created_at.label("created_at"),
            CollisionNotification.sender_employee_id.label("sender_employee_id"),
            sa_cast(literal(None), Integer).label("actor_account_id"),
        )
        .join(ControlGroup, ControlGroup.id == CollisionNotification.control_group_id)
        .join(Role, Role.id == CollisionNotification.role_id)
        .where(CollisionNotification.recipient_employee_id == current_account.employee_id)
    )
    return union_all(collision_select, workflow_select).subquery("notification_feed")


async def get_notifications_feed(
    db: AsyncSession,
    current_account: Account,
    *,
    is_read: bool | None = None,
    notification_type: UnifiedNotificationType | None = None,
    limit: int = 50,
    offset: int = 0,
    today: date | None = None,
) -> UnifiedNotificationFeedResponse:
    """Возвращает объединённую ленту уведомлений текущего JWT-получателя с ленивым deadline_approaching."""
    inserted_deadline = await ensure_deadline_approaching_notifications(db, current_account, today=today)
    if inserted_deadline:
        await db.commit()

    feed_sq = _build_feed_union_query(current_account)

    type_conditions: list[ColumnElement[bool]] = []
    if notification_type is not None:
        type_conditions.append(feed_sq.c.type == notification_type)

    filter_conditions = list(type_conditions)
    if is_read is not None:
        filter_conditions.append(feed_sq.c.is_read.is_(is_read))

    total = int((await db.execute(select(func.count()).select_from(feed_sq).where(*filter_conditions))).scalar_one())
    unread_count = int(
        (
            await db.execute(select(func.count()).select_from(feed_sq).where(*type_conditions, feed_sq.c.is_read.is_(False)))
        ).scalar_one()
    )

    items_stmt = (
        select(feed_sq)
        .where(*filter_conditions)
        .order_by(feed_sq.c.created_at.desc(), feed_sq.c.source.asc(), feed_sq.c.entity_id.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(items_stmt)).all()
    actor_ids = [int(row.actor_account_id) for row in rows if row.actor_account_id is not None]
    sender_ids = [int(row.sender_employee_id) for row in rows if row.sender_employee_id is not None]
    actor_names = await _load_actor_display_names(db, actor_ids, viewer=current_account)
    sender_names = await _load_employee_full_names(db, sender_ids)

    items = [
        UnifiedNotificationItemResponse(
            id=format_feed_id(cast(NotificationFeedSource, row.source), int(row.entity_id)),
            source=cast(NotificationFeedSource, row.source),
            entity_id=int(row.entity_id),
            type=cast(UnifiedNotificationType, row.type),
            title=str(row.title),
            text=str(row.text),
            link=str(row.link) if row.link is not None else None,
            is_read=bool(row.is_read),
            created_at=row.created_at,
            actor=(
                actor_names.get(int(row.actor_account_id))
                if row.actor_account_id is not None
                else (sender_names.get(int(row.sender_employee_id)) if row.sender_employee_id is not None else None)
            ),
        )
        for row in rows
    ]
    return UnifiedNotificationFeedResponse(
        items=items,
        total=total,
        unread_count=unread_count,
        limit=limit,
        offset=offset,
    )


async def mark_feed_notification_read(
    db: AsyncSession,
    current_account: Account,
    feed_id: str,
) -> UnifiedNotificationItemResponse:
    """Идемпотентно отмечает запись ленты (col:<id> / wf:<id>) прочитанной строго для текущего JWT-получателя."""
    source, entity_id = parse_feed_id(feed_id)
    now = datetime.now(UTC)

    if source == "collision":
        if current_account.employee_id is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Уведомление '{feed_id}' не найдено",
            )
        sender_alias = aliased(Employee)
        stmt = (
            select(CollisionNotification, ControlGroup, Role, sender_alias)
            .join(ControlGroup, ControlGroup.id == CollisionNotification.control_group_id)
            .join(Role, Role.id == CollisionNotification.role_id)
            .outerjoin(sender_alias, sender_alias.id == CollisionNotification.sender_employee_id)
            .where(
                CollisionNotification.id == entity_id,
                CollisionNotification.recipient_employee_id == current_account.employee_id,
            )
        )
        row = (await db.execute(stmt)).one_or_none()
        if row is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Уведомление '{feed_id}' не найдено",
            )
        notif, group, role, sender = row
        if notif.read_at is None:
            notif.read_at = now
            notif.updated_at = now
            await db.commit()
            await db.refresh(notif)
        return UnifiedNotificationItemResponse(
            id=format_feed_id("collision", notif.id),
            source="collision",
            entity_id=notif.id,
            type="collision",
            title=f"{group.name} · {role.name}",
            text=notif.message,
            link=f"/admin/graphics?group_id={notif.control_group_id}",
            is_read=True,
            created_at=notif.created_at,
            actor=sender.full_name if sender is not None else None,
        )

    wf_stmt = (
        select(WorkflowNotification)
        .options(joinedload(WorkflowNotification.actor_account).joinedload(Account.employee))
        .where(
            WorkflowNotification.id == entity_id,
            WorkflowNotification.recipient_account_id == current_account.id,
        )
    )
    wf_notif = (await db.execute(wf_stmt)).scalar_one_or_none()
    if wf_notif is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Уведомление '{feed_id}' не найдено",
        )
    if not wf_notif.is_read:
        wf_notif.is_read = True
        wf_notif.read_at = now
        await db.commit()
        await db.refresh(wf_notif)
    return UnifiedNotificationItemResponse(
        id=format_feed_id("workflow", wf_notif.id),
        source="workflow",
        entity_id=wf_notif.id,
        type=wf_notif.type.value,
        title=wf_notif.title,
        text=wf_notif.text,
        link=wf_notif.link,
        is_read=True,
        created_at=wf_notif.created_at,
        actor=resolve_account_display_name(wf_notif.actor_account, viewer=current_account),
    )


async def mark_all_feed_notifications_read(
    db: AsyncSession,
    current_account: Account,
) -> NotificationFeedReadAllResponse:
    """Отмечает прочитанными все непрочитанные уведомления текущего JWT-получателя в обеих таблицах."""
    now = datetime.now(UTC)
    wf_stmt = (
        update(WorkflowNotification)
        .where(
            WorkflowNotification.recipient_account_id == current_account.id,
            WorkflowNotification.is_read.is_(False),
        )
        .values(is_read=True, read_at=now)
        .returning(WorkflowNotification.id)
    )
    wf_updated = len((await db.execute(wf_stmt)).scalars().all())

    col_updated = 0
    if current_account.employee_id is not None:
        col_stmt = (
            update(CollisionNotification)
            .where(
                CollisionNotification.recipient_employee_id == current_account.employee_id,
                CollisionNotification.read_at.is_(None),
            )
            .values(read_at=now, updated_at=now)
            .returning(CollisionNotification.id)
        )
        col_updated = len((await db.execute(col_stmt)).scalars().all())

    if wf_updated or col_updated:
        await db.commit()

    return NotificationFeedReadAllResponse(
        updated_count=wf_updated + col_updated,
        collision_updated_count=col_updated,
        workflow_updated_count=wf_updated,
    )

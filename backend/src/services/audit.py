from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal, cast

from fastapi import HTTPException, status
from sqlalchemy import (
    ColumnElement,
    String,
    func,
    literal,
    select,
    union_all,
)
from sqlalchemy import (
    cast as sa_cast,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from src.models.account import Account, SystemRole
from src.models.audit_event import (
    ControlGroupEvent,
    ControlGroupEventType,
    VacationRequestEvent,
    VacationRequestEventType,
)
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.planning_campaign import PlanningCampaign, PlanningCampaignEvent
from src.models.vacation_request import VacationRequest
from src.schemas.audit import (
    AuditProtocolItemResponse,
    AuditProtocolResponse,
    AuditScope,
    ControlGroupEventResponse,
    VacationRequestEventResponse,
)
from src.schemas.errors import validation_error_item
from src.services.campaigns import resolve_account_display_name
from src.services.scope import (
    AccessScope,
    employee_id_in_set_condition,
    ensure_group_in_scope,
    ensure_request_visible_to_viewer,
)


def _normalize_event_comment(comment: str | None) -> str | None:
    """Нормализует комментарий события аудита: пустую или пробельную строку приводит к None."""
    if comment is None:
        return None
    stripped = comment.strip()
    return stripped if stripped else None


def record_vacation_request_event(
    db: AsyncSession,
    *,
    request_id: int,
    event_type: VacationRequestEventType,
    actor_account_id: int | None,
    comment: str | None = None,
    payload: dict[str, Any] | None = None,
    is_draft_event: bool = False,
) -> VacationRequestEvent:
    """Добавляет неизменяемое событие в историю заявки на отпуск (без commit)."""
    event = VacationRequestEvent(
        request_id=request_id,
        event_type=event_type,
        actor_account_id=actor_account_id,
        comment=_normalize_event_comment(comment),
        payload=payload if payload is not None else {},
        is_draft_event=is_draft_event,
    )
    db.add(event)
    return event


def record_control_group_event(
    db: AsyncSession,
    *,
    control_group_id: int,
    event_type: ControlGroupEventType,
    actor_account_id: int | None,
    payload: dict[str, Any] | None = None,
) -> ControlGroupEvent:
    """Добавляет неизменяемое событие в историю контрольной группы (без commit)."""
    event = ControlGroupEvent(
        control_group_id=control_group_id,
        event_type=event_type,
        actor_account_id=actor_account_id,
        payload=payload if payload is not None else {},
    )
    db.add(event)
    return event


async def list_vacation_request_history(
    db: AsyncSession,
    request_id: int,
    *,
    viewer: Account,
    scope: AccessScope,
) -> list[VacationRequestEventResponse]:
    """Возвращает историю событий заявки (manager не-владелец не видит события is_draft_event=True)."""
    meta_stmt = select(VacationRequest.employee_id, VacationRequest.status).where(VacationRequest.id == request_id)
    row = (await db.execute(meta_stmt)).one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Заявка на отпуск с id={request_id} не найдена",
        )
    employee_id = int(row[0])
    req_status = row[1]
    ensure_request_visible_to_viewer(scope, employee_id, req_status)

    is_owner = scope.own_employee_id is not None and scope.own_employee_id == employee_id
    stmt = (
        select(VacationRequestEvent)
        .options(joinedload(VacationRequestEvent.actor_account).joinedload(Account.employee))
        .where(VacationRequestEvent.request_id == request_id)
    )
    if scope.role == SystemRole.MANAGER and not is_owner:
        stmt = stmt.where(VacationRequestEvent.is_draft_event.is_(False))
    stmt = stmt.order_by(VacationRequestEvent.created_at.desc(), VacationRequestEvent.id.desc())

    events = (await db.execute(stmt)).scalars().all()
    return [
        VacationRequestEventResponse(
            id=event.id,
            request_id=event.request_id,
            event_type=event.event_type,
            actor_account_id=event.actor_account_id,
            actor_display_name=resolve_account_display_name(event.actor_account, viewer=viewer),
            comment=event.comment,
            payload=dict(event.payload),
            is_draft_event=event.is_draft_event,
            created_at=event.created_at,
        )
        for event in events
    ]


async def list_control_group_history(
    db: AsyncSession,
    group_id: int,
    *,
    viewer: Account,
    scope: AccessScope,
) -> list[ControlGroupEventResponse]:
    """Возвращает историю событий контрольной группы (manager в scope или admin)."""
    ensure_group_in_scope(scope, group_id)
    stmt = (
        select(ControlGroupEvent)
        .options(joinedload(ControlGroupEvent.actor_account).joinedload(Account.employee))
        .where(ControlGroupEvent.control_group_id == group_id)
        .order_by(ControlGroupEvent.created_at.desc(), ControlGroupEvent.id.desc())
    )
    events = (await db.execute(stmt)).scalars().all()
    return [
        ControlGroupEventResponse(
            id=event.id,
            control_group_id=event.control_group_id,
            event_type=event.event_type,
            actor_account_id=event.actor_account_id,
            actor_display_name=resolve_account_display_name(event.actor_account, viewer=viewer),
            payload=dict(event.payload),
            created_at=event.created_at,
        )
        for event in events
    ]


def _append_common_audit_filters(
    conditions: list[ColumnElement[bool]],
    *,
    entity_col: Any,
    event_type_col: Any,
    actor_col: Any,
    created_at_col: Any,
    entity_id: int | None,
    event_type: str | None,
    author_id: int | None,
    date_from_dt: datetime | None,
    date_to_excl_dt: datetime | None,
) -> None:
    """Добавляет общие фильтры entity_id, type, author_id и диапазона дат к ветке UNION ALL."""
    if entity_id is not None:
        conditions.append(entity_col == entity_id)
    if event_type is not None:
        conditions.append(sa_cast(event_type_col, String) == event_type)
    if author_id is not None:
        conditions.append(actor_col == author_id)
    if date_from_dt is not None:
        conditions.append(created_at_col >= date_from_dt)
    if date_to_excl_dt is not None:
        conditions.append(created_at_col < date_to_excl_dt)


async def list_audit_protocol(
    db: AsyncSession,
    *,
    viewer: Account,
    scope: AccessScope,
    scope_filter: AuditScope | None = None,
    entity_id: int | None = None,
    event_type: str | None = None,
    author_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = 50,
    offset: int = 0,
) -> AuditProtocolResponse:
    """Возвращает единый пагинированный протокол аудита через UNION ALL с учётом responsibility_scope."""
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(("query", "date_from"), "Параметр date_from не может быть больше date_to")],
        )

    date_from_dt = datetime(date_from.year, date_from.month, date_from.day, tzinfo=UTC) if date_from is not None else None
    date_to_excl_dt: datetime | None = None
    if date_to is not None and date_to < date.max:
        next_day = date_to + timedelta(days=1)
        date_to_excl_dt = datetime(next_day.year, next_day.month, next_day.day, tzinfo=UTC)

    branches = []

    if scope_filter in (None, "request"):
        req_conditions: list[ColumnElement[bool]] = []
        if scope.role == SystemRole.MANAGER:
            req_conditions.append(VacationRequestEvent.is_draft_event.is_(False))
            emp_scope_cond = employee_id_in_set_condition(VacationRequest.employee_id, scope.employee_ids)
            if emp_scope_cond is not None:
                req_conditions.append(emp_scope_cond)
        _append_common_audit_filters(
            req_conditions,
            entity_col=VacationRequestEvent.request_id,
            event_type_col=VacationRequestEvent.event_type,
            actor_col=VacationRequestEvent.actor_account_id,
            created_at_col=VacationRequestEvent.created_at,
            entity_id=entity_id,
            event_type=event_type,
            author_id=author_id,
            date_from_dt=date_from_dt,
            date_to_excl_dt=date_to_excl_dt,
        )
        req_stmt = (
            select(
                sa_cast(literal("request"), String).label("scope"),
                VacationRequestEvent.id.label("id"),
                VacationRequestEvent.request_id.label("entity_id"),
                sa_cast(VacationRequestEvent.event_type, String).label("event_type"),
                VacationRequestEvent.actor_account_id.label("actor_account_id"),
                sa_cast(VacationRequestEvent.comment, String).label("comment"),
                sa_cast(VacationRequestEvent.payload, JSONB).label("payload"),
                VacationRequestEvent.is_draft_event.label("is_draft_event"),
                VacationRequestEvent.created_at.label("created_at"),
            )
            .join(VacationRequest, VacationRequest.id == VacationRequestEvent.request_id)
            .where(*req_conditions)
        )
        branches.append(req_stmt)

    if scope_filter in (None, "group"):
        group_conditions: list[ColumnElement[bool]] = []
        if scope.role == SystemRole.MANAGER:
            group_scope_cond = employee_id_in_set_condition(ControlGroupEvent.control_group_id, scope.group_ids)
            if group_scope_cond is not None:
                group_conditions.append(group_scope_cond)
        _append_common_audit_filters(
            group_conditions,
            entity_col=ControlGroupEvent.control_group_id,
            event_type_col=ControlGroupEvent.event_type,
            actor_col=ControlGroupEvent.actor_account_id,
            created_at_col=ControlGroupEvent.created_at,
            entity_id=entity_id,
            event_type=event_type,
            author_id=author_id,
            date_from_dt=date_from_dt,
            date_to_excl_dt=date_to_excl_dt,
        )
        group_stmt = select(
            sa_cast(literal("group"), String).label("scope"),
            ControlGroupEvent.id.label("id"),
            ControlGroupEvent.control_group_id.label("entity_id"),
            sa_cast(ControlGroupEvent.event_type, String).label("event_type"),
            ControlGroupEvent.actor_account_id.label("actor_account_id"),
            sa_cast(literal(None), String).label("comment"),
            sa_cast(ControlGroupEvent.payload, JSONB).label("payload"),
            literal(False).label("is_draft_event"),
            ControlGroupEvent.created_at.label("created_at"),
        ).where(*group_conditions)
        branches.append(group_stmt)

    if scope_filter in (None, "campaign"):
        campaign_conditions: list[ColumnElement[bool]] = []
        _append_common_audit_filters(
            campaign_conditions,
            entity_col=PlanningCampaignEvent.campaign_id,
            event_type_col=PlanningCampaignEvent.event_type,
            actor_col=PlanningCampaignEvent.actor_account_id,
            created_at_col=PlanningCampaignEvent.created_at,
            entity_id=entity_id,
            event_type=event_type,
            author_id=author_id,
            date_from_dt=date_from_dt,
            date_to_excl_dt=date_to_excl_dt,
        )
        campaign_stmt = select(
            sa_cast(literal("campaign"), String).label("scope"),
            PlanningCampaignEvent.id.label("id"),
            PlanningCampaignEvent.campaign_id.label("entity_id"),
            sa_cast(PlanningCampaignEvent.event_type, String).label("event_type"),
            PlanningCampaignEvent.actor_account_id.label("actor_account_id"),
            sa_cast(PlanningCampaignEvent.comment, String).label("comment"),
            sa_cast(PlanningCampaignEvent.changes, JSONB).label("payload"),
            literal(False).label("is_draft_event"),
            PlanningCampaignEvent.created_at.label("created_at"),
        ).where(*campaign_conditions)
        branches.append(campaign_stmt)

    combined = union_all(*branches).subquery("audit_union") if len(branches) > 1 else branches[0].subquery("audit_union")
    total = int((await db.execute(select(func.count()).select_from(combined))).scalar_one())

    page_stmt = (
        select(combined)
        .order_by(combined.c.created_at.desc(), combined.c.scope.asc(), combined.c.id.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(page_stmt)).mappings().all()

    actor_ids = {int(row["actor_account_id"]) for row in rows if row["actor_account_id"] is not None}
    actor_names: dict[int, str] = {}
    if actor_ids:
        accounts = (
            (await db.execute(select(Account).options(joinedload(Account.employee)).where(Account.id.in_(actor_ids))))
            .scalars()
            .all()
        )
        actor_names = {acc.id: resolve_account_display_name(acc, viewer=viewer) for acc in accounts}

    request_ids = {int(row["entity_id"]) for row in rows if row["scope"] == "request"}
    group_ids = {int(row["entity_id"]) for row in rows if row["scope"] == "group"}
    campaign_ids = {int(row["entity_id"]) for row in rows if row["scope"] == "campaign"}

    request_titles: dict[int, str] = {}
    if request_ids:
        req_rows = (
            await db.execute(
                select(
                    VacationRequest.id,
                    Employee.last_name,
                    Employee.first_name,
                    Employee.middle_name,
                    VacationRequest.planning_year,
                )
                .join(Employee, Employee.id == VacationRequest.employee_id)
                .where(VacationRequest.id.in_(request_ids))
            )
        ).all()
        for req_id, last_name, first_name, middle_name, planning_year in req_rows:
            parts = [last_name, first_name]
            if middle_name:
                parts.append(middle_name)
            request_titles[int(req_id)] = f"{' '.join(parts)} · {planning_year}"

    group_titles: dict[int, str] = {}
    if group_ids:
        grp_rows = (await db.execute(select(ControlGroup.id, ControlGroup.name).where(ControlGroup.id.in_(group_ids)))).all()
        group_titles = {int(gid): str(gname) for gid, gname in grp_rows}

    campaign_titles: dict[int, str] = {}
    if campaign_ids:
        camp_rows = (
            await db.execute(select(PlanningCampaign.id, PlanningCampaign.year).where(PlanningCampaign.id.in_(campaign_ids)))
        ).all()
        campaign_titles = {int(cid): f"Кампания {cyear}" for cid, cyear in camp_rows}

    items: list[AuditProtocolItemResponse] = []
    for row in rows:
        item_scope = cast(Literal["request", "group", "campaign"], str(row["scope"]))
        item_entity_id = int(row["entity_id"])
        item_actor_id = int(row["actor_account_id"]) if row["actor_account_id"] is not None else None
        if item_scope == "request":
            entity_title = request_titles.get(item_entity_id)
        elif item_scope == "group":
            entity_title = group_titles.get(item_entity_id)
        else:
            entity_title = campaign_titles.get(item_entity_id)

        raw_payload = row["payload"]
        payload_dict = dict(raw_payload) if isinstance(raw_payload, dict) else {}
        items.append(
            AuditProtocolItemResponse(
                id=int(row["id"]),
                scope=item_scope,
                entity_id=item_entity_id,
                entity_title=entity_title,
                event_type=str(row["event_type"]),
                actor_account_id=item_actor_id,
                actor_display_name=actor_names.get(item_actor_id) if item_actor_id is not None else None,
                comment=str(row["comment"]) if row["comment"] is not None else None,
                payload=payload_dict,
                is_draft_event=bool(row["is_draft_event"]),
                created_at=row["created_at"],
            )
        )

    return AuditProtocolResponse(
        schema_version="1.0",
        items=items,
        total=total,
        limit=limit,
        offset=offset,
    )

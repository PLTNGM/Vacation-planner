from collections.abc import Sequence
from datetime import UTC, date, datetime

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, Select, String, cast, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from src.models.account import Account, SystemRole
from src.models.audit_event import VacationRequestEventType
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.planning_campaign import CampaignStatus, PlanningCampaign
from src.models.request_message import RequestMessage, RequestMessageAuthorRole, RequestMessageKind
from src.models.vacation_balance import BalanceEntryType
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.models.workflow_notification import WorkflowNotificationType
from src.routers._helpers import ensure_patch_fields_not_null
from src.schemas.errors import validation_error_item
from src.schemas.vacation_request import (
    REVISION_REASON_LABELS,
    CollisionPreviewRequest,
    CollisionPreviewResponse,
    VacationRequestApproveDecision,
    VacationRequestCancel,
    VacationRequestCreate,
    VacationRequestDecision,
    VacationRequestListResponse,
    VacationRequestPeriodInput,
    VacationRequestPeriodResponse,
    VacationRequestResponse,
    VacationRequestReturn,
    VacationRequestSubmit,
    VacationRequestUpdate,
    VacationRequestWithdraw,
)
from src.schemas.vacations import VacationPeriodResult
from src.services.audit import record_vacation_request_event
from src.services.collisions import (
    find_blocking_confirmed_collisions,
    get_active_control_group_ids_for_employee,
    load_active_member_ids_in_groups,
    preview_collisions_for_request,
)
from src.services.compliance import VirtualVacationRequest, evaluate_employee_compliance
from src.services.employees import get_employee_or_404, lock_active_employee_or_error, resolve_employee_or_404
from src.services.notifications import reconcile_collision_notifications
from src.services.scope import (
    AccessScope,
    employee_id_in_set_condition,
    ensure_request_visible_to_viewer,
)
from src.services.vacation_balances import (
    compute_available_balance,
    get_balance_aggregates,
    record_request_balance_entry,
)
from src.services.vacations import calculate_vacations
from src.services.workflow_notifications import (
    emit_workflow_notifications,
    find_active_employee_account_id,
    resolve_responsible_recipient_ids_for_employee,
)

ACTIVE_REQUEST_STATUSES = (
    VacationRequestStatus.PENDING,
    VacationRequestStatus.REVISION,
    VacationRequestStatus.APPROVED,
)
EDITABLE_REQUEST_STATUSES = (
    VacationRequestStatus.DRAFT,
    VacationRequestStatus.REVISION,
)
WITHDRAWABLE_REQUEST_STATUSES = (
    VacationRequestStatus.DRAFT,
    VacationRequestStatus.PENDING,
    VacationRequestStatus.REVISION,
)
CANCELLABLE_NON_APPROVED_STATUSES = (
    VacationRequestStatus.DRAFT,
    VacationRequestStatus.PENDING,
    VacationRequestStatus.REVISION,
)
REJECTABLE_REQUEST_STATUSES = (
    VacationRequestStatus.PENDING,
    VacationRequestStatus.REVISION,
)
AUTO_CANCEL_REQUEST_STATUSES = (
    VacationRequestStatus.DRAFT,
    VacationRequestStatus.PENDING,
    VacationRequestStatus.REVISION,
)
ARCHIVE_AUTO_CANCEL_COMMENT = "Автоматически отменена при архивации сотрудника"
_DECISION_ACTION_VERB: dict[VacationRequestStatus, str] = {
    VacationRequestStatus.APPROVED: "Утвердить",
    VacationRequestStatus.REJECTED: "Отклонить",
}


async def _lock_active_employee_for_request(db: AsyncSession, employee_id: int) -> Employee:
    """Блокирует строку активного сотрудника для операций с заявками или выбрасывает 404/409."""
    return await lock_active_employee_or_error(
        db,
        employee_id,
        inactive_detail=f"Операции с заявками на отпуск запрещены для архивного сотрудника id={employee_id}",
    )


def _period_to_response(period: VacationRequestPeriod) -> VacationRequestPeriodResponse:
    """Преобразует ORM-модель периода заявки в схему ответа API."""
    return VacationRequestPeriodResponse(
        id=period.id,
        start_date=period.start_date,
        end_date=period.end_date,
        calendar_days=period.calendar_days,
        vacation_days=period.vacation_days,
        excluded_holidays=period.excluded_holidays,
        unverified_years=list(period.unverified_years),
        needs_revision=period.needs_revision,
        revision_note=period.revision_note,
        sort_order=period.sort_order,
    )


def build_vacation_request_response(
    request: VacationRequest,
    employee: Employee,
    reviewer: Employee | None,
) -> VacationRequestResponse:
    """Собирает схему ответа карточки multi-period заявки на отпуск."""
    ordered_periods = sorted(request.periods, key=lambda period: (period.start_date, period.id))
    return VacationRequestResponse(
        id=request.id,
        employee_id=request.employee_id,
        employee_full_name=employee.full_name,
        planning_year=request.planning_year,
        status=request.status,
        periods=[_period_to_response(period) for period in ordered_periods],
        total_calendar_days=request.total_calendar_days,
        total_vacation_days=request.total_vacation_days,
        total_excluded_holidays=request.total_excluded_holidays,
        unverified_years=list(request.unverified_years),
        comment=request.comment,
        submitted_at=request.submitted_at,
        reviewer_id=request.reviewer_id,
        reviewer_full_name=reviewer.full_name if reviewer is not None else None,
        reviewed_at=request.reviewed_at,
        decision_comment=request.decision_comment,
        created_at=request.created_at,
        updated_at=request.updated_at,
    )


async def _ensure_no_personal_overlaps(
    db: AsyncSession,
    *,
    employee_id: int,
    periods: Sequence[tuple[date, date]],
    exclude_request_id: int | None = None,
) -> None:
    """Проверяет отсутствие пересечений периодов с другими активными заявками (pending/revision/approved)."""
    for start_date, end_date in periods:
        overlap_stmt = (
            select(VacationRequest.id)
            .join(VacationRequestPeriod, VacationRequestPeriod.request_id == VacationRequest.id)
            .where(
                VacationRequest.employee_id == employee_id,
                VacationRequest.status.in_(ACTIVE_REQUEST_STATUSES),
                VacationRequestPeriod.start_date <= end_date,
                VacationRequestPeriod.end_date >= start_date,
            )
        )
        if exclude_request_id is not None:
            overlap_stmt = overlap_stmt.where(VacationRequest.id != exclude_request_id)
        if (await db.execute(overlap_stmt.limit(1))).scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Период {start_date.isoformat()}..{end_date.isoformat()} пересекается с существующей "
                    f"заявкой сотрудника id={employee_id}"
                ),
            )


async def _calculate_periods_snapshot(
    db: AsyncSession,
    periods: Sequence[VacationRequestPeriodInput],
) -> tuple[list[tuple[VacationPeriodResult, list[int]]], list[int]]:
    """Рассчитывает снэпшот для каждого периода и отклоняет с 422 любой период с vacation_days = 0."""
    calc = await calculate_vacations(db, periods)
    unverified_set = set(calc.unverified_years)
    snapshots: list[tuple[VacationPeriodResult, list[int]]] = []
    for idx, period_calc in enumerate(calc.periods):
        if period_calc.vacation_days <= 0:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body", "periods", idx),
                        "Период отпуска не может состоять только из праздничных дней (vacation_days = 0)",
                    )
                ],
            )
        period_unverified = sorted(
            year for year in range(period_calc.start_date.year, period_calc.end_date.year + 1) if year in unverified_set
        )
        snapshots.append((period_calc, period_unverified))
    return snapshots, calc.unverified_years


def _apply_request_totals(
    request: VacationRequest,
    *,
    planning_year: int,
    periods: Sequence[VacationRequestPeriod],
) -> None:
    """Пересчитывает агрегированные суммы и объединение неподтверждённых лет на шапке заявки."""
    request.planning_year = planning_year
    request.total_calendar_days = sum(period.calendar_days for period in periods)
    request.total_vacation_days = sum(period.vacation_days for period in periods)
    request.total_excluded_holidays = sum(period.excluded_holidays for period in periods)
    request.unverified_years = sorted({year for period in periods for year in period.unverified_years})


async def _get_available_balance(
    db: AsyncSession,
    *,
    employee_id: int,
    exclude_request_id: int | None = None,
) -> int:
    """Возвращает доступный баланс сотрудника (опционально без собственного резерва заявки)."""
    aggregate = (await get_balance_aggregates(db, (employee_id,), exclude_request_id=exclude_request_id)).get(employee_id)
    return compute_available_balance(aggregate)


async def _ensure_sufficient_available_balance(
    db: AsyncSession,
    *,
    employee_id: int,
    required_days: int,
    exclude_request_id: int | None = None,
) -> int:
    """Проверяет available_balance_after >= 0 (без задвоения себя) и возвращает остаток после заявки."""
    available_before = await _get_available_balance(
        db,
        employee_id=employee_id,
        exclude_request_id=exclude_request_id,
    )
    available_after = available_before - required_days
    if available_after < 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Недостаточно доступных дней отпуска (доступно {available_before}, требуется {required_days})",
        )
    return available_after


async def _reload_request_with_periods(db: AsyncSession, request_id: int) -> VacationRequest:
    """Перечитывает заявку вместе со списком её периодов из БД."""
    stmt = (
        select(VacationRequest)
        .options(selectinload(VacationRequest.periods))
        .where(VacationRequest.id == request_id)
        .execution_options(populate_existing=True)
    )
    return (await db.execute(stmt)).scalar_one()


def _serialize_periods_for_audit(periods: Sequence[VacationRequestPeriod]) -> list[dict[str, object]]:
    """Сериализует периоды заявки в компактный JSON-снэпшот для payload событий аудита."""
    ordered = sorted(periods, key=lambda period: (period.start_date, period.id))
    return [
        {
            "id": period.id,
            "start_date": period.start_date.isoformat(),
            "end_date": period.end_date.isoformat(),
            "vacation_days": period.vacation_days,
        }
        for period in ordered
    ]


async def create_vacation_request(
    db: AsyncSession,
    payload: VacationRequestCreate,
    *,
    actor_account_id: int | None = None,
) -> VacationRequestResponse:
    """Создаёт multi-period заявку на отпуск в статусе draft без резервирования баланса."""
    employee = await _lock_active_employee_for_request(db, payload.employee_id)
    snapshots, _ = await _calculate_periods_snapshot(db, payload.periods)
    ordered_snapshots = sorted(snapshots, key=lambda item: (item[0].start_date, item[0].end_date))
    planning_year = ordered_snapshots[0][0].start_date.year

    period_models = [
        VacationRequestPeriod(
            start_date=period_calc.start_date,
            end_date=period_calc.end_date,
            calendar_days=period_calc.calendar_days,
            vacation_days=period_calc.vacation_days,
            excluded_holidays=period_calc.excluded_holidays,
            unverified_years=period_unverified,
            needs_revision=False,
            revision_note=None,
            sort_order=idx,
        )
        for idx, (period_calc, period_unverified) in enumerate(ordered_snapshots)
    ]

    request = VacationRequest(
        employee_id=employee.id,
        planning_year=planning_year,
        status=VacationRequestStatus.DRAFT,
        total_calendar_days=0,
        total_vacation_days=0,
        total_excluded_holidays=0,
        unverified_years=[],
        comment=payload.comment,
        submitted_at=None,
        periods=period_models,
    )
    _apply_request_totals(request, planning_year=planning_year, periods=period_models)
    db.add(request)
    await db.flush()
    record_vacation_request_event(
        db,
        request_id=request.id,
        event_type=VacationRequestEventType.CREATED,
        actor_account_id=actor_account_id,
        comment=request.comment,
        payload={
            "planning_year": planning_year,
            "periods": _serialize_periods_for_audit(period_models),
        },
        is_draft_event=True,
    )
    await db.commit()
    reloaded = await _reload_request_with_periods(db, request.id)
    return build_vacation_request_response(reloaded, employee, None)


def _vacation_request_with_employees_select() -> Select[VacationRequest, Employee, Employee]:
    """Возвращает базовый запрос выборки заявок с автором, ревьюером и периодами без N+1."""
    employee_alias = aliased(Employee)
    reviewer_alias = aliased(Employee)
    return (
        select(VacationRequest, employee_alias, reviewer_alias)
        .options(selectinload(VacationRequest.periods))
        .join(employee_alias, employee_alias.id == VacationRequest.employee_id)
        .outerjoin(reviewer_alias, reviewer_alias.id == VacationRequest.reviewer_id)
    )


async def get_vacation_request(
    db: AsyncSession,
    request_id: int,
) -> VacationRequestResponse:
    """Возвращает карточку заявки на отпуск по ID или выбрасывает 404 Not Found."""
    stmt = _vacation_request_with_employees_select().where(VacationRequest.id == request_id)
    row = (await db.execute(stmt)).one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Заявка на отпуск с id={request_id} не найдена",
        )
    request, employee, reviewer = row
    return build_vacation_request_response(request, employee, reviewer)


async def list_vacation_requests(
    db: AsyncSession,
    *,
    employee_id: int | None,
    allowed_employee_ids: frozenset[int] | None = None,
    exclude_drafts: bool = False,
    visible_draft_owner_employee_id: int | None = None,
    planning_year: int | None = None,
    status_filter: VacationRequestStatus | None,
    date_from: date | None,
    date_to: date | None,
    limit: int,
    offset: int,
) -> VacationRequestListResponse:
    """Возвращает пагинированный список заявок с фильтрами по сотруднику, году, статусу, периоду и scope."""
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(("query", "date_from"), "Параметр date_from не может быть больше date_to")],
        )

    conditions: list[ColumnElement[bool]] = []
    scope_cond = employee_id_in_set_condition(VacationRequest.employee_id, allowed_employee_ids)
    if scope_cond is not None:
        conditions.append(scope_cond)
    if exclude_drafts:
        not_draft = cast(VacationRequest.status, String) != "draft"
        if visible_draft_owner_employee_id is not None:
            conditions.append(or_(not_draft, VacationRequest.employee_id == visible_draft_owner_employee_id))
        else:
            conditions.append(not_draft)
    if employee_id is not None:
        conditions.append(VacationRequest.employee_id == employee_id)
    if planning_year is not None:
        conditions.append(VacationRequest.planning_year == planning_year)
    if status_filter is not None:
        conditions.append(VacationRequest.status == status_filter)
    if date_from is not None or date_to is not None:
        period_conds: list[ColumnElement[bool]] = [VacationRequestPeriod.request_id == VacationRequest.id]
        if date_from is not None:
            period_conds.append(VacationRequestPeriod.end_date >= date_from)
        if date_to is not None:
            period_conds.append(VacationRequestPeriod.start_date <= date_to)
        conditions.append(exists(select(1).where(*period_conds)))

    total_stmt = select(func.count(VacationRequest.id)).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    min_start_sq = (
        select(func.min(VacationRequestPeriod.start_date))
        .where(VacationRequestPeriod.request_id == VacationRequest.id)
        .correlate(VacationRequest)
        .scalar_subquery()
    )
    items_stmt = (
        _vacation_request_with_employees_select()
        .where(*conditions)
        .order_by(min_start_sq.desc().nulls_last(), VacationRequest.id.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(items_stmt)).all()
    items = [build_vacation_request_response(req, employee, reviewer) for req, employee, reviewer in rows]
    return VacationRequestListResponse(items=items, total=total, limit=limit, offset=offset)


async def _get_request_meta_or_404(db: AsyncSession, request_id: int) -> tuple[int, VacationRequestStatus]:
    """Возвращает (employee_id, status) заявки на отпуск или выбрасывает 404 Not Found."""
    stmt = select(VacationRequest.employee_id, VacationRequest.status).where(VacationRequest.id == request_id)
    row = (await db.execute(stmt)).one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Заявка на отпуск с id={request_id} не найдена",
        )
    return int(row[0]), row[1]


async def _get_scoped_request_employee_id_or_404(
    db: AsyncSession,
    request_id: int,
    *,
    scope: AccessScope | None = None,
    owner_employee_id: int | None = None,
) -> tuple[int, VacationRequestStatus]:
    """Возвращает (employee_id, status) заявки (404 при отсутствии) и проверяет ownership/scope (403)."""
    employee_id, req_status = await _get_request_meta_or_404(db, request_id)
    if scope is not None:
        ensure_request_visible_to_viewer(scope, employee_id, req_status)
    elif owner_employee_id is not None and employee_id != owner_employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для доступа к заявке другого сотрудника",
        )
    return employee_id, req_status


async def update_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestUpdate,
    *,
    scope: AccessScope | None = None,
    owner_employee_id: int | None = None,
    actor_account_id: int | None = None,
) -> VacationRequestResponse:
    """Обновляет заявку в статусе draft или revision с upsert/diff периодов по опциональному id."""
    employee_id, _ = await _get_scoped_request_employee_id_or_404(
        db,
        request_id,
        scope=scope,
        owner_employee_id=owner_employee_id,
    )
    ensure_patch_fields_not_null(payload, ("periods",))
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status not in EDITABLE_REQUEST_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Редактировать можно только заявку в статусе 'draft' или 'revision' (текущий статус: '{request.status.value}')"
            ),
        )

    fields = payload.model_fields_set
    old_comment = request.comment
    old_periods_audit = _serialize_periods_for_audit(request.periods)
    is_draft_event = request.status == VacationRequestStatus.DRAFT
    periods_changed = "periods" in fields and payload.periods is not None
    if periods_changed and payload.periods is not None:
        existing_by_id = {period.id: period for period in request.periods}
        for idx, item in enumerate(payload.periods):
            if item.id is not None and item.id not in existing_by_id:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=[
                        validation_error_item(
                            ("body", "periods", idx, "id"),
                            f"Период с id={item.id} не принадлежит заявке id={request.id}",
                        )
                    ],
                )

        snapshots, _ = await _calculate_periods_snapshot(db, payload.periods)
        new_total_vacation_days = sum(period_calc.vacation_days for period_calc, _ in snapshots)
        new_planning_year = payload.periods[0].start_date.year

        if request.status == VacationRequestStatus.REVISION:
            await _ensure_no_personal_overlaps(
                db,
                employee_id=employee.id,
                periods=[(period_calc.start_date, period_calc.end_date) for period_calc, _ in snapshots],
                exclude_request_id=request.id,
            )
            await _ensure_sufficient_available_balance(
                db,
                employee_id=employee.id,
                required_days=new_total_vacation_days,
                exclude_request_id=request.id,
            )

        paired_items = sorted(
            zip(payload.periods, snapshots, strict=True),
            key=lambda pair: (pair[1][0].start_date, pair[1][0].end_date),
        )
        updated_periods: list[VacationRequestPeriod] = []
        for sort_order, (item, (period_calc, period_unverified)) in enumerate(paired_items):
            if item.id is not None:
                existing_period = existing_by_id[item.id]
                existing_period.start_date = period_calc.start_date
                existing_period.end_date = period_calc.end_date
                existing_period.calendar_days = period_calc.calendar_days
                existing_period.vacation_days = period_calc.vacation_days
                existing_period.excluded_holidays = period_calc.excluded_holidays
                existing_period.unverified_years = period_unverified
                existing_period.sort_order = sort_order
                updated_periods.append(existing_period)
            else:
                updated_periods.append(
                    VacationRequestPeriod(
                        request_id=request.id,
                        start_date=period_calc.start_date,
                        end_date=period_calc.end_date,
                        calendar_days=period_calc.calendar_days,
                        vacation_days=period_calc.vacation_days,
                        excluded_holidays=period_calc.excluded_holidays,
                        unverified_years=period_unverified,
                        needs_revision=False,
                        revision_note=None,
                        sort_order=sort_order,
                    )
                )

        # Замена коллекции с cascade='all, delete-orphan' удаляет отсутствующие периоды и сохраняет id обновлённых.
        request.periods = updated_periods
        _apply_request_totals(request, planning_year=new_planning_year, periods=updated_periods)

    comment_changed = "comment" in fields and payload.comment != old_comment
    if "comment" in fields:
        request.comment = payload.comment

    if periods_changed:
        await db.flush()
        record_vacation_request_event(
            db,
            request_id=request.id,
            event_type=VacationRequestEventType.PERIOD_CHANGED,
            actor_account_id=actor_account_id,
            comment=payload.comment if comment_changed else None,
            payload={
                "old_periods": old_periods_audit,
                "new_periods": _serialize_periods_for_audit(request.periods),
            },
            is_draft_event=is_draft_event,
        )
        if request.status == VacationRequestStatus.REVISION:
            await reconcile_collision_notifications(db, employee_id=employee.id)
    elif comment_changed:
        record_vacation_request_event(
            db,
            request_id=request.id,
            event_type=VacationRequestEventType.COMMENT,
            actor_account_id=actor_account_id,
            comment=payload.comment,
            payload={
                "field": "comment",
                "old": old_comment,
                "new": payload.comment,
            },
            is_draft_event=is_draft_event,
        )

    reviewer = await db.get(Employee, request.reviewer_id) if request.reviewer_id is not None else None
    await db.commit()
    reloaded = await _reload_request_with_periods(db, request.id)
    return build_vacation_request_response(reloaded, employee, reviewer)


async def delete_vacation_request(
    db: AsyncSession,
    request_id: int,
    *,
    scope: AccessScope,
) -> None:
    """Физически удаляет черновик заявки (доступно только владельцу и admin)."""
    employee_id, _ = await _get_request_meta_or_404(db, request_id)
    is_owner = scope.own_employee_id is not None and scope.own_employee_id == employee_id
    if not (is_owner or scope.role == SystemRole.ADMIN):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Удалять черновик заявки может только её владелец или администратор",
        )

    _, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)
    if request.status != VacationRequestStatus.DRAFT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Удалить можно только заявку в статусе 'draft' (текущий статус: '{request.status.value}')",
        )
    await db.delete(request)
    await db.commit()


async def _enforce_campaign_rules_on_submit(
    db: AsyncSession,
    *,
    employee: Employee,
    request: VacationRequest,
    available_balance_after: int,
    today: date | None = None,
) -> None:
    """Проверяет блокирующие правила активной кампании планирования при отправке заявки сотрудником."""
    campaign = (
        await db.execute(select(PlanningCampaign).where(PlanningCampaign.year == request.planning_year))
    ).scalar_one_or_none()
    if campaign is None:
        return

    if campaign.status != CampaignStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Отправка заявки невозможна: кампания планирования за {request.planning_year} год "
                f"не активна (статус: '{campaign.status.value}')"
            ),
        )

    check_today = today or date.today()
    if request.status == VacationRequestStatus.DRAFT:
        if not (campaign.intake_start_date <= check_today <= campaign.intake_end_date):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Отправка заявки возможна только в окно приёма кампании "
                    f"{campaign.intake_start_date.isoformat()}..{campaign.intake_end_date.isoformat()}"
                ),
            )
    elif check_today > campaign.approval_end_date:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Повторная отправка доработанной заявки невозможна: окно согласования кампании "
                f"завершилось {campaign.approval_end_date.isoformat()}"
            ),
        )

    other_period_days = (
        (
            await db.execute(
                select(VacationRequestPeriod.vacation_days)
                .join(VacationRequest, VacationRequest.id == VacationRequestPeriod.request_id)
                .where(
                    VacationRequest.employee_id == employee.id,
                    VacationRequest.planning_year == request.planning_year,
                    VacationRequest.status.in_(ACTIVE_REQUEST_STATUSES),
                    VacationRequest.id != request.id,
                )
            )
        )
        .scalars()
        .all()
    )
    new_total_periods_count = len(other_period_days) + len(request.periods)

    if campaign.max_periods is not None and new_total_periods_count > campaign.max_periods:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Превышен лимит периодов кампании за {request.planning_year} год: "
                f"{new_total_periods_count} из {campaign.max_periods}"
            ),
        )

    min_days = campaign.min_continuous_days
    has_long_period = any(days >= min_days for days in other_period_days) or any(
        period.vacation_days >= min_days for period in request.periods
    )
    has_remaining_slot = campaign.max_periods is None or new_total_periods_count < campaign.max_periods
    can_complete_later = has_remaining_slot and available_balance_after >= min_days
    if employee.annual_vacation_days >= min_days and not (has_long_period or can_complete_later):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Невозможно выполнить правило кампании о минимальной непрерывной части отпуска "
                f"({min_days} списываемых дн.): оставшихся слотов или баланса ({available_balance_after} дн.) недостаточно"
            ),
        )


async def submit_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestSubmit | None = None,
    *,
    scope: AccessScope,
    actor_account_id: int | None = None,
    today: date | None = None,
) -> VacationRequestResponse:
    """Переводит заявку из draft или revision в pending с проверками баланса, пересечений и правил кампании."""
    employee_id, _ = await _get_scoped_request_employee_id_or_404(db, request_id, scope=scope)
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status not in EDITABLE_REQUEST_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Отправить на согласование можно только заявку в статусе 'draft' или 'revision' "
                f"(текущий статус: '{request.status.value}')"
            ),
        )

    if payload is not None and "comment" in payload.model_fields_set:
        request.comment = payload.comment

    await _ensure_no_personal_overlaps(
        db,
        employee_id=employee.id,
        periods=[(period.start_date, period.end_date) for period in request.periods],
        exclude_request_id=request.id,
    )
    available_balance_after = await _ensure_sufficient_available_balance(
        db,
        employee_id=employee.id,
        required_days=request.total_vacation_days,
        exclude_request_id=request.id,
    )

    if scope.is_employee:
        await _enforce_campaign_rules_on_submit(
            db,
            employee=employee,
            request=request,
            available_balance_after=available_balance_after,
            today=today,
        )

    prev_status = request.status
    was_revision = prev_status == VacationRequestStatus.REVISION
    if was_revision:
        for period in request.periods:
            period.needs_revision = False
            period.revision_note = None

    request.status = VacationRequestStatus.PENDING
    request.submitted_at = datetime.now(UTC)

    record_vacation_request_event(
        db,
        request_id=request.id,
        event_type=(
            VacationRequestEventType.RESUBMITTED
            if prev_status == VacationRequestStatus.REVISION
            else VacationRequestEventType.SUBMITTED
        ),
        actor_account_id=actor_account_id,
        comment=payload.comment if (payload is not None and "comment" in payload.model_fields_set) else None,
        payload={
            "from_status": prev_status.value,
            "to_status": VacationRequestStatus.PENDING.value,
            "periods": _serialize_periods_for_audit(request.periods),
        },
        is_draft_event=False,
    )

    reviewer = await db.get(Employee, request.reviewer_id) if request.reviewer_id is not None else None
    await db.flush()
    await reconcile_collision_notifications(db, employee_id=employee.id)

    recipient_ids = await resolve_responsible_recipient_ids_for_employee(
        db,
        employee.id,
        exclude_account_id=actor_account_id,
    )
    if was_revision:
        await emit_workflow_notifications(
            db,
            recipient_account_ids=recipient_ids,
            notification_type=WorkflowNotificationType.EMPLOYEE_REPLY,
            title="Заявка отправлена повторно после доработки",
            notification_text=(
                f"{employee.full_name} повторно отправил(а) заявку на {request.planning_year} год "
                f"({request.total_vacation_days} дн.)."
            ),
            actor_account_id=actor_account_id,
            link=f"/admin/approvals?request_id={request.id}",
        )
    else:
        await emit_workflow_notifications(
            db,
            recipient_account_ids=recipient_ids,
            notification_type=WorkflowNotificationType.REQUEST_SUBMITTED,
            title="Новая заявка на отпуск",
            notification_text=(
                f"{employee.full_name} отправил(а) заявку на {request.planning_year} год ({request.total_vacation_days} дн.)."
            ),
            actor_account_id=actor_account_id,
            link=f"/admin/approvals?request_id={request.id}",
        )

    await db.commit()
    reloaded = await _reload_request_with_periods(db, request.id)
    return build_vacation_request_response(reloaded, employee, reviewer)


async def _validate_reviewer(
    db: AsyncSession,
    *,
    reviewer_id: int | None,
    employee_id: int,
) -> Employee | None:
    """Проверяет допустимость согласующего: запрет самосогласования (422), 404 и активность (409)."""
    if reviewer_id is None:
        return None
    if reviewer_id == employee_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(("body", "reviewer_id"), "Согласующий не может совпадать с автором заявки")],
        )
    reviewer = await get_employee_or_404(
        db,
        reviewer_id,
        not_found_detail=f"Согласующий с id={reviewer_id} не найден",
    )
    if not reviewer.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Согласующий с id={reviewer_id} находится в архиве",
        )
    return reviewer


async def _lock_employee_and_load_request(
    db: AsyncSession,
    *,
    request_id: int,
    employee_id: int,
) -> tuple[Employee, VacationRequest]:
    """Блокирует строку автора заявки (FOR UPDATE) и перечитывает заявку с периодами."""
    employee = await _lock_active_employee_for_request(db, employee_id)
    request = await _reload_request_with_periods(db, request_id)
    return employee, request


async def _apply_decision(
    db: AsyncSession,
    *,
    request: VacationRequest,
    employee: Employee,
    reviewer: Employee | None,
    target_status: VacationRequestStatus,
    payload: VacationRequestDecision,
    actor_account_id: int | None = None,
) -> VacationRequestResponse:
    """Применяет решение согласующего к заявке, фиксирует транзакцию и возвращает ответ API."""
    request.status = target_status
    request.reviewer_id = payload.reviewer_id
    request.reviewed_at = datetime.now(UTC)
    request.decision_comment = payload.comment

    await reconcile_collision_notifications(db, employee_id=employee.id)

    employee_account_id = await find_active_employee_account_id(db, employee.id)
    if employee_account_id is not None and employee_account_id != actor_account_id:
        if target_status == VacationRequestStatus.APPROVED:
            notif_type = WorkflowNotificationType.REQUEST_APPROVED
            notif_title = "Заявка согласована"
            notif_text = (
                payload.comment or f"Ваша заявка на {request.planning_year} год ({request.total_vacation_days} дн.) согласована."
            )
        else:
            notif_type = WorkflowNotificationType.REQUEST_REJECTED
            notif_title = "Заявка отклонена"
            notif_text = payload.comment or f"Ваша заявка на {request.planning_year} год отклонена."
        await emit_workflow_notifications(
            db,
            recipient_account_ids=(employee_account_id,),
            notification_type=notif_type,
            title=notif_title,
            notification_text=notif_text,
            actor_account_id=actor_account_id,
            link=f"/my-vacations?request_id={request.id}",
        )

    await db.commit()
    reloaded = await _reload_request_with_periods(db, request.id)
    return build_vacation_request_response(reloaded, employee, reviewer)


async def _lock_active_control_groups_for_employee(
    db: AsyncSession,
    employee_id: int,
) -> list[int]:
    """Блокирует активные контрольные группы сотрудника (FOR SHARE) и возвращает актуальный список их ID."""
    locked_group_ids: set[int] = set()
    while True:
        current_group_ids = await get_active_control_group_ids_for_employee(db, employee_id)
        current_set = set(current_group_ids)
        to_lock = sorted(current_set - locked_group_ids)
        if not to_lock:
            return sorted(current_set)
        lock_stmt = (
            select(ControlGroup.id)
            .where(ControlGroup.id.in_(to_lock), ControlGroup.is_active.is_(True))
            .order_by(ControlGroup.id.asc())
            .with_for_update(read=True)
        )
        newly_locked = (await db.execute(lock_stmt)).scalars().all()
        locked_group_ids.update(newly_locked)


async def _lock_group_members_and_load_request(
    db: AsyncSession,
    *,
    request_id: int,
    employee_id: int,
    member_ids_to_lock: set[int],
) -> tuple[Employee, VacationRequest]:
    """Блокирует строки сотрудников в детерминированном порядке (id ASC) и перечитывает заявку с периодами."""
    lock_ids = sorted(member_ids_to_lock | {employee_id})
    locked_stmt = select(Employee).where(Employee.id.in_(lock_ids)).order_by(Employee.id.asc()).with_for_update()
    locked_employees = (await db.execute(locked_stmt)).scalars().all()
    employees_by_id = {emp.id: emp for emp in locked_employees}
    employee = employees_by_id.get(employee_id)
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Сотрудник с id={employee_id} не найден",
        )
    if not employee.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Операции с заявками на отпуск запрещены для архивного сотрудника id={employee_id}",
        )
    request = await _reload_request_with_periods(db, request_id)
    return employee, request


async def approve_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestApproveDecision,
    *,
    scope: AccessScope | None = None,
    actor_account_id: int | None = None,
) -> VacationRequestResponse:
    """Утверждает pending-заявку на отпуск с контролем confirmed-коллизий по всем периодам и списанием дней."""
    employee_id, _ = await _get_scoped_request_employee_id_or_404(db, request_id, scope=scope)
    reviewer = await _validate_reviewer(db, reviewer_id=payload.reviewer_id, employee_id=employee_id)

    active_group_ids = await _lock_active_control_groups_for_employee(db, employee_id)
    group_member_ids = await load_active_member_ids_in_groups(db, active_group_ids)
    employee, request = await _lock_group_members_and_load_request(
        db,
        request_id=request_id,
        employee_id=employee_id,
        member_ids_to_lock=set(group_member_ids),
    )

    if request.status != VacationRequestStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Утвердить можно только заявку в статусе 'pending' (текущий статус: '{request.status.value}')",
        )

    aggregate = (await get_balance_aggregates(db, (employee.id,))).get(employee.id)
    available_balance = compute_available_balance(aggregate)
    if available_balance < 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Недостаточно доступных дней отпуска для утверждения заявки "
                f"(доступно {available_balance}, требуется {request.total_vacation_days})"
            ),
        )

    if not payload.force and active_group_ids:
        blocking_collisions = await find_blocking_confirmed_collisions(
            db,
            request_id=request.id,
            employee_id=employee.id,
            periods=[(period.start_date, period.end_date, period.id) for period in request.periods],
            control_group_ids=active_group_ids,
        )
        if blocking_collisions:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "message": (
                        f"Утверждение заявки id={request.id} создаёт подтверждённую коллизию "
                        "взаимозаменяемости (передайте force=true для принудительного согласования)"
                    ),
                    "collisions": [item.model_dump(mode="json") for item in blocking_collisions],
                },
            )

    record_request_balance_entry(
        db,
        employee_id=employee.id,
        vacation_request_id=request.id,
        entry_type=BalanceEntryType.VACATION_DEDUCTION,
        vacation_days=request.total_vacation_days,
        comment=payload.comment,
        created_by_employee_id=payload.reviewer_id,
    )
    record_vacation_request_event(
        db,
        request_id=request.id,
        event_type=(VacationRequestEventType.APPROVED_WITH_REASON if payload.force else VacationRequestEventType.APPROVED),
        actor_account_id=actor_account_id,
        comment=payload.comment,
        payload={
            "from_status": VacationRequestStatus.PENDING.value,
            "to_status": VacationRequestStatus.APPROVED.value,
            "force": payload.force,
            "reviewer_id": payload.reviewer_id,
            "total_vacation_days": request.total_vacation_days,
        },
        is_draft_event=False,
    )
    return await _apply_decision(
        db,
        request=request,
        employee=employee,
        reviewer=reviewer,
        target_status=VacationRequestStatus.APPROVED,
        payload=payload,
        actor_account_id=actor_account_id,
    )


async def reject_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestDecision,
    *,
    scope: AccessScope | None = None,
    actor_account_id: int | None = None,
) -> VacationRequestResponse:
    """Отклоняет pending- или revision-заявку на отпуск с освобождением резерва без записи в журнал."""
    employee_id, _ = await _get_scoped_request_employee_id_or_404(db, request_id, scope=scope)
    reviewer = await _validate_reviewer(db, reviewer_id=payload.reviewer_id, employee_id=employee_id)
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status not in REJECTABLE_REQUEST_STATUSES:
        action_verb = _DECISION_ACTION_VERB[VacationRequestStatus.REJECTED]
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"{action_verb} можно только заявку в статусе 'pending' или 'revision' (текущий статус: '{request.status.value}')"
            ),
        )
    prev_status = request.status
    for period in request.periods:
        period.needs_revision = False
        period.revision_note = None
    record_vacation_request_event(
        db,
        request_id=request.id,
        event_type=VacationRequestEventType.REJECTED,
        actor_account_id=actor_account_id,
        comment=payload.comment,
        payload={
            "from_status": prev_status.value,
            "to_status": VacationRequestStatus.REJECTED.value,
            "reviewer_id": payload.reviewer_id,
        },
        is_draft_event=False,
    )
    return await _apply_decision(
        db,
        request=request,
        employee=employee,
        reviewer=reviewer,
        target_status=VacationRequestStatus.REJECTED,
        payload=payload,
        actor_account_id=actor_account_id,
    )


async def return_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestReturn,
    *,
    author: Account,
    scope: AccessScope,
) -> VacationRequestResponse:
    """Возвращает pending- или approved-заявку на доработку (-> revision) с 1 сообщением.

    Для pending резерв сохраняется; для approved согласование отменяется с возвратом списанных дней.
    """
    employee_id, _ = await _get_scoped_request_employee_id_or_404(db, request_id, scope=scope)
    reviewer = await _validate_reviewer(db, reviewer_id=payload.reviewer_id, employee_id=employee_id)
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status not in (VacationRequestStatus.PENDING, VacationRequestStatus.APPROVED):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Вернуть на доработку можно только заявку в статусе 'pending' или 'approved' "
                f"(текущий статус: '{request.status.value}')"
            ),
        )
    was_approved = request.status == VacationRequestStatus.APPROVED

    period_by_id = {period.id: period for period in request.periods}
    for idx, period_id in enumerate(payload.period_ids):
        if period_id not in period_by_id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body", "period_ids", idx),
                        f"Период с id={period_id} не принадлежит заявке id={request.id}",
                    )
                ],
            )

    selected_id_set = set(payload.period_ids)
    note_text = payload.comment if payload.comment is not None else REVISION_REASON_LABELS[payload.reason]
    for period in request.periods:
        if period.id in selected_id_set:
            period.needs_revision = True
            period.revision_note = note_text
        else:
            period.needs_revision = False
            period.revision_note = None

    previous_status = request.status
    request.status = VacationRequestStatus.REVISION
    request.reviewer_id = payload.reviewer_id
    request.reviewed_at = datetime.now(UTC)
    request.decision_comment = note_text

    if was_approved:
        record_request_balance_entry(
            db,
            employee_id=employee.id,
            vacation_request_id=request.id,
            entry_type=BalanceEntryType.VACATION_REFUND,
            vacation_days=request.total_vacation_days,
            comment=note_text[:500],
            created_by_employee_id=payload.reviewer_id,
        )

    # При возврате одного периода связываем сообщение с ним; при нескольких — period_id = NULL (без дублей в ленте).
    message = RequestMessage(
        request_id=request.id,
        period_id=payload.period_ids[0] if len(payload.period_ids) == 1 else None,
        author_account_id=author.id,
        author_role=RequestMessageAuthorRole(author.system_role.value),
        kind=RequestMessageKind.REVISION,
        reason=payload.reason,
        text=note_text,
    )
    db.add(message)
    event_payload: dict[str, object] = {
        "from_status": previous_status.value,
        "to_status": VacationRequestStatus.REVISION.value,
        "reason": payload.reason,
        "period_ids": list(payload.period_ids),
        "reviewer_id": payload.reviewer_id,
    }
    if was_approved:
        event_payload["approval_cancelled"] = True
        event_payload["refunded_vacation_days"] = request.total_vacation_days
    record_vacation_request_event(
        db,
        request_id=request.id,
        event_type=VacationRequestEventType.RETURNED,
        actor_account_id=author.id,
        comment=note_text,
        payload=event_payload,
        is_draft_event=False,
    )
    await db.flush()
    await reconcile_collision_notifications(db, employee_id=employee.id)

    employee_account_id = await find_active_employee_account_id(db, employee.id)
    if employee_account_id is not None and employee_account_id != author.id:
        await emit_workflow_notifications(
            db,
            recipient_account_ids=(employee_account_id,),
            notification_type=WorkflowNotificationType.REQUEST_RETURNED,
            title="Заявка возвращена на доработку",
            notification_text=note_text,
            actor_account_id=author.id,
            link=f"/my-vacations?request_id={request.id}",
        )

    await db.commit()
    reloaded = await _reload_request_with_periods(db, request.id)
    return build_vacation_request_response(reloaded, employee, reviewer)


async def withdraw_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestWithdraw,
    *,
    scope: AccessScope,
    actor_account_id: int | None = None,
) -> VacationRequestResponse:
    """Отзывает заявку её владельцем (draft | pending | revision -> withdrawn) с освобождением резерва."""
    employee_id, _ = await _get_request_meta_or_404(db, request_id)
    if scope.own_employee_id is None or scope.own_employee_id != employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Отозвать заявку может только её владелец",
        )

    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)
    if request.status not in WITHDRAWABLE_REQUEST_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Отозвать можно только заявку в статусе 'draft', 'pending' или 'revision' "
                f"(текущий статус: '{request.status.value}')"
            ),
        )

    prev_status = request.status
    for period in request.periods:
        period.needs_revision = False
        period.revision_note = None

    request.status = VacationRequestStatus.WITHDRAWN
    request.reviewed_at = datetime.now(UTC)
    if payload.comment is not None:
        request.decision_comment = payload.comment

    record_vacation_request_event(
        db,
        request_id=request.id,
        event_type=VacationRequestEventType.WITHDRAWN,
        actor_account_id=actor_account_id,
        comment=payload.comment,
        payload={
            "from_status": prev_status.value,
            "to_status": VacationRequestStatus.WITHDRAWN.value,
        },
        is_draft_event=(prev_status == VacationRequestStatus.DRAFT),
    )

    reviewer = await db.get(Employee, request.reviewer_id) if request.reviewer_id is not None else None
    await db.flush()
    await reconcile_collision_notifications(db, employee_id=employee.id)
    await db.commit()
    reloaded = await _reload_request_with_periods(db, request.id)
    return build_vacation_request_response(reloaded, employee, reviewer)


async def cancel_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestCancel,
    *,
    scope: AccessScope | None = None,
    owner_employee_id: int | None = None,
    actor_account_id: int | None = None,
) -> VacationRequestResponse:
    """Отменяет заявку: draft/pending/revision (manager/admin), approved — строго admin с обоснованием и vacation_refund."""
    if scope is not None and scope.is_employee:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Сотрудник не может отменить заявку — используйте отзыв /withdraw",
        )

    employee_id, initial_status = await _get_scoped_request_employee_id_or_404(
        db,
        request_id,
        scope=scope,
        owner_employee_id=owner_employee_id,
    )
    if scope is not None and initial_status == VacationRequestStatus.APPROVED and scope.role != SystemRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Отменять согласованную заявку может только администратор",
        )

    await resolve_employee_or_404(
        db,
        payload.actor_employee_id,
        not_found_detail=(
            f"Инициатор отмены с id={payload.actor_employee_id} не найден" if payload.actor_employee_id is not None else None
        ),
    )
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status == VacationRequestStatus.APPROVED:
        if scope is not None and scope.role != SystemRole.ADMIN:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Отменять согласованную заявку может только администратор",
            )
        if payload.comment is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body", "comment"),
                        "Для отмены согласованной заявки обязательно обоснование",
                    )
                ],
            )
    elif request.status not in CANCELLABLE_NON_APPROVED_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Отменить можно только заявку в статусе 'draft', 'pending', 'revision' или 'approved' "
                f"(текущий статус: '{request.status.value}')"
            ),
        )

    prev_status = request.status
    was_approved = prev_status == VacationRequestStatus.APPROVED
    for period in request.periods:
        period.needs_revision = False
        period.revision_note = None

    request.status = VacationRequestStatus.CANCELLED
    request.reviewed_at = datetime.now(UTC)
    request.decision_comment = payload.comment

    if was_approved:
        record_request_balance_entry(
            db,
            employee_id=employee.id,
            vacation_request_id=request.id,
            entry_type=BalanceEntryType.VACATION_REFUND,
            vacation_days=request.total_vacation_days,
            comment=payload.comment,
            created_by_employee_id=payload.actor_employee_id,
        )

    record_vacation_request_event(
        db,
        request_id=request.id,
        event_type=(VacationRequestEventType.APPROVAL_CANCELLED if was_approved else VacationRequestEventType.CANCELLED),
        actor_account_id=actor_account_id,
        comment=payload.comment,
        payload={
            "from_status": prev_status.value,
            "to_status": VacationRequestStatus.CANCELLED.value,
            "actor_employee_id": payload.actor_employee_id,
        },
        is_draft_event=(prev_status == VacationRequestStatus.DRAFT),
    )

    reviewer = await db.get(Employee, request.reviewer_id) if request.reviewer_id is not None else None
    await reconcile_collision_notifications(db, employee_id=employee.id)

    if was_approved:
        employee_account_id = await find_active_employee_account_id(db, employee.id)
        if employee_account_id is not None and employee_account_id != actor_account_id:
            await emit_workflow_notifications(
                db,
                recipient_account_ids=(employee_account_id,),
                notification_type=WorkflowNotificationType.REQUEST_COMMENT,
                title="Согласование отменено",
                notification_text=payload.comment or f"Согласование заявки за {request.planning_year} год отменено.",
                actor_account_id=actor_account_id,
                link=f"/my-vacations?request_id={request.id}",
            )

    await db.commit()
    reloaded = await _reload_request_with_periods(db, request.id)
    return build_vacation_request_response(reloaded, employee, reviewer)


async def cancel_pending_requests_for_employee(
    db: AsyncSession,
    employee_id: int,
    *,
    actor_account_id: int | None = None,
) -> int:
    """Автоматически отменяет все draft-, pending- и revision-заявки сотрудника при его архивации."""
    rows_to_cancel = (
        await db.execute(
            select(VacationRequest.id, VacationRequest.status)
            .where(
                VacationRequest.employee_id == employee_id,
                VacationRequest.status.in_(AUTO_CANCEL_REQUEST_STATUSES),
            )
            .with_for_update()
        )
    ).all()
    if not rows_to_cancel:
        return 0

    cancelled_ids = [int(row[0]) for row in rows_to_cancel]
    await db.execute(
        update(VacationRequest)
        .where(VacationRequest.id.in_(cancelled_ids))
        .values(
            status=VacationRequestStatus.CANCELLED,
            reviewed_at=func.now(),
            decision_comment=ARCHIVE_AUTO_CANCEL_COMMENT,
            updated_at=func.now(),
        )
    )
    for req_id, old_status in rows_to_cancel:
        record_vacation_request_event(
            db,
            request_id=int(req_id),
            event_type=VacationRequestEventType.CANCELLED,
            actor_account_id=actor_account_id,
            comment=ARCHIVE_AUTO_CANCEL_COMMENT,
            payload={
                "from_status": old_status.value,
                "to_status": VacationRequestStatus.CANCELLED.value,
                "auto_cancelled": True,
            },
            is_draft_event=(old_status == VacationRequestStatus.DRAFT),
        )
    await reconcile_collision_notifications(db, employee_id=employee_id)
    return len(cancelled_ids)


async def preview_vacation_request_collisions(
    db: AsyncSession,
    payload: CollisionPreviewRequest,
) -> CollisionPreviewResponse:
    """Выполняет dry-run предпросмотр коллизий, риска блокировки approve и правил ТК РФ / ЛНД для пакета периодов."""
    employee = await get_employee_or_404(db, payload.employee_id)
    if not employee.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Операции с заявками на отпуск запрещены для архивного сотрудника id={employee.id}",
        )

    exclude_ids: tuple[int, ...] = ()
    if payload.exclude_request_id is not None:
        excluded_request = await db.get(VacationRequest, payload.exclude_request_id)
        if excluded_request is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Заявка на отпуск с id={payload.exclude_request_id} не найдена",
            )
        if excluded_request.employee_id != employee.id:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body", "exclude_request_id"),
                        f"Заявка на отпуск с id={payload.exclude_request_id} принадлежит другому сотруднику",
                    )
                ],
            )
        exclude_ids = (payload.exclude_request_id,)

    target_status = VacationRequestStatus(payload.target_status)
    period_bounds = [(period.start_date, period.end_date) for period in payload.periods]
    collisions, would_block_approve = await preview_collisions_for_request(
        db,
        employee_id=employee.id,
        periods=period_bounds,
        target_status=target_status,
        exclude_request_id=payload.exclude_request_id,
    )
    touched_years = sorted({year for start, end in period_bounds for year in range(start.year, end.year + 1)})
    compliance_by_year = await evaluate_employee_compliance(
        db,
        employee,
        years=touched_years,
        exclude_request_ids=exclude_ids,
        virtual_requests=tuple(
            VirtualVacationRequest(
                start_date=start,
                end_date=end,
                status=target_status,
            )
            for start, end in period_bounds
        ),
    )
    return CollisionPreviewResponse(
        collisions=collisions,
        would_block_approve=would_block_approve,
        compliance_by_year=compliance_by_year,
    )

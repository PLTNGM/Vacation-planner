from datetime import UTC, date, datetime

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, Select, String, cast, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.vacation_balance import BalanceEntryType
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from src.routers._helpers import ensure_patch_fields_not_null
from src.schemas.errors import validation_error_item
from src.schemas.vacation_request import (
    CollisionPreviewRequest,
    CollisionPreviewResponse,
    PeriodBoundsError,
    VacationRequestApproveDecision,
    VacationRequestCancel,
    VacationRequestCreate,
    VacationRequestDecision,
    VacationRequestListResponse,
    VacationRequestResponse,
    VacationRequestUpdate,
    validate_period_bounds,
)
from src.schemas.vacations import VacationPeriodInput, VacationPeriodResult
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

ACTIVE_REQUEST_STATUSES = (VacationRequestStatus.PENDING, VacationRequestStatus.APPROVED)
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


def build_vacation_request_response(
    request: VacationRequest,
    employee: Employee,
    reviewer: Employee | None,
) -> VacationRequestResponse:
    """Собирает схему ответа карточки заявки на отпуск."""
    return VacationRequestResponse(
        id=request.id,
        employee_id=request.employee_id,
        employee_full_name=employee.full_name,
        start_date=request.start_date,
        end_date=request.end_date,
        status=request.status,
        calendar_days=request.calendar_days,
        vacation_days=request.vacation_days,
        excluded_holidays=request.excluded_holidays,
        unverified_years=list(request.unverified_years),
        comment=request.comment,
        reviewer_id=request.reviewer_id,
        reviewer_full_name=reviewer.full_name if reviewer is not None else None,
        reviewed_at=request.reviewed_at,
        decision_comment=request.decision_comment,
        created_at=request.created_at,
        updated_at=request.updated_at,
    )


async def _ensure_no_personal_overlap(
    db: AsyncSession,
    *,
    employee_id: int,
    start_date: date,
    end_date: date,
    exclude_request_id: int | None = None,
) -> None:
    """Проверяет отсутствие пересечений периода с активными (pending/approved) заявками сотрудника."""
    overlap_stmt = select(VacationRequest.id).where(
        VacationRequest.employee_id == employee_id,
        VacationRequest.status.in_(ACTIVE_REQUEST_STATUSES),
        VacationRequest.start_date <= end_date,
        VacationRequest.end_date >= start_date,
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


async def _calculate_period_snapshot(
    db: AsyncSession,
    start_date: date,
    end_date: date,
) -> tuple[VacationPeriodResult, list[int]]:
    """Рассчитывает показатели периода и отклоняет с 422 период с нулём списываемых дней."""
    calc = await calculate_vacations(
        db,
        (VacationPeriodInput(start_date=start_date, end_date=end_date),),
    )
    period_calc = calc.periods[0]
    if period_calc.vacation_days <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[
                validation_error_item(
                    ("body",),
                    "Период отпуска не может состоять только из праздничных дней (vacation_days = 0)",
                )
            ],
        )
    return period_calc, calc.unverified_years


async def _ensure_sufficient_available_balance(
    db: AsyncSession,
    *,
    employee_id: int,
    required_days: int,
    released_reserved_days: int = 0,
) -> None:
    """Проверяет достаточность доступного баланса с учётом освобождения прежнего резерва (409)."""
    aggregate = (await get_balance_aggregates(db, (employee_id,))).get(employee_id)
    available_balance = compute_available_balance(aggregate) + released_reserved_days
    if available_balance < required_days:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Недостаточно доступных дней отпуска (доступно {available_balance}, требуется {required_days})",
        )


async def create_vacation_request(
    db: AsyncSession,
    payload: VacationRequestCreate,
) -> VacationRequestResponse:
    """Создаёт заявку на отпуск в статусе pending под блокировкой строки сотрудника."""
    employee = await _lock_active_employee_for_request(db, payload.employee_id)
    await _ensure_no_personal_overlap(
        db,
        employee_id=employee.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
    )

    period_calc, unverified_years = await _calculate_period_snapshot(db, payload.start_date, payload.end_date)
    await _ensure_sufficient_available_balance(
        db,
        employee_id=employee.id,
        required_days=period_calc.vacation_days,
    )

    request = VacationRequest(
        employee_id=employee.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        status=VacationRequestStatus.PENDING,
        calendar_days=period_calc.calendar_days,
        vacation_days=period_calc.vacation_days,
        excluded_holidays=period_calc.excluded_holidays,
        unverified_years=unverified_years,
        comment=payload.comment,
    )
    db.add(request)
    await reconcile_collision_notifications(db, employee_id=employee.id)
    await db.commit()
    await db.refresh(request)
    return build_vacation_request_response(request, employee, None)


def _vacation_request_with_employees_select() -> Select[VacationRequest, Employee, Employee]:
    """Возвращает базовый запрос выборки заявок с автором и ревьюером без N+1."""
    employee_alias = aliased(Employee)
    reviewer_alias = aliased(Employee)
    return (
        select(VacationRequest, employee_alias, reviewer_alias)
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
    status_filter: VacationRequestStatus | None,
    date_from: date | None,
    date_to: date | None,
    limit: int,
    offset: int,
) -> VacationRequestListResponse:
    """Возвращает пагинированный список заявок с фильтрами по сотруднику, статусу, пересечению дат и scope."""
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
        conditions.append(cast(VacationRequest.status, String) != "draft")
    if employee_id is not None:
        conditions.append(VacationRequest.employee_id == employee_id)
    if status_filter is not None:
        conditions.append(VacationRequest.status == status_filter)
    if date_from is not None:
        conditions.append(VacationRequest.end_date >= date_from)
    if date_to is not None:
        conditions.append(VacationRequest.start_date <= date_to)

    total_stmt = select(func.count(VacationRequest.id)).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    items_stmt = (
        _vacation_request_with_employees_select()
        .where(*conditions)
        .order_by(VacationRequest.start_date.desc(), VacationRequest.id.desc())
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


def _validate_resolved_period(
    start_date: date,
    end_date: date,
    fields: set[str],
) -> None:
    """Проверяет порядок дат и допустимую календарную длительность объединённого периода (422)."""
    try:
        validate_period_bounds(start_date, end_date)
    except PeriodBoundsError as exc:
        loc: tuple[str, ...] = ("body",)
        if exc.is_date_order:
            field_name = "start_date" if "start_date" in fields else "end_date"
            loc = ("body", field_name)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(loc, str(exc))],
        ) from exc


async def _get_scoped_request_employee_id_or_404(
    db: AsyncSession,
    request_id: int,
    *,
    scope: AccessScope | None = None,
    owner_employee_id: int | None = None,
) -> int:
    """Возвращает автора заявки (404 при отсутствии) и проверяет ownership/scope (403)."""
    employee_id, req_status = await _get_request_meta_or_404(db, request_id)
    if scope is not None:
        ensure_request_visible_to_viewer(scope, employee_id, req_status)
    elif owner_employee_id is not None and employee_id != owner_employee_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для доступа к заявке другого сотрудника",
        )
    return employee_id


async def update_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestUpdate,
    *,
    scope: AccessScope | None = None,
    owner_employee_id: int | None = None,
) -> VacationRequestResponse:
    """Частично обновляет pending-заявку; при передаче дат пересчитывает снэпшот и резерв."""
    employee_id = await _get_scoped_request_employee_id_or_404(
        db,
        request_id,
        scope=scope,
        owner_employee_id=owner_employee_id,
    )
    ensure_patch_fields_not_null(payload, ("start_date", "end_date"))
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status != VacationRequestStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Редактировать можно только заявку в статусе 'pending' (текущий статус: '{request.status.value}')",
        )

    fields = payload.model_fields_set
    if "start_date" in fields or "end_date" in fields:
        new_start_date = payload.start_date if payload.start_date is not None else request.start_date
        new_end_date = payload.end_date if payload.end_date is not None else request.end_date
        _validate_resolved_period(new_start_date, new_end_date, fields)
        await _ensure_no_personal_overlap(
            db,
            employee_id=employee.id,
            start_date=new_start_date,
            end_date=new_end_date,
            exclude_request_id=request.id,
        )
        period_calc, unverified_years = await _calculate_period_snapshot(db, new_start_date, new_end_date)
        await _ensure_sufficient_available_balance(
            db,
            employee_id=employee.id,
            required_days=period_calc.vacation_days,
            released_reserved_days=request.vacation_days,
        )
        request.start_date = new_start_date
        request.end_date = new_end_date
        request.calendar_days = period_calc.calendar_days
        request.vacation_days = period_calc.vacation_days
        request.excluded_holidays = period_calc.excluded_holidays
        request.unverified_years = unverified_years

    if "comment" in fields:
        request.comment = payload.comment

    if "start_date" in fields or "end_date" in fields:
        await reconcile_collision_notifications(db, employee_id=employee.id)

    await db.commit()
    await db.refresh(request)
    return build_vacation_request_response(request, employee, None)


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
    """Блокирует строку автора заявки (FOR UPDATE) и перечитывает актуальное состояние заявки."""
    employee = await _lock_active_employee_for_request(db, employee_id)
    stmt = select(VacationRequest).where(VacationRequest.id == request_id).execution_options(populate_existing=True)
    request = (await db.execute(stmt)).scalar_one()
    return employee, request


async def _prepare_pending_decision(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestDecision,
    *,
    target_status: VacationRequestStatus,
    scope: AccessScope | None = None,
) -> tuple[Employee, VacationRequest, Employee | None]:
    """Валидирует область ответственности, ревьюера, блокирует сотрудника, перечитывает заявку и проверяет статус pending."""
    employee_id = await _get_scoped_request_employee_id_or_404(db, request_id, scope=scope)
    reviewer = await _validate_reviewer(db, reviewer_id=payload.reviewer_id, employee_id=employee_id)
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status != VacationRequestStatus.PENDING:
        action_verb = _DECISION_ACTION_VERB[target_status]
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{action_verb} можно только заявку в статусе 'pending' (текущий статус: '{request.status.value}')",
        )
    return employee, request, reviewer


async def _apply_decision(
    db: AsyncSession,
    *,
    request: VacationRequest,
    employee: Employee,
    reviewer: Employee | None,
    target_status: VacationRequestStatus,
    payload: VacationRequestDecision,
) -> VacationRequestResponse:
    """Применяет решение согласующего к заявке, фиксирует транзакцию и возвращает ответ API."""
    request.status = target_status
    request.reviewer_id = payload.reviewer_id
    request.reviewed_at = datetime.now(UTC)
    request.decision_comment = payload.comment

    await reconcile_collision_notifications(db, employee_id=employee.id)
    await db.commit()
    await db.refresh(request)
    return build_vacation_request_response(request, employee, reviewer)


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
    """Блокирует строки сотрудников в детерминированном порядке (id ASC) и перечитывает заявку."""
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
    request_stmt = select(VacationRequest).where(VacationRequest.id == request_id).execution_options(populate_existing=True)
    request = (await db.execute(request_stmt)).scalar_one()
    return employee, request


async def approve_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestApproveDecision,
    *,
    scope: AccessScope | None = None,
) -> VacationRequestResponse:
    """Утверждает pending-заявку на отпуск с контролем confirmed-коллизий и списанием в журнал баланса."""
    employee_id = await _get_scoped_request_employee_id_or_404(db, request_id, scope=scope)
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
                f"(доступно {available_balance}, требуется {request.vacation_days})"
            ),
        )

    if not payload.force and active_group_ids:
        blocking_collisions = await find_blocking_confirmed_collisions(
            db,
            request_id=request.id,
            employee_id=employee.id,
            start_date=request.start_date,
            end_date=request.end_date,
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
        vacation_days=request.vacation_days,
        comment=payload.comment,
        created_by_employee_id=payload.reviewer_id,
    )
    return await _apply_decision(
        db,
        request=request,
        employee=employee,
        reviewer=reviewer,
        target_status=VacationRequestStatus.APPROVED,
        payload=payload,
    )


async def reject_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestDecision,
    *,
    scope: AccessScope | None = None,
) -> VacationRequestResponse:
    """Отклоняет pending-заявку на отпуск с освобождением резерва без записи в журнал."""
    employee, request, reviewer = await _prepare_pending_decision(
        db,
        request_id,
        payload,
        target_status=VacationRequestStatus.REJECTED,
        scope=scope,
    )
    return await _apply_decision(
        db,
        request=request,
        employee=employee,
        reviewer=reviewer,
        target_status=VacationRequestStatus.REJECTED,
        payload=payload,
    )


async def cancel_vacation_request(
    db: AsyncSession,
    request_id: int,
    payload: VacationRequestCancel,
    *,
    scope: AccessScope | None = None,
    owner_employee_id: int | None = None,
) -> VacationRequestResponse:
    """Отменяет pending- или approved-заявку; для approved создаёт запись возврата vacation_refund."""
    employee_id = await _get_scoped_request_employee_id_or_404(
        db,
        request_id,
        scope=scope,
        owner_employee_id=owner_employee_id,
    )
    await resolve_employee_or_404(
        db,
        payload.actor_employee_id,
        not_found_detail=(
            f"Инициатор отмены с id={payload.actor_employee_id} не найден" if payload.actor_employee_id is not None else None
        ),
    )
    employee, request = await _lock_employee_and_load_request(db, request_id=request_id, employee_id=employee_id)

    if request.status not in ACTIVE_REQUEST_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Отменить можно только заявку в статусе 'pending' или 'approved' (текущий статус: '{request.status.value}')",
        )

    was_approved = request.status == VacationRequestStatus.APPROVED
    request.status = VacationRequestStatus.CANCELLED
    request.reviewed_at = datetime.now(UTC)
    request.decision_comment = payload.comment

    if was_approved:
        record_request_balance_entry(
            db,
            employee_id=employee.id,
            vacation_request_id=request.id,
            entry_type=BalanceEntryType.VACATION_REFUND,
            vacation_days=request.vacation_days,
            comment=payload.comment,
            created_by_employee_id=payload.actor_employee_id,
        )

    reviewer = await db.get(Employee, request.reviewer_id) if request.reviewer_id is not None else None
    await reconcile_collision_notifications(db, employee_id=employee.id)
    await db.commit()
    await db.refresh(request)
    return build_vacation_request_response(request, employee, reviewer)


async def cancel_pending_requests_for_employee(db: AsyncSession, employee_id: int) -> int:
    """Автоматически отменяет все pending-заявки сотрудника при его архивации и возвращает число отменённых."""
    stmt = (
        update(VacationRequest)
        .where(
            VacationRequest.employee_id == employee_id,
            VacationRequest.status == VacationRequestStatus.PENDING,
        )
        .values(
            status=VacationRequestStatus.CANCELLED,
            reviewed_at=func.now(),
            decision_comment=ARCHIVE_AUTO_CANCEL_COMMENT,
            updated_at=func.now(),
        )
        .returning(VacationRequest.id)
    )
    cancelled_ids = (await db.execute(stmt)).scalars().all()
    if cancelled_ids:
        await reconcile_collision_notifications(db, employee_id=employee_id)
    return len(cancelled_ids)


async def preview_vacation_request_collisions(
    db: AsyncSession,
    payload: CollisionPreviewRequest,
) -> CollisionPreviewResponse:
    """Выполняет dry-run предпросмотр коллизий, риска блокировки approve и правил ТК РФ / ЛНД без записи в БД."""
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
    collisions, would_block_approve = await preview_collisions_for_request(
        db,
        employee_id=employee.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        target_status=target_status,
        exclude_request_id=payload.exclude_request_id,
    )
    compliance_by_year = await evaluate_employee_compliance(
        db,
        employee,
        years=range(payload.start_date.year, payload.end_date.year + 1),
        exclude_request_ids=exclude_ids,
        virtual_requests=(
            VirtualVacationRequest(
                start_date=payload.start_date,
                end_date=payload.end_date,
                status=target_status,
            ),
        ),
    )
    return CollisionPreviewResponse(
        collisions=collisions,
        would_block_approve=would_block_approve,
        compliance_by_year=compliance_by_year,
    )

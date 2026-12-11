from datetime import date

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.models.employee import Employee
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from src.schemas.errors import validation_error_item
from src.schemas.vacation_request import (
    VacationRequestCreate,
    VacationRequestListResponse,
    VacationRequestResponse,
)
from src.schemas.vacations import VacationPeriodInput
from src.services.vacation_balances import (
    compute_available_balance,
    get_balance_aggregates,
    lock_active_employee_or_error,
)
from src.services.vacations import calculate_vacations

ACTIVE_REQUEST_STATUSES = (VacationRequestStatus.PENDING, VacationRequestStatus.APPROVED)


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
) -> None:
    """Проверяет отсутствие пересечений периода с активными (pending/approved) заявками сотрудника."""
    overlap_stmt = (
        select(VacationRequest.id)
        .where(
            VacationRequest.employee_id == employee_id,
            VacationRequest.status.in_(ACTIVE_REQUEST_STATUSES),
            VacationRequest.start_date <= end_date,
            VacationRequest.end_date >= start_date,
        )
        .limit(1)
    )
    if (await db.execute(overlap_stmt)).scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Период {start_date.isoformat()}..{end_date.isoformat()} пересекается с существующей "
                f"заявкой сотрудника id={employee_id}"
            ),
        )


async def create_vacation_request(
    db: AsyncSession,
    payload: VacationRequestCreate,
) -> VacationRequestResponse:
    """Создаёт заявку на отпуск в статусе pending под блокировкой строки сотрудника."""
    employee = await lock_active_employee_or_error(
        db,
        payload.employee_id,
        inactive_detail=f"Операции с заявками на отпуск запрещены для архивного сотрудника id={payload.employee_id}",
    )
    await _ensure_no_personal_overlap(
        db,
        employee_id=employee.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
    )

    calc = await calculate_vacations(
        db,
        (VacationPeriodInput(start_date=payload.start_date, end_date=payload.end_date),),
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

    aggregate = (await get_balance_aggregates(db, (employee.id,))).get(employee.id)
    available_balance = compute_available_balance(aggregate)
    if available_balance < period_calc.vacation_days:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(f"Недостаточно доступных дней отпуска (доступно {available_balance}, требуется {period_calc.vacation_days})"),
        )

    request = VacationRequest(
        employee_id=employee.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        status=VacationRequestStatus.PENDING,
        calendar_days=period_calc.calendar_days,
        vacation_days=period_calc.vacation_days,
        excluded_holidays=period_calc.excluded_holidays,
        unverified_years=calc.unverified_years,
        comment=payload.comment,
    )
    db.add(request)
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
    status_filter: VacationRequestStatus | None,
    date_from: date | None,
    date_to: date | None,
    limit: int,
    offset: int,
) -> VacationRequestListResponse:
    """Возвращает пагинированный список заявок с фильтрами по сотруднику, статусу и пересечению дат."""
    if date_from is not None and date_to is not None and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(("query", "date_from"), "Параметр date_from не может быть больше date_to")],
        )

    conditions: list[ColumnElement[bool]] = []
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

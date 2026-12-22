from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import get_current_account, require_role
from src.db import get_db
from src.models.account import Account, SystemRole
from src.models.employee import Employee
from src.models.vacation_balance import BalanceEntryType
from src.routers._helpers import autofill_admin_actor_field, ensure_employee_ownership
from src.schemas.common import EntityStatusFilter
from src.schemas.vacation_balance import (
    VacationBalanceAccrualCreate,
    VacationBalanceAccrueYearResponse,
    VacationBalanceAdjustmentCreate,
    VacationBalanceEntryListResponse,
    VacationBalanceEntryResponse,
    VacationBalanceListResponse,
    VacationBalanceSummaryResponse,
)
from src.services.employees import EMPLOYEE_ORDER_BY, build_employee_filter_conditions, get_employee_or_404
from src.services.scope import (
    employee_id_in_set_condition,
    ensure_employee_in_strict_scope,
    resolve_access_scope,
)
from src.services.vacation_balances import (
    accrue_year_for_active_employees,
    build_balance_summary,
    create_manual_adjustment,
    create_spot_annual_accrual,
    get_balance_aggregates,
    list_balance_entries,
    list_vacation_balances,
)

router = APIRouter(prefix="/api/v1", tags=["vacation-balances"], dependencies=[Depends(get_current_account)])


@router.get("/employees/{employee_id}/vacation-balance", response_model=VacationBalanceSummaryResponse)
async def get_employee_vacation_balance(
    employee_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceSummaryResponse:
    """Возвращает сводку сквозного баланса отпускных дней сотрудника."""
    ensure_employee_ownership(current_account, employee_id)
    employee = await get_employee_or_404(db, employee_id)
    scope = await resolve_access_scope(db, current_account)
    if not scope.is_unrestricted and not scope.is_employee:
        ensure_employee_in_strict_scope(scope, employee_id)
    aggregates = await get_balance_aggregates(db, (employee.id,))
    return build_balance_summary(employee, aggregates.get(employee.id))


@router.get("/employees/{employee_id}/vacation-balance/entries", response_model=VacationBalanceEntryListResponse)
async def list_employee_vacation_balance_entries(
    employee_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    entry_type: Annotated[BalanceEntryType | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> VacationBalanceEntryListResponse:
    """Возвращает пагинированную историю операций баланса сотрудника."""
    ensure_employee_ownership(current_account, employee_id)
    await get_employee_or_404(db, employee_id)
    scope = await resolve_access_scope(db, current_account)
    if not scope.is_unrestricted and not scope.is_employee:
        ensure_employee_in_strict_scope(scope, employee_id)
    return await list_balance_entries(db, employee_id, entry_type=entry_type, limit=limit, offset=offset)


@router.post(
    "/employees/{employee_id}/vacation-balance/accruals",
    response_model=VacationBalanceEntryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def accrue_employee_vacation_balance(
    employee_id: Annotated[int, Path(ge=1)],
    payload: VacationBalanceAccrualCreate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceEntryResponse:
    """Точечно начисляет годовую норму отпуска сотруднику за указанный год."""
    effective_payload = autofill_admin_actor_field(payload, current_account, "created_by_employee_id")
    return await create_spot_annual_accrual(db, employee_id, effective_payload)


@router.post(
    "/employees/{employee_id}/vacation-balance/adjustments",
    response_model=VacationBalanceEntryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def adjust_employee_vacation_balance(
    employee_id: Annotated[int, Path(ge=1)],
    payload: VacationBalanceAdjustmentCreate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceEntryResponse:
    """Выполняет ручную положительную или отрицательную корректировку баланса сотрудника."""
    effective_payload = autofill_admin_actor_field(payload, current_account, "created_by_employee_id")
    return await create_manual_adjustment(db, employee_id, effective_payload)


@router.post("/vacation-balances/accrue-year", response_model=VacationBalanceAccrueYearResponse)
async def accrue_vacation_balances_for_year(
    payload: VacationBalanceAccrualCreate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceAccrueYearResponse:
    """Массово начисляет годовую норму отпуска всем активным сотрудникам за указанный год."""
    effective_payload = autofill_admin_actor_field(payload, current_account, "created_by_employee_id")
    return await accrue_year_for_active_employees(db, effective_payload)


@router.get("/vacation-balances", response_model=VacationBalanceListResponse)
async def list_employee_vacation_balances(
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> VacationBalanceListResponse:
    """Возвращает пагинированный список сводок балансов сотрудников в области ответственности."""
    scope = await resolve_access_scope(db, current_account)
    conditions = build_employee_filter_conditions(status_filter, q)
    scope_cond = employee_id_in_set_condition(Employee.id, scope.employee_ids)
    if scope_cond is not None:
        conditions.append(scope_cond)
    return await list_vacation_balances(
        db,
        conditions=conditions,
        order_by=EMPLOYEE_ORDER_BY,
        limit=limit,
        offset=offset,
    )

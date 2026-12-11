from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.vacation_balance import BalanceEntryType
from src.routers.employees import EMPLOYEE_ORDER_BY, build_employee_filter_conditions, get_employee_or_404
from src.schemas.common import EntityStatusFilter
from src.schemas.vacation_balance import (
    VacationBalanceAccrualCreate,
    VacationBalanceAccrueYearRequest,
    VacationBalanceAccrueYearResponse,
    VacationBalanceAdjustmentCreate,
    VacationBalanceEntryListResponse,
    VacationBalanceEntryResponse,
    VacationBalanceListResponse,
    VacationBalanceSummaryResponse,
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

router = APIRouter(prefix="/api/v1", tags=["vacation-balances"])


@router.get("/employees/{employee_id}/vacation-balance", response_model=VacationBalanceSummaryResponse)
async def get_employee_vacation_balance(
    employee_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceSummaryResponse:
    """Возвращает сводку сквозного баланса отпускных дней сотрудника."""
    employee = await get_employee_or_404(db, employee_id)
    aggregates = await get_balance_aggregates(db, (employee.id,))
    return build_balance_summary(employee, aggregates.get(employee.id))


@router.get("/employees/{employee_id}/vacation-balance/entries", response_model=VacationBalanceEntryListResponse)
async def list_employee_vacation_balance_entries(
    employee_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
    entry_type: Annotated[BalanceEntryType | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> VacationBalanceEntryListResponse:
    """Возвращает пагинированную историю операций баланса сотрудника."""
    await get_employee_or_404(db, employee_id)
    return await list_balance_entries(db, employee_id, entry_type=entry_type, limit=limit, offset=offset)


@router.post(
    "/employees/{employee_id}/vacation-balance/accruals",
    response_model=VacationBalanceEntryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def accrue_employee_vacation_balance(
    employee_id: Annotated[int, Path(ge=1)],
    payload: VacationBalanceAccrualCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceEntryResponse:
    """Точечно начисляет годовую норму отпуска сотруднику за указанный год."""
    return await create_spot_annual_accrual(db, employee_id, payload)


@router.post(
    "/employees/{employee_id}/vacation-balance/adjustments",
    response_model=VacationBalanceEntryResponse,
    status_code=status.HTTP_201_CREATED,
)
async def adjust_employee_vacation_balance(
    employee_id: Annotated[int, Path(ge=1)],
    payload: VacationBalanceAdjustmentCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceEntryResponse:
    """Выполняет ручную положительную или отрицательную корректировку баланса сотрудника."""
    return await create_manual_adjustment(db, employee_id, payload)


@router.post("/vacation-balances/accrue-year", response_model=VacationBalanceAccrueYearResponse)
async def accrue_vacation_balances_for_year(
    payload: VacationBalanceAccrueYearRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationBalanceAccrueYearResponse:
    """Массово начисляет годовую норму отпуска всем активным сотрудникам за указанный год."""
    return await accrue_year_for_active_employees(db, payload)


@router.get("/vacation-balances", response_model=VacationBalanceListResponse)
async def list_employee_vacation_balances(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> VacationBalanceListResponse:
    """Возвращает пагинированный список сводок балансов сотрудников."""
    conditions = build_employee_filter_conditions(status_filter, q)
    return await list_vacation_balances(
        db,
        conditions=conditions,
        order_by=EMPLOYEE_ORDER_BY,
        limit=limit,
        offset=offset,
    )

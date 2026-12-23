from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.employee import Employee
from src.models.vacation_balance import BalanceEntryType, VacationBalanceEntry
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from src.schemas.vacation_balance import (
    VacationBalanceAccrualCreate,
    VacationBalanceAccrueYearResponse,
    VacationBalanceAdjustmentCreate,
    VacationBalanceEntryListResponse,
    VacationBalanceEntryResponse,
    VacationBalanceListResponse,
    VacationBalanceSummaryResponse,
)
from src.services.employees import lock_active_employee_or_error, resolve_employee_or_404


@dataclass(frozen=True, slots=True)
class BalanceAggregate:
    """Агрегированные показатели баланса сотрудника из журнала операций."""

    total_balance: int
    reserved_days: int
    used_days: int
    accrued_years: list[int]


async def get_balance_aggregates(
    db: AsyncSession,
    employee_ids: Sequence[int],
    *,
    exclude_request_id: int | None = None,
) -> dict[int, BalanceAggregate]:
    """Пакетно рассчитывает показатели баланса для набора сотрудников (резерв по pending и revision)."""
    if not employee_ids:
        return {}

    stmt = (
        select(
            VacationBalanceEntry.employee_id,
            func.coalesce(func.sum(VacationBalanceEntry.days_delta), 0),
            func.coalesce(
                func.sum(VacationBalanceEntry.days_delta).filter(
                    VacationBalanceEntry.entry_type.in_((BalanceEntryType.VACATION_DEDUCTION, BalanceEntryType.VACATION_REFUND))
                ),
                0,
            ),
            func.array_agg(VacationBalanceEntry.accrual_year).filter(
                VacationBalanceEntry.entry_type == BalanceEntryType.ANNUAL_ACCRUAL
            ),
        )
        .where(VacationBalanceEntry.employee_id.in_(employee_ids))
        .group_by(VacationBalanceEntry.employee_id)
    )
    rows = (await db.execute(stmt)).all()

    reserved_conditions: list[ColumnElement[bool]] = [
        VacationRequest.employee_id.in_(employee_ids),
        VacationRequest.status.in_((VacationRequestStatus.PENDING, VacationRequestStatus.REVISION)),
    ]
    if exclude_request_id is not None:
        reserved_conditions.append(VacationRequest.id != exclude_request_id)

    reserved_stmt = (
        select(
            VacationRequest.employee_id,
            func.coalesce(func.sum(VacationRequest.total_vacation_days), 0),
        )
        .where(*reserved_conditions)
        .group_by(VacationRequest.employee_id)
    )
    reserved_rows = (await db.execute(reserved_stmt)).all()
    reserved_map: dict[int, int] = {int(emp_id): int(reserved) for emp_id, reserved in reserved_rows}

    entry_map: dict[int, tuple[int, int, list[int]]] = {}
    for emp_id, total_balance, used_delta, raw_years in rows:
        accrued_years = sorted(int(year) for year in raw_years if year is not None) if raw_years else []
        entry_map[int(emp_id)] = (int(total_balance), -int(used_delta), accrued_years)

    aggregates: dict[int, BalanceAggregate] = {}
    for emp_id in set(entry_map) | set(reserved_map):
        total_balance, used_days, accrued_years = entry_map.get(emp_id, (0, 0, []))
        aggregates[emp_id] = BalanceAggregate(
            total_balance=total_balance,
            reserved_days=reserved_map.get(emp_id, 0),
            used_days=used_days,
            accrued_years=accrued_years,
        )
    return aggregates


def compute_available_balance(aggregate: BalanceAggregate | None) -> int:
    """Вычисляет доступный остаток отпускных дней по агрегату баланса."""
    if aggregate is None:
        return 0
    return aggregate.total_balance - aggregate.reserved_days


def build_balance_summary(employee: Employee, aggregate: BalanceAggregate | None) -> VacationBalanceSummaryResponse:
    """Собирает схему сводки баланса для сотрудника."""
    total_balance = aggregate.total_balance if aggregate is not None else 0
    reserved_days = aggregate.reserved_days if aggregate is not None else 0
    used_days = aggregate.used_days if aggregate is not None else 0
    accrued_years = list(aggregate.accrued_years) if aggregate is not None else []
    return VacationBalanceSummaryResponse(
        employee_id=employee.id,
        employee_full_name=employee.full_name,
        is_active=employee.is_active,
        annual_vacation_days=employee.annual_vacation_days,
        total_balance=total_balance,
        reserved_days=reserved_days,
        available_balance=compute_available_balance(aggregate),
        used_days=used_days,
        accrued_years=accrued_years,
    )


async def _lock_active_employee_for_balance(db: AsyncSession, employee_id: int) -> Employee:
    """Блокирует строку активного сотрудника для операций баланса или выбрасывает 404/409."""
    return await lock_active_employee_or_error(
        db,
        employee_id,
        inactive_detail=f"Операции баланса запрещены для архивного сотрудника id={employee_id}",
    )


async def _resolve_balance_author(
    db: AsyncSession,
    author_employee_id: int | None,
    *,
    known_employee: Employee | None = None,
) -> Employee | None:
    """Проверяет существование автора операции баланса (404 при отсутствии)."""
    return await resolve_employee_or_404(
        db,
        author_employee_id,
        known_employee=known_employee,
        not_found_detail=(f"Автор операции с id={author_employee_id} не найден" if author_employee_id is not None else None),
    )


def record_request_balance_entry(
    db: AsyncSession,
    *,
    employee_id: int,
    vacation_request_id: int,
    entry_type: Literal[BalanceEntryType.VACATION_DEDUCTION, BalanceEntryType.VACATION_REFUND],
    vacation_days: int,
    comment: str | None,
    created_by_employee_id: int | None,
) -> VacationBalanceEntry:
    """Добавляет в текущую транзакцию запись списания или возврата дней по заявке на отпуск."""
    days_delta = -vacation_days if entry_type == BalanceEntryType.VACATION_DEDUCTION else vacation_days
    entry = VacationBalanceEntry(
        employee_id=employee_id,
        entry_type=entry_type,
        days_delta=days_delta,
        accrual_year=None,
        vacation_request_id=vacation_request_id,
        comment=comment,
        created_by_employee_id=created_by_employee_id,
    )
    db.add(entry)
    return entry


def build_entry_response(
    entry: VacationBalanceEntry,
    author_full_name: str | None,
) -> VacationBalanceEntryResponse:
    """Собирает схему ответа операции баланса."""
    return VacationBalanceEntryResponse(
        id=entry.id,
        employee_id=entry.employee_id,
        entry_type=entry.entry_type,
        days_delta=entry.days_delta,
        accrual_year=entry.accrual_year,
        vacation_request_id=entry.vacation_request_id,
        comment=entry.comment,
        created_by_employee_id=entry.created_by_employee_id,
        created_by_employee_full_name=author_full_name,
        created_at=entry.created_at,
    )


async def create_spot_annual_accrual(
    db: AsyncSession,
    employee_id: int,
    payload: VacationBalanceAccrualCreate,
) -> VacationBalanceEntryResponse:
    """Начисляет годовую норму отпуска сотруднику за указанный год под блокировкой строки."""
    employee = await _lock_active_employee_for_balance(db, employee_id)
    author = await _resolve_balance_author(
        db,
        payload.created_by_employee_id,
        known_employee=employee,
    )

    existing_stmt = select(VacationBalanceEntry.id).where(
        VacationBalanceEntry.employee_id == employee.id,
        VacationBalanceEntry.entry_type == BalanceEntryType.ANNUAL_ACCRUAL,
        VacationBalanceEntry.accrual_year == payload.year,
    )
    if (await db.execute(existing_stmt.limit(1))).scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Годовое начисление за {payload.year} год для сотрудника id={employee_id} уже выполнено",
        )

    entry = VacationBalanceEntry(
        employee_id=employee.id,
        entry_type=BalanceEntryType.ANNUAL_ACCRUAL,
        days_delta=employee.annual_vacation_days,
        accrual_year=payload.year,
        comment=payload.comment,
        created_by_employee_id=payload.created_by_employee_id,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return build_entry_response(entry, author.full_name if author is not None else None)


async def create_manual_adjustment(
    db: AsyncSession,
    employee_id: int,
    payload: VacationBalanceAdjustmentCreate,
) -> VacationBalanceEntryResponse:
    """Создаёт ручную корректировку баланса под блокировкой строки сотрудника."""
    employee = await _lock_active_employee_for_balance(db, employee_id)
    author = await _resolve_balance_author(
        db,
        payload.created_by_employee_id,
        known_employee=employee,
    )

    if payload.days_delta < 0:
        aggregate = (await get_balance_aggregates(db, (employee.id,))).get(employee.id)
        available_balance = compute_available_balance(aggregate)
        if available_balance + payload.days_delta < 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Недостаточно доступных дней отпуска (доступно {available_balance}, "
                    f"запрошено списание {-payload.days_delta})"
                ),
            )

    entry = VacationBalanceEntry(
        employee_id=employee.id,
        entry_type=BalanceEntryType.MANUAL_ADJUSTMENT,
        days_delta=payload.days_delta,
        accrual_year=None,
        comment=payload.comment,
        created_by_employee_id=payload.created_by_employee_id,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return build_entry_response(entry, author.full_name if author is not None else None)


async def list_balance_entries(
    db: AsyncSession,
    employee_id: int,
    *,
    entry_type: BalanceEntryType | None,
    limit: int,
    offset: int,
) -> VacationBalanceEntryListResponse:
    """Возвращает пагинированную историю операций баланса сотрудника."""
    conditions: list[ColumnElement[bool]] = [VacationBalanceEntry.employee_id == employee_id]
    if entry_type is not None:
        conditions.append(VacationBalanceEntry.entry_type == entry_type)

    total_stmt = select(func.count(VacationBalanceEntry.id)).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    items_stmt = (
        select(VacationBalanceEntry, Employee)
        .outerjoin(Employee, Employee.id == VacationBalanceEntry.created_by_employee_id)
        .where(*conditions)
        .order_by(VacationBalanceEntry.created_at.desc(), VacationBalanceEntry.id.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(items_stmt)).all()
    items = [build_entry_response(entry, author.full_name if author is not None else None) for entry, author in rows]
    return VacationBalanceEntryListResponse(items=items, total=total, limit=limit, offset=offset)


async def accrue_year_for_active_employees(
    db: AsyncSession,
    payload: VacationBalanceAccrualCreate,
) -> VacationBalanceAccrueYearResponse:
    """Массово начисляет годовую норму активным сотрудникам в детерминированном порядке id ASC."""
    await _resolve_balance_author(db, payload.created_by_employee_id)

    employees_stmt = select(Employee).where(Employee.is_active.is_(True)).order_by(Employee.id.asc()).with_for_update()
    employees = (await db.execute(employees_stmt)).scalars().all()

    existing_ids: set[int] = set()
    if employees:
        employee_ids = [emp.id for emp in employees]
        existing_stmt = select(VacationBalanceEntry.employee_id).where(
            VacationBalanceEntry.employee_id.in_(employee_ids),
            VacationBalanceEntry.entry_type == BalanceEntryType.ANNUAL_ACCRUAL,
            VacationBalanceEntry.accrual_year == payload.year,
        )
        existing_ids = set((await db.execute(existing_stmt)).scalars().all())

    accrued_employee_ids: list[int] = []
    skipped_employee_ids: list[int] = []
    new_entries: list[VacationBalanceEntry] = []

    for emp in employees:
        if emp.id in existing_ids:
            skipped_employee_ids.append(emp.id)
            continue
        accrued_employee_ids.append(emp.id)
        new_entries.append(
            VacationBalanceEntry(
                employee_id=emp.id,
                entry_type=BalanceEntryType.ANNUAL_ACCRUAL,
                days_delta=emp.annual_vacation_days,
                accrual_year=payload.year,
                comment=payload.comment,
                created_by_employee_id=payload.created_by_employee_id,
            )
        )

    if new_entries:
        db.add_all(new_entries)
    await db.commit()

    return VacationBalanceAccrueYearResponse(
        year=payload.year,
        accrued_count=len(accrued_employee_ids),
        skipped_count=len(skipped_employee_ids),
        accrued_employee_ids=accrued_employee_ids,
        skipped_employee_ids=skipped_employee_ids,
    )


async def list_vacation_balances(
    db: AsyncSession,
    *,
    conditions: Sequence[ColumnElement[bool]],
    order_by: Sequence[ColumnElement[str] | ColumnElement[int]],
    limit: int,
    offset: int,
) -> VacationBalanceListResponse:
    """Возвращает пагинированный список сводок балансов с пакетным агрегированием без N+1."""
    total_stmt = select(func.count(Employee.id)).where(*conditions)
    total = int((await db.execute(total_stmt)).scalar_one())

    employees_stmt = select(Employee).where(*conditions).order_by(*order_by).limit(limit).offset(offset)
    employees = (await db.execute(employees_stmt)).scalars().all()
    aggregates = await get_balance_aggregates(db, [emp.id for emp in employees])

    items = [build_balance_summary(emp, aggregates.get(emp.id)) for emp in employees]
    return VacationBalanceListResponse(items=items, total=total, limit=limit, offset=offset)

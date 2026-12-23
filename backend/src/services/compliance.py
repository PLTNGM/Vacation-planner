from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import date

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.calendar import CalendarDay, CalendarYear, DayType
from src.models.employee import Employee
from src.models.planning_campaign import PlanningCampaign
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.schemas.compliance import ComplianceCheckResponse, EmployeeComplianceResponse
from src.schemas.vacations import VacationPeriodInput
from src.services.collisions import count_working_days
from src.services.employees import get_employee_or_404
from src.services.vacations import calculate_vacations

MIN_CONTINUOUS_VACATION_DAYS = 14
ACTIVE_COMPLIANCE_STATUSES: tuple[VacationRequestStatus, ...] = (
    VacationRequestStatus.PENDING,
    VacationRequestStatus.REVISION,
    VacationRequestStatus.APPROVED,
)


@dataclass(frozen=True, slots=True)
class VirtualVacationRequest:
    """Виртуальная (не сохранённая в БД) заявка на отпуск для предпросмотра правил ТК РФ / ЛНД."""

    start_date: date
    end_date: date
    status: VacationRequestStatus = VacationRequestStatus.PENDING
    request_id: int | None = None
    vacation_days: int | None = None
    unverified_years: tuple[int, ...] | None = None


@dataclass(frozen=True, slots=True)
class _CompliancePeriod:
    request_id: int | None
    employee_id: int
    start_date: date
    end_date: date
    vacation_days: int
    unverified_years: tuple[int, ...]


async def _load_calendar_exceptions(
    db: AsyncSession,
    intervals: Sequence[tuple[date, date]],
) -> dict[date, DayType]:
    """Загружает исключения производственного календаря, попадающие в переданные интервалы."""
    if not intervals:
        return {}
    filters = or_(*(CalendarDay.day_date.between(start, end) for start, end in intervals))
    rows = await db.execute(select(CalendarDay.day_date, CalendarDay.day_type).where(filters))
    return {day_date: day_type for day_date, day_type in rows.all()}


async def _resolve_virtual_periods(
    db: AsyncSession,
    virtual_requests_by_employee: Mapping[int, Sequence[VirtualVacationRequest]],
    allowed_statuses: set[VacationRequestStatus],
) -> dict[int, list[_CompliancePeriod]]:
    """Преобразует виртуальные заявки в нормализованный вид, при необходимости довычисляя дни через календарь."""
    pending_calc_items: list[tuple[int, VirtualVacationRequest]] = []
    resolved: dict[int, list[_CompliancePeriod]] = {}

    for employee_id, items in virtual_requests_by_employee.items():
        for item in items:
            if item.status not in allowed_statuses:
                continue
            if item.vacation_days is not None and item.unverified_years is not None:
                resolved.setdefault(employee_id, []).append(
                    _CompliancePeriod(
                        request_id=item.request_id,
                        employee_id=employee_id,
                        start_date=item.start_date,
                        end_date=item.end_date,
                        vacation_days=item.vacation_days,
                        unverified_years=item.unverified_years,
                    )
                )
            else:
                pending_calc_items.append((employee_id, item))

    if pending_calc_items:
        calc = await calculate_vacations(
            db,
            [VacationPeriodInput(start_date=item.start_date, end_date=item.end_date) for _, item in pending_calc_items],
        )
        unverified_set = set(calc.unverified_years)
        for (employee_id, item), calc_period in zip(pending_calc_items, calc.periods, strict=True):
            touched_years = range(item.start_date.year, item.end_date.year + 1)
            item_unverified = (
                item.unverified_years
                if item.unverified_years is not None
                else tuple(sorted(year for year in touched_years if year in unverified_set))
            )
            resolved.setdefault(employee_id, []).append(
                _CompliancePeriod(
                    request_id=item.request_id,
                    employee_id=employee_id,
                    start_date=item.start_date,
                    end_date=item.end_date,
                    vacation_days=item.vacation_days if item.vacation_days is not None else calc_period.vacation_days,
                    unverified_years=item_unverified,
                )
            )

    return resolved


def _check_tk_125(
    employee: Employee,
    year: int,
    periods: Sequence[_CompliancePeriod],
    *,
    required_min_days: int = MIN_CONTINUOUS_VACATION_DAYS,
) -> ComplianceCheckResponse:
    """Проверяет правило ст. 125 ТК РФ о наличии части отпуска не менее заданного порога дней."""
    if employee.annual_vacation_days < required_min_days:
        return ComplianceCheckResponse(
            code="tk_125_min_14_days",
            status="not_applicable",
            severity="info",
            message=(
                f"Правило не применимо: годовая норма отпуска ({employee.annual_vacation_days} дн.) "
                f"меньше {required_min_days} дней"
            ),
            details={
                "annual_vacation_days": employee.annual_vacation_days,
                "required_min_days": required_min_days,
            },
        )

    matching_periods = [
        period for period in periods if period.start_date.year == year and period.vacation_days >= required_min_days
    ]
    matching_request_ids = sorted({period.request_id for period in matching_periods if period.request_id is not None})
    tk_125_ok = len(matching_periods) > 0
    return ComplianceCheckResponse(
        code="tk_125_min_14_days",
        status="ok" if tk_125_ok else "violation",
        severity="warning",
        message=(
            f"Соблюдено требование ст. 125 ТК РФ: есть часть отпуска длительностью не менее {required_min_days} дней"
            if tk_125_ok
            else (
                "Нарушение ст. 125 ТК РФ: отсутствует часть отпуска, начинающаяся в году, "
                f"длительностью не менее {required_min_days} дней"
            )
        ),
        details={
            "annual_vacation_days": employee.annual_vacation_days,
            "required_min_days": required_min_days,
            "matching_request_ids": matching_request_ids,
        },
    )


def _check_annual_quota(employee: Employee, planned_days_in_year: int) -> ComplianceCheckResponse:
    """Проверяет полноту распределения годовой нормы отпускных дней в выбранном году."""
    remaining_to_plan = max(0, employee.annual_vacation_days - planned_days_in_year)
    quota_ok = planned_days_in_year >= employee.annual_vacation_days
    return ComplianceCheckResponse(
        code="annual_quota_distribution",
        status="ok" if quota_ok else "violation",
        severity="warning",
        message=(
            "Годовая норма отпуска распределена полностью"
            if quota_ok
            else f"Не распределена годовая норма отпуска: осталось запланировать {remaining_to_plan} дн."
        ),
        details={
            "annual_vacation_days": employee.annual_vacation_days,
            "planned_vacation_days_in_year": planned_days_in_year,
            "remaining_to_plan": remaining_to_plan,
        },
    )


def _check_non_working_days_only(
    periods: Sequence[_CompliancePeriod],
    exceptions_by_date: Mapping[date, DayType],
) -> ComplianceCheckResponse:
    """Проверяет отсутствие заявок, целиком приходящихся на нерабочие дни."""
    zero_working_periods = [
        period for period in periods if count_working_days(period.start_date, period.end_date, exceptions_by_date) == 0
    ]
    request_ids = sorted({period.request_id for period in zero_working_periods if period.request_id is not None})
    details: dict[str, object] = {"request_ids": request_ids}
    if any(period.request_id is None for period in zero_working_periods):
        details["includes_virtual_request"] = True

    return ComplianceCheckResponse(
        code="non_working_days_only",
        status="violation" if zero_working_periods else "ok",
        severity="warning",
        message=(
            "Обнаружены заявки на отпуск без единого рабочего дня"
            if zero_working_periods
            else "Все заявки на отпуск в году содержат рабочие дни"
        ),
        details=details,
    )


def _check_unverified_calendar_years(
    year: int,
    periods: Sequence[_CompliancePeriod],
    verified_years: set[int],
) -> ComplianceCheckResponse:
    """Проверяет наличие неподтверждённых ревизий производственного календаря среди заявок за год."""
    unverified_year_set: set[int] = set()
    unverified_request_ids: set[int] = set()
    has_virtual_unverified = False
    year_is_verified = year in verified_years

    if periods:
        for period in periods:
            period_unverified = set(period.unverified_years)
            if not year_is_verified:
                period_unverified.add(year)
            if period_unverified:
                unverified_year_set.update(period_unverified)
                if period.request_id is not None:
                    unverified_request_ids.add(period.request_id)
                else:
                    has_virtual_unverified = True

    sorted_unverified_years = sorted(unverified_year_set)
    details: dict[str, object] = {
        "unverified_years": sorted_unverified_years,
        "request_ids": sorted(unverified_request_ids),
    }
    if has_virtual_unverified:
        details["includes_virtual_request"] = True

    return ComplianceCheckResponse(
        code="unverified_calendar_years",
        status="violation" if sorted_unverified_years else "ok",
        severity="info",
        message=(
            "Задействованы годы без подтверждённой ревизии производственного календаря: "
            f"{', '.join(map(str, sorted_unverified_years))}"
            if sorted_unverified_years
            else "Ревизии производственного календаря по всем заявкам подтверждены"
        ),
        details=details,
    )


def _check_max_vacation_periods(
    campaign: PlanningCampaign,
    periods: Sequence[_CompliancePeriod],
) -> ComplianceCheckResponse:
    """Проверяет соблюдение рекомендованного максимума заявок на отпуск за год кампании."""
    actual_periods = len(periods)
    max_periods = campaign.max_periods
    request_ids = sorted({period.request_id for period in periods if period.request_id is not None})
    details: dict[str, object] = {
        "max_periods": max_periods,
        "actual_periods": actual_periods,
        "request_ids": request_ids,
    }
    if any(period.request_id is None for period in periods):
        details["includes_virtual_request"] = True

    within_limit = actual_periods <= max_periods
    return ComplianceCheckResponse(
        code="max_vacation_periods",
        status="ok" if within_limit else "violation",
        severity="warning",
        message=(
            f"Число заявок на отпуск за год ({actual_periods}) не превышает рекомендуемый максимум ({max_periods})"
            if within_limit
            else f"Превышен рекомендуемый максимум заявок на отпуск за год: {actual_periods} из {max_periods}"
        ),
        details=details,
    )


def _build_employee_year_compliance(
    employee: Employee,
    year: int,
    periods: Sequence[_CompliancePeriod],
    planned_days_in_year: int,
    exceptions_by_date: Mapping[date, DayType],
    verified_years: set[int],
    campaign: PlanningCampaign | None = None,
) -> EmployeeComplianceResponse:
    """Формирует ответ диагностического аудита правил ТК РФ / ЛНД для сотрудника за один год."""
    required_min_days = campaign.min_continuous_days if campaign is not None else MIN_CONTINUOUS_VACATION_DAYS
    checks = [
        _check_tk_125(employee, year, periods, required_min_days=required_min_days),
        _check_annual_quota(employee, planned_days_in_year),
        _check_non_working_days_only(periods, exceptions_by_date),
        _check_unverified_calendar_years(year, periods, verified_years),
    ]
    if campaign is not None:
        checks.append(_check_max_vacation_periods(campaign, periods))
    return EmployeeComplianceResponse(
        employee_id=employee.id,
        full_name=employee.full_name,
        is_active=employee.is_active,
        year=year,
        annual_vacation_days=employee.annual_vacation_days,
        planned_vacation_days_in_year=planned_days_in_year,
        has_violations=any(check.status == "violation" for check in checks),
        checks=checks,
    )


async def _evaluate_compliance_batch(
    db: AsyncSession,
    employees: Sequence[Employee],
    *,
    years: Sequence[int],
    statuses: Sequence[VacationRequestStatus] = ACTIVE_COMPLIANCE_STATUSES,
    exclude_request_ids: Collection[int] = (),
    virtual_requests_by_employee: Mapping[int, Sequence[VirtualVacationRequest]] | None = None,
) -> dict[tuple[int, int], EmployeeComplianceResponse]:
    """Пакетно рассчитывает аудит правил ТК РФ и ЛНД для набора сотрудников и календарных лет."""
    unique_years = list(dict.fromkeys(years))
    if not employees or not unique_years:
        return {}

    normalized_statuses = tuple(dict.fromkeys(statuses))
    allowed_status_set = set(normalized_statuses)
    employee_ids = [employee.id for employee in employees]

    periods_by_employee: dict[int, list[_CompliancePeriod]] = {emp_id: [] for emp_id in employee_ids}
    if normalized_statuses:
        year_filters = or_(
            *(
                (VacationRequestPeriod.start_date <= date(target_year, 12, 31))
                & (VacationRequestPeriod.end_date >= date(target_year, 1, 1))
                for target_year in unique_years
            )
        )
        stmt = (
            select(VacationRequest.id, VacationRequest.employee_id, VacationRequestPeriod)
            .join(VacationRequestPeriod, VacationRequestPeriod.request_id == VacationRequest.id)
            .where(
                VacationRequest.employee_id.in_(employee_ids),
                VacationRequest.status.in_(normalized_statuses),
                year_filters,
            )
        )
        if exclude_request_ids:
            stmt = stmt.where(VacationRequest.id.not_in(exclude_request_ids))
        period_rows = (await db.execute(stmt)).all()
        for request_id, employee_id, db_period in period_rows:
            periods_by_employee[employee_id].append(
                _CompliancePeriod(
                    request_id=request_id,
                    employee_id=employee_id,
                    start_date=db_period.start_date,
                    end_date=db_period.end_date,
                    vacation_days=db_period.vacation_days,
                    unverified_years=tuple(db_period.unverified_years),
                )
            )

    if virtual_requests_by_employee:
        resolved_virtual = await _resolve_virtual_periods(db, virtual_requests_by_employee, allowed_status_set)
        for employee_id, virtual_periods in resolved_virtual.items():
            if employee_id in periods_by_employee:
                periods_by_employee[employee_id].extend(virtual_periods)

    # Собираем пересечения заявок с каждым годом для расчёта списываемых дней через calculate_vacations
    periods_by_emp_year: dict[tuple[int, int], list[_CompliancePeriod]] = {}
    clipped_inputs: list[VacationPeriodInput] = []
    clipped_keys: list[tuple[int, int]] = []
    all_full_intervals: list[tuple[date, date]] = []

    for emp in employees:
        emp_periods = periods_by_employee[emp.id]
        for period in emp_periods:
            all_full_intervals.append((period.start_date, period.end_date))
        for target_year in unique_years:
            year_start = date(target_year, 1, 1)
            year_end = date(target_year, 12, 31)
            matching_for_year: list[_CompliancePeriod] = []
            for period in emp_periods:
                if period.start_date <= year_end and period.end_date >= year_start:
                    matching_for_year.append(period)
                    clipped_inputs.append(
                        VacationPeriodInput(
                            start_date=max(period.start_date, year_start),
                            end_date=min(period.end_date, year_end),
                        )
                    )
                    clipped_keys.append((emp.id, target_year))
            periods_by_emp_year[(emp.id, target_year)] = matching_for_year

    planned_days_map: dict[tuple[int, int], int] = {(emp.id, y): 0 for emp in employees for y in unique_years}
    if clipped_inputs:
        calc_response = await calculate_vacations(db, clipped_inputs)
        for key, calc_period in zip(clipped_keys, calc_response.periods, strict=True):
            planned_days_map[key] += calc_period.vacation_days

    exceptions_by_date = await _load_calendar_exceptions(db, all_full_intervals)

    verified_year_rows = await db.execute(select(CalendarYear.year).where(CalendarYear.year.in_(unique_years)))
    verified_years = set(verified_year_rows.scalars().all())

    campaign_rows = (await db.execute(select(PlanningCampaign).where(PlanningCampaign.year.in_(unique_years)))).scalars().all()
    campaigns_by_year = {campaign.year: campaign for campaign in campaign_rows}

    results: dict[tuple[int, int], EmployeeComplianceResponse] = {}
    for emp in employees:
        for target_year in unique_years:
            key = (emp.id, target_year)
            results[key] = _build_employee_year_compliance(
                employee=emp,
                year=target_year,
                periods=periods_by_emp_year[key],
                planned_days_in_year=planned_days_map[key],
                exceptions_by_date=exceptions_by_date,
                verified_years=verified_years,
                campaign=campaigns_by_year.get(target_year),
            )
    return results


async def evaluate_employee_compliance(
    db: AsyncSession,
    employee: Employee,
    *,
    years: Sequence[int],
    statuses: Sequence[VacationRequestStatus] = ACTIVE_COMPLIANCE_STATUSES,
    exclude_request_ids: Collection[int] = (),
    virtual_requests: Sequence[VirtualVacationRequest] = (),
) -> list[EmployeeComplianceResponse]:
    """Рассчитывает диагностику правил ТК РФ / ЛНД для одного сотрудника по списку уникальных лет."""
    unique_years = list(dict.fromkeys(years))
    virtual_map = {employee.id: virtual_requests} if virtual_requests else None
    batch = await _evaluate_compliance_batch(
        db,
        (employee,),
        years=unique_years,
        statuses=statuses,
        exclude_request_ids=exclude_request_ids,
        virtual_requests_by_employee=virtual_map,
    )
    return [batch[(employee.id, target_year)] for target_year in unique_years]


async def evaluate_employees_compliance(
    db: AsyncSession,
    employees: Sequence[Employee],
    *,
    year: int,
    statuses: Sequence[VacationRequestStatus] = ACTIVE_COMPLIANCE_STATUSES,
) -> dict[int, EmployeeComplianceResponse]:
    """Пакетно рассчитывает диагностику правил ТК РФ / ЛНД для списка сотрудников за один год."""
    batch = await _evaluate_compliance_batch(
        db,
        employees,
        years=(year,),
        statuses=statuses,
    )
    return {employee.id: batch[(employee.id, year)] for employee in employees}


async def get_employee_compliance(
    db: AsyncSession,
    employee_id: int,
    *,
    year: int,
    statuses: Sequence[VacationRequestStatus] = ACTIVE_COMPLIANCE_STATUSES,
    exclude_request_ids: Collection[int] = (),
    virtual_requests: Sequence[VirtualVacationRequest] = (),
) -> EmployeeComplianceResponse:
    """Возвращает диагностику правил ТК РФ / ЛНД сотрудника по ID за год (404 при отсутствии)."""
    employee = await get_employee_or_404(db, employee_id)
    results = await evaluate_employee_compliance(
        db,
        employee,
        years=(year,),
        statuses=statuses,
        exclude_request_ids=exclude_request_ids,
        virtual_requests=virtual_requests,
    )
    return results[0]

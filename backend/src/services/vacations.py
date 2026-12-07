from bisect import bisect_left, bisect_right
from collections.abc import Sequence

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.calendar import CalendarDay, CalendarYear, DayType
from src.schemas.vacations import (
    VacationCalculateResponse,
    VacationPeriodInput,
    VacationPeriodResult,
    VacationTotals,
)


async def calculate_vacations(
    db: AsyncSession,
    periods: Sequence[VacationPeriodInput],
) -> VacationCalculateResponse:
    """Рассчитывает списываемые дни отпуска и определяет неподтверждённые годы."""
    if not periods:
        return VacationCalculateResponse(
            periods=[],
            total=VacationTotals(calendar_days=0, vacation_days=0, excluded_holidays=0),
            unverified_years=[],
        )

    touched_years = {year for period in periods for year in range(period.start_date.year, period.end_date.year + 1)}

    year_rows = await db.execute(select(CalendarYear.year).where(CalendarYear.year.in_(touched_years)))
    verified_years = set(year_rows.scalars().all())
    unverified_years = sorted(touched_years - verified_years)

    period_filters = or_(*(CalendarDay.day_date.between(period.start_date, period.end_date) for period in periods))
    holiday_rows = await db.execute(
        select(CalendarDay.day_date).where(
            period_filters,
            CalendarDay.day_type == DayType.HOLIDAY,
        )
    )
    sorted_holidays = sorted(holiday_rows.scalars().all())

    results: list[VacationPeriodResult] = []
    total_calendar_days = 0
    total_vacation_days = 0
    total_excluded_holidays = 0

    for period in periods:
        calendar_days = period.calendar_days
        excluded_holidays = bisect_right(sorted_holidays, period.end_date) - bisect_left(sorted_holidays, period.start_date)
        vacation_days = calendar_days - excluded_holidays
        results.append(
            VacationPeriodResult(
                start_date=period.start_date,
                end_date=period.end_date,
                calendar_days=calendar_days,
                vacation_days=vacation_days,
                excluded_holidays=excluded_holidays,
            )
        )
        total_calendar_days += calendar_days
        total_vacation_days += vacation_days
        total_excluded_holidays += excluded_holidays

    return VacationCalculateResponse(
        periods=results,
        total=VacationTotals(
            calendar_days=total_calendar_days,
            vacation_days=total_vacation_days,
            excluded_holidays=total_excluded_holidays,
        ),
        unverified_years=unverified_years,
    )

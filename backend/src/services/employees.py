from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.employee import Employee
from src.routers._helpers import escape_like_pattern
from src.schemas.common import EntityStatusFilter

EMPLOYEE_ORDER_BY = (
    Employee.last_name.asc(),
    Employee.first_name.asc(),
    func.coalesce(Employee.middle_name, "").asc(),
    Employee.id.asc(),
)


def normalize_department_filter(department: str | None) -> str | None:
    """Нормализует фильтр подразделения (обрезает пробелы; пустая строка -> None)."""
    if department is None:
        return None
    normalized = department.strip()
    return normalized or None


def build_department_filter_condition(department: str | None) -> ColumnElement[bool] | None:
    """Строит регистронезависимое SQL-условие равенства подразделения или возвращает None."""
    normalized = normalize_department_filter(department)
    if normalized is None:
        return None
    return func.lower(Employee.department) == normalized.lower()


def build_employee_filter_conditions(
    status_filter: EntityStatusFilter,
    q: str | None,
    *,
    department: str | None = None,
    hr_search_employee_id: int | None = None,
    restrict_hr_search: bool = False,
) -> list[ColumnElement[bool]]:
    """Формирует SQL-условия фильтрации сотрудников по статусу активности, подразделению и строке поиска q."""
    conditions: list[ColumnElement[bool]] = []
    if status_filter == "active":
        conditions.append(Employee.is_active.is_(True))
    elif status_filter == "archived":
        conditions.append(Employee.is_active.is_(False))

    department_condition = build_department_filter_condition(department)
    if department_condition is not None:
        conditions.append(department_condition)

    if q is not None:
        normalized_q = q.strip()
        if normalized_q:
            pattern = f"%{escape_like_pattern(normalized_q)}%"
            full_name_expr = func.concat_ws(" ", Employee.last_name, Employee.first_name, Employee.middle_name)
            search_clauses: list[ColumnElement[bool]] = [
                Employee.last_name.ilike(pattern, escape="\\"),
                Employee.first_name.ilike(pattern, escape="\\"),
                Employee.middle_name.ilike(pattern, escape="\\"),
                Employee.department.ilike(pattern, escape="\\"),
                Employee.position.ilike(pattern, escape="\\"),
                full_name_expr.ilike(pattern, escape="\\"),
            ]
            if restrict_hr_search:
                if hr_search_employee_id is not None:
                    search_clauses.append(
                        (Employee.id == hr_search_employee_id)
                        & or_(
                            Employee.email.ilike(pattern, escape="\\"),
                            Employee.tab_number.ilike(pattern, escape="\\"),
                        )
                    )
            else:
                search_clauses.extend(
                    (
                        Employee.email.ilike(pattern, escape="\\"),
                        Employee.tab_number.ilike(pattern, escape="\\"),
                    )
                )
            conditions.append(or_(*search_clauses))
    return conditions


async def get_employee_or_404(
    db: AsyncSession,
    employee_id: int,
    *,
    not_found_detail: str | None = None,
) -> Employee:
    """Возвращает сотрудника по ID или выбрасывает 404 Not Found."""
    employee = await db.get(Employee, employee_id)
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=not_found_detail or f"Сотрудник с id={employee_id} не найден",
        )
    return employee


async def resolve_employee_or_404(
    db: AsyncSession,
    employee_id: int | None,
    *,
    known_employee: Employee | None = None,
    not_found_detail: str | None = None,
) -> Employee | None:
    """Проверяет существование опционального сотрудника по ID (404 при отсутствии)."""
    if employee_id is None:
        return None
    if known_employee is not None and known_employee.id == employee_id:
        return known_employee
    return await get_employee_or_404(db, employee_id, not_found_detail=not_found_detail)


async def lock_employee_or_404(db: AsyncSession, employee_id: int) -> Employee:
    """Блокирует строку сотрудника (FOR UPDATE) или выбрасывает 404 Not Found."""
    stmt = select(Employee).where(Employee.id == employee_id).with_for_update()
    employee = (await db.execute(stmt)).scalar_one_or_none()
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Сотрудник с id={employee_id} не найден",
        )
    return employee


async def lock_active_employee_or_error(
    db: AsyncSession,
    employee_id: int,
    *,
    inactive_detail: str | None = None,
) -> Employee:
    """Блокирует строку активного сотрудника (FOR UPDATE); выбрасывает 404 или 409."""
    employee = await lock_employee_or_404(db, employee_id)
    if not employee.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=inactive_detail or f"Операция запрещена для архивного сотрудника id={employee_id}",
        )
    return employee

from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.models.department import Department
from src.models.employee import Employee
from src.schemas.common import EntityStatusFilter
from src.schemas.department import DepartmentResponse
from src.schemas.errors import validation_error_item


async def get_department_or_404(
    db: AsyncSession,
    department_id: int,
    *,
    for_update: bool = False,
) -> Department:
    """Возвращает подразделение по ID (опционально с блокировкой FOR UPDATE) или 404 Not Found."""
    if for_update:
        stmt = select(Department).where(Department.id == department_id).with_for_update()
        department = (await db.execute(stmt)).scalar_one_or_none()
    else:
        department = await db.get(Department, department_id)
    if department is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Подразделение с id={department_id} не найдено",
        )
    return department


async def get_department_counts(db: AsyncSession, department_id: int) -> tuple[int, int]:
    """Возвращает пару (employees_count, children_count) для подразделения с учётом архивных записей."""
    employees_count = int(
        (await db.execute(select(func.count(Employee.id)).where(Employee.department_id == department_id))).scalar_one()
    )
    children_count = int(
        (await db.execute(select(func.count(Department.id)).where(Department.parent_id == department_id))).scalar_one()
    )
    return employees_count, children_count


async def build_department_response(db: AsyncSession, department: Department) -> DepartmentResponse:
    """Собирает ответ API для одного подразделения вместе со счётчиками."""
    employees_count, children_count = await get_department_counts(db, department.id)
    return DepartmentResponse(
        id=department.id,
        name=department.name,
        parent_id=department.parent_id,
        is_active=department.is_active,
        employees_count=employees_count,
        children_count=children_count,
        created_at=department.created_at,
        updated_at=department.updated_at,
    )


async def list_departments_with_counts(
    db: AsyncSession,
    status_filter: EntityStatusFilter = "all",
) -> list[DepartmentResponse]:
    """Возвращает список подразделений со счётчиками без N+1, отсортированный по названию и ID."""
    emp_counts = (
        select(Employee.department_id.label("dept_id"), func.count(Employee.id).label("cnt"))
        .where(Employee.department_id.is_not(None))
        .group_by(Employee.department_id)
        .subquery()
    )
    child_alias = aliased(Department)
    child_counts = (
        select(child_alias.parent_id.label("dept_id"), func.count(child_alias.id).label("cnt"))
        .where(child_alias.parent_id.is_not(None))
        .group_by(child_alias.parent_id)
        .subquery()
    )

    stmt = (
        select(
            Department,
            func.coalesce(emp_counts.c.cnt, 0).label("employees_count"),
            func.coalesce(child_counts.c.cnt, 0).label("children_count"),
        )
        .outerjoin(emp_counts, emp_counts.c.dept_id == Department.id)
        .outerjoin(child_counts, child_counts.c.dept_id == Department.id)
    )
    if status_filter == "active":
        stmt = stmt.where(Department.is_active.is_(True))
    elif status_filter == "archived":
        stmt = stmt.where(Department.is_active.is_(False))

    stmt = stmt.order_by(func.lower(Department.name).asc(), Department.id.asc())
    rows = (await db.execute(stmt)).all()
    return [
        DepartmentResponse(
            id=dept.id,
            name=dept.name,
            parent_id=dept.parent_id,
            is_active=dept.is_active,
            employees_count=int(employees_count),
            children_count=int(children_count),
            created_at=dept.created_at,
            updated_at=dept.updated_at,
        )
        for dept, employees_count, children_count in rows
    ]


async def validate_department_parent(
    db: AsyncSession,
    parent_id: int | None,
    *,
    current_department_id: int | None = None,
    previous_parent_id: int | None = None,
) -> Department | None:
    """Проверяет существование родителя, отсутствие циклов и активность нового родителя."""
    if parent_id is None:
        return None

    if current_department_id is not None and parent_id == current_department_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(("body", "parent_id"), "Подразделение не может быть родителем самому себе")],
        )

    parent = await get_department_or_404(db, parent_id)

    if current_department_id is not None:
        base_cte = select(Department.id, Department.parent_id).where(Department.id == parent_id).cte(recursive=True)
        ancestor_alias = aliased(Department)
        ancestors_cte = base_cte.union_all(
            select(ancestor_alias.id, ancestor_alias.parent_id).join(base_cte, ancestor_alias.id == base_cte.c.parent_id)
        )
        cycle_id = (
            await db.execute(select(ancestors_cte.c.id).where(ancestors_cte.c.id == current_department_id).limit(1))
        ).scalar_one_or_none()
        if cycle_id is not None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body", "parent_id"),
                        "Нельзя указать дочернее подразделение в качестве родительского (цикл в иерархии)",
                    )
                ],
            )

    if not parent.is_active and parent_id != previous_parent_id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Нельзя выбрать архивное подразделение {parent.name!r} в качестве родительского",
        )

    return parent


async def sync_employees_department_name(db: AsyncSession, department_id: int, new_name: str) -> None:
    """Синхронизирует денормализованное текстовое поле employees.department для указанного department_id."""
    await db.execute(update(Employee).where(Employee.department_id == department_id).values(department=new_name))


async def get_or_create_department_by_name_with_status(db: AsyncSession, raw_name: str) -> tuple[Department, bool]:
    """Находит подразделение по LOWER(name) (включая архивные) или атомарно создаёт новое, возвращая флаг создания."""
    name = raw_name.strip()
    existing = (await db.execute(select(Department).where(func.lower(Department.name) == name.lower()))).scalar_one_or_none()
    if existing is not None:
        return existing, False

    created = Department(name=name, parent_id=None, is_active=True)
    try:
        async with db.begin_nested():
            db.add(created)
            await db.flush()
    except IntegrityError:
        existing_after_race = (
            await db.execute(select(Department).where(func.lower(Department.name) == name.lower()))
        ).scalar_one_or_none()
        if existing_after_race is not None:
            return existing_after_race, False
        raise
    return created, True


async def get_or_create_department_by_name(db: AsyncSession, raw_name: str) -> Department:
    """Находит подразделение по LOWER(name) (включая архивные) или атомарно создаёт новое активное."""
    department, _ = await get_or_create_department_by_name_with_status(db, raw_name)
    return department


async def resolve_employee_department(
    db: AsyncSession,
    *,
    department_id_provided: bool,
    department_id: int | None,
    department_name_provided: bool,
    department_name: str | None,
) -> tuple[int | None, str | None]:
    """Разрешает пару (department_id, department) для сотрудника с приоритетом department_id."""
    if department_id_provided:
        if department_id is None:
            return None, None
        dept = await get_department_or_404(db, department_id)
        return dept.id, dept.name

    if department_name_provided:
        normalized = department_name.strip() if department_name is not None else None
        if not normalized:
            return None, None
        dept = await get_or_create_department_by_name(db, normalized)
        return dept.id, dept.name

    raise ValueError("Необходимо передать department_id или department")

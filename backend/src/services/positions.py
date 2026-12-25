from fastapi import HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.employee import Employee
from src.models.position import Position
from src.schemas.common import EntityStatusFilter
from src.schemas.position import PositionResponse


async def get_position_or_404(
    db: AsyncSession,
    position_id: int,
    *,
    for_update: bool = False,
) -> Position:
    """Возвращает должность по ID (опционально с блокировкой FOR UPDATE) или 404 Not Found."""
    if for_update:
        stmt = select(Position).where(Position.id == position_id).with_for_update()
        position = (await db.execute(stmt)).scalar_one_or_none()
    else:
        position = await db.get(Position, position_id)
    if position is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Должность с id={position_id} не найдена",
        )
    return position


async def get_position_employees_count(db: AsyncSession, position_id: int) -> int:
    """Возвращает количество всех сотрудников (включая архивных), привязанных к должности."""
    return int((await db.execute(select(func.count(Employee.id)).where(Employee.position_id == position_id))).scalar_one())


async def build_position_response(db: AsyncSession, position: Position) -> PositionResponse:
    """Собирает ответ API для одной должности вместе со счётчиком сотрудников."""
    employees_count = await get_position_employees_count(db, position.id)
    return PositionResponse(
        id=position.id,
        name=position.name,
        is_active=position.is_active,
        employees_count=employees_count,
        created_at=position.created_at,
        updated_at=position.updated_at,
    )


async def list_positions_with_counts(
    db: AsyncSession,
    status_filter: EntityStatusFilter = "all",
) -> list[PositionResponse]:
    """Возвращает список должностей со счётчиками сотрудников без N+1, отсортированный по названию и ID."""
    emp_counts = (
        select(Employee.position_id.label("pos_id"), func.count(Employee.id).label("cnt"))
        .where(Employee.position_id.is_not(None))
        .group_by(Employee.position_id)
        .subquery()
    )

    stmt = select(
        Position,
        func.coalesce(emp_counts.c.cnt, 0).label("employees_count"),
    ).outerjoin(emp_counts, emp_counts.c.pos_id == Position.id)

    if status_filter == "active":
        stmt = stmt.where(Position.is_active.is_(True))
    elif status_filter == "archived":
        stmt = stmt.where(Position.is_active.is_(False))

    stmt = stmt.order_by(func.lower(Position.name).asc(), Position.id.asc())
    rows = (await db.execute(stmt)).all()
    return [
        PositionResponse(
            id=pos.id,
            name=pos.name,
            is_active=pos.is_active,
            employees_count=int(employees_count),
            created_at=pos.created_at,
            updated_at=pos.updated_at,
        )
        for pos, employees_count in rows
    ]


async def sync_employees_position_name(db: AsyncSession, position_id: int, new_name: str) -> None:
    """Синхронизирует денормализованное текстовое поле employees.position для указанного position_id."""
    await db.execute(update(Employee).where(Employee.position_id == position_id).values(position=new_name))


async def get_or_create_position_by_name_with_status(db: AsyncSession, raw_name: str) -> tuple[Position, bool]:
    """Находит должность по LOWER(name) (включая архивные) или атомарно создаёт новую, возвращая флаг создания."""
    name = raw_name.strip()
    existing = (await db.execute(select(Position).where(func.lower(Position.name) == name.lower()))).scalar_one_or_none()
    if existing is not None:
        return existing, False

    created = Position(name=name, is_active=True)
    try:
        async with db.begin_nested():
            db.add(created)
            await db.flush()
    except IntegrityError:
        existing_after_race = (
            await db.execute(select(Position).where(func.lower(Position.name) == name.lower()))
        ).scalar_one_or_none()
        if existing_after_race is not None:
            return existing_after_race, False
        raise
    return created, True


async def get_or_create_position_by_name(db: AsyncSession, raw_name: str) -> Position:
    """Находит должность по LOWER(name) (включая архивные) или атомарно создаёт новую активную."""
    position, _ = await get_or_create_position_by_name_with_status(db, raw_name)
    return position


async def resolve_employee_position(
    db: AsyncSession,
    *,
    position_id_provided: bool,
    position_id: int | None,
    position_name_provided: bool,
    position_name: str | None,
) -> tuple[int | None, str | None]:
    """Разрешает пару (position_id, position) для сотрудника с приоритетом position_id."""
    if position_id_provided:
        if position_id is None:
            return None, None
        pos = await get_position_or_404(db, position_id)
        return pos.id, pos.name

    if position_name_provided:
        normalized = position_name.strip() if position_name is not None else None
        if not normalized:
            return None, None
        pos = await get_or_create_position_by_name(db, normalized)
        return pos.id, pos.name

    raise ValueError("Необходимо передать position_id или position")

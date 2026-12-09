from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.schemas.errors import ValidationErrorItem, validation_error_item
from src.schemas.role import RoleCreate, RoleResponse, RoleUpdate

router = APIRouter(prefix="/api/v1/roles", tags=["roles"])


async def _get_role_or_404(db: AsyncSession, role_id: int) -> Role:
    """Возвращает роль по ID или выбрасывает 404 Not Found."""
    role = await db.get(Role, role_id)
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Роль с id={role_id} не найдена",
        )
    return role


async def _commit_role_or_conflict(db: AsyncSession, role: Role) -> RoleResponse:
    """Фиксирует изменения роли и преобразует конфликт уникальности названия в 409 Conflict."""
    name = role.name
    exclude_id: int | None = role.id
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        stmt = select(Role.id).where(func.lower(Role.name) == name.lower())
        if exclude_id is not None:
            stmt = stmt.where(Role.id != exclude_id)
        conflict_id = (await db.execute(stmt.limit(1))).scalar_one_or_none()
        if conflict_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Роль с названием {name!r} уже существует",
            ) from exc
        raise
    await db.refresh(role)
    return RoleResponse.model_validate(role)


@router.get("", response_model=list[RoleResponse])
async def list_roles(db: Annotated[AsyncSession, Depends(get_db)]) -> list[RoleResponse]:
    """Возвращает список всех ролей справочника, отсортированный по названию и ID."""
    result = await db.execute(select(Role).order_by(func.lower(Role.name).asc(), Role.id.asc()))
    return [RoleResponse.model_validate(item) for item in result.scalars().all()]


@router.get("/{role_id}", response_model=RoleResponse)
async def get_role(
    role_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleResponse:
    """Возвращает карточку функциональной роли по её идентификатору."""
    role = await _get_role_or_404(db, role_id)
    return RoleResponse.model_validate(role)


@router.post("", response_model=RoleResponse, status_code=status.HTTP_201_CREATED)
async def create_role(
    payload: RoleCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleResponse:
    """Создаёт новую функциональную роль в справочнике."""
    role = Role(
        name=payload.name,
        description=payload.description,
        color=payload.color,
    )
    db.add(role)
    return await _commit_role_or_conflict(db, role)


@router.patch("/{role_id}", response_model=RoleResponse)
async def update_role(
    role_id: Annotated[int, Path(ge=1)],
    payload: RoleUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleResponse:
    """Частично обновляет функциональную роль справочника."""
    role = await _get_role_or_404(db, role_id)
    fields = payload.model_fields_set

    errors: list[ValidationErrorItem] = []
    if "name" in fields and payload.name is None:
        errors.append(validation_error_item(("body", "name"), "Поле name не может быть null"))
    if "color" in fields and payload.color is None:
        errors.append(validation_error_item(("body", "color"), "Поле color не может быть null"))
    if errors:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=errors)

    if payload.name is not None:
        role.name = payload.name
    if "description" in fields:
        role.description = payload.description
    if payload.color is not None:
        role.color = payload.color

    return await _commit_role_or_conflict(db, role)


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(
    role_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Физически удаляет функциональную роль из справочника, если она не назначена участникам групп."""
    role = await _get_role_or_404(db, role_id)
    await db.delete(role)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        in_use = (
            await db.execute(select(GroupRoleAssignment.role_id).where(GroupRoleAssignment.role_id == role_id).limit(1))
        ).scalar_one_or_none()
        if in_use is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Нельзя удалить роль с id={role_id}: она назначена участникам контрольных групп",
            ) from exc
        raise

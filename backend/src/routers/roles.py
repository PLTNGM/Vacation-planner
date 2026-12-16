from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.role import Role
from src.routers._helpers import commit_or_conflict, ensure_patch_fields_not_null, get_entity_or_404
from src.schemas.role import RoleCreate, RoleResponse, RoleUpdate

router = APIRouter(prefix="/api/v1/roles", tags=["roles"])


async def _get_role_or_404(db: AsyncSession, role_id: int) -> Role:
    """Возвращает роль по ID или выбрасывает 404 Not Found."""
    return await get_entity_or_404(db, Role, role_id, f"Роль с id={role_id} не найдена")


async def _commit_role_or_conflict(db: AsyncSession, role: Role) -> RoleResponse:
    """Фиксирует изменения роли и преобразует конфликт уникальности названия в 409 Conflict."""
    saved = await commit_or_conflict(
        db,
        role,
        id_column=Role.id,
        unique_column=Role.name,
        unique_value=role.name,
        conflict_detail=f"Роль с названием {role.name!r} уже существует",
    )
    return RoleResponse.model_validate(saved)


@router.get(
    "",
    response_model=list[RoleResponse],
    dependencies=[Depends(get_current_account)],
)
async def list_roles(db: Annotated[AsyncSession, Depends(get_db)]) -> list[RoleResponse]:
    """Возвращает список всех ролей справочника, отсортированный по названию и ID."""
    result = await db.execute(select(Role).order_by(func.lower(Role.name).asc(), Role.id.asc()))
    return [RoleResponse.model_validate(item) for item in result.scalars().all()]


@router.get(
    "/{role_id}",
    response_model=RoleResponse,
    dependencies=[Depends(get_current_account)],
)
async def get_role(
    role_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleResponse:
    """Возвращает карточку функциональной роли по её идентификатору."""
    role = await _get_role_or_404(db, role_id)
    return RoleResponse.model_validate(role)


@router.post(
    "",
    response_model=RoleResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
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


@router.patch(
    "/{role_id}",
    response_model=RoleResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def update_role(
    role_id: Annotated[int, Path(ge=1)],
    payload: RoleUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RoleResponse:
    """Частично обновляет функциональную роль справочника."""
    role = await _get_role_or_404(db, role_id)
    ensure_patch_fields_not_null(payload, ("name", "color"))

    if payload.name is not None:
        role.name = payload.name
    if "description" in payload.model_fields_set:
        role.description = payload.description
    if payload.color is not None:
        role.color = payload.color

    return await _commit_role_or_conflict(db, role)


@router.delete(
    "/{role_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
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

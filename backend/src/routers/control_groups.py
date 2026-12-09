from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.control_group import ControlGroup
from src.schemas.control_group import (
    ControlGroupCreate,
    ControlGroupDetailResponse,
    ControlGroupListItemResponse,
    ControlGroupListResponse,
    ControlGroupResponse,
    ControlGroupUpdate,
    EntityStatusFilter,
)
from src.schemas.errors import validation_error_item

router = APIRouter(prefix="/api/v1/control-groups", tags=["control-groups"])

DEFAULT_PAGE_LIMIT = 50
MAX_PAGE_LIMIT = 200


def _escape_ilike(pattern: str) -> str:
    """Экранирует спецсимволы LIKE/ILIKE (\\, %, _) для безопасного поиска подстроки."""
    return pattern.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def _get_control_group_or_404(db: AsyncSession, group_id: int) -> ControlGroup:
    """Возвращает контрольную группу по ID или выбрасывает 404 Not Found."""
    group = await db.get(ControlGroup, group_id)
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Контрольная группа с id={group_id} не найдена",
        )
    return group


async def _commit_control_group_or_conflict(db: AsyncSession, group: ControlGroup) -> ControlGroupResponse:
    """Фиксирует изменения контрольной группы и преобразует конфликт уникальности имени в 409 Conflict."""
    name = group.name
    exclude_id: int | None = group.id
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        stmt = select(ControlGroup.id).where(func.lower(ControlGroup.name) == name.lower())
        if exclude_id is not None:
            stmt = stmt.where(ControlGroup.id != exclude_id)
        conflict_id = (await db.execute(stmt.limit(1))).scalar_one_or_none()
        if conflict_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Контрольная группа с названием {name!r} уже существует",
            ) from exc
        raise
    await db.refresh(group)
    return ControlGroupResponse.model_validate(group)


@router.get("", response_model=ControlGroupListResponse)
async def list_control_groups(
    db: Annotated[AsyncSession, Depends(get_db)],
    group_status: Annotated[EntityStatusFilter, Query(alias="status")] = "active",
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_LIMIT)] = DEFAULT_PAGE_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ControlGroupListResponse:
    """Возвращает пагинированный список контрольных групп с фильтрацией по статусу и названию."""
    conditions: list[ColumnElement[bool]] = []
    if group_status == "active":
        conditions.append(ControlGroup.is_active.is_(True))
    elif group_status == "archived":
        conditions.append(ControlGroup.is_active.is_(False))

    if q is not None:
        search = q.strip()
        if search:
            conditions.append(ControlGroup.name.ilike(f"%{_escape_ilike(search)}%", escape="\\"))

    total_stmt = select(func.count(ControlGroup.id)).where(*conditions)
    total = (await db.execute(total_stmt)).scalar_one()

    items_stmt = (
        select(ControlGroup)
        .where(*conditions)
        .order_by(func.lower(ControlGroup.name).asc(), ControlGroup.id.asc())
        .limit(limit)
        .offset(offset)
    )
    groups = (await db.execute(items_stmt)).scalars().all()
    items = [
        ControlGroupListItemResponse(
            id=group.id,
            name=group.name,
            description=group.description,
            is_active=group.is_active,
            created_at=group.created_at,
            updated_at=group.updated_at,
            active_members_count=0,
        )
        for group in groups
    ]
    return ControlGroupListResponse(items=items, total=total, limit=limit, offset=offset)


@router.get("/{group_id}", response_model=ControlGroupDetailResponse)
async def get_control_group(
    group_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
    include_archived: Annotated[bool, Query()] = False,
) -> ControlGroupDetailResponse:
    """Возвращает детальную карточку контрольной группы."""
    _ = include_archived
    group = await _get_control_group_or_404(db, group_id)
    return ControlGroupDetailResponse(
        id=group.id,
        name=group.name,
        description=group.description,
        is_active=group.is_active,
        created_at=group.created_at,
        updated_at=group.updated_at,
        members=[],
        role_summary=[],
    )


@router.post("", response_model=ControlGroupResponse, status_code=status.HTTP_201_CREATED)
async def create_control_group(
    payload: ControlGroupCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupResponse:
    """Создаёт новую контрольную группу в справочнике."""
    group = ControlGroup(name=payload.name, description=payload.description)
    db.add(group)
    return await _commit_control_group_or_conflict(db, group)


@router.patch("/{group_id}", response_model=ControlGroupResponse)
async def update_control_group(
    group_id: Annotated[int, Path(ge=1)],
    payload: ControlGroupUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ControlGroupResponse:
    """Частично обновляет или реактивирует контрольную группу."""
    group = await _get_control_group_or_404(db, group_id)
    fields = payload.model_fields_set

    if "name" in fields:
        if payload.name is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[validation_error_item(("body", "name"), "Поле name не может быть null")],
            )
        group.name = payload.name

    if "description" in fields:
        group.description = payload.description

    if "is_active" in fields:
        if payload.is_active is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[validation_error_item(("body", "is_active"), "Поле is_active не может быть null")],
            )
        group.is_active = payload.is_active

    return await _commit_control_group_or_conflict(db, group)


@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def archive_control_group(
    group_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Мягко архивирует контрольную группу (is_active = false), идемпотентно возвращая 204 No Content."""
    group = await _get_control_group_or_404(db, group_id)
    if group.is_active:
        group.is_active = False
        await db.commit()

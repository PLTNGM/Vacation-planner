from collections.abc import Awaitable, Callable, Iterable, Sequence
from typing import Protocol

from fastapi import HTTPException, status
from pydantic import BaseModel
from sqlalchemy import ColumnElement, Row, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from src.db import Base
from src.models.role import Role
from src.schemas.errors import ValidationErrorItem, validation_error_item
from src.schemas.role import RoleBriefResponse


class _HasId(Protocol):
    """Протокол ORM-сущности с целочисленным идентификатором."""

    id: int


def escape_like_pattern(value: str) -> str:
    """Экранирует спецсимволы LIKE/ILIKE (\\, %, _) для безопасного поиска подстроки."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def get_entity_or_404[ModelT: Base](
    db: AsyncSession,
    model: type[ModelT],
    entity_id: int,
    not_found_detail: str,
) -> ModelT:
    """Возвращает ORM-сущность по первичному ключу или выбрасывает 404 Not Found."""
    entity = await db.get(model, entity_id)
    if entity is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=not_found_detail,
        )
    return entity


async def commit_or_conflict[ModelT: Base](
    db: AsyncSession,
    entity: ModelT,
    *,
    id_column: InstrumentedAttribute[int],
    unique_column: InstrumentedAttribute[str] | None = None,
    unique_value: str | None = None,
    conflict_detail: str | None = None,
    conflict_checks: Sequence[tuple[ColumnElement[bool], str]] | None = None,
    before_commit: Callable[[], Awaitable[None]] | None = None,
) -> ModelT:
    """Фиксирует изменения сущности и преобразует конфликт уникальности в 409 Conflict."""
    checks: list[tuple[ColumnElement[bool], str]] = list(conflict_checks) if conflict_checks is not None else []
    if unique_column is not None or unique_value is not None or conflict_detail is not None:
        if unique_column is None or unique_value is None or conflict_detail is None:
            raise ValueError("unique_column, unique_value и conflict_detail должны передаваться вместе")
        checks.insert(0, (func.lower(unique_column) == unique_value.lower(), conflict_detail))
    if not checks:
        raise ValueError("Необходимо передать unique_column/unique_value/conflict_detail или conflict_checks")

    exclude_id: int | None = getattr(entity, id_column.key, None)
    try:
        if before_commit is not None:
            await before_commit()
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        for condition, detail in checks:
            stmt = select(id_column).where(condition)
            if exclude_id is not None:
                stmt = stmt.where(id_column != exclude_id)
            conflict_id = (await db.execute(stmt.limit(1))).scalar_one_or_none()
            if conflict_id is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=detail,
                ) from exc
        raise
    await db.refresh(entity)
    return entity


def ensure_patch_fields_not_null(payload: BaseModel, required_fields: Sequence[str]) -> None:
    """Проверяет, что явно переданные в PATCH обязательные поля не равны None (иначе 422)."""
    fields = payload.model_fields_set
    errors: list[ValidationErrorItem] = [
        validation_error_item(("body", field_name), f"Поле {field_name} не может быть null")
        for field_name in required_fields
        if field_name in fields and getattr(payload, field_name) is None
    ]
    if errors:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=errors)


def group_roles_by_parent[ParentT: _HasId](
    rows: Iterable[Row[ParentT, Role]],
) -> list[tuple[ParentT, list[RoleBriefResponse]]]:
    """Группирует отсортированные строки (Parent, Role) с сохранением порядка родителей и ролей."""
    grouped: dict[int, tuple[ParentT, list[RoleBriefResponse]]] = {}
    for parent, role in rows:
        entry = grouped.get(parent.id)
        if entry is None:
            entry = (parent, [])
            grouped[parent.id] = entry
        entry[1].append(RoleBriefResponse.model_validate(role))
    return list(grouped.values())

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account, AccountInvite
from src.models.department import Department
from src.routers._helpers import commit_or_conflict, ensure_patch_fields_not_null
from src.schemas.common import EntityStatusFilter
from src.schemas.department import DepartmentCreate, DepartmentResponse, DepartmentUpdate
from src.services.departments import (
    build_department_response,
    get_department_counts,
    get_department_or_404,
    list_departments_with_counts,
    sync_employees_department_name,
    validate_department_parent,
)

router = APIRouter(prefix="/api/v1/departments", tags=["departments"])


async def _count_scope_accounts(db: AsyncSession, department_id: int) -> int:
    """Считает учётные записи и приглашения с областью ответственности, указывающей на подразделение."""
    accounts_count = int(
        (
            await db.execute(select(func.count()).select_from(Account).where(Account.scope_department_id == department_id))
        ).scalar_one()
    )
    invites_count = int(
        (
            await db.execute(
                select(func.count()).select_from(AccountInvite).where(AccountInvite.scope_department_id == department_id)
            )
        ).scalar_one()
    )
    return accounts_count + invites_count


def _raise_delete_conflict(
    department: Department,
    employees_count: int,
    children_count: int,
    scope_accounts_count: int = 0,
) -> None:
    """Формирует понятную ошибку 409 при попытке удалить используемое подразделение."""
    reasons: list[str] = []
    if employees_count > 0:
        reasons.append(f"к нему привязано сотрудников: {employees_count}")
    if children_count > 0:
        reasons.append(f"у него есть дочерние подразделения: {children_count}")
    if scope_accounts_count > 0:
        reasons.append(f"оно выбрано областью ответственности учётных записей или приглашений: {scope_accounts_count}")
    joined = "; ".join(reasons)
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"Нельзя удалить подразделение {department.name!r}: {joined}",
    )


@router.get(
    "",
    response_model=list[DepartmentResponse],
    dependencies=[Depends(get_current_account)],
)
async def list_departments(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EntityStatusFilter, Query(alias="status")] = "all",
) -> list[DepartmentResponse]:
    """Возвращает список подразделений со счётчиками сотрудников и дочерних записей."""
    return await list_departments_with_counts(db, status_filter)


@router.get(
    "/{department_id}",
    response_model=DepartmentResponse,
    dependencies=[Depends(get_current_account)],
)
async def get_department(
    department_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> DepartmentResponse:
    """Возвращает карточку подразделения по идентификатору."""
    department = await get_department_or_404(db, department_id)
    return await build_department_response(db, department)


@router.post(
    "",
    response_model=DepartmentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def create_department(
    payload: DepartmentCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> DepartmentResponse:
    """Создаёт новое подразделение в справочнике."""
    await validate_department_parent(db, payload.parent_id)
    department = Department(
        name=payload.name,
        parent_id=payload.parent_id,
        is_active=payload.is_active,
    )
    db.add(department)
    saved = await commit_or_conflict(
        db,
        department,
        id_column=Department.id,
        unique_column=Department.name,
        unique_value=department.name,
        conflict_detail=f"Подразделение с названием {department.name!r} уже существует",
    )
    return await build_department_response(db, saved)


@router.patch(
    "/{department_id}",
    response_model=DepartmentResponse,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def update_department(
    department_id: Annotated[int, Path(ge=1)],
    payload: DepartmentUpdate,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> DepartmentResponse:
    """Частично обновляет подразделение и синхронизирует employees.department при смене имени."""
    department = await get_department_or_404(db, department_id, for_update=True)
    ensure_patch_fields_not_null(payload, ("name", "is_active"))

    if "parent_id" in payload.model_fields_set:
        await validate_department_parent(
            db,
            payload.parent_id,
            current_department_id=department.id,
            previous_parent_id=department.parent_id,
        )
        department.parent_id = payload.parent_id

    name_changed = False
    if payload.name is not None and payload.name != department.name:
        department.name = payload.name
        name_changed = True

    if payload.is_active is not None:
        department.is_active = payload.is_active

    async def _sync_employees() -> None:
        await sync_employees_department_name(db, department.id, department.name)

    saved = await commit_or_conflict(
        db,
        department,
        id_column=Department.id,
        unique_column=Department.name,
        unique_value=department.name,
        conflict_detail=f"Подразделение с названием {department.name!r} уже существует",
        before_commit=_sync_employees if name_changed else None,
    )
    return await build_department_response(db, saved)


@router.delete(
    "/{department_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def delete_department(
    department_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    """Физически удаляет подразделение при отсутствии привязанных сотрудников и дочерних подразделений."""
    department = await get_department_or_404(db, department_id, for_update=True)
    employees_count, children_count = await get_department_counts(db, department.id)
    scope_accounts_count = await _count_scope_accounts(db, department.id)
    if employees_count > 0 or children_count > 0 or scope_accounts_count > 0:
        _raise_delete_conflict(department, employees_count, children_count, scope_accounts_count)

    await db.delete(department)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        employees_count, children_count = await get_department_counts(db, department_id)
        scope_accounts_count = await _count_scope_accounts(db, department_id)
        if employees_count > 0 or children_count > 0 or scope_accounts_count > 0:
            _raise_delete_conflict(department, employees_count, children_count, scope_accounts_count)
        raise exc

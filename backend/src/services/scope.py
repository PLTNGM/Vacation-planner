from collections.abc import Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Literal

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, false, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute, aliased, joinedload, selectinload

from src.models.account import Account, ResponsibilityScope, SystemRole
from src.models.control_group import ControlGroup
from src.models.department import Department
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.routers._helpers import get_linked_employee_id
from src.schemas.employee import ResponsibleManagerItem, ResponsibleManagersResponse
from src.services.campaigns import resolve_account_display_name
from src.services.employees import get_employee_or_404

FORBIDDEN_SCOPE_DETAIL = "Недостаточно прав: запись находится вне вашей области ответственности"
FORBIDDEN_GROUP_SCOPE_DETAIL = "Недостаточно прав: контрольная группа находится вне вашей области ответственности"
FORBIDDEN_EMPLOYEE_GROUP_DETAIL = "Недостаточно прав: вы не состоите в этой контрольной группе"
FORBIDDEN_EMPLOYEE_OTHER_DETAIL = "Недостаточно прав для доступа к данным другого сотрудника"
FORBIDDEN_DRAFT_DETAIL = "Недостаточно прав для доступа к черновику другого сотрудника"

ResponsibleScopeTier = Literal["groups", "department", "all", "admin_fallback"]


def is_draft_status(request_status: StrEnum | str) -> bool:
    """Проверяет, является ли статус заявки черновиком (подготовка к #104 без миграций)."""
    raw = request_status.value if isinstance(request_status, StrEnum) else request_status
    return raw == "draft"


@dataclass(frozen=True, slots=True)
class AccessScope:
    """Вычисленная область видимости и полномочий текущей учётной записи."""

    role: SystemRole
    scope: ResponsibilityScope
    own_employee_id: int | None
    department_ids: frozenset[int] | None
    group_ids: frozenset[int] | None
    employee_ids: frozenset[int] | None
    colleague_employee_ids: frozenset[int] | None

    @property
    def is_unrestricted(self) -> bool:
        """Возвращает True для admin и manager с областью ответственности all."""
        return self.role == SystemRole.ADMIN or (self.role == SystemRole.MANAGER and self.scope == ResponsibilityScope.ALL)

    @property
    def is_employee(self) -> bool:
        """Возвращает True для системной роли employee."""
        return self.role == SystemRole.EMPLOYEE

    @property
    def is_department_scoped_manager(self) -> bool:
        """Возвращает True для руководителя с областью ответственности department."""
        return self.role == SystemRole.MANAGER and self.scope == ResponsibilityScope.DEPARTMENT

    @property
    def is_groups_scoped_manager(self) -> bool:
        """Возвращает True для руководителя с областью ответственности groups."""
        return self.role == SystemRole.MANAGER and self.scope == ResponsibilityScope.GROUPS


async def get_department_subtree_ids(db: AsyncSession, root_department_id: int) -> frozenset[int]:
    """Возвращает ID подразделения и всех его дочерних подразделений через рекурсивный UNION CTE."""
    base_cte = select(Department.id).where(Department.id == root_department_id).cte(recursive=True)
    child_alias = aliased(Department)
    subtree_cte = base_cte.union(select(child_alias.id).join(base_cte, child_alias.parent_id == base_cte.c.id))
    rows = (await db.execute(select(subtree_cte.c.id))).scalars().all()
    return frozenset(int(dept_id) for dept_id in rows)


async def get_department_ancestor_ids(db: AsyncSession, department_id: int) -> frozenset[int]:
    """Возвращает ID подразделения и всех его родительских подразделений через рекурсивный UNION CTE."""
    base_cte = select(Department.id, Department.parent_id).where(Department.id == department_id).cte(recursive=True)
    parent_alias = aliased(Department)
    ancestors_cte = base_cte.union(
        select(parent_alias.id, parent_alias.parent_id).join(base_cte, parent_alias.id == base_cte.c.parent_id)
    )
    rows = (await db.execute(select(ancestors_cte.c.id))).scalars().all()
    return frozenset(int(dept_id) for dept_id in rows)


async def _load_group_ids_for_departments(db: AsyncSession, department_ids: frozenset[int]) -> frozenset[int]:
    """Возвращает ID контрольных групп, в которых состоит хотя бы один сотрудник из указанных подразделений."""
    if not department_ids:
        return frozenset()
    stmt = (
        select(GroupRoleAssignment.control_group_id)
        .join(Employee, Employee.id == GroupRoleAssignment.employee_id)
        .where(Employee.department_id.in_(department_ids))
        .distinct()
    )
    return frozenset(int(group_id) for group_id in (await db.execute(stmt)).scalars().all())


async def _load_employee_ids_for_departments(db: AsyncSession, department_ids: frozenset[int]) -> frozenset[int]:
    """Возвращает ID всех сотрудников, относящихся к указанному дереву подразделений."""
    if not department_ids:
        return frozenset()
    stmt = select(Employee.id).where(Employee.department_id.in_(department_ids))
    return frozenset(int(emp_id) for emp_id in (await db.execute(stmt)).scalars().all())


async def _load_employee_ids_for_groups(db: AsyncSession, group_ids: frozenset[int]) -> frozenset[int]:
    """Возвращает ID всех сотрудников, состоящих хотя бы в одной из указанных контрольных групп."""
    if not group_ids:
        return frozenset()
    stmt = select(GroupRoleAssignment.employee_id).where(GroupRoleAssignment.control_group_id.in_(group_ids)).distinct()
    return frozenset(int(emp_id) for emp_id in (await db.execute(stmt)).scalars().all())


async def _load_group_ids_for_employee(db: AsyncSession, employee_id: int) -> frozenset[int]:
    """Возвращает ID всех контрольных групп, в которых состоит сотрудник."""
    stmt = select(GroupRoleAssignment.control_group_id).where(GroupRoleAssignment.employee_id == employee_id).distinct()
    return frozenset(int(group_id) for group_id in (await db.execute(stmt)).scalars().all())


async def resolve_access_scope(db: AsyncSession, current_account: Account) -> AccessScope:
    """Вычисляет эффективную область доступа (AccessScope) для текущей учётной записи."""
    role = current_account.system_role
    scope = current_account.responsibility_scope

    if role == SystemRole.ADMIN or (role == SystemRole.MANAGER and scope == ResponsibilityScope.ALL):
        return AccessScope(
            role=role,
            scope=scope,
            own_employee_id=current_account.employee_id,
            department_ids=None,
            group_ids=None,
            employee_ids=None,
            colleague_employee_ids=None,
        )

    if role == SystemRole.MANAGER and scope == ResponsibilityScope.GROUPS:
        group_ids = frozenset(int(item.control_group_id) for item in current_account.scope_groups)
        employee_ids = await _load_employee_ids_for_groups(db, group_ids)
        return AccessScope(
            role=role,
            scope=scope,
            own_employee_id=current_account.employee_id,
            department_ids=None,
            group_ids=group_ids,
            employee_ids=employee_ids,
            colleague_employee_ids=employee_ids,
        )

    if role == SystemRole.MANAGER and scope == ResponsibilityScope.DEPARTMENT:
        if current_account.scope_department_id is None:
            empty: frozenset[int] = frozenset()
            return AccessScope(
                role=role,
                scope=scope,
                own_employee_id=current_account.employee_id,
                department_ids=empty,
                group_ids=empty,
                employee_ids=empty,
                colleague_employee_ids=empty,
            )
        department_ids = await get_department_subtree_ids(db, current_account.scope_department_id)
        group_ids = await _load_group_ids_for_departments(db, department_ids)
        employee_ids = await _load_employee_ids_for_departments(db, department_ids)
        return AccessScope(
            role=role,
            scope=scope,
            own_employee_id=current_account.employee_id,
            department_ids=department_ids,
            group_ids=group_ids,
            employee_ids=employee_ids,
            colleague_employee_ids=employee_ids,
        )

    own_employee_id = get_linked_employee_id(current_account)
    own_group_ids = await _load_group_ids_for_employee(db, own_employee_id)
    colleague_ids = (await _load_employee_ids_for_groups(db, own_group_ids)) | {own_employee_id}
    return AccessScope(
        role=role,
        scope=scope,
        own_employee_id=own_employee_id,
        department_ids=None,
        group_ids=own_group_ids,
        employee_ids=frozenset({own_employee_id}),
        colleague_employee_ids=colleague_ids,
    )


def ensure_group_in_scope(scope: AccessScope, group_id: int) -> None:
    """Проверяет, что контрольная группа входит в область доступа (иначе 403)."""
    if scope.group_ids is not None and group_id not in scope.group_ids:
        detail = FORBIDDEN_EMPLOYEE_GROUP_DETAIL if scope.is_employee else FORBIDDEN_GROUP_SCOPE_DETAIL
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def ensure_employee_in_strict_scope(scope: AccessScope, employee_id: int) -> None:
    """Проверяет, что сотрудник строго входит в область ответственности/владения (иначе 403)."""
    if scope.employee_ids is not None and employee_id not in scope.employee_ids:
        detail = FORBIDDEN_EMPLOYEE_OTHER_DETAIL if scope.is_employee else FORBIDDEN_SCOPE_DETAIL
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def ensure_employee_visible_in_directory(scope: AccessScope, employee_id: int) -> None:
    """Проверяет доступ к карточке сотрудника в справочнике (для employee разрешены коллеги из своих групп)."""
    if scope.colleague_employee_ids is not None and employee_id not in scope.colleague_employee_ids:
        detail = FORBIDDEN_EMPLOYEE_OTHER_DETAIL if scope.is_employee else FORBIDDEN_SCOPE_DETAIL
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=detail)


def ensure_request_visible_to_viewer(scope: AccessScope, employee_id: int, request_status: StrEnum | str) -> None:
    """Проверяет доступ к заявке по области ответственности и скрывает чужие черновики от manager и коллег."""
    is_own_request = scope.own_employee_id is not None and employee_id == scope.own_employee_id
    if not is_own_request:
        ensure_employee_in_strict_scope(scope, employee_id)
    if scope.role == SystemRole.MANAGER and is_draft_status(request_status) and not is_own_request:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=FORBIDDEN_DRAFT_DETAIL)


def employee_id_in_set_condition(
    column: InstrumentedAttribute[int],
    allowed_ids: frozenset[int] | None,
) -> ColumnElement[bool] | None:
    """Строит SQL-условие IN (...) для набора ID (None -> без фильтра, пустой набор -> false())."""
    if allowed_ids is None:
        return None
    if not allowed_ids:
        return false()
    return column.in_(allowed_ids)


def resolve_list_employee_filter(scope: AccessScope, requested_employee_id: int | None) -> int | None:
    """Проверяет query-параметр employee_id против области доступа и подставляет свой ID для employee."""
    if scope.is_employee:
        assert scope.own_employee_id is not None
        if requested_employee_id is not None and requested_employee_id != scope.own_employee_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=FORBIDDEN_EMPLOYEE_OTHER_DETAIL)
        return scope.own_employee_id
    if requested_employee_id is not None:
        ensure_employee_in_strict_scope(scope, requested_employee_id)
    return requested_employee_id


def _is_account_effectively_active(account: Account) -> bool:
    """Проверяет, что учётная запись активна и привязанный сотрудник (если есть) не архивирован."""
    if not account.is_active:
        return False
    return account.employee_id is None or (account.employee is not None and account.employee.is_active)


async def _load_active_manager_and_admin_accounts(db: AsyncSession) -> list[Account]:
    """Загружает все фактически активные учётные записи ролей manager и admin."""
    accounts_stmt = (
        select(Account)
        .options(joinedload(Account.employee), selectinload(Account.scope_groups))
        .where(
            Account.is_active.is_(True),
            or_(Account.system_role == SystemRole.MANAGER, Account.system_role == SystemRole.ADMIN),
        )
        .order_by(Account.id.asc())
    )
    return [acc for acc in (await db.execute(accounts_stmt)).scalars().all() if _is_account_effectively_active(acc)]


def _select_responsible_accounts(
    active_accounts: Sequence[Account],
    *,
    target_group_ids: frozenset[int],
    ancestor_dept_ids: frozenset[int],
) -> tuple[ResponsibleScopeTier, list[Account]]:
    """Выбирает ответственных руководителей по приоритету groups -> department -> all -> admin_fallback."""
    active_managers = [acc for acc in active_accounts if acc.system_role == SystemRole.MANAGER]

    if target_group_ids:
        by_groups = [
            acc
            for acc in active_managers
            if acc.responsibility_scope == ResponsibilityScope.GROUPS
            and any(item.control_group_id in target_group_ids for item in acc.scope_groups)
        ]
        if by_groups:
            return "groups", by_groups

    if ancestor_dept_ids:
        by_department = [
            acc
            for acc in active_managers
            if acc.responsibility_scope == ResponsibilityScope.DEPARTMENT and acc.scope_department_id in ancestor_dept_ids
        ]
        if by_department:
            return "department", by_department

    by_all = [acc for acc in active_managers if acc.responsibility_scope == ResponsibilityScope.ALL]
    if by_all:
        return "all", by_all

    active_admins = [acc for acc in active_accounts if acc.system_role == SystemRole.ADMIN]
    return "admin_fallback", active_admins


async def resolve_responsible_manager_accounts(
    db: AsyncSession,
    *,
    employee_id: int,
    control_group_ids: Sequence[int] | None = None,
) -> tuple[ResponsibleScopeTier, list[Account]]:
    """Динамически вычисляет ответственных руководителей по приоритету groups -> department -> all -> admin."""
    employee = await get_employee_or_404(db, employee_id)

    if control_group_ids is None:
        group_rows = (
            (
                await db.execute(
                    select(GroupRoleAssignment.control_group_id)
                    .join(ControlGroup, ControlGroup.id == GroupRoleAssignment.control_group_id)
                    .where(
                        GroupRoleAssignment.employee_id == employee.id,
                        ControlGroup.is_active.is_(True),
                    )
                    .distinct()
                )
            )
            .scalars()
            .all()
        )
        target_group_ids = frozenset(int(group_id) for group_id in group_rows)
    else:
        target_group_ids = frozenset(int(group_id) for group_id in control_group_ids)

    ancestor_dept_ids: frozenset[int] = (
        await get_department_ancestor_ids(db, employee.department_id) if employee.department_id is not None else frozenset()
    )
    active_accounts = await _load_active_manager_and_admin_accounts(db)
    return _select_responsible_accounts(
        active_accounts,
        target_group_ids=target_group_ids,
        ancestor_dept_ids=ancestor_dept_ids,
    )


async def resolve_responsible_manager_accounts_for_group(
    db: AsyncSession,
    control_group_id: int,
) -> tuple[ResponsibleScopeTier, list[Account]]:
    """Вычисляет ответственных руководителей для контрольной группы (groups -> department участников -> all -> admin)."""
    dept_rows = (
        (
            await db.execute(
                select(Employee.department_id)
                .join(GroupRoleAssignment, GroupRoleAssignment.employee_id == Employee.id)
                .where(
                    GroupRoleAssignment.control_group_id == control_group_id,
                    Employee.is_active.is_(True),
                    Employee.department_id.is_not(None),
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    ancestor_dept_ids: set[int] = set()
    for dept_id in dept_rows:
        if dept_id is not None:
            ancestor_dept_ids.update(await get_department_ancestor_ids(db, int(dept_id)))

    active_accounts = await _load_active_manager_and_admin_accounts(db)
    return _select_responsible_accounts(
        active_accounts,
        target_group_ids=frozenset({control_group_id}),
        ancestor_dept_ids=frozenset(ancestor_dept_ids),
    )


async def get_responsible_managers_response(
    db: AsyncSession,
    employee_id: int,
    *,
    viewer: Account,
) -> ResponsibleManagersResponse:
    """Формирует ответ API со списком динамически вычисленных ответственных руководителей."""
    scope_tier, accounts = await resolve_responsible_manager_accounts(db, employee_id=employee_id)
    items = [
        ResponsibleManagerItem(
            account_id=acc.id,
            employee_id=acc.employee_id,
            display_name=resolve_account_display_name(acc, viewer=viewer),
            system_role=acc.system_role,
            responsibility_scope=acc.responsibility_scope,
        )
        for acc in accounts
    ]
    return ResponsibleManagersResponse(employee_id=employee_id, scope_tier=scope_tier, items=items)

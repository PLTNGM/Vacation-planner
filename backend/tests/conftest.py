import os
from collections.abc import AsyncIterator, Awaitable, Sequence
from contextlib import AsyncExitStack
from pathlib import Path
from typing import Protocol
from uuid import uuid4

import pytest
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from src.db import get_db
from src.main import app
from src.models.account import Account, AccountScopeGroup, ResponsibilityScope, SystemRole
from src.models.employee import Employee
from src.services.security import create_access_token, hash_password

DEFAULT_TEST_DATABASE_URL = "postgresql+asyncpg://postgres:postgres@localhost:5432/vacation_planner_test"
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", DEFAULT_TEST_DATABASE_URL)

BACKEND_DIR = Path(__file__).resolve().parents[1]

TRUNCATE_TABLES_SQL = (
    "TRUNCATE TABLE workflow_notifications, employee_imports, export_journal, planning_campaign_events, planning_campaigns, "
    "refresh_tokens, "
    "account_invite_scope_groups, account_invites, "
    "account_scope_groups, accounts, collision_notifications, vacation_balance_entries, "
    "request_messages, vacation_request_events, vacation_request_periods, vacation_requests, "
    "control_group_events, group_role_assignments, control_groups, "
    "employees, departments, positions, roles, calendar_days, calendar_years RESTART IDENTITY CASCADE"
)


class AuthClientFactory(Protocol):
    """Фабрика авторизованных HTTP-клиентов с произвольной системной ролью."""

    def __call__(
        self,
        *,
        system_role: SystemRole = SystemRole.EMPLOYEE,
        email: str | None = None,
        password: str = "Secret123!",
        employee_id: int | None = None,
        create_employee: bool = False,
        is_active: bool = True,
        responsibility_scope: ResponsibilityScope | None = None,
        scope_department_id: int | None = None,
        scope_group_ids: Sequence[int] | None = None,
    ) -> Awaitable[tuple[AsyncClient, Account]]: ...


@pytest.fixture(scope="session")
def apply_migrations() -> None:
    """Применяет миграции Alembic к тестовой БД один раз за сессию pytest."""
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))
    command.upgrade(alembic_cfg, "head")


@pytest.fixture
async def db_session_factory(apply_migrations: None) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    """Изолирует тестовую БД через TRUNCATE и переопределяет зависимость get_db."""
    test_engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    session_factory = async_sessionmaker(test_engine, expire_on_commit=False)

    async def _truncate_tables() -> None:
        async with test_engine.begin() as conn:
            await conn.execute(text(TRUNCATE_TABLES_SQL))

    async def override_get_db() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            yield session

    await _truncate_tables()
    app.dependency_overrides[get_db] = override_get_db
    try:
        yield session_factory
    finally:
        app.dependency_overrides.clear()
        await _truncate_tables()
        await test_engine.dispose()


@pytest.fixture
async def anon_client(db_session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncClient]:
    """Неавторизованный HTTP-клиент FastAPI."""
    _ = db_session_factory
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as async_client:
        yield async_client


@pytest.fixture
async def auth_client_factory(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AuthClientFactory]:
    """Фабрика для создания учётных записей (и опциональных сотрудников) с готовым Bearer-клиентом."""
    async with AsyncExitStack() as stack:

        async def _create_client(
            *,
            system_role: SystemRole = SystemRole.EMPLOYEE,
            email: str | None = None,
            password: str = "Secret123!",
            employee_id: int | None = None,
            create_employee: bool = False,
            is_active: bool = True,
            responsibility_scope: ResponsibilityScope | None = None,
            scope_department_id: int | None = None,
            scope_group_ids: Sequence[int] | None = None,
        ) -> tuple[AsyncClient, Account]:
            resolved_employee_id = employee_id
            resolved_email = email.strip().lower() if email is not None else None
            resolved_scope = (
                responsibility_scope
                if responsibility_scope is not None
                else (ResponsibilityScope.NONE if system_role == SystemRole.EMPLOYEE else ResponsibilityScope.ALL)
            )
            unique_group_ids = list(dict.fromkeys(scope_group_ids or ()))

            async with db_session_factory() as session:
                if create_employee and resolved_employee_id is None:
                    suffix = uuid4().hex[:8]
                    employee_email = resolved_email or f"{system_role.value}-{suffix}@company.ru"
                    employee = Employee(
                        last_name="Тестов",
                        first_name=system_role.value.capitalize(),
                        middle_name=suffix,
                        email=employee_email,
                        is_active=True,
                    )
                    session.add(employee)
                    await session.flush()
                    resolved_employee_id = employee.id
                    resolved_email = employee_email

                if resolved_email is None:
                    resolved_email = f"{system_role.value}-{uuid4().hex[:8]}@company.ru"

                account = Account(
                    employee_id=resolved_employee_id,
                    email=resolved_email,
                    password_hash=hash_password(password),
                    system_role=system_role,
                    is_active=is_active,
                    responsibility_scope=resolved_scope,
                    scope_department_id=scope_department_id,
                    scope_groups=[AccountScopeGroup(control_group_id=group_id) for group_id in unique_group_ids],
                )
                session.add(account)
                await session.commit()
                await session.refresh(
                    account,
                    attribute_names=[
                        "id",
                        "employee_id",
                        "email",
                        "system_role",
                        "is_active",
                        "responsibility_scope",
                        "scope_department_id",
                        "scope_groups",
                        "last_login_at",
                        "created_at",
                        "updated_at",
                    ],
                )

            token, _ = create_access_token(account.id, account.system_role)
            async_client = await stack.enter_async_context(
                AsyncClient(
                    transport=ASGITransport(app=app),
                    base_url="http://test",
                    headers={"Authorization": f"Bearer {token}"},
                )
            )
            return async_client, account

        yield _create_client


@pytest.fixture
async def client(auth_client_factory: AuthClientFactory) -> AsyncClient:
    """Базовый HTTP-клиент FastAPI, авторизованный как технический администратор (без записи Employee)."""
    admin_client, _ = await auth_client_factory(
        system_role=SystemRole.ADMIN,
        email="test-admin@example.com",
        create_employee=False,
    )
    return admin_client


@pytest.fixture
async def employee_client(auth_client_factory: AuthClientFactory) -> AsyncClient:
    """HTTP-клиент FastAPI, авторизованный как сотрудник с ролью employee."""
    emp_client, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        create_employee=True,
    )
    return emp_client


@pytest.fixture
async def manager_client(auth_client_factory: AuthClientFactory) -> AsyncClient:
    """HTTP-клиент FastAPI, авторизованный как руководитель с ролью manager."""
    mgr_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
    )
    return mgr_client

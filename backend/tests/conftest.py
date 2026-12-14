import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from src.db import get_db
from src.main import app

DEFAULT_TEST_DATABASE_URL = "postgresql+asyncpg://postgres:postgres@localhost:5432/vacation_planner_test"
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", DEFAULT_TEST_DATABASE_URL)

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session")
def apply_migrations() -> None:
    """Применяет миграции Alembic к тестовой БД один раз за сессию pytest."""
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))
    command.upgrade(alembic_cfg, "head")


@pytest.fixture
async def client(apply_migrations: None) -> AsyncIterator[AsyncClient]:
    """HTTP-клиент FastAPI с подключением к изолированной тестовой PostgreSQL."""
    test_engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
    test_session_factory = async_sessionmaker(test_engine, expire_on_commit=False)

    async def _truncate_tables() -> None:
        async with test_engine.begin() as conn:
            await conn.execute(
                text(
                    "TRUNCATE TABLE collision_notifications, vacation_balance_entries, vacation_requests, "
                    "group_role_assignments, control_groups, employees, roles, calendar_days, holidays, "
                    "calendar_years RESTART IDENTITY CASCADE"
                )
            )

    async def override_get_db() -> AsyncIterator[AsyncSession]:
        async with test_session_factory() as session:
            yield session

    await _truncate_tables()
    app.dependency_overrides[get_db] = override_get_db
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as async_client:
            yield async_client
    finally:
        app.dependency_overrides.clear()
        await _truncate_tables()
        await test_engine.dispose()

from collections.abc import AsyncIterator
from typing import Any

from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import OperationalError

from src.db import get_db
from src.main import app


class _HealthySession:
    async def execute(self, _statement: Any) -> None:
        return None


class _BrokenSession:
    async def execute(self, _statement: Any) -> None:
        raise OperationalError("SELECT 1", {}, Exception("connection refused"))


async def test_healthcheck() -> None:
    """Smoke-тест: проверка доступности /health."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


async def test_db_healthcheck_ok() -> None:
    """Проверка /health/db при доступной БД."""

    async def override_get_db() -> AsyncIterator[_HealthySession]:
        yield _HealthySession()

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            response = await client.get("/health/db")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}


async def test_db_healthcheck_unavailable() -> None:
    """Проверка /health/db при недоступной БД."""

    async def override_get_db() -> AsyncIterator[_BrokenSession]:
        yield _BrokenSession()

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            response = await client.get("/health/db")
    finally:
        app.dependency_overrides.clear()

    assert response.status_code == 503
    assert response.json() == {"detail": "Database is unavailable"}

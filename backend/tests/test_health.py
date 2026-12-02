from httpx import ASGITransport, AsyncClient

from src.main import app


async def test_healthcheck() -> None:
    """Smoke-тест: проверка доступности /health."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}

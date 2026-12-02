from fastapi import FastAPI

from src.config import settings

app = FastAPI(title=settings.app_name, debug=settings.debug)


@app.get("/health", tags=["system"])
async def healthcheck() -> dict[str, str]:
    """Проверка доступности сервиса."""
    return {"status": "ok"}

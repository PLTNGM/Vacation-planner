from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from src.config import settings
from src.db import engine
from src.routers.accounts import router as accounts_router
from src.routers.audit import router as audit_router
from src.routers.auth import router as auth_router
from src.routers.calendar import router as calendar_router
from src.routers.calendar_days import router as calendar_days_router
from src.routers.calendar_holidays import router as calendar_holidays_router
from src.routers.campaigns import router as campaigns_router
from src.routers.collisions import router as collisions_router
from src.routers.compliance import router as compliance_router
from src.routers.control_groups import router as control_groups_router
from src.routers.departments import router as departments_router
from src.routers.employees import router as employees_router
from src.routers.health import router as health_router
from src.routers.notifications import router as notifications_router
from src.routers.positions import router as positions_router
from src.routers.reports import router as reports_router
from src.routers.roles import router as roles_router
from src.routers.vacation_balances import router as vacation_balances_router
from src.routers.vacation_requests import router as vacation_requests_router
from src.routers.vacations import router as vacations_router


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Освобождение пула подключений БД при остановке приложения."""
    yield
    await engine.dispose()


app = FastAPI(
    title=settings.app_name,
    debug=settings.debug,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router)
app.include_router(auth_router)
app.include_router(accounts_router)
app.include_router(calendar_router)
app.include_router(calendar_days_router)
app.include_router(calendar_holidays_router)
app.include_router(campaigns_router)
app.include_router(control_groups_router)
app.include_router(collisions_router)
app.include_router(roles_router)
app.include_router(departments_router)
app.include_router(positions_router)
app.include_router(employees_router)
app.include_router(compliance_router)
app.include_router(vacations_router)
app.include_router(vacation_balances_router)
app.include_router(vacation_requests_router)
app.include_router(notifications_router)
app.include_router(reports_router)
app.include_router(audit_router)

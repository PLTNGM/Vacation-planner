from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import get_current_account
from src.db import get_db
from src.models.account import Account
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.routers._helpers import ensure_employee_ownership
from src.schemas.compliance import EmployeeComplianceResponse
from src.services.compliance import get_employee_compliance
from src.services.employees import get_employee_or_404
from src.services.scope import ensure_employee_in_strict_scope, resolve_access_scope

router = APIRouter(prefix="/api/v1", tags=["employees"])


@router.get("/employees/{employee_id}/compliance", response_model=EmployeeComplianceResponse)
async def get_employee_vacation_compliance(
    employee_id: Annotated[int, Path(ge=1)],
    year: Annotated[int, Query(ge=MIN_YEAR, le=MAX_YEAR)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeComplianceResponse:
    """Возвращает диагностический аудит правил ТК РФ и ЛНД по отпускам сотрудника за календарный год."""
    ensure_employee_ownership(current_account, employee_id)
    scope = await resolve_access_scope(db, current_account)
    if not scope.is_unrestricted and not scope.is_employee:
        await get_employee_or_404(db, employee_id)
        ensure_employee_in_strict_scope(scope, employee_id)
    return await get_employee_compliance(db, employee_id, year=year)

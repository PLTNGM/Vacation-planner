from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.schemas.compliance import EmployeeComplianceResponse
from src.services.compliance import get_employee_compliance

router = APIRouter(prefix="/api/v1", tags=["employees"])


@router.get("/employees/{employee_id}/compliance", response_model=EmployeeComplianceResponse)
async def get_employee_vacation_compliance(
    employee_id: Annotated[int, Path(ge=1)],
    year: Annotated[int, Query(ge=MIN_YEAR, le=MAX_YEAR)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeComplianceResponse:
    """Возвращает диагностический аудит правил ТК РФ и ЛНД по отпускам сотрудника за календарный год."""
    return await get_employee_compliance(db, employee_id, year=year)

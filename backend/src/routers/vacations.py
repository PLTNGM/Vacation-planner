from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from src.db import get_db
from src.schemas.vacations import VacationCalculateRequest, VacationCalculateResponse
from src.services.vacations import calculate_vacations

router = APIRouter(prefix="/api/v1/vacations", tags=["vacations"])


@router.post("/calculate", response_model=VacationCalculateResponse)
async def calculate_vacation_days(
    payload: VacationCalculateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> VacationCalculateResponse:
    """Рассчитывает списываемые дни отпуска с учётом производственного календаря."""
    return await calculate_vacations(db, payload.periods)

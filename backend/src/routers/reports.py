from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, require_role
from src.db import get_db
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.vacation_request import VacationRequestStatus
from src.services.vacation_schedule_export import (
    XLSX_MEDIA_TYPE,
    export_vacation_schedule_xlsx,
)

router = APIRouter(
    prefix="/api/v1/reports",
    tags=["reports"],
    dependencies=[Depends(require_role(SystemRole.MANAGER))],
)


@router.get(
    "/vacation-schedule.xlsx",
    response_class=Response,
    responses={
        200: {
            "description": "Сформированный Excel-файл графика отпусков",
            "content": {XLSX_MEDIA_TYPE: {}},
        },
        404: {"description": "Контрольная группа не найдена"},
    },
)
async def download_vacation_schedule_xlsx(
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int, Query(ge=MIN_YEAR, le=MAX_YEAR)],
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    department: Annotated[str | None, Query()] = None,
    statuses: Annotated[list[VacationRequestStatus] | None, Query(alias="status")] = None,
) -> Response:
    """Выгружает график отпусков за указанный год в формате `.xlsx` для 1С."""
    content = await export_vacation_schedule_xlsx(
        db,
        year=year,
        control_group_id=control_group_id,
        department=department,
        statuses=statuses,
    )
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="vacation-schedule-{year}.xlsx"',
        },
    )

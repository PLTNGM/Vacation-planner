from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, require_role
from src.db import get_db
from src.models.account import Account
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.control_group import ControlGroup
from src.models.vacation_request import VacationRequestStatus
from src.routers._helpers import get_entity_or_404
from src.services.scope import ensure_group_in_scope, is_draft_status, resolve_access_scope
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
        403: {"description": "Контрольная группа вне области ответственности"},
        404: {"description": "Контрольная группа не найдена"},
    },
)
async def download_vacation_schedule_xlsx(
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int, Query(ge=MIN_YEAR, le=MAX_YEAR)],
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    department: Annotated[str | None, Query()] = None,
    statuses: Annotated[list[VacationRequestStatus] | None, Query(alias="status")] = None,
) -> Response:
    """Выгружает график отпусков за указанный год в формате `.xlsx` для 1С в пределах области ответственности."""
    scope = await resolve_access_scope(db, current_account)
    if control_group_id is not None:
        await get_entity_or_404(db, ControlGroup, control_group_id, f"Контрольная группа с id={control_group_id} не найдена")
        ensure_group_in_scope(scope, control_group_id)
    exclude_drafts = scope.role == SystemRole.MANAGER
    effective_statuses = (
        [item for item in statuses if not (exclude_drafts and is_draft_status(item))] if statuses is not None else None
    )
    content = await export_vacation_schedule_xlsx(
        db,
        year=year,
        control_group_id=control_group_id,
        department=department,
        statuses=effective_statuses,
        allowed_employee_ids=scope.employee_ids,
        exclude_drafts=exclude_drafts,
    )
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="vacation-schedule-{year}.xlsx"',
        },
    )

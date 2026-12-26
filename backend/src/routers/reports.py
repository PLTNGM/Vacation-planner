from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, require_role
from src.db import get_db
from src.models.account import Account
from src.models.calendar import MAX_YEAR, MIN_YEAR
from src.models.control_group import ControlGroup
from src.models.vacation_request import VacationRequestStatus
from src.routers._helpers import get_entity_or_404
from src.schemas.errors import validation_error_item
from src.schemas.export_journal import ExportJournalListResponse
from src.schemas.reports import ReportTemplate, VacationScheduleFormatCheckResponse
from src.services.export_journal import list_export_journal_entries, record_export_journal_entry
from src.services.scope import ensure_group_in_scope, resolve_access_scope
from src.services.vacation_schedule_export import (
    XLSX_MEDIA_TYPE,
    VacationScheduleExportData,
    build_vacation_schedule_1c_format_check,
    build_vacation_schedule_xlsx,
    load_vacation_schedule_export_data,
    normalize_export_statuses,
)

router = APIRouter(
    prefix="/api/v1/reports",
    tags=["reports"],
    dependencies=[Depends(require_role(SystemRole.MANAGER))],
)


async def _load_scoped_export_data(
    db: AsyncSession,
    *,
    current_account: Account,
    year: int,
    control_group_id: int | None,
    department: str | None,
    statuses: list[VacationRequestStatus] | None,
) -> VacationScheduleExportData:
    """Проверяет область ответственности для контрольной группы и загружает отфильтрованные данные отчёта."""
    scope = await resolve_access_scope(db, current_account)
    if control_group_id is not None:
        await get_entity_or_404(db, ControlGroup, control_group_id, f"Контрольная группа с id={control_group_id} не найдена")
        ensure_group_in_scope(scope, control_group_id)
    exclude_drafts = scope.role == SystemRole.MANAGER
    return await load_vacation_schedule_export_data(
        db,
        year=year,
        control_group_id=control_group_id,
        department=department,
        statuses=statuses,
        allowed_employee_ids=scope.employee_ids,
        exclude_drafts=exclude_drafts,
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
    template: Annotated[ReportTemplate, Query()] = ReportTemplate.ZUP_3_1,
) -> Response:
    """Выгружает график отпусков за год в `.xlsx` (`1c-zup-3.1` или `t-7`) в пределах области ответственности."""
    data = await _load_scoped_export_data(
        db,
        current_account=current_account,
        year=year,
        control_group_id=control_group_id,
        department=department,
        statuses=statuses,
    )
    content = build_vacation_schedule_xlsx(data, template=template)
    file_name = f"vacation-schedule-t7-{year}.xlsx" if template == ReportTemplate.T_7 else f"vacation-schedule-{year}.xlsx"
    await record_export_journal_entry(
        db,
        current_account=current_account,
        year=year,
        department=data.department,
        control_group_id=control_group_id,
        control_group_name=data.control_group_name,
        statuses=data.statuses or normalize_export_statuses(statuses),
        file_name=file_name,
        file_size=len(content),
        template=template,
    )
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{file_name}"',
        },
    )


@router.get(
    "/vacation-schedule/format-check",
    response_model=VacationScheduleFormatCheckResponse,
    responses={
        403: {"description": "Контрольная группа вне области ответственности"},
        404: {"description": "Контрольная группа не найдена"},
        422: {"description": "Некорректные параметры запроса или неподдерживаемый шаблон"},
    },
)
async def check_vacation_schedule_format(
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int, Query(ge=MIN_YEAR, le=MAX_YEAR)],
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    department: Annotated[str | None, Query()] = None,
    statuses: Annotated[list[VacationRequestStatus] | None, Query(alias="status")] = None,
    template: Annotated[ReportTemplate, Query()] = ReportTemplate.ZUP_3_1,
) -> VacationScheduleFormatCheckResponse:
    """Выполняет read-only сверку выборки графика отпусков с форматом 1С: ЗУП 3.1 без записи в журнал выгрузок."""
    if template != ReportTemplate.ZUP_3_1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[
                validation_error_item(
                    ("query", "template"),
                    f"Сверка формата поддерживается только для шаблона {ReportTemplate.ZUP_3_1.value}",
                )
            ],
        )
    data = await _load_scoped_export_data(
        db,
        current_account=current_account,
        year=year,
        control_group_id=control_group_id,
        department=department,
        statuses=statuses,
    )
    return build_vacation_schedule_1c_format_check(data)


@router.get(
    "/export-journal",
    response_model=ExportJournalListResponse,
    responses={
        403: {"description": "Недостаточно прав или контрольная группа вне области ответственности"},
    },
)
async def list_export_journal(
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    year: Annotated[int | None, Query(ge=MIN_YEAR, le=MAX_YEAR)] = None,
    department: Annotated[str | None, Query()] = None,
    control_group_id: Annotated[int | None, Query(ge=1)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ExportJournalListResponse:
    """Возвращает серверный журнал выгрузок Excel в пределах области ответственности руководителя."""
    scope = await resolve_access_scope(db, current_account)
    if control_group_id is not None:
        ensure_group_in_scope(scope, control_group_id)
    return await list_export_journal_entries(
        db,
        scope=scope,
        current_account=current_account,
        year=year,
        department=department,
        control_group_id=control_group_id,
        limit=limit,
        offset=offset,
    )

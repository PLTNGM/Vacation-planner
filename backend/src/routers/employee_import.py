from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, Response, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, require_role
from src.db import get_db
from src.models.account import Account
from src.models.employee_import import EmployeeImportStatus
from src.schemas.employee_import import (
    EmployeeImportConfirmRequest,
    EmployeeImportConfirmResponse,
    EmployeeImportConflictResponse,
    EmployeeImportDetailResponse,
    EmployeeImportListResponse,
    EmployeeImportPreviewResponse,
)
from src.services.employee_import import (
    EmployeeImportZeroAppliedError,
    confirm_employee_import,
    create_employee_import_preview,
    get_employee_import_detail,
    get_employee_import_protocol_csv,
    list_employee_imports,
)
from src.services.employee_import_parser import (
    CSV_MEDIA_TYPE,
    MAX_IMPORT_FILE_SIZE_BYTES,
    TEMPLATE_FILENAME,
    XLSX_MEDIA_TYPE,
    EmployeeImportFileError,
    build_employee_import_template_xlsx,
)

router = APIRouter(
    prefix="/api/v1/employees/import",
    tags=["employees"],
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)


@router.get(
    "/template",
    response_class=Response,
    responses={
        200: {
            "description": "Серверный шаблон .xlsx для массового импорта сотрудников",
            "content": {XLSX_MEDIA_TYPE: {}},
        },
        401: {"description": "Требуется аутентификация"},
        403: {"description": "Недостаточно прав (требуется admin)"},
    },
)
async def download_employee_import_template() -> Response:
    """Возвращает канонический .xlsx-шаблон с текстовым форматом '@' для табельного номера."""
    content = build_employee_import_template_xlsx()
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{TEMPLATE_FILENAME}"',
        },
    )


@router.post(
    "/preview",
    response_model=EmployeeImportPreviewResponse,
    responses={
        413: {"description": "Размер файла превышает 5 МБ"},
        422: {"description": "Ошибка формата, структуры или лимитов файла"},
    },
)
async def preview_employee_import(
    file: Annotated[UploadFile, File(...)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeImportPreviewResponse:
    """Разбирает .xlsx/.csv, классифицирует строки и сохраняет сессию предпросмотра без записи в основные таблицы."""
    raw_bytes = await file.read(MAX_IMPORT_FILE_SIZE_BYTES + 1)
    if len(raw_bytes) > MAX_IMPORT_FILE_SIZE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Размер загружаемого файла превышает допустимый лимит 5 МБ",
        )
    try:
        return await create_employee_import_preview(
            db,
            current_account=current_account,
            raw_filename=file.filename,
            raw_bytes=raw_bytes,
        )
    except EmployeeImportFileError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=exc.detail,
        ) from exc


@router.post(
    "/confirm",
    response_model=EmployeeImportConfirmResponse,
    responses={
        404: {"description": "Сессия импорта не найдена"},
        409: {
            "model": EmployeeImportConflictResponse,
            "description": "Импорт уже завершён, протух TTL 24 ч или применено 0 строк",
        },
    },
)
async def confirm_employee_import_endpoint(
    payload: EmployeeImportConfirmRequest,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeImportConfirmResponse | JSONResponse:
    """Подтверждает сессию импорта с перепроверкой БД, SAVEPOINT-изоляцией и записью протокола."""
    try:
        return await confirm_employee_import(
            db,
            import_id=payload.import_id,
            mode=payload.mode,
            current_account=current_account,
        )
    except EmployeeImportZeroAppliedError as exc:
        body = EmployeeImportConflictResponse(detail=exc.detail, import_id=exc.import_id)
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content=body.model_dump(),
        )


@router.get("", response_model=EmployeeImportListResponse)
async def list_employee_imports_endpoint(
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[EmployeeImportStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> EmployeeImportListResponse:
    """Возвращает пагинированный журнал сессий импорта сотрудников."""
    return await list_employee_imports(db, status_filter=status_filter, limit=limit, offset=offset)


@router.get("/{import_id}", response_model=EmployeeImportDetailResponse)
async def get_employee_import_detail_endpoint(
    import_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EmployeeImportDetailResponse:
    """Возвращает карточку и сводку сессии импорта сотрудников."""
    return await get_employee_import_detail(db, import_id)


@router.get(
    "/{import_id}/protocol",
    response_class=Response,
    responses={
        200: {
            "description": "Полный CSV-протокол завершённого или упавшего импорта (UTF-8 BOM, ';')",
            "content": {CSV_MEDIA_TYPE: {}},
        },
        404: {"description": "Сессия импорта не найдена"},
        409: {"description": "Протокол недоступен в статусе preview"},
    },
)
async def download_employee_import_protocol(
    import_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Выгружает полный CSV-протокол сессии импорта с защитой от formula injection в Excel."""
    filename, content = await get_employee_import_protocol_csv(db, import_id)
    return Response(
        content=content,
        media_type=CSV_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )

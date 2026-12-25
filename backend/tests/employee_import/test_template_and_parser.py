from io import BytesIO

import openpyxl
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.employee import Employee
from tests.employee_import._helpers import CANONICAL_HEADERS, build_xlsx_bytes

XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def test_download_template_returns_valid_xlsx_with_text_tab_number(client: AsyncClient) -> None:
    """GET /template возвращает валидный .xlsx с 8 каноническими заголовками и текстовым форматом @ на колонке A."""
    response = await client.get("/api/v1/employees/import/template")
    assert response.status_code == 200
    assert response.headers["content-type"] == XLSX_CONTENT_TYPE
    assert response.headers["content-disposition"] == 'attachment; filename="employees-import-template.xlsx"'

    wb = openpyxl.load_workbook(BytesIO(response.content))
    assert wb.sheetnames == ["Сотрудники"]
    ws = wb["Сотрудники"]
    assert [ws.cell(row=1, column=col).value for col in range(1, 9)] == list(CANONICAL_HEADERS)
    assert ws.cell(row=1, column=1).number_format == "@"
    assert ws.cell(row=2, column=1).number_format == "@"
    assert ws.column_dimensions["A"].number_format == "@"


async def test_import_routes_take_precedence_over_employee_id(client: AsyncClient) -> None:
    """Маршрут /api/v1/employees/import не перехватывается /api/v1/employees/{employee_id}."""
    response = await client.get("/api/v1/employees/import")
    assert response.status_code == 200
    assert response.json()["items"] == []
    assert response.json()["total"] == 0


async def test_template_requires_admin(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
) -> None:
    """Шаблон доступен только системной роли admin (401 без токена, 403 для employee/manager)."""
    assert (await anon_client.get("/api/v1/employees/import/template")).status_code == 401
    assert (await employee_client.get("/api/v1/employees/import/template")).status_code == 403
    assert (await manager_client.get("/api/v1/employees/import/template")).status_code == 403


async def test_preview_rejects_invalid_extension_and_empty_file(client: AsyncClient) -> None:
    """POST /preview отклоняет неподдерживаемое расширение и пустой файл кодом 422."""
    bad_ext = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("employees.txt", b"hello", "text/plain")},
    )
    assert bad_ext.status_code == 422

    empty_xlsx = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("employees.xlsx", b"", XLSX_CONTENT_TYPE)},
    )
    assert empty_xlsx.status_code == 422

    headers_only = build_xlsx_bytes([CANONICAL_HEADERS])
    no_data = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("employees.xlsx", headers_only, XLSX_CONTENT_TYPE)},
    )
    assert no_data.status_code == 422


async def test_xlsx_uncached_formulas_treated_as_empty_cells(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Формулы Excel без кэшированного значения (data_only=True -> None) считаются пустыми ячейками."""
    xlsx = build_xlsx_bytes([CANONICAL_HEADERS, ["=1+1", "Формула", "Тест", None, "formula-cell@x.ru", None, None, "=20+8"]])
    preview = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("formula-empty.xlsx", xlsx, XLSX_CONTENT_TYPE)},
    )
    assert preview.status_code == 200
    body = preview.json()
    assert body["new_rows"] == 1
    assert body["error_rows"] == 0

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": body["import_id"], "mode": "add"},
    )
    assert confirm.status_code == 200
    async with db_session_factory() as db:
        emp = (await db.execute(select(Employee).where(Employee.email == "formula-cell@x.ru"))).scalar_one()
        assert emp.tab_number is None
        assert emp.annual_vacation_days == 28

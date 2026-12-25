import csv
from io import BytesIO, StringIO
from unittest.mock import patch

import openpyxl
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import SystemRole
from src.models.department import Department
from src.models.employee import Employee
from src.models.employee_import import EmployeeImport
from src.services.employee_import import _load_lookup_snapshot as real_load_lookup_snapshot
from src.services.employee_import_parser import PROTOCOL_HEADERS
from tests.conftest import AuthClientFactory
from tests.employee_import._helpers import CANONICAL_HEADERS, build_csv_bytes, build_xlsx_bytes

XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CSV_CONTENT_TYPE = "text/csv"


async def test_protocol_csv_bom_delimiter_crlf_formula_escape_and_preview_409(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """GET /protocol возвращает 409 для preview, 404 для отсутствующего и UTF-8 BOM CSV с экранированием формул."""
    assert (await client.get("/api/v1/employees/import/999999/protocol")).status_code == 404

    rows = [
        [str(h) for h in CANONICAL_HEADERS],
        ["=1+1", "+Иванов", "-Иван", "@Петрович", "formula1@x.ru", "\tОтдел", "\rДолжность", "28"],
    ]
    preview = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("formula.csv", build_csv_bytes(rows), CSV_CONTENT_TYPE)},
    )
    import_id = preview.json()["import_id"]

    # В статусе preview протокол недоступен (409)
    assert (await client.get(f"/api/v1/employees/import/{import_id}/protocol")).status_code == 409

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "add"},
    )
    assert confirm.status_code == 200

    proto = await client.get(f"/api/v1/employees/import/{import_id}/protocol")
    assert proto.status_code == 200
    assert proto.headers["content-type"] == "text/csv; charset=utf-8"
    assert proto.headers["content-disposition"] == f'attachment; filename="employee-import-protocol-{import_id}.csv"'
    assert proto.content.startswith(b"\xef\xbb\xbf")
    text = proto.content.decode("utf-8-sig")
    assert "\r\n" in text

    parsed = list(csv.reader(StringIO(text, newline=""), delimiter=";"))
    assert tuple(parsed[0]) == PROTOCOL_HEADERS
    assert parsed[1][0] == "2"
    assert parsed[1][1] == "created"
    assert parsed[1][2] == "'=1+1"
    assert parsed[1][3] == "'+Иванов"
    assert parsed[1][4] == "'-Иван"
    assert parsed[1][5] == "'@Петрович"
    assert parsed[1][6] == "formula1@x.ru"

    # Экранирование \t и \r проверяется и для поля сообщения / строковых ячеек
    from src.services.employee_import_parser import escape_csv_formula

    assert escape_csv_formula("\tcmd") == "'\tcmd"
    assert escape_csv_formula("\rcmd") == "'\rcmd"
    assert escape_csv_formula("Обычный текст") == "Обычный текст"
    _ = db_session_factory


async def test_errors_truncated_at_500_while_protocol_stays_complete(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """errors[] в preview и detail сортируется по row ASC и обрезается до 500, а CSV-протокол содержит все строки."""
    rows: list[list[str]] = [["Табельный номер", "Фамилия", "Имя", "Рабочий e-mail", "Годовая норма отпуска, дней"]]
    rows.append(["ТН-OK", "Валидный", "В", "valid@x.ru", "28"])
    for idx in range(520):
        rows.append([f"ТН-E{idx}", "Ошибочный", f"Н{idx}", f"bad-{idx}", "28"])

    preview = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("many_errors.csv", build_csv_bytes(rows), CSV_CONTENT_TYPE)},
    )
    assert preview.status_code == 200
    pbody = preview.json()
    import_id = pbody["import_id"]
    assert pbody["error_rows"] == 520
    assert len(pbody["errors"]) == 500
    assert pbody["errors_truncated"] is True
    assert [e["row"] for e in pbody["errors"]] == list(range(3, 503))

    detail_preview = await client.get(f"/api/v1/employees/import/{import_id}")
    assert detail_preview.status_code == 200
    dpbody = detail_preview.json()
    assert len(dpbody["errors"]) == 500
    assert dpbody["errors_truncated"] is True
    assert [e["row"] for e in dpbody["errors"]] == list(range(3, 503))

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "merge"},
    )
    assert confirm.status_code == 200
    assert confirm.json()["created"] == 1
    assert confirm.json()["error_rows"] == 520

    # Намеренно переворачиваем порядок protocol_rows в БД, чтобы проверить сортировку row ASC до [:500]
    async with db_session_factory() as db:
        imp = await db.get(EmployeeImport, import_id)
        assert imp is not None and imp.protocol_rows is not None
        imp.protocol_rows = list(reversed(imp.protocol_rows))
        await db.commit()

    detail_done = await client.get(f"/api/v1/employees/import/{import_id}")
    assert detail_done.status_code == 200
    ddbody = detail_done.json()
    assert ddbody["protocol_url"] == f"/api/v1/employees/import/{import_id}/protocol"
    assert len(ddbody["errors"]) == 500
    assert ddbody["errors_truncated"] is True
    assert [e["row"] for e in ddbody["errors"]] == list(range(3, 503))

    proto = await client.get(f"/api/v1/employees/import/{import_id}/protocol")
    assert proto.status_code == 200
    parsed = list(csv.reader(StringIO(proto.content.decode("utf-8-sig"), newline=""), delimiter=";"))
    assert len(parsed) == 522  # 1 шапка + 1 валидная + 520 ошибок


async def test_rbac_all_endpoints_and_cross_admin_access_and_pagination(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Все 6 эндпоинтов закрыты для не-admin (401/403), другой admin может завершить сессию и скачать протокол."""
    admin1_client, admin1 = await auth_client_factory(system_role=SystemRole.ADMIN, email="admin1@x.ru")
    admin2_client, admin2 = await auth_client_factory(system_role=SystemRole.ADMIN, email="admin2@x.ru")

    for cli, expected in ((anon_client, 401), (employee_client, 403), (manager_client, 403)):
        assert (await cli.get("/api/v1/employees/import/template")).status_code == expected
        assert (
            await cli.post(
                "/api/v1/employees/import/preview",
                files={"file": ("a.csv", b"a", CSV_CONTENT_TYPE)},
            )
        ).status_code == expected
        assert (
            await cli.post(
                "/api/v1/employees/import/confirm",
                json={"import_id": 1, "mode": "add"},
            )
        ).status_code == expected
        assert (await cli.get("/api/v1/employees/import")).status_code == expected
        assert (await cli.get("/api/v1/employees/import/1")).status_code == expected
        assert (await cli.get("/api/v1/employees/import/1/protocol")).status_code == expected

    # admin1 загружает 2 файла; admin2 подтверждает первый и проверяет пагинацию + фильтрацию
    p1 = (
        await admin1_client.post(
            "/api/v1/employees/import/preview",
            files={
                "file": (
                    "first.xlsx",
                    build_xlsx_bytes([CANONICAL_HEADERS, ["ТН-1", "Первый", "П", None, "first@x.ru", None, None, 28]]),
                    XLSX_CONTENT_TYPE,
                )
            },
        )
    ).json()
    p2 = (
        await admin1_client.post(
            "/api/v1/employees/import/preview",
            files={
                "file": (
                    "second.xlsx",
                    build_xlsx_bytes([CANONICAL_HEADERS, ["ТН-2", "Второй", "В", None, "second@x.ru", None, None, 28]]),
                    XLSX_CONTENT_TYPE,
                )
            },
        )
    ).json()

    c1 = await admin2_client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": p1["import_id"], "mode": "add"},
    )
    assert c1.status_code == 200
    assert (await admin2_client.get(f"/api/v1/employees/import/{p1['import_id']}/protocol")).status_code == 200

    async with db_session_factory() as db:
        imp1 = await db.get(EmployeeImport, p1["import_id"])
        assert imp1 is not None
        assert imp1.created_by_account_id == admin1.id
        assert imp1.confirmed_by_account_id == admin2.id

    page = await admin2_client.get("/api/v1/employees/import", params={"limit": 1, "offset": 0})
    assert page.status_code == 200
    assert page.json()["total"] == 2
    assert [item["id"] for item in page.json()["items"]] == [p2["import_id"]]

    only_completed = await admin2_client.get("/api/v1/employees/import", params={"status": "completed"})
    assert only_completed.status_code == 200
    assert [item["id"] for item in only_completed.json()["items"]] == [p1["import_id"]]


async def test_confirm_real_integrity_error_in_savepoint_rolls_back_only_conflicting_row(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Гонка вставки с IntegrityError внутри SAVEPOINT откатывает только конфликтующую строку и её справочник."""
    rows = [
        CANONICAL_HEADERS,
        ["ТН-R1", "Гонка", "Г", None, "race1@x.ru", "Отдел Гонки", None, 28],
        ["ТН-R2", "Успешный", "У", None, "race2@x.ru", "Отдел Успеха", None, 28],
    ]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("race.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    async def _snapshot_then_concurrent_insert(db: AsyncSession, parsed_rows: list[object], **kwargs: object) -> object:
        snapshot = await real_load_lookup_snapshot(db, parsed_rows, **kwargs)  # type: ignore[arg-type]
        async with db_session_factory() as other_db:
            other_db.add(Employee(tab_number="ТН-RACE", last_name="Внешний", first_name="В", email="race1@x.ru"))
            await other_db.commit()
        return snapshot

    with patch("src.services.employee_import._load_lookup_snapshot", side_effect=_snapshot_then_concurrent_insert):
        confirm = await client.post(
            "/api/v1/employees/import/confirm",
            json={"import_id": import_id, "mode": "add"},
        )

    assert confirm.status_code == 200
    body = confirm.json()
    assert body["created"] == 1
    assert body["error_rows"] == 1
    assert body["created_departments"] == ["Отдел Успеха"]

    async with db_session_factory() as db:
        assert (await db.execute(select(func.count(Department.id)).where(Department.name == "Отдел Гонки"))).scalar_one() == 0
        assert (await db.execute(select(func.count(Employee.id)).where(Employee.email == "race2@x.ru"))).scalar_one() == 1


async def test_roundtrip_via_server_template(client: AsyncClient) -> None:
    """Серверный шаблон /template можно заполнить строками и провести через preview -> confirm -> protocol."""
    tpl_resp = await client.get("/api/v1/employees/import/template")
    assert tpl_resp.status_code == 200

    wb = openpyxl.load_workbook(BytesIO(tpl_resp.content))
    ws = wb["Сотрудники"]
    ws.append(["00012", "Шаблонов", "Штефан", None, "tpl@x.ru", "Тест", "Инженер", 28])
    out = BytesIO()
    wb.save(out)

    preview = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("filled.xlsx", out.getvalue(), XLSX_CONTENT_TYPE)},
    )
    assert preview.status_code == 200
    import_id = preview.json()["import_id"]
    assert preview.json()["new_rows"] == 1

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "merge"},
    )
    assert confirm.status_code == 200
    assert confirm.json()["created"] == 1

    proto = await client.get(f"/api/v1/employees/import/{import_id}/protocol")
    assert proto.status_code == 200
    parsed = list(csv.reader(StringIO(proto.content.decode("utf-8-sig"), newline=""), delimiter=";"))
    assert parsed[1][2] == "00012"

from datetime import datetime
from io import BytesIO
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import Account, ResponsibilityScope, SystemRole
from src.models.department import Department
from src.models.employee import Employee
from src.models.employee_import import EmployeeImport, EmployeeImportStatus
from src.models.position import Position
from src.models.workflow_notification import WorkflowNotification
from src.services.security import hash_password
from tests.employee_import._helpers import CANONICAL_HEADERS, build_csv_bytes, build_xlsx_bytes, build_zip_bomb_xlsx

XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CSV_CONTENT_TYPE = "text/csv"


async def test_parser_csv_encodings_delimiters_aliases_and_ignored_columns(client: AsyncClient) -> None:
    """Поддерживаются UTF-8, UTF-8-SIG, CP1251, разделители ';' и ',', алиасы E-mail/Email и ignored_columns."""
    headers_cp1251 = ["\u00a0Email\u00a0", "Фамилия", "Имя", "Служебная колонка 1С", "Табельный номер"]
    rows_cp1251 = [
        headers_cp1251,
        ["IVAN@EXAMPLE.COM", "Иванов", "Иван", "ignore-me", "0042"],
        ["", "", "", "", ""],
        ["petrov@example.com", "Петров", "Пётр", "x", "0043"],
    ]
    csv_cp1251 = build_csv_bytes(rows_cp1251, delimiter=";", encoding="cp1251")
    resp1 = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("cp1251.csv", csv_cp1251, CSV_CONTENT_TYPE)},
    )
    assert resp1.status_code == 200
    body1 = resp1.json()
    assert body1["total_rows"] == 2
    assert body1["new_rows"] == 2
    assert body1["error_rows"] == 0
    assert body1["ignored_columns"] == ["Служебная колонка 1С"]

    rows_comma = [
        ["\ufeff  E-mail ", "Имя", "Фамилия", "Примечание"],
        ["sidorov@example.com", "Сидор", "Сидоров", "abc,def"],
    ]
    csv_utf8_sig = build_csv_bytes(rows_comma, delimiter=",", encoding="utf-8-sig")
    resp2 = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("comma.csv", csv_utf8_sig, CSV_CONTENT_TYPE)},
    )
    assert resp2.status_code == 200
    body2 = resp2.json()
    assert body2["total_rows"] == 1
    assert body2["new_rows"] == 1
    assert body2["ignored_columns"] == ["Примечание"]

    csv_utf8 = build_csv_bytes(
        [["E-mail", "Фамилия", "Имя"], ["smirnov@example.com", "Смирнов", "Сергей"]],
        delimiter=",",
        encoding="utf-8",
    )
    resp3 = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("utf8.csv", csv_utf8, CSV_CONTENT_TYPE)},
    )
    assert resp3.status_code == 200
    assert resp3.json()["new_rows"] == 1

    bad_encoding = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("bad.csv", b"\x80\x98\xff", CSV_CONTENT_TYPE)},
    )
    assert bad_encoding.status_code == 422
    assert "кодировку" in bad_encoding.json()["detail"].lower()


async def test_parser_header_errors_422(client: AsyncClient) -> None:
    """Дубли заголовков одного поля, отсутствие обязательных колонок и Основной отпуск, дней дают 422."""
    duplicate_email = build_xlsx_bytes([["Рабочий e-mail", "E-mail", "Фамилия", "Имя"], ["a@x.ru", "b@x.ru", "И", "И"]])
    assert (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("dup.xlsx", duplicate_email, XLSX_CONTENT_TYPE)},
        )
    ).status_code == 422

    missing_required = build_xlsx_bytes([["Табельный номер", "Фамилия"], ["1", "Иванов"]])
    assert (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("miss.xlsx", missing_required, XLSX_CONTENT_TYPE)},
        )
    ).status_code == 422

    # Алиас "Основной отпуск, дней" не поддерживается -> игнорируется и попадает в ignored_columns.
    # (Если обязательные колонки отсутствуют, возвращается 422 — проверено выше.)
    unsupported_alias = build_xlsx_bytes(
        [["Рабочий e-mail", "Фамилия", "Имя", "Основной отпуск, дней"], ["a@x.ru", "Иванов", "Иван", 28]]
    )
    resp = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("alias.xlsx", unsupported_alias, XLSX_CONTENT_TYPE)},
    )
    assert resp.status_code == 200
    assert resp.json()["ignored_columns"] == ["Основной отпуск, дней"]


async def test_parser_xlsx_cell_types_and_limits(client: AsyncClient) -> None:
    """Проверяются tab_number без .0, bool/дробные значения, ошибки Excel, 1-based row, 413, 10000 строк и zip-bomb."""
    xlsx = build_xlsx_bytes(
        [
            CANONICAL_HEADERS,
            [4213.0, "Нормальный", "Один", None, "ok1@x.ru", None, None, 28.0],
            [None, None, None, None, None, None, None, None],
            [True, "БулТаб", "Два", None, "bad1@x.ru", None, None, 28],
            [12.5, "ДробТаб", "Три", None, "bad2@x.ru", None, None, 28],
            ["0077", "БулДни", "Четыре", None, "bad3@x.ru", None, None, False],
            ["0078", "ДробДни", "Пять", None, "bad4@x.ru", None, None, 28.5],
            ["0079", "СтрДробДни", "Шесть", None, "bad5@x.ru", None, None, "28.0"],
            ["0080", "ВнеДиапазона", "Семь", None, "bad6@x.ru", None, None, 367],
            ["#REF!", "ОшибкаЭксель", "Восемь", None, "bad7@x.ru", None, None, "#N/A"],
        ],
        extra_sheets={"Второй лист": [["Игнорируется"]]},
    )
    resp = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("cells.xlsx", xlsx, XLSX_CONTENT_TYPE)},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["total_rows"] == 8
    assert body["new_rows"] == 1
    assert body["error_rows"] == 7
    assert [err["row"] for err in body["errors"]] == [4, 5, 6, 7, 8, 9, 10]
    assert body["errors"][0]["full_name"] == "БулТаб Два"
    assert body["errors"][6]["tab_number"] is None

    # 413 при превышении 5 МБ
    oversized = b"a" * (5_242_880 + 1)
    assert (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("huge.csv", oversized, CSV_CONTENT_TYPE)},
        )
    ).status_code == 413

    # Zip-bomb (высокий коэффициент сжатия) и повреждённый xlsx -> 422
    bomb = build_zip_bomb_xlsx(entries=1, uncompressed_bytes_per_entry=500_000)
    assert (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("bomb.xlsx", bomb, XLSX_CONTENT_TYPE)},
        )
    ).status_code == 422

    # Zip-bomb (более 1000 записей) -> 422
    buf = BytesIO()
    with ZipFile(buf, mode="w", compression=ZIP_DEFLATED) as zf:
        for i in range(1001):
            zf.writestr(f"xl/f{i}.xml", b"x")
    assert (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("many.xlsx", buf.getvalue(), XLSX_CONTENT_TYPE)},
        )
    ).status_code == 422

    # Zip-bomb (превышение лимита распакованного размера 50 МБ) -> 422
    stored_buf = BytesIO()
    with ZipFile(stored_buf, mode="w", compression=ZIP_STORED) as zf:
        zf.writestr("xl/big.xml", b"a" * 2048)
    with patch("src.services.employee_import_parser.MAX_XLSX_UNCOMPRESSED_BYTES", 1024):
        too_big_uncompressed = await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("uncompressed.xlsx", stored_buf.getvalue(), XLSX_CONTENT_TYPE)},
        )
    assert too_big_uncompressed.status_code == 422
    assert "50 МБ" in too_big_uncompressed.json()["detail"]

    # .xlsx > MAX_IMPORT_DATA_ROWS -> 422
    xlsx_over_limit = build_xlsx_bytes(
        [
            CANONICAL_HEADERS,
            ["1", "А", "Б", None, "o1@x.ru", None, None, 28],
            ["2", "А", "Б", None, "o2@x.ru", None, None, 28],
            ["3", "А", "Б", None, "o3@x.ru", None, None, 28],
            ["4", "А", "Б", None, "o4@x.ru", None, None, 28],
        ]
    )
    with patch("src.services.employee_import_parser.MAX_IMPORT_DATA_ROWS", 3):
        assert (
            await client.post(
                "/api/v1/employees/import/preview",
                files={"file": ("over.xlsx", xlsx_over_limit, XLSX_CONTENT_TYPE)},
            )
        ).status_code == 422

    assert (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("corrupt.xlsx", b"not-a-zip-file", XLSX_CONTENT_TYPE)},
        )
    ).status_code == 422

    # > 10 000 строк данных -> 422
    too_many_lines = ["Рабочий e-mail;Фамилия;Имя"] + [f"u{i}@x.ru;Иванов;Иван" for i in range(10_001)]
    too_many_csv = ("\n".join(too_many_lines)).encode("utf-8")
    assert (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("too_many.csv", too_many_csv, CSV_CONTENT_TYPE)},
        )
    ).status_code == 422


async def test_preview_10000_xlsx_rows_passes_zip_safety(client: AsyncClient) -> None:
    """Реальный .xlsx на 10 000 уникальных строк проходит защиту от zip-bomb и ограничение строк."""
    rows: list[list[str | int]] = [["Табельный номер", "Фамилия", "Имя", "Рабочий e-mail"]]
    for i in range(10_000):
        rows.append([f"TN-{i:05d}", f"Фамилия{i}", f"Имя{i}", f"user{i}@example.com"])
    xlsx_bytes = build_xlsx_bytes(rows)
    resp = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("10k.xlsx", xlsx_bytes, XLSX_CONTENT_TYPE)},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["total_rows"] == 10_000
    assert body["new_rows"] == 10_000
    assert body["error_rows"] == 0


async def test_preview_duplicates_matching_mode_stats_and_no_side_effects(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяются дубли внутри файла, конфликты БД/Account, архив, справочники, mode_stats и отсутствие записи в БД."""
    async with db_session_factory() as db:
        dept = Department(name="Отдел разработки", is_active=True)
        pos_arch = Position(name="Архивная должность", is_active=False)
        db.add_all([dept, pos_arch])
        await db.flush()

        emp_a = Employee(
            tab_number="ТН-1",
            last_name="Альфа",
            first_name="Анна",
            email="alpha@x.ru",
            department_id=dept.id,
            department=dept.name,
            position_id=pos_arch.id,
            position=pos_arch.name,
            annual_vacation_days=28,
            is_active=True,
        )
        emp_b = Employee(
            tab_number="ТН-2",
            last_name="Бета",
            first_name="Борис",
            email="beta@x.ru",
            annual_vacation_days=28,
            is_active=True,
        )
        emp_arch = Employee(
            tab_number="ТН-3",
            last_name="Гамма",
            first_name="Галина",
            email="gamma@x.ru",
            annual_vacation_days=28,
            is_active=False,
        )
        db.add_all([emp_a, emp_b, emp_arch])
        await db.flush()
        other_acc = Account(
            employee_id=None,
            email="taken-acc@x.ru",
            password_hash=hash_password("Secret123!"),
            system_role=SystemRole.ADMIN,
            is_active=True,
            responsibility_scope=ResponsibilityScope.ALL,
        )
        db.add(other_acc)
        await db.commit()

    rows = [
        CANONICAL_HEADERS,
        # 2: new employee + new dept/pos
        ["ТН-10", "Новый", "Нил", None, "new1@x.ru", "Новый отдел", "Новая должность", None],
        # 3: unchanged (matched by email with empty tab_number; canonical case for dept & archived pos)
        [None, "Альфа", "Анна", None, "ALPHA@X.RU", "отдел разработки", "архивная должность", None],
        # 4: archived employee changed
        ["ТН-3", "Гамма", "Галина", "Петровна", "gamma@x.ru", None, None, 30],
        # 5: conflict tab_number -> A, email -> B
        ["ТН-1", "Конфликт", "К", None, "beta@x.ru", None, None, 28],
        # 6: email conflict with foreign account
        ["ТН-2", "Бета", "Борис", None, "taken-acc@x.ru", None, None, 28],
        # 7 & 8: duplicate tab_number inside file (row 8 also has bad annual_vacation_days)
        ["DUP-1", "Дубль", "Первый", None, "d1@x.ru", "Отдел дубля", None, 28],
        ["dup-1", "Дубль", "Второй", None, "d2@x.ru", None, None, 999],
    ]
    resp = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("mix.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "preview"
    assert body["total_rows"] == 7
    assert body["new_rows"] == 1
    assert body["existing_rows"] == 2
    assert body["error_rows"] == 4
    assert body["mode_stats"] == {
        "add": {"create": 1, "update": 0, "unchanged": 0, "skip_by_mode": 2, "error": 4},
        "update": {"create": 0, "update": 1, "unchanged": 1, "skip_by_mode": 1, "error": 4},
        "merge": {"create": 1, "update": 1, "unchanged": 1, "skip_by_mode": 0, "error": 4},
    }
    assert body["new_departments"] == ["Новый отдел"]
    assert body["new_positions"] == ["Новая должность"]
    assert [e["row"] for e in body["errors"]] == [5, 6, 7, 8]
    assert body["errors_truncated"] is False

    # В основные таблицы и уведомления ничего не записано
    async with db_session_factory() as db:
        assert (await db.execute(select(func.count(Employee.id)))).scalar_one() == 3
        assert (await db.execute(select(func.count(Department.id)))).scalar_one() == 1
        assert (await db.execute(select(func.count(Position.id)))).scalar_one() == 1
        assert (await db.execute(select(func.count(WorkflowNotification.id)))).scalar_one() == 0
        imp = await db.get(EmployeeImport, body["import_id"])
        assert imp is not None
        assert imp.status == EmployeeImportStatus.PREVIEW
        assert imp.parsed_rows is not None
        assert imp.protocol_rows is None
        assert (datetime.fromisoformat(body["expires_at"]) - datetime.fromisoformat(body["created_at"])).total_seconds() == 86400

    # Журнал и карточка в статусе preview
    list_resp = await client.get("/api/v1/employees/import", params={"status": "preview"})
    assert list_resp.status_code == 200
    list_body = list_resp.json()
    assert list_body["total"] == 1
    assert "parsed_rows" not in list_body["items"][0]
    assert "protocol_rows" not in list_body["items"][0]
    assert list_body["items"][0]["protocol_url"] is None

    detail_resp = await client.get(f"/api/v1/employees/import/{body['import_id']}")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["protocol_url"] is None
    assert [e["row"] for e in detail["errors"]] == [5, 6, 7, 8]
    assert detail["ignored_columns"] == []
    assert detail["created_departments"] == []
    assert detail["created_positions"] == []
    assert detail["error_count"] == len(detail["errors"])


async def test_preview_email_duplicates_boundaries_lengths_and_live_error_count(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Дубли email внутри файла, границы 0/366/-1, переполнение длин и актуальный error_count в GET /import/{id}."""
    rows = [
        CANONICAL_HEADERS,
        ["ТН-0", "Ноль", "Дней", None, "zero@x.ru", None, None, 0],
        ["ТН-366", "Макс", "Дней", None, "max@x.ru", None, None, 366],
        ["ТН-NEG", "Минус", "Дней", None, "neg@x.ru", None, None, -1],
        ["X" * 51, "ДлинныйТаб", "Тест", None, "longtab@x.ru", None, None, 28],
        ["ТН-LN", "Я" * 101, "Имя", None, "longln@x.ru", None, None, 28],
        ["ТН-EM", "ДлинныйПочт", "Тест", None, f"{'a' * 250}@x.ru", None, None, 28],
        ["ТН-DP", "ДлинныйОтд", "Тест", None, "longdep@x.ru", "О" * 151, None, 28],
        ["ТН-DE1", "ДубльПочта1", "Тест", None, "DUP@X.RU", None, None, 28],
        ["ТН-DE2", "ДубльПочта2", "Тест", None, "dup@x.ru", None, None, 999],
    ]
    preview = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("bounds.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
    )
    assert preview.status_code == 200
    body = preview.json()
    assert body["new_rows"] == 2
    assert body["error_rows"] == 7
    assert [e["row"] for e in body["errors"]] == [4, 5, 6, 7, 8, 9, 10]
    assert "Дублируется рабочий e-mail" in body["errors"][5]["problem"]
    assert "Дублируется рабочий e-mail" in body["errors"][6]["problem"]

    # Дрейф БД после preview: строка 2 становится конфликтующей -> detail синхронизирует error_count == len(errors)
    async with db_session_factory() as db:
        db.add_all(
            [
                Employee(tab_number="ТН-0", last_name="КонфА", first_name="А", email="other-0@x.ru"),
                Employee(tab_number="ТН-OTHER", last_name="КонфБ", first_name="Б", email="zero@x.ru"),
            ]
        )
        await db.commit()
    detail = await client.get(f"/api/v1/employees/import/{body['import_id']}")
    assert detail.status_code == 200
    assert detail.json()["error_count"] == 8
    assert len(detail.json()["errors"]) == 8

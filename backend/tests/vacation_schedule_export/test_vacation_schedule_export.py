from datetime import datetime
from io import BytesIO

import openpyxl
from httpx import AsyncClient

from tests.vacation_schedule_export._helpers import (
    accrue_year,
    approve_vacation_request,
    archive_control_group,
    archive_employee,
    assign_member_roles,
    cancel_vacation_request,
    create_control_group,
    create_employee,
    create_role,
    create_vacation_request,
    import_calendar_2027,
    reject_vacation_request,
)

EXPECTED_HEADERS = [
    "Табельный номер",
    "ФИО",
    "Подразделение",
    "Должность",
    "Контрольные группы (роли)",
    "Вид отпуска",
    "Дата начала",
    "Дата окончания",
    "Календарных дней",
    "Списываемых дней",
    "Исключено праздников",
    "Статус заявки",
    "Статус сотрудника",
    "Комментарий",
]
XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def test_export_empty_schedule_returns_valid_xlsx_and_headers(client: AsyncClient) -> None:
    """Пустая выборка возвращает 200 OK, корректные заголовки HTTP и пустой лист с 14 колонками."""
    response = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2026})
    assert response.status_code == 200
    assert response.headers["content-type"] == XLSX_CONTENT_TYPE
    assert response.headers["content-disposition"] == 'attachment; filename="vacation-schedule-2026.xlsx"'

    wb = openpyxl.load_workbook(BytesIO(response.content))
    assert wb.sheetnames == ["График отпусков"]
    ws = wb["График отпусков"]

    assert ws.max_row == 1
    assert ws.max_column == 14
    assert [ws.cell(row=1, column=col).value for col in range(1, 15)] == EXPECTED_HEADERS
    assert ws.freeze_panes == "A2"
    assert ws.auto_filter.ref == "A1:N1"
    assert list(ws.merged_cells.ranges) == []
    assert all(ws.cell(row=1, column=col).font.bold is True for col in range(1, 15))
    assert all(ws.cell(row=1, column=col).alignment.wrap_text is True for col in range(1, 15))


async def test_export_boundary_years_accepted(client: AsyncClient) -> None:
    """Граничные годы 1900 и 2100 принимаются и возвращают корректный файл с нужным filename."""
    for year in (1900, 2100):
        resp = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": year})
        assert resp.status_code == 200
        assert resp.headers["content-disposition"] == f'attachment; filename="vacation-schedule-{year}.xlsx"'


async def test_export_validates_year_and_query_params(client: AsyncClient) -> None:
    """Отсутствующий или некорректный год и невалидные фильтры возвращают 422."""
    missing_year = await client.get("/api/v1/reports/vacation-schedule.xlsx")
    assert missing_year.status_code == 422

    low_year = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 1899})
    assert low_year.status_code == 422

    high_year = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2101})
    assert high_year.status_code == 422

    bad_group = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2026, "control_group_id": 0},
    )
    assert bad_group.status_code == 422

    bad_status = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2026, "status": "unknown"},
    )
    assert bad_status.status_code == 422


async def test_export_single_approved_request_columns_types_and_mn_groups(client: AsyncClient) -> None:
    """Одна согласованная заявка выгружается в 1 строку со всеми 14 колонками, типами и M:N группами."""
    await import_calendar_2027(client)

    role_dev = await create_role(client, "Разработчик", "#1E88E5")
    role_analyst = await create_role(client, "Аналитик", "#43A047")
    role_qa = await create_role(client, "Тестировщик", "#FB8C00")

    group_beta = await create_control_group(client, "Бета")
    group_alpha = await create_control_group(client, "Альфа")

    emp = await create_employee(
        client,
        "Иванов",
        "Иван",
        "ivanov@example.com",
        middle_name="Иванович",
        tab_number="00042",
        department="Разработка",
        position="Ведущий программист",
    )
    await assign_member_roles(client, group_beta["id"], emp["id"], [role_qa["id"]])
    await assign_member_roles(client, group_alpha["id"], emp["id"], [role_dev["id"], role_analyst["id"]])
    await accrue_year(client, emp["id"], 2027)

    req = await create_vacation_request(
        client,
        emp["id"],
        "2027-05-01",
        "2027-05-10",
        comment="Майский отпуск",
    )
    await approve_vacation_request(client, req["id"])

    response = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027})
    assert response.status_code == 200
    assert response.headers["content-disposition"] == 'attachment; filename="vacation-schedule-2027.xlsx"'

    wb = openpyxl.load_workbook(BytesIO(response.content))
    ws = wb["График отпусков"]

    assert ws.max_row == 2
    assert ws.auto_filter.ref == "A1:N2"
    assert list(ws.merged_cells.ranges) == []

    row_values = [ws.cell(row=2, column=col).value for col in range(1, 15)]
    assert row_values == [
        "00042",
        "Иванов Иван Иванович",
        "Разработка",
        "Ведущий программист",
        "Альфа (Аналитик, Разработчик); Бета (Тестировщик)",
        "Ежегодный оплачиваемый",
        datetime(2027, 5, 1, 0, 0),
        datetime(2027, 5, 10, 0, 0),
        10,
        8,
        2,
        "Согласована",
        "Активен",
        "Майский отпуск",
    ]

    assert ws.cell(row=2, column=1).number_format == "@"
    assert ws.cell(row=2, column=1).data_type == "s"
    assert ws.cell(row=2, column=7).number_format == "DD.MM.YYYY"
    assert ws.cell(row=2, column=8).number_format == "DD.MM.YYYY"
    assert ws.cell(row=2, column=9).number_format == "0"
    assert ws.cell(row=2, column=10).number_format == "0"
    assert ws.cell(row=2, column=11).number_format == "0"


async def test_export_year_overlap_no_clamping_and_deterministic_sorting(client: AsyncClient) -> None:
    """Переходящие отпуска не обрезаются, а строки сортируются по подразделению (NULL в конце), ФИО, дате и id."""
    await import_calendar_2027(client)

    emp_no_dept = await create_employee(
        client,
        "Абрамов",
        "Алексей",
        "abramov@example.com",
    )
    emp_b_dept = await create_employee(
        client,
        "Иванов",
        "Борис",
        "ivanov_b@example.com",
        department="бухгалтерия",
    )
    emp_a_dept_same_fio_1 = await create_employee(
        client,
        "Петров",
        "Пётр",
        "petrov1@example.com",
        department="Аналитика",
    )
    emp_a_dept_same_fio_2 = await create_employee(
        client,
        "Петров",
        "Пётр",
        "petrov2@example.com",
        department="Аналитика",
    )

    for emp in (emp_no_dept, emp_b_dept, emp_a_dept_same_fio_1, emp_a_dept_same_fio_2):
        await accrue_year(client, emp["id"], 2026)
        await accrue_year(client, emp["id"], 2027)

    # Заявка полностью в 2026 не должна попасть в 2027
    req_2026_only = await create_vacation_request(client, emp_no_dept["id"], "2026-10-01", "2026-10-05")
    await approve_vacation_request(client, req_2026_only["id"])

    # Переходящий отпуск 2026-12-28 .. 2027-01-10:
    # В 2027-01-01..2027-01-08 — 8 праздников по calendar.xml => 14 календарных, 8 праздников, 6 списываемых
    req_cross_year = await create_vacation_request(client, emp_no_dept["id"], "2026-12-28", "2027-01-10")
    await approve_vacation_request(client, req_cross_year["id"])

    # Заявка с более ранней датой создана позже (больший id), чтобы проверить сортировку по start_date ASC
    req_b_later = await create_vacation_request(client, emp_b_dept["id"], "2027-06-01", "2027-06-03")
    req_b_earlier = await create_vacation_request(client, emp_b_dept["id"], "2027-04-01", "2027-04-02")
    for req in (req_b_later, req_b_earlier):
        await approve_vacation_request(client, req["id"])

    # Сотрудники с одинаковым ФИО и подразделением сортируются по employee_id ASC
    req_p2 = await create_vacation_request(client, emp_a_dept_same_fio_2["id"], "2027-03-01", "2027-03-03")
    req_p1 = await create_vacation_request(client, emp_a_dept_same_fio_1["id"], "2027-03-01", "2027-03-02")
    await approve_vacation_request(client, req_p2["id"])
    await approve_vacation_request(client, req_p1["id"])

    resp_2027 = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027})
    assert resp_2027.status_code == 200
    ws_2027 = openpyxl.load_workbook(BytesIO(resp_2027.content))["График отпусков"]

    assert ws_2027.max_row == 6
    actual_order = [
        (
            ws_2027.cell(row=row_idx, column=2).value,
            ws_2027.cell(row=row_idx, column=3).value,
            ws_2027.cell(row=row_idx, column=7).value,
            ws_2027.cell(row=row_idx, column=8).value,
        )
        for row_idx in range(2, 7)
    ]
    assert actual_order == [
        ("Петров Пётр", "Аналитика", datetime(2027, 3, 1, 0, 0), datetime(2027, 3, 2, 0, 0)),
        ("Петров Пётр", "Аналитика", datetime(2027, 3, 1, 0, 0), datetime(2027, 3, 3, 0, 0)),
        ("Иванов Борис", "бухгалтерия", datetime(2027, 4, 1, 0, 0), datetime(2027, 4, 2, 0, 0)),
        ("Иванов Борис", "бухгалтерия", datetime(2027, 6, 1, 0, 0), datetime(2027, 6, 3, 0, 0)),
        ("Абрамов Алексей", None, datetime(2026, 12, 28, 0, 0), datetime(2027, 1, 10, 0, 0)),
    ]
    # Переходящая заявка не обрезается по 31.12 / 01.01 и сохраняет снэпшоты дней
    assert [ws_2027.cell(row=6, column=c).value for c in (9, 10, 11)] == [14, 6, 8]
    # Незаполненные строковые поля не падают и читаются как пустые ячейки
    assert ws_2027.cell(row=6, column=1).value in ("", None)
    assert ws_2027.cell(row=6, column=5).value in ("", None)

    # Та же переходящая заявка попадает и в выгрузку за 2026 год без обрезки
    resp_2026 = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2026})
    assert resp_2026.status_code == 200
    ws_2026 = openpyxl.load_workbook(BytesIO(resp_2026.content))["График отпусков"]
    assert ws_2026.max_row == 3
    assert ws_2026.cell(row=2, column=7).value == datetime(2026, 10, 1, 0, 0)
    assert ws_2026.cell(row=3, column=7).value == datetime(2026, 12, 28, 0, 0)
    assert ws_2026.cell(row=3, column=8).value == datetime(2027, 1, 10, 0, 0)


async def test_export_statuses_and_archived_employees(client: AsyncClient) -> None:
    """Фильтр status (по умолчанию approved, мульти-статус, дедупликация) и архивные сотрудники."""
    await import_calendar_2027(client)

    emp_active = await create_employee(client, "Активный", "Антон", "active@example.com")
    emp_archived = await create_employee(client, "Архивный", "Борис", "archived@example.com")
    await accrue_year(client, emp_active["id"], 2027)
    await accrue_year(client, emp_archived["id"], 2027)

    # Архивный сотрудник с утверждённой заявкой
    req_arch_approved = await create_vacation_request(client, emp_archived["id"], "2027-02-01", "2027-02-05")
    await approve_vacation_request(client, req_arch_approved["id"])
    await archive_employee(client, emp_archived["id"])

    # У активного сотрудника — по одной заявке каждого статуса, причём rejected и approved на одну start_date
    req_rejected = await create_vacation_request(client, emp_active["id"], "2027-03-01", "2027-03-03")
    await reject_vacation_request(client, req_rejected["id"])
    req_approved = await create_vacation_request(client, emp_active["id"], "2027-03-01", "2027-03-04")
    await approve_vacation_request(client, req_approved["id"])
    req_cancelled = await create_vacation_request(client, emp_active["id"], "2027-04-01", "2027-04-02")
    await cancel_vacation_request(client, req_cancelled["id"])
    req_pending = await create_vacation_request(client, emp_active["id"], "2027-05-11", "2027-05-12")
    assert req_pending["status"] == "pending"

    # По умолчанию только approved (включая архивного сотрудника)
    default_resp = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027})
    assert default_resp.status_code == 200
    ws_default = openpyxl.load_workbook(BytesIO(default_resp.content))["График отпусков"]
    assert ws_default.max_row == 3
    assert [
        (ws_default.cell(row=r, column=2).value, ws_default.cell(row=r, column=12).value, ws_default.cell(row=r, column=13).value)
        for r in range(2, 4)
    ] == [
        ("Активный Антон", "Согласована", "Активен"),
        ("Архивный Борис", "Согласована", "В архиве"),
    ]

    # Передача нескольких статусов с дубликатом
    multi_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[
            ("year", "2027"),
            ("status", "pending"),
            ("status", "rejected"),
            ("status", "cancelled"),
            ("status", "pending"),
            ("status", "approved"),
        ],
    )
    assert multi_resp.status_code == 200
    ws_multi = openpyxl.load_workbook(BytesIO(multi_resp.content))["График отпусков"]
    assert ws_multi.max_row == 6
    assert [
        (
            ws_multi.cell(row=r, column=2).value,
            ws_multi.cell(row=r, column=7).value,
            ws_multi.cell(row=r, column=12).value,
            ws_multi.cell(row=r, column=13).value,
        )
        for r in range(2, 7)
    ] == [
        ("Активный Антон", datetime(2027, 3, 1, 0, 0), "Отклонена", "Активен"),
        ("Активный Антон", datetime(2027, 3, 1, 0, 0), "Согласована", "Активен"),
        ("Активный Антон", datetime(2027, 4, 1, 0, 0), "Отменена", "Активен"),
        ("Активный Антон", datetime(2027, 5, 11, 0, 0), "На согласовании", "Активен"),
        ("Архивный Борис", datetime(2027, 2, 1, 0, 0), "Согласована", "В архиве"),
    ]


async def test_export_control_group_and_department_filters(client: AsyncClient) -> None:
    """Фильтры control_group_id (404 / архивная группа / M:N) и department (case-insensitive / пустой)."""
    await import_calendar_2027(client)

    missing_group_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "control_group_id": 999999},
    )
    assert missing_group_resp.status_code == 404

    role_dev = await create_role(client, "Разработчик")
    role_lead = await create_role(client, "Тимлид")
    group_active_1 = await create_control_group(client, "Команда 1")
    group_active_2 = await create_control_group(client, "Команда 2")
    group_archived = await create_control_group(client, "Архивная команда")

    emp_multi = await create_employee(
        client,
        "Волков",
        "Виктор",
        "volkov@example.com",
        department="Разработка",
    )
    emp_arch_grp = await create_employee(
        client,
        "Зайцев",
        "Захар",
        "zaitsev@example.com",
        department="Разработка мобильная",
    )

    await assign_member_roles(client, group_active_1["id"], emp_multi["id"], [role_dev["id"]])
    await assign_member_roles(client, group_active_2["id"], emp_multi["id"], [role_lead["id"]])
    await assign_member_roles(client, group_archived["id"], emp_multi["id"], [role_dev["id"]])
    await assign_member_roles(client, group_archived["id"], emp_arch_grp["id"], [role_dev["id"]])
    await archive_control_group(client, group_archived["id"])

    for emp in (emp_multi, emp_arch_grp):
        await accrue_year(client, emp["id"], 2027)
        req = await create_vacation_request(client, emp["id"], "2027-07-01", "2027-07-05")
        await approve_vacation_request(client, req["id"])

    # При фильтре по активной группе Команда 1 в ячейке выводятся ВСЕ активные группы сотрудника (без архивной)
    group1_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "control_group_id": group_active_1["id"]},
    )
    assert group1_resp.status_code == 200
    ws_g1 = openpyxl.load_workbook(BytesIO(group1_resp.content))["График отпусков"]
    assert ws_g1.max_row == 2
    assert ws_g1.cell(row=2, column=2).value == "Волков Виктор"
    assert ws_g1.cell(row=2, column=5).value == "Команда 1 (Разработчик); Команда 2 (Тимлид)"

    # Архивная группа допустима в фильтре control_group_id и возвращает 200 OK
    arch_grp_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "control_group_id": group_archived["id"]},
    )
    assert arch_grp_resp.status_code == 200
    ws_arch = openpyxl.load_workbook(BytesIO(arch_grp_resp.content))["График отпусков"]
    assert ws_arch.max_row == 3
    assert ws_arch.cell(row=2, column=2).value == "Волков Виктор"
    assert ws_arch.cell(row=2, column=5).value == "Команда 1 (Разработчик); Команда 2 (Тимлид)"
    assert ws_arch.cell(row=3, column=2).value == "Зайцев Захар"
    assert ws_arch.cell(row=3, column=5).value in ("", None)

    # Фильтр по department: точное совпадение без учёта регистра после strip()
    dept_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "department": "  разработка  "},
    )
    assert dept_resp.status_code == 200
    ws_dept = openpyxl.load_workbook(BytesIO(dept_resp.content))["График отпусков"]
    assert ws_dept.max_row == 2
    assert ws_dept.cell(row=2, column=2).value == "Волков Виктор"

    # Пробельный department не ограничивает выборку
    blank_dept_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "department": "   "},
    )
    assert blank_dept_resp.status_code == 200
    ws_blank_dept = openpyxl.load_workbook(BytesIO(blank_dept_resp.content))["График отпусков"]
    assert ws_blank_dept.max_row == 3

    # Несуществующее подразделение возвращает 200 OK с пустым .xlsx
    empty_dept_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "department": "Юротдел"},
    )
    assert empty_dept_resp.status_code == 200
    ws_empty_dept = openpyxl.load_workbook(BytesIO(empty_dept_resp.content))["График отпусков"]
    assert ws_empty_dept.max_row == 1
    assert ws_empty_dept.auto_filter.ref == "A1:N1"

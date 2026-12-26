from collections.abc import Sequence
from datetime import UTC, date, datetime
from io import BytesIO
from typing import cast
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import openpyxl
from httpx import AsyncClient
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import ResponsibilityScope, SystemRole
from src.models.export_journal import ExportJournal
from src.models.vacation_request import VacationRequestStatus
from src.services.vacation_schedule_export import (
    VacationScheduleExportData,
    VacationScheduleExportRow,
    build_vacation_schedule_1c_format_check,
)
from tests.conftest import AuthClientFactory
from tests.vacation_schedule_export._helpers import (
    accrue_year,
    adjust_balance,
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


def _sum_int_column(ws: Worksheet, rows: Sequence[int], col: int) -> int:
    """Суммирует целочисленные значения ячеек указанной колонки с проверкой типа."""
    total = 0
    for row_idx in rows:
        value = ws.cell(row=row_idx, column=col).value
        assert isinstance(value, int) and not isinstance(value, bool)
        total += value
    return total


async def test_export_empty_schedule_returns_valid_xlsx_and_headers(client: AsyncClient) -> None:
    """Пустая выборка возвращает 200 OK, корректные заголовки HTTP и пустой лист с 14 колонками."""
    response = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2026})
    assert response.status_code == 200
    assert response.headers["content-type"] == XLSX_CONTENT_TYPE
    assert response.headers["content-disposition"] == 'attachment; filename="vacation-schedule-2026.xlsx"'

    wb = openpyxl.load_workbook(BytesIO(response.content))
    assert wb.sheetnames == ["График отпусков", "Сводка"]
    ws = wb["График отпусков"]

    assert ws.max_row == 1
    assert ws.max_column == 14
    assert [ws.cell(row=1, column=col).value for col in range(1, 15)] == EXPECTED_HEADERS
    assert ws.freeze_panes == "A2"
    assert ws.auto_filter.ref == "A1:N1"
    assert list(ws.merged_cells.ranges) == []
    assert all(ws.cell(row=1, column=col).font.bold is True for col in range(1, 15))
    assert all(ws.cell(row=1, column=col).alignment.wrap_text is True for col in range(1, 15))

    ws_summary = wb["Сводка"]
    assert list(ws_summary.merged_cells.ranges) == []
    assert [(ws_summary.cell(row=r, column=1).value, ws_summary.cell(row=r, column=2).value) for r in range(1, 5)] == [
        ("Год", 2026),
        ("Статусы заявок", "Согласована"),
        ("Контрольная группа", "Все"),
        ("Подразделение", "Все"),
    ]
    assert ws_summary.cell(row=5, column=1).value == "Сформировано"
    generated_str = str(ws_summary.cell(row=5, column=2).value)
    assert generated_str.endswith(" UTC")
    datetime.strptime(generated_str, "%Y-%m-%d %H:%M UTC")

    assert ws_summary.cell(row=7, column=1).value == "По подразделениям"
    assert [ws_summary.cell(row=8, column=col).value for col in range(1, 6)] == [
        "Подразделение",
        "Сотрудников",
        "Заявок",
        "Календарных дней",
        "Списываемых дней",
    ]
    assert ws_summary.cell(row=10, column=1).value == "По сотрудникам"
    assert [ws_summary.cell(row=11, column=col).value for col in range(1, 12)] == [
        "Табельный номер",
        "ФИО",
        "Подразделение",
        "Должность",
        "Статус сотрудника",
        "Заявок",
        "Календарных дней",
        "Списываемых дней",
        "Годовая норма",
        "Начислено за 2026",
        "Текущий доступный баланс",
    ]
    assert ws_summary.max_row == 11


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


async def test_summary_sheet_metadata_and_department_totals_with_no_department_last(client: AsyncClient) -> None:
    """Лист «Сводка» выводит параметры фильтрации и таблицу по подразделениям с «Без подразделения» в конце."""
    await import_calendar_2027(client)

    role_dev = await create_role(client, "Разработчик")
    group = await create_control_group(client, "Команда Сводки")

    emp_z = await create_employee(client, "Яковлев", "Яков", "yakovlev@example.com", department="Янтарный отдел")
    emp_b1 = await create_employee(client, "Белов", "Борис", "belov1@example.com", department="бухгалтерия")
    emp_b2 = await create_employee(client, "Бобров", "Глеб", "bobrov@example.com", department="бухгалтерия")
    emp_a = await create_employee(client, "Антонов", "Антон", "antonov@example.com", department="Аналитика")
    emp_none1 = await create_employee(client, "Немов", "Никита", "nemov1@example.com")
    emp_none2 = await create_employee(client, "Носов", "Олег", "nosov@example.com")

    for emp in (emp_z, emp_b1, emp_b2, emp_a, emp_none1, emp_none2):
        await accrue_year(client, emp["id"], 2026)
        await accrue_year(client, emp["id"], 2027)

    await assign_member_roles(client, group["id"], emp_b1["id"], [role_dev["id"]])
    await assign_member_roles(client, group["id"], emp_a["id"], [role_dev["id"]])

    # Заявки за 2027 (по calendar.xml в июле/августе/сентябре/октябре 2027 праздников нет -> 1 к.д. = 1 спис.д.)
    req_z = await create_vacation_request(client, emp_z["id"], "2027-07-01", "2027-07-04")  # 4 дня
    req_b1_1 = await create_vacation_request(client, emp_b1["id"], "2027-05-01", "2027-05-10")  # 10 кал., 8 спис.
    req_b1_2 = await create_vacation_request(client, emp_b1["id"], "2027-08-01", "2027-08-03")  # 3 дня
    req_b1_rejected = await create_vacation_request(client, emp_b1["id"], "2027-09-01", "2027-09-02")  # отклонена
    req_b1_2026 = await create_vacation_request(client, emp_b1["id"], "2026-10-01", "2026-10-05")  # другой год
    req_b2 = await create_vacation_request(client, emp_b2["id"], "2027-08-10", "2027-08-14")  # 5 дней
    req_a = await create_vacation_request(client, emp_a["id"], "2027-09-10", "2027-09-11")  # 2 дня
    req_none1 = await create_vacation_request(client, emp_none1["id"], "2027-10-01", "2027-10-03")  # 3 дня
    req_none2 = await create_vacation_request(client, emp_none2["id"], "2027-10-10", "2027-10-13")  # 4 дня
    # Ожидающая заявка, которая попадёт только при включённом status=pending
    req_b2_pending = await create_vacation_request(client, emp_b2["id"], "2027-11-01", "2027-11-02")
    assert req_b2_pending["status"] == "pending"

    for req in (req_z, req_b1_1, req_b1_2, req_b1_2026, req_b2, req_a, req_none1, req_none2):
        await approve_vacation_request(client, req["id"])
    await reject_vacation_request(client, req_b1_rejected["id"])

    before_utc = datetime.now(UTC)
    resp = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027})
    after_utc = datetime.now(UTC)
    assert resp.status_code == 200

    wb = openpyxl.load_workbook(BytesIO(resp.content))
    ws_sched = wb["График отпусков"]
    ws_sum = wb["Сводка"]

    assert [(ws_sum.cell(row=r, column=1).value, ws_sum.cell(row=r, column=2).value) for r in range(1, 5)] == [
        ("Год", 2027),
        ("Статусы заявок", "Согласована"),
        ("Контрольная группа", "Все"),
        ("Подразделение", "Все"),
    ]
    generated_at = datetime.strptime(str(ws_sum.cell(row=5, column=2).value), "%Y-%m-%d %H:%M UTC").replace(tzinfo=UTC)
    assert before_utc.replace(second=0, microsecond=0) <= generated_at <= after_utc.replace(second=0, microsecond=0)

    # Таблица 1: заголовки в 8-й строке, 4 подразделения в строках 9..12
    assert [ws_sum.cell(row=8, column=c).value for c in range(1, 6)] == [
        "Подразделение",
        "Сотрудников",
        "Заявок",
        "Календарных дней",
        "Списываемых дней",
    ]
    dept_rows = [[ws_sum.cell(row=r, column=c).value for c in range(1, 6)] for r in range(9, 13)]
    assert dept_rows == [
        ["Аналитика", 1, 1, 2, 2],
        ["бухгалтерия", 2, 3, 18, 16],
        ["Янтарный отдел", 1, 1, 4, 4],
        ["Без подразделения", 2, 2, 7, 7],
    ]

    # Согласованность сумм между листом 1 и таблицей подразделений листа 2
    sched_rows = list(range(2, ws_sched.max_row + 1))
    dept_row_indices = list(range(9, 13))
    assert _sum_int_column(ws_sum, dept_row_indices, 3) == len(sched_rows)
    assert _sum_int_column(ws_sum, dept_row_indices, 4) == _sum_int_column(ws_sched, sched_rows, 9)
    assert _sum_int_column(ws_sum, dept_row_indices, 5) == _sum_int_column(ws_sched, sched_rows, 10)

    # Проверяем блок метаданных и фильтрацию таблицы подразделений при указании фильтров
    filtered_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[
            ("year", "2027"),
            ("control_group_id", str(group["id"])),
            ("department", "  бухгалтерия  "),
            ("status", "pending"),
            ("status", "approved"),
        ],
    )
    assert filtered_resp.status_code == 200
    ws_filtered_sum = openpyxl.load_workbook(BytesIO(filtered_resp.content))["Сводка"]
    assert [(ws_filtered_sum.cell(row=r, column=1).value, ws_filtered_sum.cell(row=r, column=2).value) for r in range(1, 5)] == [
        ("Год", 2027),
        ("Статусы заявок", "На согласовании, Согласована"),
        ("Контрольная группа", "Команда Сводки"),
        ("Подразделение", "бухгалтерия"),
    ]
    assert [ws_filtered_sum.cell(row=9, column=c).value for c in range(1, 6)] == [
        "бухгалтерия",
        1,
        2,
        13,
        11,
    ]


async def test_summary_sheet_employee_totals_balances_sorting_and_cross_sheet_consistency(client: AsyncClient) -> None:
    """Таблица «По сотрудникам» сохраняет порядок листа 1, выводит начисление за год, баланс и нули при отсутствии записей."""
    await import_calendar_2027(client)

    emp_a = await create_employee(
        client,
        "Алексеев",
        "Алексей",
        "alekseev@example.com",
        middle_name="Петрович",
        tab_number="00101",
        department="Аналитика",
        position="Старший аналитик",
        annual_vacation_days=31,
    )
    emp_p1 = await create_employee(
        client,
        "Петров",
        "Пётр",
        "petrov_sum1@example.com",
        tab_number="00201",
        department="Бизнес",
        position="Менеджер",
        annual_vacation_days=28,
    )
    emp_p2 = await create_employee(
        client,
        "Петров",
        "Пётр",
        "petrov_sum2@example.com",
        tab_number="00202",
        department="Бизнес",
        position="Младший менеджер",
        annual_vacation_days=28,
    )
    emp_arch = await create_employee(
        client,
        "Архипов",
        "Артём",
        "arhipov@example.com",
        annual_vacation_days=28,
    )
    emp_unused = await create_employee(
        client,
        "Неиспользуемый",
        "Иван",
        "unused@example.com",
        department="Аналитика",
    )

    # Сотрудник emp_a: начислено 31 за 2027 + ручная корректировка +5 -> 36
    await accrue_year(client, emp_a["id"], 2027)
    await adjust_balance(client, emp_a["id"], 5, "Дополнительный отпуск")
    req_a_approved = await create_vacation_request(client, emp_a["id"], "2027-05-01", "2027-05-10")  # 10 к.д., 8 спис.д.
    await approve_vacation_request(client, req_a_approved["id"])
    req_a_pending = await create_vacation_request(client, emp_a["id"], "2027-07-01", "2027-07-03")  # 3 к.д., 3 спис.д. (резерв)
    assert req_a_pending["status"] == "pending"

    # Сотрудник emp_p1: начислено только за 2026 (28), за 2027 начисления нет -> Начислено за 2027 = 0, доступный = 28 - 4 = 24
    await accrue_year(client, emp_p1["id"], 2026)
    req_p1 = await create_vacation_request(client, emp_p1["id"], "2027-08-01", "2027-08-04")  # 4 дня
    await approve_vacation_request(client, req_p1["id"])

    # Сотрудник emp_p2: нет годовых начислений, итоговый баланс обнулён -> Начислено за 2027 = 0, доступный = 0
    await adjust_balance(client, emp_p2["id"], 2, "Временный аванс")
    req_p2_rejected = await create_vacation_request(client, emp_p2["id"], "2027-09-01", "2027-09-02")  # 2 дня
    await reject_vacation_request(client, req_p2_rejected["id"])
    await adjust_balance(client, emp_p2["id"], -2, "Снятие временного аванса")

    # Сотрудник emp_arch: без подразделения, начислено 28 за 2027,
    # утверждена заявка на 5 дней, затем архивирован -> доступный = 23
    await accrue_year(client, emp_arch["id"], 2027)
    req_arch = await create_vacation_request(client, emp_arch["id"], "2027-10-01", "2027-10-05")  # 5 дней
    await approve_vacation_request(client, req_arch["id"])
    await archive_employee(client, emp_arch["id"])

    # Сотрудник emp_unused: заявка только в 2026, не должен попасть на лист «Сводка» за 2027
    await accrue_year(client, emp_unused["id"], 2026)
    req_unused_2026 = await create_vacation_request(client, emp_unused["id"], "2026-06-01", "2026-06-03")
    await approve_vacation_request(client, req_unused_2026["id"])

    resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[
            ("year", "2027"),
            ("status", "approved"),
            ("status", "pending"),
            ("status", "rejected"),
        ],
    )
    assert resp.status_code == 200
    wb = openpyxl.load_workbook(BytesIO(resp.content))
    ws_sched = wb["График отпусков"]
    ws_sum = wb["Сводка"]

    # Таблица 1: 3 подразделения ("Аналитика", "Бизнес", "Без подразделения") -> строки 9..11, пустая строка 12,
    # заголовок "По сотрудникам" в 13, шапка таблицы в 14, 4 сотрудника в строках 15..18
    assert ws_sum.cell(row=13, column=1).value == "По сотрудникам"
    assert [ws_sum.cell(row=14, column=c).value for c in range(1, 12)] == [
        "Табельный номер",
        "ФИО",
        "Подразделение",
        "Должность",
        "Статус сотрудника",
        "Заявок",
        "Календарных дней",
        "Списываемых дней",
        "Годовая норма",
        "Начислено за 2027",
        "Текущий доступный баланс",
    ]
    assert ws_sum.max_row == 18

    emp_rows = [[ws_sum.cell(row=r, column=c).value for c in range(1, 12)] for r in range(15, 19)]
    assert emp_rows == [
        ["00101", "Алексеев Алексей Петрович", "Аналитика", "Старший аналитик", "Активен", 2, 13, 11, 31, 31, 25],
        ["00201", "Петров Пётр", "Бизнес", "Менеджер", "Активен", 1, 4, 4, 28, 0, 24],
        ["00202", "Петров Пётр", "Бизнес", "Младший менеджер", "Активен", 1, 2, 2, 28, 0, 0],
        [None, "Архипов Артём", None, None, "В архиве", 1, 5, 5, 28, 28, 23],
    ]

    assert ws_sum.cell(row=15, column=1).number_format == "@"
    assert ws_sum.cell(row=15, column=1).data_type == "s"
    for row_idx in range(15, 19):
        for col_idx in range(6, 12):
            assert ws_sum.cell(row=row_idx, column=col_idx).number_format == "0"

    # Проверка согласованности итогов по всем листам и таблицам
    sched_rows = list(range(2, ws_sched.max_row + 1))
    dept_row_indices = list(range(9, 12))
    emp_row_indices = list(range(15, 19))
    assert _sum_int_column(ws_sum, emp_row_indices, 6) == _sum_int_column(ws_sum, dept_row_indices, 3) == len(sched_rows)
    assert (
        _sum_int_column(ws_sum, emp_row_indices, 7)
        == _sum_int_column(ws_sum, dept_row_indices, 4)
        == _sum_int_column(ws_sched, sched_rows, 9)
    )
    assert (
        _sum_int_column(ws_sum, emp_row_indices, 8)
        == _sum_int_column(ws_sum, dept_row_indices, 5)
        == _sum_int_column(ws_sched, sched_rows, 10)
    )


async def test_export_t7_empty_schedule_header_merges_borders_and_invalid_template(client: AsyncClient) -> None:
    """Пустая выгрузка t-7 возвращает один лист с двустрочной шапкой и границами; неизвестный шаблон -> 422."""
    bad_template = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2026, "template": "unknown"},
    )
    assert bad_template.status_code == 422

    response = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2026, "template": "t-7"},
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == XLSX_CONTENT_TYPE
    assert response.headers["content-disposition"] == 'attachment; filename="vacation-schedule-t7-2026.xlsx"'

    wb = openpyxl.load_workbook(BytesIO(response.content))
    assert wb.sheetnames == ["График отпусков"]
    ws = wb["График отпусков"]

    assert ws.max_row == 2
    assert ws.max_column == 8
    assert ws.freeze_panes == "A3"
    assert ws.auto_filter.ref == "A2:H2"
    assert {str(rng) for rng in ws.merged_cells.ranges} == {
        "A1:A2",
        "B1:B2",
        "C1:C2",
        "D1:D2",
        "E1:G1",
        "H1:H2",
    }
    assert [ws.cell(row=1, column=col).value for col in range(1, 9)] == [
        "Табельный номер",
        "Фамилия И.О.",
        "Структурное подразделение",
        "Должность (специальность, профессия)",
        "Отпуск",
        None,
        None,
        "Примечание",
    ]
    assert [ws.cell(row=2, column=col).value for col in range(1, 9)] == [
        None,
        None,
        None,
        None,
        "с",
        "по",
        "дней",
        None,
    ]
    with ZipFile(BytesIO(response.content)) as archive:
        ns = {"main": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
        styles_root = ET.fromstring(archive.read("xl/styles.xml"))
        sheet_root = ET.fromstring(archive.read("xl/worksheets/sheet1.xml"))
        borders = styles_root.findall("./main:borders/main:border", ns)
        cell_xfs = styles_root.findall("./main:cellXfs/main:xf", ns)
        header_cells = {
            cell.attrib["r"]: cell.attrib.get("s")
            for cell in sheet_root.findall("./main:sheetData/main:row/main:c", ns)
            if cell.attrib["r"] in {f"{col}{row}" for col in "ABCDEFGH" for row in (1, 2)}
        }
        assert len(header_cells) == 16
        for coord, style_idx_raw in header_cells.items():
            assert style_idx_raw is not None, f"Отсутствует стиль у ячейки {coord}"
            border_idx = int(cell_xfs[int(style_idx_raw)].attrib["borderId"])
            border_el = borders[border_idx]
            for side_name in ("left", "right", "top", "bottom"):
                side_el = border_el.find(f"main:{side_name}", ns)
                assert side_el is not None and side_el.attrib.get("style") == "thin", (
                    f"Нет тонкой границы {side_name} у ячейки {coord}"
                )
    for coord in ("A1", "B1", "C1", "D1", "E1", "E2", "F2", "G2", "H1"):
        header_cell = ws[coord]
        assert header_cell.font.bold is True
        assert header_cell.alignment.wrap_text is True
        assert header_cell.fill.fill_type == "solid"


async def test_export_t7_rows_initials_calendar_days_cross_year_sorting_and_formats(client: AsyncClient) -> None:
    """Выгрузка Т-7 формирует Фамилия И.О./И., календарные дни без обрезки переходящих периодов, форматы и границы."""
    await import_calendar_2027(client)

    role_dev = await create_role(client, "Разработчик")
    group = await create_control_group(client, "Альфа")

    emp_ivanov = await create_employee(
        client,
        "Иванов",
        "Иван",
        "ivanov_t7@example.com",
        middle_name="Иванович",
        tab_number="00042",
        department="Разработка",
        position="Ведущий программист",
    )
    emp_sidorov = await create_employee(
        client,
        "Сидоров",
        "Сергей",
        "sidorov_t7@example.com",
        department="Аналитика",
        position="Аналитик",
    )
    emp_petrov = await create_employee(
        client,
        "Петров",
        "Пётр",
        "petrov_t7@example.com",
    )
    await assign_member_roles(client, group["id"], emp_ivanov["id"], [role_dev["id"]])
    for emp in (emp_ivanov, emp_sidorov, emp_petrov):
        await accrue_year(client, emp["id"], 2026)
        await accrue_year(client, emp["id"], 2027)

    # Майский отпуск с 2 праздниками: calendar_days=10, vacation_days=8, excluded_holidays=2
    req_may = await create_vacation_request(
        client,
        emp_ivanov["id"],
        "2027-05-01",
        "2027-05-10",
        comment="Майский отпуск",
    )
    await approve_vacation_request(client, req_may["id"])
    # Ожидающая заявка не должна попасть в выборку по умолчанию
    await create_vacation_request(client, emp_ivanov["id"], "2027-08-01", "2027-08-03")

    # Архивный сотрудник с утверждённой заявкой включается на общих основаниях
    req_sid = await create_vacation_request(client, emp_sidorov["id"], "2027-07-01", "2027-07-05")
    await approve_vacation_request(client, req_sid["id"])
    await archive_employee(client, emp_sidorov["id"])

    # Заявка полностью в 2026 не попадает в 2027, а переходящая не обрезается
    req_2026 = await create_vacation_request(client, emp_petrov["id"], "2026-10-01", "2026-10-03")
    await approve_vacation_request(client, req_2026["id"])
    req_cross = await create_vacation_request(client, emp_petrov["id"], "2026-12-28", "2027-01-10")
    await approve_vacation_request(client, req_cross["id"])

    response = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "template": "t-7"},
    )
    assert response.status_code == 200
    assert response.headers["content-disposition"] == 'attachment; filename="vacation-schedule-t7-2027.xlsx"'

    wb = openpyxl.load_workbook(BytesIO(response.content))
    assert wb.sheetnames == ["График отпусков"]
    ws = wb["График отпусков"]

    assert ws.max_row == 5
    assert ws.max_column == 8
    assert ws.freeze_panes == "A3"
    assert ws.auto_filter.ref == "A2:H5"

    rows = [[ws.cell(row=r, column=c).value for c in range(1, 9)] for r in range(3, 6)]
    assert rows == [
        [None, "Сидоров С.", "Аналитика", "Аналитик", datetime(2027, 7, 1, 0, 0), datetime(2027, 7, 5, 0, 0), 5, None],
        [
            "00042",
            "Иванов И.И.",
            "Разработка",
            "Ведущий программист",
            datetime(2027, 5, 1, 0, 0),
            datetime(2027, 5, 10, 0, 0),
            10,
            "Майский отпуск",
        ],
        [None, "Петров П.", None, None, datetime(2026, 12, 28, 0, 0), datetime(2027, 1, 10, 0, 0), 14, None],
    ]

    assert ws.cell(row=4, column=1).number_format == "@"
    assert ws.cell(row=4, column=1).data_type == "s"
    for row_idx in range(3, 6):
        assert ws.cell(row=row_idx, column=1).number_format == "@"
        assert ws.cell(row=row_idx, column=5).number_format == "DD.MM.YYYY"
        assert ws.cell(row=row_idx, column=6).number_format == "DD.MM.YYYY"
        assert ws.cell(row=row_idx, column=7).number_format == "0"
        for col_idx in range(1, 9):
            border = ws.cell(row=row_idx, column=col_idx).border
            assert border.left.style == "thin"
            assert border.right.style == "thin"
            assert border.top.style == "thin"
            assert border.bottom.style == "thin"

    all_text = {cell_value for row in rows for cell_value in row if isinstance(cell_value, str)}
    for forbidden in ("Альфа", "Разработчик", "Ежегодный оплачиваемый", "Согласована", "Активен", "В архиве"):
        assert all(forbidden not in text for text in all_text)


async def test_export_t7_filters_and_responsibility_scope(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Выгрузка Т-7 применяет фильтры control_group_id/department/status и ограничения области ответственности."""
    await import_calendar_2027(client)
    role = await create_role(client, "Разработчик")
    group_a = await create_control_group(client, "Группа А")
    group_b = await create_control_group(client, "Группа Б")

    emp_a = await create_employee(client, "Орлов", "Олег", "orlov_t7@example.com", department="Платформа")
    emp_b = await create_employee(client, "Соколов", "Сергей", "sokolov_t7@example.com", department="Финансы")
    await assign_member_roles(client, group_a["id"], emp_a["id"], [role["id"]])
    await assign_member_roles(client, group_b["id"], emp_b["id"], [role["id"]])
    for emp in (emp_a, emp_b):
        await accrue_year(client, emp["id"], 2027)

    req_a = await create_vacation_request(client, emp_a["id"], "2027-07-01", "2027-07-03")
    await approve_vacation_request(client, req_a["id"])
    await create_vacation_request(client, emp_a["id"], "2027-08-01", "2027-08-02")
    req_b = await create_vacation_request(client, emp_b["id"], "2027-07-05", "2027-07-07")
    await approve_vacation_request(client, req_b["id"])

    mgr_a, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group_a["id"]],
    )

    assert (
        await mgr_a.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2027, "template": "t-7", "control_group_id": group_b["id"]},
        )
    ).status_code == 403
    assert (
        await client.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2027, "template": "t-7", "control_group_id": 999999},
        )
    ).status_code == 404

    scoped_resp = await mgr_a.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "template": "t-7"},
    )
    assert scoped_resp.status_code == 200
    ws_scoped = openpyxl.load_workbook(BytesIO(scoped_resp.content))["График отпусков"]
    assert ws_scoped.max_row == 3
    assert ws_scoped.cell(row=3, column=2).value == "Орлов О."

    resp = await mgr_a.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[
            ("year", "2027"),
            ("template", "t-7"),
            ("department", "  платформа  "),
            ("status", "pending"),
            ("status", "approved"),
        ],
    )
    assert resp.status_code == 200
    ws = openpyxl.load_workbook(BytesIO(resp.content))["График отпусков"]
    assert ws.max_row == 4
    assert [ws.cell(row=r, column=2).value for r in (3, 4)] == ["Орлов О.", "Орлов О."]


async def test_format_check_empty_returns_ok_contract(client: AsyncClient) -> None:
    """Пустая выборка в format-check возвращает 200 OK и все 4 проверки в статусе ok."""
    response = await client.get("/api/v1/reports/vacation-schedule/format-check", params={"year": 2027})
    assert response.status_code == 200
    assert response.json() == {
        "columns_count": 14,
        "sheets": ["График отпусков", "Сводка"],
        "rows_count": 0,
        "issues_count": 0,
        "is_ok": True,
        "issues": [],
        "checks": [
            {
                "id": "structure",
                "label": "Структура и заголовки",
                "status": "ok",
                "detail": "Лист «График отпусков»: 14 колонок в порядке шаблона · лист «Сводка»",
            },
            {
                "id": "hr",
                "label": "Кадровые поля",
                "status": "ok",
                "detail": "Табельный номер, подразделение и должность заполнены у всех строк",
            },
            {
                "id": "periods",
                "label": "Периоды и дни",
                "status": "ok",
                "detail": "Даты в формате ДД.ММ.ГГГГ, дни — целые числа",
            },
            {
                "id": "statuses",
                "label": "Статусы и вид отпуска",
                "status": "ok",
                "detail": "Вид отпуска «Ежегодный оплачиваемый» · статусы переводятся в подписи 1С",
            },
        ],
    }


async def test_format_check_hr_issues_row_key_and_no_journal_write(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """format-check выявляет пропуски кадровых полей с row_key={request_id}-{period_id} и не пишет в export_journal."""
    await import_calendar_2027(client)
    emp_full = await create_employee(
        client,
        "Иванов",
        "Иван",
        "ivanov_fc@example.com",
        middle_name="Иванович",
        tab_number="00010",
        department="Аналитика",
        position="Аналитик",
    )
    emp_partial = await create_employee(
        client,
        "Петров",
        "Пётр",
        "petrov_fc@example.com",
        department="Разработка",
    )
    emp_empty = await create_employee(
        client,
        "Сидоров",
        "Сергей",
        "sidorov_fc@example.com",
    )
    for emp in (emp_full, emp_partial, emp_empty):
        await accrue_year(client, emp["id"], 2027)

    req_full = await create_vacation_request(client, emp_full["id"], "2027-07-01", "2027-07-05")
    await approve_vacation_request(client, req_full["id"])
    req_partial = await create_vacation_request(client, emp_partial["id"], "2027-07-06", "2027-07-08")
    await approve_vacation_request(client, req_partial["id"])
    req_empty = await create_vacation_request(client, emp_empty["id"], "2027-07-10", "2027-07-12")
    await approve_vacation_request(client, req_empty["id"])

    # При фильтре только по полностью заполненному подразделению все проверки ok
    ok_resp = await client.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params={"year": 2027, "department": "Аналитика"},
    )
    assert ok_resp.status_code == 200
    ok_data = ok_resp.json()
    assert ok_data["rows_count"] == 1
    assert ok_data["issues_count"] == 0
    assert ok_data["is_ok"] is True
    assert ok_data["issues"] == []

    # Полная выборка: у Петрова нет tab_number и position, у Сидорова нет всех 3 полей
    response = await client.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params={"year": 2027},
    )
    assert response.status_code == 200
    partial_key = f"{req_partial['id']}-{req_partial['periods'][0]['id']}"
    empty_key = f"{req_empty['id']}-{req_empty['periods'][0]['id']}"
    assert response.json() == {
        "columns_count": 14,
        "sheets": ["График отпусков", "Сводка"],
        "rows_count": 3,
        "issues_count": 5,
        "is_ok": False,
        "issues": [
            {
                "row_key": partial_key,
                "employee_name": "Петров Пётр",
                "field": "tab_number",
                "field_label": "табельный номер",
            },
            {
                "row_key": partial_key,
                "employee_name": "Петров Пётр",
                "field": "position",
                "field_label": "должность",
            },
            {
                "row_key": empty_key,
                "employee_name": "Сидоров Сергей",
                "field": "tab_number",
                "field_label": "табельный номер",
            },
            {
                "row_key": empty_key,
                "employee_name": "Сидоров Сергей",
                "field": "department",
                "field_label": "подразделение",
            },
            {
                "row_key": empty_key,
                "employee_name": "Сидоров Сергей",
                "field": "position",
                "field_label": "должность",
            },
        ],
        "checks": [
            {
                "id": "structure",
                "label": "Структура и заголовки",
                "status": "ok",
                "detail": "Лист «График отпусков»: 14 колонок в порядке шаблона · лист «Сводка»",
            },
            {
                "id": "hr",
                "label": "Кадровые поля",
                "status": "warning",
                "detail": "Не заполнено: табельный номер — 2, подразделение — 1, должность — 2",
            },
            {
                "id": "periods",
                "label": "Периоды и дни",
                "status": "ok",
                "detail": "Даты в формате ДД.ММ.ГГГГ, дни — целые числа",
            },
            {
                "id": "statuses",
                "label": "Статусы и вид отпуска",
                "status": "ok",
                "detail": "Вид отпуска «Ежегодный оплачиваемый» · статусы переводятся в подписи 1С",
            },
        ],
    }

    async with db_session_factory() as session:
        journal_count = (await session.execute(select(func.count()).select_from(ExportJournal))).scalar_one()
    assert journal_count == 0


async def test_format_check_auth_scope_and_validation(
    client: AsyncClient,
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """format-check проверяет 401/403/404/422 (включая template=t-7) и фильтрует по responsibility_scope."""
    await import_calendar_2027(client)
    assert (await anon_client.get("/api/v1/reports/vacation-schedule/format-check", params={"year": 2027})).status_code == 401
    assert (await employee_client.get("/api/v1/reports/vacation-schedule/format-check", params={"year": 2027})).status_code == 403
    assert (
        await client.get("/api/v1/reports/vacation-schedule/format-check", params={"year": 2027, "template": "t-7"})
    ).status_code == 422
    assert (
        await client.get("/api/v1/reports/vacation-schedule/format-check", params={"year": 2027, "template": "unknown"})
    ).status_code == 422
    assert (await client.get("/api/v1/reports/vacation-schedule/format-check")).status_code == 422
    assert (await client.get("/api/v1/reports/vacation-schedule/format-check", params={"year": 1899})).status_code == 422
    assert (await client.get("/api/v1/reports/vacation-schedule/format-check", params={"year": 2101})).status_code == 422
    assert (
        await client.get(
            "/api/v1/reports/vacation-schedule/format-check",
            params={"year": 2027, "control_group_id": 999999},
        )
    ).status_code == 404

    role = await create_role(client, "Разработчик")
    group_a = await create_control_group(client, "Группа А")
    group_b = await create_control_group(client, "Группа Б")

    emp_a = await create_employee(
        client,
        "Орлов",
        "Олег",
        "orlov_fc@example.com",
        tab_number="00101",
        department="Платформа",
        position="Инженер",
    )
    emp_b = await create_employee(client, "Соколов", "Сергей", "sokolov_fc@example.com")
    await assign_member_roles(client, group_a["id"], emp_a["id"], [role["id"]])
    await assign_member_roles(client, group_b["id"], emp_b["id"], [role["id"]])
    for emp in (emp_a, emp_b):
        await accrue_year(client, emp["id"], 2027)
        req = await create_vacation_request(client, emp["id"], "2027-07-01", "2027-07-03")
        await approve_vacation_request(client, req["id"])

    mgr_a, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group_a["id"]],
    )

    assert (
        await mgr_a.get(
            "/api/v1/reports/vacation-schedule/format-check",
            params={"year": 2027, "control_group_id": group_b["id"]},
        )
    ).status_code == 403
    assert (
        await mgr_a.get(
            "/api/v1/reports/vacation-schedule/format-check",
            params={"year": 2027, "control_group_id": 999999},
        )
    ).status_code == 404

    scoped_resp = await mgr_a.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params={"year": 2027},
    )
    assert scoped_resp.status_code == 200
    scoped_data = scoped_resp.json()
    assert scoped_data["rows_count"] == 1
    assert scoped_data["issues_count"] == 0
    assert scoped_data["is_ok"] is True

    explicit_template_resp = await mgr_a.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params={"year": 2027, "template": "1c-zup-3.1", "control_group_id": group_a["id"]},
    )
    assert explicit_template_resp.status_code == 200
    assert explicit_template_resp.json()["rows_count"] == 1


async def test_manager_draft_status_filter_returns_empty_without_approved_fallback(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Для manager явный status=draft возвращает пустую выборку без подмены на approved в xlsx, format-check и export_journal."""
    await import_calendar_2027(client)
    emp = await create_employee(
        client,
        "Кузнецов",
        "Кирилл",
        "kuznetsov_draft@example.com",
        tab_number="00301",
        department="Разработка",
        position="Разработчик",
    )
    await accrue_year(client, emp["id"], 2027)

    req_approved = await create_vacation_request(client, emp["id"], "2027-07-01", "2027-07-03")
    await approve_vacation_request(client, req_approved["id"])
    req_draft = await create_vacation_request(client, emp["id"], "2027-08-01", "2027-08-02", submit=False)
    assert req_draft["status"] == "draft"

    mgr_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.ALL,
    )

    # Admin видит черновик при явном status=draft
    admin_draft_fc = await client.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params={"year": 2027, "status": "draft"},
    )
    assert admin_draft_fc.status_code == 200
    assert admin_draft_fc.json()["rows_count"] == 1

    # Manager с одним status=draft получает пустую выборку в format-check и в .xlsx
    mgr_draft_fc = await mgr_client.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params={"year": 2027, "status": "draft"},
    )
    assert mgr_draft_fc.status_code == 200
    assert mgr_draft_fc.json()["rows_count"] == 0
    assert mgr_draft_fc.json()["issues_count"] == 0
    assert mgr_draft_fc.json()["is_ok"] is True

    mgr_draft_xlsx = await mgr_client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "status": "draft"},
    )
    assert mgr_draft_xlsx.status_code == 200
    ws_draft = openpyxl.load_workbook(BytesIO(mgr_draft_xlsx.content))["График отпусков"]
    assert ws_draft.max_row == 1
    assert ws_draft.auto_filter.ref == "A1:N1"

    async with db_session_factory() as session:
        draft_entry = (await session.execute(select(ExportJournal).order_by(ExportJournal.id.desc()).limit(1))).scalar_one()
    assert draft_entry.status_filter == "draft"
    assert draft_entry.download_url is not None
    assert "status=draft" in draft_entry.download_url
    assert "approved" not in draft_entry.download_url

    redownload_xlsx = await mgr_client.get(draft_entry.download_url)
    assert redownload_xlsx.status_code == 200
    ws_redownload = openpyxl.load_workbook(BytesIO(redownload_xlsx.content))["График отпусков"]
    assert ws_redownload.max_row == 1

    # Manager с status=draft и template=t-7 получает пустой лист Т-7 и сохраняет status=draft и template=t-7 в export_journal
    mgr_draft_t7 = await mgr_client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "status": "draft", "template": "t-7"},
    )
    assert mgr_draft_t7.status_code == 200
    ws_draft_t7 = openpyxl.load_workbook(BytesIO(mgr_draft_t7.content))["График отпусков"]
    assert ws_draft_t7.max_row == 2

    async with db_session_factory() as session:
        t7_draft_entry = (await session.execute(select(ExportJournal).order_by(ExportJournal.id.desc()).limit(1))).scalar_one()
    assert t7_draft_entry.status_filter == "draft"
    assert t7_draft_entry.download_url is not None
    assert "status=draft" in t7_draft_entry.download_url
    assert "approved" not in t7_draft_entry.download_url
    assert "template=t-7" in t7_draft_entry.download_url

    # Manager с status=draft и status=approved получает только approved
    mgr_mixed_fc = await mgr_client.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params=[("year", "2027"), ("status", "draft"), ("status", "approved")],
    )
    assert mgr_mixed_fc.status_code == 200
    assert mgr_mixed_fc.json()["rows_count"] == 1

    mgr_mixed_xlsx = await mgr_client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[("year", "2027"), ("status", "draft"), ("status", "approved")],
    )
    assert mgr_mixed_xlsx.status_code == 200
    ws_mixed = openpyxl.load_workbook(BytesIO(mgr_mixed_xlsx.content))["График отпусков"]
    assert ws_mixed.max_row == 2
    assert ws_mixed.cell(row=2, column=12).value == "Согласована"

    # Manager без параметра status по умолчанию получает approved
    mgr_default_fc = await mgr_client.get(
        "/api/v1/reports/vacation-schedule/format-check",
        params={"year": 2027},
    )
    assert mgr_default_fc.status_code == 200
    assert mgr_default_fc.json()["rows_count"] == 1

    mgr_default_xlsx = await mgr_client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027},
    )
    assert mgr_default_xlsx.status_code == 200
    ws_default = openpyxl.load_workbook(BytesIO(mgr_default_xlsx.content))["График отпусков"]
    assert ws_default.max_row == 2
    assert ws_default.cell(row=2, column=12).value == "Согласована"


def _make_export_row(
    *,
    request_id: int,
    period_id: int,
    start_date: date = date(2027, 7, 1),
    end_date: date = date(2027, 7, 5),
    calendar_days: int = 5,
    vacation_days: int = 5,
    excluded_holidays: int = 0,
    status: VacationRequestStatus = VacationRequestStatus.APPROVED,
) -> VacationScheduleExportRow:
    """Конструирует валидную строку выгрузки для прямых тестов логики сверки формата."""
    return VacationScheduleExportRow(
        request_id=request_id,
        period_id=period_id,
        employee_id=1,
        tab_number="00001",
        last_name="Иванов",
        first_name="Иван",
        middle_name="Иванович",
        full_name="Иванов Иван Иванович",
        department="Разработка",
        position="Инженер",
        is_active=True,
        annual_vacation_days=28,
        control_groups_display="",
        start_date=start_date,
        end_date=end_date,
        calendar_days=calendar_days,
        vacation_days=vacation_days,
        excluded_holidays=excluded_holidays,
        status=status,
        comment=None,
    )


def test_format_check_periods_and_statuses_warning_branches() -> None:
    """Прямой тест format-check проверяет warning-ветки periods и statuses без добавления записей в issues."""
    bad_rows = [
        _make_export_row(request_id=1, period_id=10, start_date=date(2027, 7, 10), end_date=date(2027, 7, 5)),
        _make_export_row(request_id=2, period_id=20, calendar_days=0),
        _make_export_row(request_id=3, period_id=30, vacation_days=-1),
        _make_export_row(request_id=4, period_id=40, excluded_holidays=-2),
        _make_export_row(
            request_id=5,
            period_id=50,
            status=cast(VacationRequestStatus, "custom_pending"),
        ),
        _make_export_row(
            request_id=6,
            period_id=60,
            status=cast(VacationRequestStatus, "custom_pending"),
        ),
        _make_export_row(
            request_id=7,
            period_id=70,
            status=cast(VacationRequestStatus, "legacy_state"),
        ),
    ]
    data = VacationScheduleExportData(
        year=2027,
        statuses=(VacationRequestStatus.APPROVED,),
        control_group_name=None,
        department=None,
        rows=bad_rows,
    )

    result = build_vacation_schedule_1c_format_check(data)
    assert result.rows_count == 7
    assert result.issues == []
    assert result.issues_count == 0
    assert result.is_ok is False

    checks_by_id = {check.id: check for check in result.checks}
    assert checks_by_id["structure"].status == "ok"
    assert checks_by_id["hr"].status == "ok"
    assert checks_by_id["periods"].status == "warning"
    assert checks_by_id["periods"].detail == "Проверьте 4 строк с некорректными датами или днями"
    assert checks_by_id["statuses"].status == "warning"
    assert checks_by_id["statuses"].detail == "Неизвестный статус заявки: custom_pending, legacy_state"

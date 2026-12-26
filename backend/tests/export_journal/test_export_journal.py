from io import BytesIO

import openpyxl
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import ResponsibilityScope, SystemRole
from src.models.export_journal import ExportJournal
from src.routers import reports as reports_router
from tests.conftest import AuthClientFactory
from tests.vacation_schedule_export._helpers import (
    accrue_year,
    approve_vacation_request,
    assign_member_roles,
    create_control_group,
    create_employee,
    create_role,
    create_vacation_request,
    import_calendar_2027,
)


async def _create_department(client: AsyncClient, name: str, parent_id: int | None = None) -> int:
    """Создаёт подразделение через API и возвращает его идентификатор."""
    payload: dict[str, object] = {"name": name}
    if parent_id is not None:
        payload["parent_id"] = parent_id
    resp = await client.post("/api/v1/departments", json=payload)
    assert resp.status_code == 201, resp.text
    return int(resp.json()["id"])


async def test_export_records_journal_entry_with_metadata_and_no_post_endpoint(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Успешная генерация .xlsx записывает метаданные в export_journal; клиентский POST отсутствует (405)."""
    await import_calendar_2027(client)
    role = await create_role(client, "Разработчик")
    group = await create_control_group(client, "Платформа")
    emp = await create_employee(client, "Иванов", "Иван", "ivanov@example.com", department="ИТ")
    await assign_member_roles(client, group["id"], emp["id"], [role["id"]])
    await accrue_year(client, emp["id"], 2027)
    req = await create_vacation_request(client, emp["id"], "2027-07-01", "2027-07-10")
    await approve_vacation_request(client, req["id"])

    post_resp = await client.post(
        "/api/v1/reports/export-journal",
        json={
            "year": 2027,
            "department": "ИТ",
            "control_group_id": group["id"],
            "status_filter": "approved",
            "template": "1С: ЗУП 3.1",
            "file_name": "spoof.xlsx",
            "file_size": 123,
        },
    )
    assert post_resp.status_code == 405

    mgr_client, mgr_account = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.ALL,
    )
    export_resp = await mgr_client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[
            ("year", "2027"),
            ("control_group_id", str(group["id"])),
            ("department", "  ИТ  "),
            ("status", "pending"),
            ("status", "approved"),
        ],
    )
    assert export_resp.status_code == 200

    journal_resp = await mgr_client.get("/api/v1/reports/export-journal")
    assert journal_resp.status_code == 200, journal_resp.text
    payload = journal_resp.json()
    assert payload["total"] == 1
    assert payload["limit"] == 50
    assert payload["offset"] == 0
    item = payload["items"][0]
    assert item["user_account_id"] == mgr_account.id
    assert item["user_name"].startswith("Тестов Manager ")
    assert item["year"] == 2027
    assert item["department"] == "ИТ"
    assert item["control_group_id"] == group["id"]
    assert item["control_group_name"] == "Платформа"
    assert item["status_filter"] == "approved_pending"
    assert item["template"] == "1С: ЗУП 3.1"
    assert item["file_name"] == "vacation-schedule-2027.xlsx"
    assert item["file_size"] == len(export_resp.content)
    assert item["download_url"].startswith("/api/v1/reports/vacation-schedule.xlsx?")
    assert "year=2027" in item["download_url"]
    assert f"control_group_id={group['id']}" in item["download_url"]
    assert "status=pending" in item["download_url"]
    assert "status=approved" in item["download_url"]


async def test_failed_export_requests_do_not_create_journal_entries(
    client: AsyncClient,
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Ошибки 401/403/404/422 при выгрузке .xlsx не создают записей в export_journal."""
    from src.models.export_journal import ExportJournal

    group = await create_control_group(client, "Чужая группа")
    mgr_other, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[],
    )

    assert (await anon_client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027})).status_code == 401
    assert (await employee_client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027})).status_code == 403
    assert (
        await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027, "control_group_id": 999999})
    ).status_code == 404
    assert (
        await mgr_other.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2027, "control_group_id": group["id"]},
        )
    ).status_code == 403
    assert (await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 1800})).status_code == 422

    async with db_session_factory() as session:
        count = (await session.execute(select(func.count(ExportJournal.id)))).scalar_one()
    assert count == 0


async def test_render_exception_does_not_create_journal_entry(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Ошибка при генерации .xlsx не создаёт запись в export_journal."""

    def _boom(_data: object, *, template: object = None) -> bytes:
        raise RuntimeError("xlsx render failure")

    monkeypatch.setattr(reports_router, "build_vacation_schedule_xlsx", _boom)

    with pytest.raises(RuntimeError, match="xlsx render failure"):
        await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027})

    async with db_session_factory() as session:
        count = (await session.execute(select(func.count(ExportJournal.id)))).scalar_one()
    assert count == 0


async def test_export_journal_rbac_and_validation(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """GET /export-journal доступен только manager+ и валидирует query-параметры."""
    assert (await anon_client.get("/api/v1/reports/export-journal")).status_code == 401
    assert (await employee_client.get("/api/v1/reports/export-journal")).status_code == 403
    assert (await manager_client.get("/api/v1/reports/export-journal")).status_code == 200
    assert (await client.get("/api/v1/reports/export-journal")).status_code == 200

    assert (await client.get("/api/v1/reports/export-journal", params={"year": 1800})).status_code == 422
    assert (await client.get("/api/v1/reports/export-journal", params={"limit": 0})).status_code == 422
    assert (await client.get("/api/v1/reports/export-journal", params={"limit": 201})).status_code == 422
    assert (await client.get("/api/v1/reports/export-journal", params={"offset": -1})).status_code == 422
    assert (await client.get("/api/v1/reports/export-journal", params={"control_group_id": 0})).status_code == 422


async def test_export_journal_scoping_for_groups_department_and_all(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Фильтрация export_journal по responsibility_scope (all, groups, empty groups, department)."""
    dept_it = await _create_department(client, "ИТ")
    await _create_department(client, "Бэкенд", parent_id=dept_it)
    await _create_department(client, "Финансы")

    role_dev = await create_role(client, "Разработчик")
    group_cross = await create_control_group(client, "Кросс-группа")
    group_fin = await create_control_group(client, "Финансы-группа")

    emp_it = await create_employee(client, "Иванов", "Иван", "it@example.com", department="ИТ")
    emp_fin = await create_employee(client, "Петров", "Пётр", "fin@example.com", department="Финансы")
    await assign_member_roles(client, group_cross["id"], emp_it["id"], [role_dev["id"]])
    await assign_member_roles(client, group_cross["id"], emp_fin["id"], [role_dev["id"]])
    await assign_member_roles(client, group_fin["id"], emp_fin["id"], [role_dev["id"]])

    mgr_all, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.ALL,
    )
    mgr_groups, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group_cross["id"]],
    )
    mgr_empty_groups, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[],
    )
    mgr_dept, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.DEPARTMENT,
        scope_department_id=dept_it,
    )

    # Набор выгрузок с разными сочетаниями (group, department, author)
    assert (await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2021})).status_code == 200
    assert (await mgr_groups.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2022})).status_code == 200
    assert (await mgr_empty_groups.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2023})).status_code == 200
    assert (await mgr_dept.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2024})).status_code == 200
    assert (
        await client.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2025, "control_group_id": group_cross["id"]},
        )
    ).status_code == 200
    assert (
        await client.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2026, "control_group_id": group_fin["id"]},
        )
    ).status_code == 200
    assert (
        await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2027, "department": "ИТ"})
    ).status_code == 200
    assert (
        await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2028, "department": "бэкенд"})
    ).status_code == 200
    assert (
        await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2029, "department": "Финансы"})
    ).status_code == 200
    assert (
        await client.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2030, "control_group_id": group_cross["id"], "department": "Финансы"},
        )
    ).status_code == 200
    assert (
        await client.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2031, "control_group_id": group_cross["id"], "department": "Бэкенд"},
        )
    ).status_code == 200
    assert (
        await mgr_dept.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": 2032, "control_group_id": group_cross["id"]},
        )
    ).status_code == 200

    all_years = {item["year"] for item in (await mgr_all.get("/api/v1/reports/export-journal")).json()["items"]}
    assert all_years == set(range(2021, 2033))

    admin_years = {item["year"] for item in (await client.get("/api/v1/reports/export-journal")).json()["items"]}
    assert admin_years == set(range(2021, 2033))

    groups_years = {item["year"] for item in (await mgr_groups.get("/api/v1/reports/export-journal")).json()["items"]}
    assert groups_years == {2022, 2025, 2030, 2031, 2032}
    assert (
        await mgr_groups.get("/api/v1/reports/export-journal", params={"control_group_id": group_fin["id"]})
    ).status_code == 403
    assert (await mgr_groups.get("/api/v1/reports/export-journal", params={"control_group_id": 999999})).status_code == 403

    empty_groups_resp = await mgr_empty_groups.get("/api/v1/reports/export-journal")
    assert empty_groups_resp.status_code == 200
    assert empty_groups_resp.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    # Чужая выгрузка (2025, group_cross, department=None) НЕ должна утекать в журнал manager(department),
    # а собственная (2032, group_cross, department=None) видна автору.
    dept_years = {item["year"] for item in (await mgr_dept.get("/api/v1/reports/export-journal")).json()["items"]}
    assert dept_years == {2024, 2027, 2028, 2031, 2032}
    assert (await mgr_dept.get("/api/v1/reports/export-journal", params={"control_group_id": group_fin["id"]})).status_code == 403


async def test_export_journal_filters_pagination_status_csv_and_download_url(client: AsyncClient) -> None:
    """Фильтры year/department/control_group_id, пагинация, перечисление статусов и повторное скачивание по download_url."""
    group = await create_control_group(client, "Группа Отчётов")

    r1 = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2026})
    r2 = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[
            ("year", "2027"),
            ("control_group_id", str(group["id"])),
            ("department", "Аналитика"),
            ("status", "rejected"),
            ("status", "cancelled"),
            ("status", "approved"),
        ],
    )
    long_dept = "Подразделение" * 10
    r3 = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "department": long_dept},
    )
    assert r1.status_code == r2.status_code == r3.status_code == 200

    page1 = (await client.get("/api/v1/reports/export-journal", params={"limit": 2, "offset": 0})).json()
    assert page1["total"] == 3
    assert page1["limit"] == 2
    assert page1["offset"] == 0
    assert [item["id"] for item in page1["items"]] == [3, 2]

    page2 = (await client.get("/api/v1/reports/export-journal", params={"limit": 2, "offset": 2})).json()
    assert page2["total"] == 3
    assert [item["id"] for item in page2["items"]] == [1]

    # Длинное имя подразделения не ломает запись, download_url безопасно становится None
    assert page1["items"][0]["department"] == long_dept
    assert page1["items"][0]["download_url"] is None
    assert page1["items"][0]["user_name"] == "test-admin@example.com"

    # Фильтрация по year, department (регистронезависимо) и control_group_id
    filtered = (
        await client.get(
            "/api/v1/reports/export-journal",
            params={"year": 2027, "department": "  аналитика  ", "control_group_id": group["id"]},
        )
    ).json()
    assert filtered["total"] == 1
    entry = filtered["items"][0]
    assert entry["status_filter"] == "approved,cancelled,rejected"
    assert entry["download_url"] is not None

    # Повторный запрос по download_url генерирует валидный .xlsx и добавляет новую запись
    redownload = await client.get(entry["download_url"])
    assert redownload.status_code == 200
    assert redownload.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    after = (await client.get("/api/v1/reports/export-journal")).json()
    assert after["total"] == 4


async def test_export_journal_status_filter_6_statuses_and_all(client: AsyncClient) -> None:
    """Подмножество из 6 статусов (>50 символов) не обрезается, а все 7 статусов нормализуются в 'all'."""
    six_statuses = ["approved", "cancelled", "pending", "rejected", "revision", "withdrawn"]
    six_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[("year", "2027"), *[("status", item) for item in six_statuses]],
    )
    assert six_resp.status_code == 200, six_resp.text

    all_statuses = [*six_statuses, "draft"]
    all_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[("year", "2028"), *[("status", item) for item in all_statuses]],
    )
    assert all_resp.status_code == 200, all_resp.text

    journal = (await client.get("/api/v1/reports/export-journal")).json()["items"]
    by_year = {item["year"]: item["status_filter"] for item in journal}
    expected_six = ",".join(sorted(six_statuses))
    assert len(expected_six) > 50
    assert by_year[2027] == expected_six
    assert by_year[2028] == "all"


async def test_export_journal_t7_and_default_template_labels_and_download_urls(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Для 1c-zup-3.1 параметр template не попадает в download_url, а для t-7 сохраняется подпись Т-7 и template=t-7."""
    group = await create_control_group(client, "Команда Т-7")

    bad_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "template": "invalid"},
    )
    assert bad_resp.status_code == 422

    zup_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "template": "1c-zup-3.1", "control_group_id": group["id"]},
    )
    assert zup_resp.status_code == 200
    assert zup_resp.headers["content-disposition"] == 'attachment; filename="vacation-schedule-2027.xlsx"'

    t7_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params=[
            ("year", "2027"),
            ("control_group_id", str(group["id"])),
            ("department", "  ИТ  "),
            ("status", "pending"),
            ("status", "approved"),
            ("template", "t-7"),
        ],
    )
    assert t7_resp.status_code == 200
    assert t7_resp.headers["content-disposition"] == 'attachment; filename="vacation-schedule-t7-2027.xlsx"'

    async with db_session_factory() as session:
        count = (await session.execute(select(func.count(ExportJournal.id)))).scalar_one()
    assert count == 2

    journal = (await client.get("/api/v1/reports/export-journal")).json()["items"]
    assert len(journal) == 2
    t7_entry, zup_entry = journal[0], journal[1]

    assert zup_entry["template"] == "1С: ЗУП 3.1"
    assert zup_entry["file_name"] == "vacation-schedule-2027.xlsx"
    assert "template=" not in zup_entry["download_url"]

    assert t7_entry["template"] == "Унифицированная форма № Т-7"
    assert t7_entry["file_name"] == "vacation-schedule-t7-2027.xlsx"
    assert t7_entry["file_size"] == len(t7_resp.content)
    assert t7_entry["download_url"].startswith("/api/v1/reports/vacation-schedule.xlsx?")
    assert "template=t-7" in t7_entry["download_url"]
    assert "year=2027" in t7_entry["download_url"]
    assert f"control_group_id={group['id']}" in t7_entry["download_url"]
    assert "status=pending" in t7_entry["download_url"]
    assert "status=approved" in t7_entry["download_url"]

    redownload = await client.get(t7_entry["download_url"])
    assert redownload.status_code == 200
    assert redownload.headers["content-disposition"] == 'attachment; filename="vacation-schedule-t7-2027.xlsx"'
    assert openpyxl.load_workbook(BytesIO(redownload.content)).sheetnames == ["График отпусков"]

from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from httpx import AsyncClient
from openpyxl import load_workbook
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from src.models.department import Department
from src.models.employee import Employee
from tests.conftest import TEST_DATABASE_URL

BACKEND_DIR = Path(__file__).resolve().parents[2]
PREV_REVISION = "777769194709"


async def _create_employee(
    client: AsyncClient,
    *,
    last_name: str = "Иванов",
    first_name: str = "Иван",
    email: str = "ivanov@company.ru",
    department: str | None = None,
    department_id: int | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
    }
    if department is not None:
        payload["department"] = department
    if department_id is not None:
        payload["department_id"] = department_id
    if extra:
        payload.update(extra)
    resp = await client.post("/api/v1/employees", json=payload)
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


async def test_departments_crud_counts_and_filtering(client: AsyncClient) -> None:
    empty_resp = await client.get("/api/v1/departments")
    assert empty_resp.status_code == 200
    assert empty_resp.json() == []

    root = (await client.post("/api/v1/departments", json={"name": "  ИТ-блок  "})).json()
    assert root["name"] == "ИТ-блок"
    assert root["parent_id"] is None
    assert root["is_active"] is True
    assert root["employees_count"] == 0
    assert root["children_count"] == 0

    child_b = (
        await client.post(
            "/api/v1/departments",
            json={"name": "Разработка", "parent_id": root["id"]},
        )
    ).json()
    child_a = (
        await client.post(
            "/api/v1/departments",
            json={"name": "аналитика", "parent_id": root["id"], "is_active": False},
        )
    ).json()

    await _create_employee(client, email="active@company.ru", department_id=child_b["id"])
    archived_emp = await _create_employee(client, email="arch@company.ru", department_id=child_b["id"])
    arch_resp = await client.delete(f"/api/v1/employees/{archived_emp['id']}")
    assert arch_resp.status_code == 204

    all_items = (await client.get("/api/v1/departments")).json()
    assert [item["name"] for item in all_items] == ["аналитика", "ИТ-блок", "Разработка"]
    by_id = {item["id"]: item for item in all_items}
    assert by_id[root["id"]]["children_count"] == 2
    assert by_id[root["id"]]["employees_count"] == 0
    # В employees_count учитываются все привязанные сотрудники (включая архивных)
    assert by_id[child_b["id"]]["employees_count"] == 2
    assert by_id[child_a["id"]]["is_active"] is False

    active_items = (await client.get("/api/v1/departments", params={"status": "active"})).json()
    assert [item["name"] for item in active_items] == ["ИТ-блок", "Разработка"]

    archived_items = (await client.get("/api/v1/departments", params={"status": "archived"})).json()
    assert [item["name"] for item in archived_items] == ["аналитика"]

    detail_resp = await client.get(f"/api/v1/departments/{child_b['id']}")
    assert detail_resp.status_code == 200
    assert detail_resp.json()["employees_count"] == 2


async def test_departments_uniqueness_and_validation(client: AsyncClient) -> None:
    created = await client.post("/api/v1/departments", json={"name": "Финансы", "is_active": False})
    assert created.status_code == 201
    dept_id = created.json()["id"]

    # Конфликт с архивной записью в другом регистре
    dup = await client.post("/api/v1/departments", json={"name": "финансы"})
    assert dup.status_code == 409

    blank = await client.post("/api/v1/departments", json={"name": "   "})
    assert blank.status_code == 422

    null_name = await client.patch(f"/api/v1/departments/{dept_id}", json={"name": None})
    assert null_name.status_code == 422

    null_active = await client.patch(f"/api/v1/departments/{dept_id}", json={"is_active": None})
    assert null_active.status_code == 422

    # Переименование самой себя со сменой регистра разрешено
    recase = await client.patch(f"/api/v1/departments/{dept_id}", json={"name": "ФИНАНСЫ"})
    assert recase.status_code == 200
    assert recase.json()["name"] == "ФИНАНСЫ"


async def test_departments_hierarchy_invariants(client: AsyncClient) -> None:
    a = (await client.post("/api/v1/departments", json={"name": "A"})).json()
    b = (await client.post("/api/v1/departments", json={"name": "B", "parent_id": a["id"]})).json()
    c = (await client.post("/api/v1/departments", json={"name": "C", "parent_id": b["id"]})).json()

    # Несуществующий родитель -> 404
    missing_parent = await client.post("/api/v1/departments", json={"name": "X", "parent_id": 99999})
    assert missing_parent.status_code == 404

    # Self-parent -> 422
    self_parent = await client.patch(f"/api/v1/departments/{a['id']}", json={"parent_id": a["id"]})
    assert self_parent.status_code == 422

    # Цикл глубиной 3 (A -> C -> B -> A) -> 422
    cycle = await client.patch(f"/api/v1/departments/{a['id']}", json={"parent_id": c["id"]})
    assert cycle.status_code == 422

    # Архивация родителя разрешена даже при наличии дочерних
    archive_b = await client.patch(f"/api/v1/departments/{b['id']}", json={"is_active": False})
    assert archive_b.status_code == 200

    # Нельзя назначить архивного родителя при создании или смене родителя -> 409
    new_under_archived = await client.post("/api/v1/departments", json={"name": "D", "parent_id": b["id"]})
    assert new_under_archived.status_code == 409

    e = (await client.post("/api/v1/departments", json={"name": "E"})).json()
    switch_to_archived = await client.patch(f"/api/v1/departments/{e['id']}", json={"parent_id": b["id"]})
    assert switch_to_archived.status_code == 409

    # Сохранение прежнего архивного parent_id при правке других полей -> 200
    keep_archived_parent = await client.patch(
        f"/api/v1/departments/{c['id']}",
        json={"name": "C2", "parent_id": b["id"]},
    )
    assert keep_archived_parent.status_code == 200
    assert keep_archived_parent.json()["parent_id"] == b["id"]

    # Явный null сбрасывает родителя
    clear_parent = await client.patch(f"/api/v1/departments/{c['id']}", json={"parent_id": None})
    assert clear_parent.status_code == 200
    assert clear_parent.json()["parent_id"] is None


async def test_departments_delete_restrictions(client: AsyncClient) -> None:
    parent = (await client.post("/api/v1/departments", json={"name": "Родитель"})).json()
    child = (await client.post("/api/v1/departments", json={"name": "Дочка", "parent_id": parent["id"]})).json()
    with_emp = (await client.post("/api/v1/departments", json={"name": "С людьми"})).json()
    free = (await client.post("/api/v1/departments", json={"name": "Свободное"})).json()

    emp = await _create_employee(client, email="emp@company.ru", department_id=with_emp["id"])
    await client.delete(f"/api/v1/employees/{emp['id']}")

    del_parent = await client.delete(f"/api/v1/departments/{parent['id']}")
    assert del_parent.status_code == 409

    del_with_emp = await client.delete(f"/api/v1/departments/{with_emp['id']}")
    assert del_with_emp.status_code == 409

    # После удаления дочки можно удалить и родителя
    assert (await client.delete(f"/api/v1/departments/{child['id']}")).status_code == 204
    assert (await client.delete(f"/api/v1/departments/{parent['id']}")).status_code == 204
    assert (await client.delete(f"/api/v1/departments/{free['id']}")).status_code == 204


async def test_employee_department_sync_and_upsert(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # 1. Новое строковое подразделение авто-создаётся как активное
    emp = await _create_employee(client, email="one@company.ru", department="  Отдел QA  ")
    assert emp["department"] == "Отдел QA"
    assert emp["department_id"] is not None
    qa_id = emp["department_id"]

    # 2. Переименование подразделения синхронизирует employees.department
    rename_resp = await client.patch(f"/api/v1/departments/{qa_id}", json={"name": "Тестирование"})
    assert rename_resp.status_code == 200

    emp_after = (await client.get(f"/api/v1/employees/{emp['id']}")).json()
    assert emp_after["department"] == "Тестирование"
    assert emp_after["department_id"] == qa_id

    # 3. Приоритет department_id над department при одновременной передаче
    dev = (await client.post("/api/v1/departments", json={"name": "Разработка"})).json()
    emp_two = await _create_employee(
        client,
        last_name="Петров",
        email="two@company.ru",
        department_id=dev["id"],
        department="Игнорируемое название",
    )
    assert emp_two["department_id"] == dev["id"]
    assert emp_two["department"] == "Разработка"

    # 4. Совпадение строкового department с архивным подразделением не меняет его is_active
    arch_dept = (await client.post("/api/v1/departments", json={"name": "Старый отдел", "is_active": False})).json()
    emp_three = await _create_employee(
        client,
        last_name="Сидоров",
        email="three@company.ru",
        department="старый отдел",
    )
    assert emp_three["department_id"] == arch_dept["id"]
    assert emp_three["department"] == "Старый отдел"

    arch_check = (await client.get(f"/api/v1/departments/{arch_dept['id']}")).json()
    assert arch_check["is_active"] is False

    # 5. Редактирование других полей сотрудника с архивным подразделением не падает
    patch_other = await client.patch(f"/api/v1/employees/{emp_three['id']}", json={"position": "Специалист"})
    assert patch_other.status_code == 200
    assert patch_other.json()["department_id"] == arch_dept["id"]

    # 6. Пустая строка / пробелы и null сбрасывают оба поля
    clear_ws = await client.patch(f"/api/v1/employees/{emp_two['id']}", json={"department": "   "})
    assert clear_ws.status_code == 200
    assert clear_ws.json()["department_id"] is None
    assert clear_ws.json()["department"] is None

    # 7. Приоритет явного department_id=null над строкой department
    clear_priority = await client.patch(
        f"/api/v1/employees/{emp['id']}",
        json={"department_id": None, "department": "Не должно примениться"},
    )
    assert clear_priority.status_code == 200
    assert clear_priority.json()["department_id"] is None
    assert clear_priority.json()["department"] is None

    # 8. Откат авто-созданного подразделения при 409 конфликте email сотрудника
    conflict_emp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Дубль",
            "first_name": "Иван",
            "email": "one@company.ru",
            "department": "Призрачный отдел",
        },
    )
    assert conflict_emp.status_code == 409

    async with db_session_factory() as session:
        ghost = (await session.execute(select(Department).where(Department.name == "Призрачный отдел"))).scalar_one_or_none()
        assert ghost is None

    # 9. Несуществующий department_id -> 404
    bad_dept = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Нет",
            "first_name": "Отдела",
            "email": "bad@company.ru",
            "department_id": 99999,
        },
    )
    assert bad_dept.status_code == 404


async def test_departments_rbac(
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    anon_client: AsyncClient,
) -> None:
    dept = (await client.post("/api/v1/departments", json={"name": "HR"})).json()

    assert (await anon_client.get("/api/v1/departments")).status_code == 401
    assert (await employee_client.get("/api/v1/departments")).status_code == 200
    assert (await manager_client.get("/api/v1/departments")).status_code == 200
    assert (await manager_client.get(f"/api/v1/departments/{dept['id']}")).status_code == 200

    for non_admin in (employee_client, manager_client):
        assert (await non_admin.post("/api/v1/departments", json={"name": "Новое"})).status_code == 403
        assert (await non_admin.patch(f"/api/v1/departments/{dept['id']}", json={"name": "Другое"})).status_code == 403
        assert (await non_admin.delete(f"/api/v1/departments/{dept['id']}")).status_code == 403


async def test_excel_export_reflects_renamed_department(client: AsyncClient) -> None:
    dept = (await client.post("/api/v1/departments", json={"name": "Старое ИТ"})).json()
    emp = await _create_employee(client, email="export@company.ru", department_id=dept["id"])

    accrual = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
        json={"year": 2026, "comment": "Норма"},
    )
    assert accrual.status_code == 201

    req = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": emp["id"],
            "periods": [{"start_date": "2026-07-06", "end_date": "2026-07-12"}],
            "comment": "Летний",
        },
    )
    assert req.status_code == 201
    req_id = req.json()["id"]
    submit = await client.post(f"/api/v1/vacation-requests/{req_id}/submit")
    assert submit.status_code == 200
    approve = await client.post(f"/api/v1/vacation-requests/{req_id}/approve", json={})
    assert approve.status_code == 200
    assert approve.json()["status"] == "approved"

    rename = await client.patch(f"/api/v1/departments/{dept['id']}", json={"name": "Новое ИТ"})
    assert rename.status_code == 200

    xlsx_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2026, "department": "Новое ИТ"},
    )
    assert xlsx_resp.status_code == 200
    wb = load_workbook(BytesIO(xlsx_resp.content))
    ws = wb["График отпусков"]
    assert ws.max_row == 2
    assert ws.cell(row=2, column=3).value == "Новое ИТ"


@pytest.mark.usefixtures("apply_migrations")
def test_departments_migration_seed_and_downgrade() -> None:
    alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))

    async def _prepare_legacy_rows() -> None:
        engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
        try:
            async with engine.begin() as conn:
                await conn.execute(text("TRUNCATE TABLE employees RESTART IDENTITY CASCADE"))
                await conn.execute(
                    text(
                        """
                        INSERT INTO employees (last_name, first_name, email, department)
                        VALUES
                            ('А', 'А', 'a@co.ru', '  Разработка '),
                            ('Б', 'Б', 'b@co.ru', 'разработка'),
                            ('В', 'В', 'c@co.ru', 'Аналитика'),
                            ('Г', 'Г', 'd@co.ru', NULL)
                        """
                    )
                )
        finally:
            await engine.dispose()

    async def _verify_upgraded() -> None:
        engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
        try:
            async with engine.connect() as conn:
                depts = (await conn.execute(select(Department.id, Department.name).order_by(Department.id))).all()
                assert [name for _, name in depts] == ["Аналитика", "Разработка"]
                anal_id, dev_id = depts[0][0], depts[1][0]

                emps = (
                    await conn.execute(select(Employee.email, Employee.department_id, Employee.department).order_by(Employee.id))
                ).all()
                assert emps == [
                    ("a@co.ru", dev_id, "Разработка"),
                    ("b@co.ru", dev_id, "Разработка"),
                    ("c@co.ru", anal_id, "Аналитика"),
                    ("d@co.ru", None, None),
                ]
        finally:
            await engine.dispose()

    import asyncio

    command.downgrade(alembic_cfg, PREV_REVISION)
    try:
        asyncio.run(_prepare_legacy_rows())
        command.upgrade(alembic_cfg, "head")
        asyncio.run(_verify_upgraded())
    finally:
        command.upgrade(alembic_cfg, "head")

import asyncio
from io import BytesIO
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from httpx import AsyncClient
from openpyxl import load_workbook
from sqlalchemy import inspect, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from alembic import command
from src.models.employee import Employee
from src.models.position import Position
from src.seed import _EMPLOYEE_SPECS, _seed_positions, seed_database
from src.services.positions import get_or_create_position_by_name
from tests.conftest import TEST_DATABASE_URL

BACKEND_DIR = Path(__file__).resolve().parents[2]
PREV_REVISION = "c4e8a91b2f3d"


async def _create_employee(
    client: AsyncClient,
    *,
    last_name: str = "Иванов",
    first_name: str = "Иван",
    email: str = "ivanov@company.ru",
    position: str | None = None,
    position_id: int | None = None,
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
    }
    if position is not None:
        payload["position"] = position
    if position_id is not None:
        payload["position_id"] = position_id
    if extra:
        payload.update(extra)
    resp = await client.post("/api/v1/employees", json=payload)
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


async def test_positions_crud_counts_and_filtering(client: AsyncClient) -> None:
    empty_resp = await client.get("/api/v1/positions")
    assert empty_resp.status_code == 200
    assert empty_resp.json() == []

    dev = (await client.post("/api/v1/positions", json={"name": "  Разработчик  "})).json()
    assert dev["name"] == "Разработчик"
    assert dev["is_active"] is True
    assert dev["employees_count"] == 0
    assert "parent_id" not in dev
    assert "children_count" not in dev

    qa = (await client.post("/api/v1/positions", json={"name": "Инженер QA"})).json()
    archived_pos = (
        await client.post(
            "/api/v1/positions",
            json={"name": "аналитик", "is_active": False},
        )
    ).json()

    await _create_employee(client, email="active@company.ru", position_id=dev["id"])
    archived_emp = await _create_employee(client, email="arch@company.ru", position_id=dev["id"])
    arch_resp = await client.delete(f"/api/v1/employees/{archived_emp['id']}")
    assert arch_resp.status_code == 204

    all_items = (await client.get("/api/v1/positions")).json()
    assert [item["name"] for item in all_items] == ["аналитик", "Инженер QA", "Разработчик"]
    by_id = {item["id"]: item for item in all_items}
    # В employees_count учитываются все привязанные сотрудники (включая архивных)
    assert by_id[dev["id"]]["employees_count"] == 2
    assert by_id[qa["id"]]["employees_count"] == 0
    assert by_id[archived_pos["id"]]["is_active"] is False

    active_items = (await client.get("/api/v1/positions", params={"status": "active"})).json()
    assert [item["name"] for item in active_items] == ["Инженер QA", "Разработчик"]

    archived_items = (await client.get("/api/v1/positions", params={"status": "archived"})).json()
    assert [item["name"] for item in archived_items] == ["аналитик"]

    detail_resp = await client.get(f"/api/v1/positions/{dev['id']}")
    assert detail_resp.status_code == 200
    assert detail_resp.json()["employees_count"] == 2

    assert (await client.get("/api/v1/positions/99999")).status_code == 404


async def test_positions_uniqueness_and_validation(client: AsyncClient) -> None:
    created = await client.post("/api/v1/positions", json={"name": "Архитектор", "is_active": False})
    assert created.status_code == 201
    pos_id = created.json()["id"]

    # Конфликт с архивной записью в другом регистре
    dup = await client.post("/api/v1/positions", json={"name": "архитектор"})
    assert dup.status_code == 409

    other = (await client.post("/api/v1/positions", json={"name": "Дизайнер"})).json()
    dup_patch = await client.patch(f"/api/v1/positions/{other['id']}", json={"name": "АРХИТЕКТОР"})
    assert dup_patch.status_code == 409

    blank = await client.post("/api/v1/positions", json={"name": "   "})
    assert blank.status_code == 422

    too_long = await client.post("/api/v1/positions", json={"name": "А" * 151})
    assert too_long.status_code == 422

    null_name = await client.patch(f"/api/v1/positions/{pos_id}", json={"name": None})
    assert null_name.status_code == 422

    null_active = await client.patch(f"/api/v1/positions/{pos_id}", json={"is_active": None})
    assert null_active.status_code == 422

    # Переименование самой себя со сменой регистра разрешено
    recase = await client.patch(f"/api/v1/positions/{pos_id}", json={"name": "АРХИТЕКТОР"})
    assert recase.status_code == 200
    assert recase.json()["name"] == "АРХИТЕКТОР"

    assert (await client.patch("/api/v1/positions/99999", json={"name": "Нет"})).status_code == 404


async def test_positions_archive_and_delete_restrictions(client: AsyncClient) -> None:
    with_active = (await client.post("/api/v1/positions", json={"name": "Тимлид"})).json()
    with_archived = (await client.post("/api/v1/positions", json={"name": "Старая должность"})).json()
    free = (await client.post("/api/v1/positions", json={"name": "Свободная"})).json()

    await _create_employee(client, email="active-lead@company.ru", position_id=with_active["id"])
    archived_emp = await _create_employee(client, email="arch-emp@company.ru", position_id=with_archived["id"])
    assert (await client.delete(f"/api/v1/employees/{archived_emp['id']}")).status_code == 204

    # Архивация разрешена даже при наличии привязанных сотрудников
    archive_resp = await client.patch(f"/api/v1/positions/{with_active['id']}", json={"is_active": False})
    assert archive_resp.status_code == 200
    assert archive_resp.json()["is_active"] is False

    # DELETE блокируется при наличии активного или архивного сотрудника (с указанием количества)
    del_active = await client.delete(f"/api/v1/positions/{with_active['id']}")
    assert del_active.status_code == 409
    assert "1" in del_active.json()["detail"]

    del_archived = await client.delete(f"/api/v1/positions/{with_archived['id']}")
    assert del_archived.status_code == 409
    assert "1" in del_archived.json()["detail"]

    assert (await client.delete(f"/api/v1/positions/{free['id']}")).status_code == 204
    assert (await client.delete("/api/v1/positions/99999")).status_code == 404


async def test_positions_rbac(
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    anon_client: AsyncClient,
) -> None:
    pos = (await client.post("/api/v1/positions", json={"name": "Техпис"})).json()

    assert (await anon_client.get("/api/v1/positions")).status_code == 401
    assert (await employee_client.get("/api/v1/positions")).status_code == 200
    assert (await manager_client.get("/api/v1/positions")).status_code == 200
    assert (await employee_client.get(f"/api/v1/positions/{pos['id']}")).status_code == 200
    assert (await manager_client.get(f"/api/v1/positions/{pos['id']}")).status_code == 200

    for non_admin in (employee_client, manager_client):
        assert (await non_admin.post("/api/v1/positions", json={"name": "Новая"})).status_code == 403
        assert (await non_admin.patch(f"/api/v1/positions/{pos['id']}", json={"name": "Другая"})).status_code == 403
        assert (await non_admin.delete(f"/api/v1/positions/{pos['id']}")).status_code == 403


async def test_employee_position_sync_and_upsert(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # 1. Новая строковая должность авто-создаётся как активная
    emp = await _create_employee(client, email="one@company.ru", position="  Инженер QA  ")
    assert emp["position"] == "Инженер QA"
    assert emp["position_id"] is not None
    qa_id = emp["position_id"]

    # 2. Переименование должности синхронизирует employees.position
    rename_resp = await client.patch(f"/api/v1/positions/{qa_id}", json={"name": "Старший QA"})
    assert rename_resp.status_code == 200

    emp_after = (await client.get(f"/api/v1/employees/{emp['id']}")).json()
    assert emp_after["position"] == "Старший QA"
    assert emp_after["position_id"] == qa_id

    # Смена только регистра также синхронизирует employees.position
    recase_resp = await client.patch(f"/api/v1/positions/{qa_id}", json={"name": "старший qa"})
    assert recase_resp.status_code == 200
    emp_recased = (await client.get(f"/api/v1/employees/{emp['id']}")).json()
    assert emp_recased["position"] == "старший qa"

    # 3. Приоритет position_id над position при одновременной передаче
    dev = (await client.post("/api/v1/positions", json={"name": "Разработчик"})).json()
    emp_two = await _create_employee(
        client,
        last_name="Петров",
        email="two@company.ru",
        position_id=dev["id"],
        position="Игнорируемое название",
    )
    assert emp_two["position_id"] == dev["id"]
    assert emp_two["position"] == "Разработчик"

    # 4. Совпадение строкового position с архивной должностью не меняет её is_active
    arch_pos = (await client.post("/api/v1/positions", json={"name": "Старая должность", "is_active": False})).json()
    emp_three = await _create_employee(
        client,
        last_name="Сидоров",
        email="three@company.ru",
        position="старая должность",
    )
    assert emp_three["position_id"] == arch_pos["id"]
    assert emp_three["position"] == "Старая должность"

    arch_check = (await client.get(f"/api/v1/positions/{arch_pos['id']}")).json()
    assert arch_check["is_active"] is False

    # 5. Редактирование других полей сотрудника с архивной должностью не меняет её
    patch_other = await client.patch(f"/api/v1/employees/{emp_three['id']}", json={"department": "ИТ"})
    assert patch_other.status_code == 200
    assert patch_other.json()["position_id"] == arch_pos["id"]
    assert patch_other.json()["position"] == "Старая должность"

    # 6. Обновление через строковый position синхронизирует position_id
    patch_pos_str = await client.patch(f"/api/v1/employees/{emp_two['id']}", json={"position": "  Лид  "})
    assert patch_pos_str.status_code == 200
    assert patch_pos_str.json()["position"] == "Лид"
    assert patch_pos_str.json()["position_id"] is not None

    # 7. Пустая строка, пробелы и null сбрасывают оба поля
    clear_ws = await client.patch(f"/api/v1/employees/{emp_two['id']}", json={"position": "   "})
    assert clear_ws.status_code == 200
    assert clear_ws.json()["position_id"] is None
    assert clear_ws.json()["position"] is None

    reassigned = await client.patch(f"/api/v1/employees/{emp_two['id']}", json={"position_id": dev["id"]})
    assert reassigned.status_code == 200
    assert reassigned.json()["position_id"] == dev["id"]

    clear_empty = await client.patch(f"/api/v1/employees/{emp_two['id']}", json={"position": ""})
    assert clear_empty.status_code == 200
    assert clear_empty.json()["position_id"] is None
    assert clear_empty.json()["position"] is None

    reassigned_again = await client.patch(f"/api/v1/employees/{emp_two['id']}", json={"position_id": dev["id"]})
    assert reassigned_again.status_code == 200
    assert reassigned_again.json()["position_id"] == dev["id"]

    clear_null = await client.patch(f"/api/v1/employees/{emp_two['id']}", json={"position": None})
    assert clear_null.status_code == 200
    assert clear_null.json()["position_id"] is None
    assert clear_null.json()["position"] is None

    # 8. Приоритет явного position_id=null над строкой position
    clear_priority = await client.patch(
        f"/api/v1/employees/{emp['id']}",
        json={"position_id": None, "position": "Не должно примениться"},
    )
    assert clear_priority.status_code == 200
    assert clear_priority.json()["position_id"] is None
    assert clear_priority.json()["position"] is None

    # 9. Приоритет position_id над строкой position в PATCH
    set_priority = await client.patch(
        f"/api/v1/employees/{emp['id']}",
        json={"position_id": dev["id"], "position": "Игнорируемое при PATCH"},
    )
    assert set_priority.status_code == 200
    assert set_priority.json()["position_id"] == dev["id"]
    assert set_priority.json()["position"] == "Разработчик"

    # 10. Откат авто-созданной должности при 409 конфликте email сотрудника
    conflict_emp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Дубль",
            "first_name": "Иван",
            "email": "one@company.ru",
            "position": "Призрачная должность",
        },
    )
    assert conflict_emp.status_code == 409

    async with db_session_factory() as session:
        ghost = (await session.execute(select(Position).where(Position.name == "Призрачная должность"))).scalar_one_or_none()
        assert ghost is None

    # 11. Несуществующий position_id -> 404
    bad_pos = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Нет",
            "first_name": "Должности",
            "email": "bad@company.ru",
            "position_id": 99999,
        },
    )
    assert bad_pos.status_code == 404


async def test_get_or_create_position_handles_concurrent_duplicate(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with db_session_factory() as session_a, db_session_factory() as session_b:
        pos_a = Position(name="Конкурентная должность", is_active=True)
        session_a.add(pos_a)
        await session_a.flush()
        expected_id = pos_a.id

        # session_b не видит незакоммиченную строку session_a, пытается вставить дубль и ждёт блокировку индекса
        task_b = asyncio.create_task(get_or_create_position_by_name(session_b, "конкурентная должность"))

        async with db_session_factory() as observer:
            for _ in range(50):
                waiting = (
                    await observer.execute(
                        text(
                            """
                            SELECT 1
                            FROM pg_stat_activity
                            WHERE datname = current_database()
                              AND pid <> pg_backend_pid()
                              AND state = 'active'
                              AND query LIKE '%INSERT INTO positions%'
                            LIMIT 1
                            """
                        )
                    )
                ).scalar_one_or_none()
                if waiting is not None:
                    break
                await asyncio.sleep(0.02)

        await session_a.commit()
        pos_b = await asyncio.wait_for(task_b, timeout=5.0)
        await session_b.commit()

        assert pos_b.id == expected_id
        assert pos_b.name == "Конкурентная должность"


async def test_excel_export_reflects_renamed_position(client: AsyncClient) -> None:
    pos = (await client.post("/api/v1/positions", json={"name": "Старый разработчик"})).json()
    emp = await _create_employee(client, email="export-pos@company.ru", position_id=pos["id"])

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
    submit = await client.post(f"/api/v1/vacation-requests/{req.json()['id']}/submit")
    assert submit.status_code == 200
    approve = await client.post(f"/api/v1/vacation-requests/{req.json()['id']}/approve", json={})
    assert approve.status_code == 200
    assert approve.json()["status"] == "approved"

    rename = await client.patch(f"/api/v1/positions/{pos['id']}", json={"name": "Новый разработчик"})
    assert rename.status_code == 200

    xlsx_resp = await client.get("/api/v1/reports/vacation-schedule.xlsx", params={"year": 2026})
    assert xlsx_resp.status_code == 200
    wb = load_workbook(BytesIO(xlsx_resp.content))
    ws = wb["График отпусков"]
    assert ws.max_row == 2
    assert ws.cell(row=2, column=4).value == "Новый разработчик"


@pytest.mark.usefixtures("apply_migrations")
def test_positions_migration_seed_and_downgrade() -> None:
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
                        INSERT INTO employees (last_name, first_name, email, position)
                        VALUES
                            ('А', 'А', 'a@co.ru', '  Разработчик '),
                            ('Б', 'Б', 'b@co.ru', 'разработчик'),
                            ('В', 'В', 'c@co.ru', 'Аналитик'),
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
                positions = (
                    await conn.execute(select(Position.id, Position.name, Position.is_active).order_by(Position.id))
                ).all()
                assert [(name, is_active) for _, name, is_active in positions] == [
                    ("Аналитик", True),
                    ("Разработчик", True),
                ]
                anal_id, dev_id = positions[0][0], positions[1][0]

                emps = (
                    await conn.execute(select(Employee.email, Employee.position_id, Employee.position).order_by(Employee.id))
                ).all()
                assert emps == [
                    ("a@co.ru", dev_id, "Разработчик"),
                    ("b@co.ru", dev_id, "Разработчик"),
                    ("c@co.ru", anal_id, "Аналитик"),
                    ("d@co.ru", None, None),
                ]
        finally:
            await engine.dispose()

    async def _verify_downgraded() -> None:
        engine = create_async_engine(TEST_DATABASE_URL, poolclass=NullPool)
        try:
            async with engine.connect() as conn:
                has_positions = await conn.run_sync(lambda sync_conn: inspect(sync_conn).has_table("positions"))
                emp_cols = await conn.run_sync(
                    lambda sync_conn: {col["name"] for col in inspect(sync_conn).get_columns("employees")}
                )
                assert has_positions is False
                assert "position_id" not in emp_cols
                assert "position" in emp_cols

                rows = (await conn.execute(text("SELECT email, position FROM employees ORDER BY id"))).all()
                assert rows == [
                    ("a@co.ru", "Разработчик"),
                    ("b@co.ru", "Разработчик"),
                    ("c@co.ru", "Аналитик"),
                    ("d@co.ru", None),
                ]
        finally:
            await engine.dispose()

    command.downgrade(alembic_cfg, PREV_REVISION)
    try:
        asyncio.run(_prepare_legacy_rows())
        command.upgrade(alembic_cfg, "head")
        asyncio.run(_verify_upgraded())
        command.downgrade(alembic_cfg, PREV_REVISION)
        asyncio.run(_verify_downgraded())
    finally:
        command.upgrade(alembic_cfg, "head")


async def test_seed_positions_links_employees_and_marks_archived(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    expected_names = {spec.position for spec in _EMPLOYEE_SPECS}
    await seed_database(database_url=TEST_DATABASE_URL, year=2026)

    async with db_session_factory() as session:
        positions = (await session.execute(select(Position).order_by(Position.id))).scalars().all()
        by_name = {pos.name: pos for pos in positions}
        assert set(by_name) == expected_names
        assert by_name["Разработчик (архив)"].is_active is False
        assert all(pos.is_active for name, pos in by_name.items() if name != "Разработчик (архив)")

        employees = (await session.execute(select(Employee))).scalars().all()
        assert len(employees) == len(_EMPLOYEE_SPECS)
        for emp in employees:
            assert emp.position is not None
            assert emp.position_id == by_name[emp.position].id

    # Повторный запуск идемпотентен, а reset=True пересоздаёт таблицу positions
    await seed_database(database_url=TEST_DATABASE_URL, year=2026)
    await seed_database(reset=True, database_url=TEST_DATABASE_URL, year=2026)

    async with db_session_factory() as session:
        positions_after = (await session.execute(select(Position))).scalars().all()
        assert len(positions_after) == len(expected_names)


async def test_seed_positions_archives_existing_archived_position(
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with db_session_factory() as session:
        session.add(Position(name="Разработчик (архив)", is_active=True))
        await session.commit()

    async with db_session_factory() as session:
        seeded = await _seed_positions(session)
        await session.commit()
        assert seeded["разработчик (архив)"].is_active is False

    async with db_session_factory() as session:
        archived_pos = (await session.execute(select(Position).where(Position.name == "Разработчик (архив)"))).scalar_one()
        assert archived_pos.is_active is False

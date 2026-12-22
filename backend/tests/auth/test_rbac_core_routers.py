from pathlib import Path

from httpx import AsyncClient

FIXTURES_DIR = Path(__file__).resolve().parents[1] / "fixtures"


async def test_health_public_and_calendar_rbac(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """/health остаётся публичным, а /api/v1/calendar разделён на Auth (GET) и Admin (POST/DELETE)."""
    health_resp = await anon_client.get("/health")
    assert health_resp.status_code == 200
    health_db_resp = await anon_client.get("/health/db")
    assert health_db_resp.status_code == 200

    xml_bytes = (FIXTURES_DIR / "calendar.xml").read_bytes()

    # Без токена -> 401
    for resp in (
        await anon_client.get("/api/v1/calendar", params={"year": 2027}),
        await anon_client.post(
            "/api/v1/calendar/import",
            files={"file": ("calendar.xml", xml_bytes, "application/xml")},
        ),
        await anon_client.delete("/api/v1/calendar/years/2027"),
    ):
        assert resp.status_code == 401
        assert resp.headers.get("www-authenticate") == "Bearer"

    # employee и manager могут читать, но не импортировать/удалять (403)
    for role_client in (employee_client, manager_client):
        get_resp = await role_client.get("/api/v1/calendar", params={"year": 2027})
        assert get_resp.status_code == 200

        import_resp = await role_client.post(
            "/api/v1/calendar/import",
            files={"file": ("calendar.xml", xml_bytes, "application/xml")},
        )
        assert import_resp.status_code == 403

        delete_resp = await role_client.delete("/api/v1/calendar/years/2027")
        assert delete_resp.status_code == 403

    # admin может импортировать, читать и удалять
    admin_import = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("calendar.xml", xml_bytes, "application/xml")},
    )
    assert admin_import.status_code == 200
    assert (await client.get("/api/v1/calendar", params={"year": 2027})).status_code == 200
    assert (await client.delete("/api/v1/calendar/years/2027")).status_code == 204


async def test_calendar_days_rbac(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """/api/v1/calendar/days/{day_date} доступен для чтения Auth, а мутации — только Admin."""
    day_date = "2026-05-08"
    create_payload = {"day_date": day_date, "day_type": "shortened", "note": "Предпраздничный"}
    update_payload = {"note": "Обновлённое примечание"}

    # Admin создаёт день-исключение
    assert (await client.post("/api/v1/calendar/days", json=create_payload)).status_code == 201

    # Без токена -> 401
    for resp in (
        await anon_client.get(f"/api/v1/calendar/days/{day_date}"),
        await anon_client.post("/api/v1/calendar/days", json={"day_date": "2026-05-11", "day_type": "day_off"}),
        await anon_client.patch(f"/api/v1/calendar/days/{day_date}", json=update_payload),
        await anon_client.delete(f"/api/v1/calendar/days/{day_date}"),
    ):
        assert resp.status_code == 401
        assert resp.headers.get("www-authenticate") == "Bearer"

    # employee и manager могут читать (200), но не создавать/обновлять/удалять (403)
    for role_client in (employee_client, manager_client):
        assert (await role_client.get(f"/api/v1/calendar/days/{day_date}")).status_code == 200
        assert (
            await role_client.post("/api/v1/calendar/days", json={"day_date": "2026-05-11", "day_type": "day_off"})
        ).status_code == 403
        assert (await role_client.patch(f"/api/v1/calendar/days/{day_date}", json=update_payload)).status_code == 403
        assert (await role_client.delete(f"/api/v1/calendar/days/{day_date}")).status_code == 403

    # admin может обновлять и удалять
    assert (await client.patch(f"/api/v1/calendar/days/{day_date}", json=update_payload)).status_code == 200
    assert (await client.delete(f"/api/v1/calendar/days/{day_date}")).status_code == 204


async def test_calendar_holidays_rbac(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """/api/v1/calendar/holidays доступен для чтения Auth, а мутации — только Admin."""
    created = await client.post("/api/v1/calendar/holidays", json={"title": "День Победы"})
    assert created.status_code == 201
    holiday_id = created.json()["id"]

    # Без токена -> 401
    for resp in (
        await anon_client.get("/api/v1/calendar/holidays"),
        await anon_client.post("/api/v1/calendar/holidays", json={"title": "Новый год"}),
        await anon_client.patch(f"/api/v1/calendar/holidays/{holiday_id}", json={"title": "9 мая"}),
        await anon_client.delete(f"/api/v1/calendar/holidays/{holiday_id}"),
    ):
        assert resp.status_code == 401
        assert resp.headers.get("www-authenticate") == "Bearer"

    # employee и manager могут читать (200), но не изменять (403)
    for role_client in (employee_client, manager_client):
        assert (await role_client.get("/api/v1/calendar/holidays")).status_code == 200
        assert (await role_client.post("/api/v1/calendar/holidays", json={"title": "Новый год"})).status_code == 403
        assert (await role_client.patch(f"/api/v1/calendar/holidays/{holiday_id}", json={"title": "9 мая"})).status_code == 403
        assert (await role_client.delete(f"/api/v1/calendar/holidays/{holiday_id}")).status_code == 403

    # admin может обновлять и удалять
    assert (await client.patch(f"/api/v1/calendar/holidays/{holiday_id}", json={"title": "9 мая"})).status_code == 200
    assert (await client.delete(f"/api/v1/calendar/holidays/{holiday_id}")).status_code == 204


async def test_vacations_calculate_rbac(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """POST /api/v1/vacations/calculate требует аутентификацию и доступен всем активным ролям."""
    payload = {"periods": [{"start_date": "2026-07-01", "end_date": "2026-07-07"}]}

    anon_resp = await anon_client.post("/api/v1/vacations/calculate", json=payload)
    assert anon_resp.status_code == 401
    assert anon_resp.headers.get("www-authenticate") == "Bearer"

    for role_client in (employee_client, manager_client, client):
        resp = await role_client.post("/api/v1/vacations/calculate", json=payload)
        assert resp.status_code == 200


async def test_roles_rbac(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """/api/v1/roles доступен для чтения Auth, а мутации — только Admin."""
    created = await client.post("/api/v1/roles", json={"name": "Аналитик", "color": "#112233"})
    assert created.status_code == 201
    role_id = created.json()["id"]

    # Без токена -> 401
    for resp in (
        await anon_client.get("/api/v1/roles"),
        await anon_client.get(f"/api/v1/roles/{role_id}"),
        await anon_client.post("/api/v1/roles", json={"name": "Разработчик", "color": "#445566"}),
        await anon_client.patch(f"/api/v1/roles/{role_id}", json={"name": "Системный аналитик"}),
        await anon_client.delete(f"/api/v1/roles/{role_id}"),
    ):
        assert resp.status_code == 401
        assert resp.headers.get("www-authenticate") == "Bearer"

    # employee и manager могут читать (200), но не изменять (403)
    for role_client in (employee_client, manager_client):
        assert (await role_client.get("/api/v1/roles")).status_code == 200
        assert (await role_client.get(f"/api/v1/roles/{role_id}")).status_code == 200
        assert (await role_client.post("/api/v1/roles", json={"name": "Разработчик", "color": "#445566"})).status_code == 403
        assert (await role_client.patch(f"/api/v1/roles/{role_id}", json={"name": "Системный аналитик"})).status_code == 403
        assert (await role_client.delete(f"/api/v1/roles/{role_id}")).status_code == 403

    # admin может обновлять и удалять
    assert (await client.patch(f"/api/v1/roles/{role_id}", json={"name": "Системный аналитик"})).status_code == 200
    assert (await client.delete(f"/api/v1/roles/{role_id}")).status_code == 204


async def test_employees_rbac(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """/api/v1/employees доступен для чтения Auth, а мутации — только Admin."""
    created = await client.post(
        "/api/v1/employees",
        json={"last_name": "Иванов", "first_name": "Иван", "email": "ivanov@company.ru"},
    )
    assert created.status_code == 201
    emp_id = created.json()["id"]

    new_emp_payload = {"last_name": "Петров", "first_name": "Пётр", "email": "petrov@company.ru"}

    # Без токена -> 401
    for resp in (
        await anon_client.get("/api/v1/employees"),
        await anon_client.get(f"/api/v1/employees/{emp_id}"),
        await anon_client.post("/api/v1/employees", json=new_emp_payload),
        await anon_client.patch(f"/api/v1/employees/{emp_id}", json={"first_name": "Сергей"}),
        await anon_client.delete(f"/api/v1/employees/{emp_id}"),
    ):
        assert resp.status_code == 401
        assert resp.headers.get("www-authenticate") == "Bearer"

    # employee видит себя/коллег и получает 403 на постороннего; manager(all) читает всех; мутации -> 403
    assert (await employee_client.get("/api/v1/employees")).status_code == 200
    assert (await employee_client.get(f"/api/v1/employees/{emp_id}")).status_code == 403
    assert (await manager_client.get("/api/v1/employees")).status_code == 200
    assert (await manager_client.get(f"/api/v1/employees/{emp_id}")).status_code == 200
    for role_client in (employee_client, manager_client):
        assert (await role_client.post("/api/v1/employees", json=new_emp_payload)).status_code == 403
        assert (await role_client.patch(f"/api/v1/employees/{emp_id}", json={"first_name": "Сергей"})).status_code == 403
        assert (await role_client.delete(f"/api/v1/employees/{emp_id}")).status_code == 403

    # admin может обновлять и архивировать
    assert (await client.patch(f"/api/v1/employees/{emp_id}", json={"first_name": "Сергей"})).status_code == 200
    assert (await client.delete(f"/api/v1/employees/{emp_id}")).status_code == 204


async def test_control_groups_rbac(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """/api/v1/control-groups (включая /gantt) доступен для чтения Auth, а мутации и матрица — только Admin."""
    group_resp = await client.post("/api/v1/control-groups", json={"name": "Команда Альфа"})
    assert group_resp.status_code == 201
    group_id = group_resp.json()["id"]

    role_resp = await client.post("/api/v1/roles", json={"name": "Техпис", "color": "#AABBCC"})
    assert role_resp.status_code == 201
    role_id = role_resp.json()["id"]

    emp_resp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Сидоров", "first_name": "Сидор", "email": "sidorov@company.ru"},
    )
    assert emp_resp.status_code == 201
    emp_id = emp_resp.json()["id"]

    # Без токена -> 401
    for resp in (
        await anon_client.get("/api/v1/control-groups"),
        await anon_client.get(f"/api/v1/control-groups/{group_id}"),
        await anon_client.get(f"/api/v1/control-groups/{group_id}/gantt", params={"year": 2026}),
        await anon_client.post("/api/v1/control-groups", json={"name": "Команда Бета"}),
        await anon_client.patch(f"/api/v1/control-groups/{group_id}", json={"name": "Команда Альфа+"}),
        await anon_client.delete(f"/api/v1/control-groups/{group_id}"),
        await anon_client.put(
            f"/api/v1/control-groups/{group_id}/members/{emp_id}/roles",
            json={"role_ids": [role_id]},
        ),
        await anon_client.delete(f"/api/v1/control-groups/{group_id}/members/{emp_id}"),
    ):
        assert resp.status_code == 401
        assert resp.headers.get("www-authenticate") == "Bearer"

    # employee читает список (только свои группы) и получает 403 на чужую группу/gantt; manager(all) читает всё; мутации -> 403
    assert (await employee_client.get("/api/v1/control-groups")).status_code == 200
    assert (await employee_client.get(f"/api/v1/control-groups/{group_id}")).status_code == 403
    assert (await employee_client.get(f"/api/v1/control-groups/{group_id}/gantt", params={"year": 2026})).status_code == 403
    assert (await manager_client.get("/api/v1/control-groups")).status_code == 200
    assert (await manager_client.get(f"/api/v1/control-groups/{group_id}")).status_code == 200
    assert (await manager_client.get(f"/api/v1/control-groups/{group_id}/gantt", params={"year": 2026})).status_code == 200
    for role_client in (employee_client, manager_client):
        assert (await role_client.post("/api/v1/control-groups", json={"name": "Команда Бета"})).status_code == 403
        assert (await role_client.patch(f"/api/v1/control-groups/{group_id}", json={"name": "Команда Альфа+"})).status_code == 403
        assert (await role_client.delete(f"/api/v1/control-groups/{group_id}")).status_code == 403
        assert (
            await role_client.put(
                f"/api/v1/control-groups/{group_id}/members/{emp_id}/roles",
                json={"role_ids": [role_id]},
            )
        ).status_code == 403
        assert (await role_client.delete(f"/api/v1/control-groups/{group_id}/members/{emp_id}")).status_code == 403

    # admin может управлять группой и ролевой матрицей
    assert (
        await client.put(
            f"/api/v1/control-groups/{group_id}/members/{emp_id}/roles",
            json={"role_ids": [role_id]},
        )
    ).status_code == 200
    assert (await client.delete(f"/api/v1/control-groups/{group_id}/members/{emp_id}")).status_code == 204
    assert (await client.patch(f"/api/v1/control-groups/{group_id}", json={"name": "Команда Альфа+"})).status_code == 200
    assert (await client.delete(f"/api/v1/control-groups/{group_id}")).status_code == 204

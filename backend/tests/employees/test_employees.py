from httpx import AsyncClient


async def test_create_employee_normalizes_fields_and_computes_full_name(client: AsyncClient) -> None:
    """POST создаёт сотрудника с нормализацией ФИО/email и вычисляемым full_name."""
    with_middle = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "  Иванов  ",
            "first_name": "  Иван ",
            "middle_name": "  Иванович  ",
            "email": "  Ivan.Ivanov@Company.RU  ",
        },
    )
    assert with_middle.status_code == 201
    body = with_middle.json()
    assert body["id"] == 1
    assert body["last_name"] == "Иванов"
    assert body["first_name"] == "Иван"
    assert body["middle_name"] == "Иванович"
    assert body["full_name"] == "Иванов Иван Иванович"
    assert body["email"] == "ivan.ivanov@company.ru"
    assert body["is_active"] is True
    assert body["created_at"] is not None
    assert body["updated_at"] is not None

    without_middle = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Петрова",
            "first_name": "Анна",
            "middle_name": "   ",
            "email": "Anna.Petrova@Company.RU",
        },
    )
    assert without_middle.status_code == 201
    body2 = without_middle.json()
    assert body2["middle_name"] is None
    assert body2["full_name"] == "Петрова Анна"
    assert body2["email"] == "anna.petrova@company.ru"


async def test_create_employee_validation_and_duplicate_email(client: AsyncClient) -> None:
    """POST отклоняет невалидные поля (422) и регистронезависимый дубль email (409)."""
    bad_blank = await client.post(
        "/api/v1/employees",
        json={"last_name": "   ", "first_name": "Иван", "email": "ivan@company.ru"},
    )
    assert bad_blank.status_code == 422

    bad_email = await client.post(
        "/api/v1/employees",
        json={"last_name": "Иванов", "first_name": "Иван", "email": "not-an-email"},
    )
    assert bad_email.status_code == 422

    too_long_name = await client.post(
        "/api/v1/employees",
        json={"last_name": "а" * 101, "first_name": "Иван", "email": "ivan@company.ru"},
    )
    assert too_long_name.status_code == 422

    too_long_email = await client.post(
        "/api/v1/employees",
        json={"last_name": "Иванов", "first_name": "Иван", "email": f"{'a' * 248}@test.ru"},
    )
    assert too_long_email.status_code == 422

    first = await client.post(
        "/api/v1/employees",
        json={"last_name": "Иванов", "first_name": "Иван", "email": "Ivan@Company.ru"},
    )
    assert first.status_code == 201

    duplicate = await client.post(
        "/api/v1/employees",
        json={"last_name": "Другой", "first_name": "Человек", "email": "  IVAN@company.ru "},
    )
    assert duplicate.status_code == 409


async def test_get_employee_detail_and_not_found(client: AsyncClient) -> None:
    """GET /employees/{id} возвращает карточку с control_groups=[] или 404 Not Found."""
    missing = await client.get("/api/v1/employees/999")
    assert missing.status_code == 404

    created = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Сидоров",
                "first_name": "Пётр",
                "middle_name": "Сергеевич",
                "email": "sidorov@company.ru",
            },
        )
    ).json()

    detail = await client.get(f"/api/v1/employees/{created['id']}")
    assert detail.status_code == 200
    assert detail.json() == {**created, "control_groups": []}


async def test_list_employees_sorting_search_pagination_and_validation(client: AsyncClient) -> None:
    """GET /employees поддерживает сортировку, поиск q (ФИО/полное ФИО/email) и пагинацию limit/offset."""
    empty = await client.get("/api/v1/employees")
    assert empty.status_code == 200
    assert empty.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    records = [
        {"last_name": "Иванов", "first_name": "Пётр", "middle_name": "Алексеевич", "email": "p.ivanov@company.ru"},
        {"last_name": "Иванов", "first_name": "Алексей", "middle_name": None, "email": "a.ivanov@company.ru"},
        {"last_name": "Иванов", "first_name": "Алексей", "middle_name": "Борисович", "email": "ab.ivanov@company.ru"},
        {"last_name": "Алексеев", "first_name": "Дмитрий", "middle_name": None, "email": "d.alekseev@company.ru"},
    ]
    for item in records:
        res = await client.post("/api/v1/employees", json=item)
        assert res.status_code == 201

    listed = await client.get("/api/v1/employees")
    assert listed.status_code == 200
    body = listed.json()
    assert body["total"] == 4
    assert body["limit"] == 50
    assert body["offset"] == 0
    assert [emp["full_name"] for emp in body["items"]] == [
        "Алексеев Дмитрий",
        "Иванов Алексей",
        "Иванов Алексей Борисович",
        "Иванов Пётр Алексеевич",
    ]

    paginated = await client.get("/api/v1/employees", params={"limit": 2, "offset": 1})
    assert paginated.status_code == 200
    pag_body = paginated.json()
    assert pag_body["total"] == 4
    assert pag_body["limit"] == 2
    assert pag_body["offset"] == 1
    assert [emp["full_name"] for emp in pag_body["items"]] == [
        "Иванов Алексей",
        "Иванов Алексей Борисович",
    ]

    by_full_name = await client.get("/api/v1/employees", params={"q": "  иванов пётр  "})
    assert by_full_name.status_code == 200
    assert [emp["email"] for emp in by_full_name.json()["items"]] == ["p.ivanov@company.ru"]

    by_middle_name = await client.get("/api/v1/employees", params={"q": "борисович"})
    assert by_middle_name.status_code == 200
    assert [emp["email"] for emp in by_middle_name.json()["items"]] == ["ab.ivanov@company.ru"]

    by_email = await client.get("/api/v1/employees", params={"q": "D.ALEKSEEV"})
    assert by_email.status_code == 200
    assert [emp["email"] for emp in by_email.json()["items"]] == ["d.alekseev@company.ru"]

    by_blank_q = await client.get("/api/v1/employees", params={"q": "   "})
    assert by_blank_q.status_code == 200
    assert by_blank_q.json()["total"] == 4

    assert (await client.get("/api/v1/employees", params={"limit": 0})).status_code == 422
    assert (await client.get("/api/v1/employees", params={"limit": 201})).status_code == 422
    assert (await client.get("/api/v1/employees", params={"offset": -1})).status_code == 422
    assert (await client.get("/api/v1/employees", params={"status": "invalid"})).status_code == 422


async def test_patch_employee_partial_update_null_handling_and_conflicts(client: AsyncClient) -> None:
    """PATCH поддерживает частичное обновление, сброс middle_name, 422 на null обязательных полей и 409 на email."""
    missing = await client.patch("/api/v1/employees/999", json={"first_name": "Новое"})
    assert missing.status_code == 404

    e1 = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Иванов",
                "first_name": "Иван",
                "middle_name": "Иванович",
                "email": "ivan@company.ru",
            },
        )
    ).json()
    e2 = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Петров",
                "first_name": "Пётр",
                "email": "petr@company.ru",
            },
        )
    ).json()

    noop = await client.patch(f"/api/v1/employees/{e1['id']}", json={})
    assert noop.status_code == 200
    assert noop.json()["full_name"] == "Иванов Иван Иванович"
    assert noop.json()["email"] == "ivan@company.ru"

    clear_middle = await client.patch(
        f"/api/v1/employees/{e1['id']}",
        json={"middle_name": None, "email": "  IVAN@Company.ru "},
    )
    assert clear_middle.status_code == 200
    assert clear_middle.json()["middle_name"] is None
    assert clear_middle.json()["full_name"] == "Иванов Иван"
    assert clear_middle.json()["email"] == "ivan@company.ru"

    set_and_blank_middle = await client.patch(f"/api/v1/employees/{e1['id']}", json={"middle_name": "  Петрович  "})
    assert set_and_blank_middle.status_code == 200
    assert set_and_blank_middle.json()["middle_name"] == "Петрович"
    blank_middle = await client.patch(f"/api/v1/employees/{e1['id']}", json={"middle_name": "   "})
    assert blank_middle.status_code == 200
    assert blank_middle.json()["middle_name"] is None
    assert blank_middle.json()["full_name"] == "Иванов Иван"

    conflict = await client.patch(f"/api/v1/employees/{e1['id']}", json={"email": "PETR@company.ru"})
    assert conflict.status_code == 409

    for required_field in ("last_name", "first_name", "email", "is_active"):
        null_res = await client.patch(f"/api/v1/employees/{e1['id']}", json={required_field: None})
        assert null_res.status_code == 422

    assert (await client.patch(f"/api/v1/employees/{e2['id']}", json={"last_name": "   "})).status_code == 422


async def test_archive_employee_idempotency_status_filters_and_reactivation(client: AsyncClient) -> None:
    """DELETE архивирует сотрудника (идемпотентно 204), фильтрация status и реактивация через PATCH работают."""
    missing = await client.delete("/api/v1/employees/999")
    assert missing.status_code == 404

    active_emp = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Смирнов", "first_name": "Олег", "email": "smirnov@company.ru"},
        )
    ).json()
    archived_emp = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Козлов", "first_name": "Денис", "email": "kozlov@company.ru"},
        )
    ).json()

    first_delete = await client.delete(f"/api/v1/employees/{archived_emp['id']}")
    assert first_delete.status_code == 204
    assert first_delete.content == b""

    # Повторный DELETE уже архивного сотрудника идемпотентно возвращает 204
    second_delete = await client.delete(f"/api/v1/employees/{archived_emp['id']}")
    assert second_delete.status_code == 204

    # Архивный сотрудник остаётся доступен по прямому GET и сохраняет глобальную уникальность email
    detail = await client.get(f"/api/v1/employees/{archived_emp['id']}")
    assert detail.status_code == 200
    assert detail.json()["is_active"] is False

    conflict_with_archived = await client.post(
        "/api/v1/employees",
        json={"last_name": "Новый", "first_name": "Сотрудник", "email": "KOZLOV@company.ru"},
    )
    assert conflict_with_archived.status_code == 409

    # Фильтры status=active|archived|all
    only_active = await client.get("/api/v1/employees", params={"status": "active"})
    assert [item["id"] for item in only_active.json()["items"]] == [active_emp["id"]]
    assert only_active.json()["total"] == 1

    only_archived = await client.get("/api/v1/employees", params={"status": "archived"})
    assert [item["id"] for item in only_archived.json()["items"]] == [archived_emp["id"]]
    assert only_archived.json()["total"] == 1

    all_employees = await client.get("/api/v1/employees", params={"status": "all"})
    assert [item["id"] for item in all_employees.json()["items"]] == [archived_emp["id"], active_emp["id"]]
    assert all_employees.json()["total"] == 2

    # Реактивация через PATCH
    reactivated = await client.patch(f"/api/v1/employees/{archived_emp['id']}", json={"is_active": True})
    assert reactivated.status_code == 200
    assert reactivated.json()["is_active"] is True

    after_reactivate = await client.get("/api/v1/employees")
    assert after_reactivate.json()["total"] == 2

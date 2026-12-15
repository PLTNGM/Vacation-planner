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


async def test_create_employee_hr_fields_normalization_defaults_and_validation(client: AsyncClient) -> None:
    """POST поддерживает опциональные кадровые поля, нормализует их и валидирует длину."""
    without_hr = await client.post(
        "/api/v1/employees",
        json={"last_name": "Иванов", "first_name": "Иван", "email": "ivan.nohr@company.ru"},
    )
    assert without_hr.status_code == 201
    body_default = without_hr.json()
    assert body_default["tab_number"] is None
    assert body_default["department"] is None
    assert body_default["position"] is None

    with_hr = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Петров",
            "first_name": "Пётр",
            "email": "petr.hr@company.ru",
            "tab_number": "  ТН-001  ",
            "department": "  Отдел разработки  ",
            "position": "  Ведущий инженер  ",
        },
    )
    assert with_hr.status_code == 201
    body_hr = with_hr.json()
    assert body_hr["tab_number"] == "ТН-001"
    assert body_hr["department"] == "Отдел разработки"
    assert body_hr["position"] == "Ведущий инженер"

    detail = await client.get(f"/api/v1/employees/{body_hr['id']}")
    assert detail.status_code == 200
    assert detail.json()["tab_number"] == "ТН-001"
    assert detail.json()["department"] == "Отдел разработки"
    assert detail.json()["position"] == "Ведущий инженер"

    listed = await client.get("/api/v1/employees")
    assert listed.status_code == 200
    by_id = {item["id"]: item for item in listed.json()["items"]}
    assert by_id[body_default["id"]]["tab_number"] is None
    assert by_id[body_hr["id"]]["tab_number"] == "ТН-001"
    assert by_id[body_hr["id"]]["department"] == "Отдел разработки"
    assert by_id[body_hr["id"]]["position"] == "Ведущий инженер"

    blank_hr = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Сидорова",
            "first_name": "Анна",
            "email": "anna.blankhr@company.ru",
            "tab_number": "   ",
            "department": "",
            "position": " \t ",
        },
    )
    assert blank_hr.status_code == 201
    body_blank = blank_hr.json()
    assert body_blank["tab_number"] is None
    assert body_blank["department"] is None
    assert body_blank["position"] is None

    too_long_tab = await client.post(
        "/api/v1/employees",
        json={"last_name": "А", "first_name": "Б", "email": "longtab@company.ru", "tab_number": "1" * 51},
    )
    assert too_long_tab.status_code == 422

    too_long_dept = await client.post(
        "/api/v1/employees",
        json={"last_name": "А", "first_name": "Б", "email": "longdept@company.ru", "department": "д" * 151},
    )
    assert too_long_dept.status_code == 422

    too_long_pos = await client.post(
        "/api/v1/employees",
        json={"last_name": "А", "first_name": "Б", "email": "longpos@company.ru", "position": "п" * 151},
    )
    assert too_long_pos.status_code == 422


async def test_patch_employee_hr_fields_partial_update_and_null_reset(client: AsyncClient) -> None:
    """PATCH обновляет кадровые поля, сохраняет их при отсутствии и сбрасывает через null/пробелы."""
    created = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Иванов",
                "first_name": "Иван",
                "email": "ivan.patch.hr@company.ru",
                "tab_number": "ТН-100",
                "department": "Разработка",
                "position": "Инженер",
            },
        )
    ).json()

    # Отсутствующие поля сохраняют текущие значения
    keep_res = await client.patch(
        f"/api/v1/employees/{created['id']}",
        json={"first_name": "Иван-Обновлённый"},
    )
    assert keep_res.status_code == 200
    assert keep_res.json()["tab_number"] == "ТН-100"
    assert keep_res.json()["department"] == "Разработка"
    assert keep_res.json()["position"] == "Инженер"

    # Обновление с обрезкой пробелов и явный сброс через null
    update_res = await client.patch(
        f"/api/v1/employees/{created['id']}",
        json={
            "tab_number": "  ТН-101 ",
            "department": None,
            "position": "  Старший инженер  ",
        },
    )
    assert update_res.status_code == 200
    assert update_res.json()["tab_number"] == "ТН-101"
    assert update_res.json()["department"] is None
    assert update_res.json()["position"] == "Старший инженер"

    # Пробельная строка сбрасывает поле в None, явный null сбрасывает остальные
    reset_res = await client.patch(
        f"/api/v1/employees/{created['id']}",
        json={
            "tab_number": None,
            "position": "   ",
        },
    )
    assert reset_res.status_code == 200
    assert reset_res.json()["tab_number"] is None
    assert reset_res.json()["department"] is None
    assert reset_res.json()["position"] is None

    # Превышение длины при PATCH отклоняется с 422
    assert (await client.patch(f"/api/v1/employees/{created['id']}", json={"tab_number": "1" * 51})).status_code == 422
    assert (await client.patch(f"/api/v1/employees/{created['id']}", json={"department": "д" * 151})).status_code == 422
    assert (await client.patch(f"/api/v1/employees/{created['id']}", json={"position": "п" * 151})).status_code == 422


async def test_employee_tab_number_uniqueness_and_distinct_409_messages(client: AsyncClient) -> None:
    """Дубль tab_number (включая регистр и архивных) даёт 409 с отличным от email сообщением, NULL не конфликтует."""
    # Несколько сотрудников без tab_number допустимы
    no_tab_1 = await client.post(
        "/api/v1/employees",
        json={"last_name": "Безномеров", "first_name": "Один", "email": "notab1@company.ru"},
    )
    no_tab_2 = await client.post(
        "/api/v1/employees",
        json={"last_name": "Безномеров", "first_name": "Два", "email": "notab2@company.ru", "tab_number": None},
    )
    assert no_tab_1.status_code == 201
    assert no_tab_2.status_code == 201

    e1 = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Иванов",
                "first_name": "Иван",
                "email": "ivan.uniq@company.ru",
                "tab_number": "AbC-001",
            },
        )
    ).json()
    e2 = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Петров",
                "first_name": "Пётр",
                "email": "petr.uniq@company.ru",
                "tab_number": "ABC-002",
            },
        )
    ).json()

    # POST с дублем tab_number в другом регистре и пробелами -> 409 про табельный номер
    dup_tab_post = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Новый",
            "first_name": "Сотрудник",
            "email": "new.uniq@company.ru",
            "tab_number": "  abc-001  ",
        },
    )
    assert dup_tab_post.status_code == 409
    assert "табельн" in dup_tab_post.json()["detail"].lower()
    assert "email" not in dup_tab_post.json()["detail"].lower()

    # PATCH с дублем email -> 409 про email
    dup_email_patch = await client.patch(
        f"/api/v1/employees/{e2['id']}",
        json={"email": "IVAN.UNIQ@company.ru"},
    )
    assert dup_email_patch.status_code == 409
    assert "email" in dup_email_patch.json()["detail"].lower()

    # PATCH собственного tab_number (смена регистра) успешен
    own_tab_case = await client.patch(
        f"/api/v1/employees/{e1['id']}",
        json={"tab_number": "abc-001"},
    )
    assert own_tab_case.status_code == 200
    assert own_tab_case.json()["tab_number"] == "abc-001"

    # Архивируем e1: глобальная уникальность tab_number сохраняется и для архивных
    assert (await client.delete(f"/api/v1/employees/{e1['id']}")).status_code == 204

    dup_archived_post = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Ещё",
            "first_name": "Один",
            "email": "another.uniq@company.ru",
            "tab_number": "ABC-001",
        },
    )
    assert dup_archived_post.status_code == 409
    assert "табельн" in dup_archived_post.json()["detail"].lower()

    dup_archived_patch = await client.patch(
        f"/api/v1/employees/{e2['id']}",
        json={"tab_number": "ABC-001"},
    )
    assert dup_archived_patch.status_code == 409
    assert "табельн" in dup_archived_patch.json()["detail"].lower()


async def test_list_employees_department_filter_and_hr_search(client: AsyncClient) -> None:
    """GET /employees фильтрует по точному department (без регистра) и ищет q по tab_number, department и position."""
    records = [
        {
            "last_name": "Абрамов",
            "first_name": "Иван",
            "email": "abramov@company.ru",
            "tab_number": "TN_010",
            "department": "Отдел разработки",
            "position": "Ведущий разработчик",
        },
        {
            "last_name": "Борисов",
            "first_name": "Пётр",
            "email": "borisov@company.ru",
            "tab_number": "TN-020",
            "department": "Разработка",
            "position": "Аналитик данных",
        },
        {
            "last_name": "Волков",
            "first_name": "Сергей",
            "email": "volkov@company.ru",
            "tab_number": "100%FIN",
            "department": "Бухгалтерия",
            "position": "Главный бухгалтер",
        },
        {
            "last_name": "Громов",
            "first_name": "Олег",
            "email": "gromov@company.ru",
        },
    ]
    for item in records:
        assert (await client.post("/api/v1/employees", json=item)).status_code == 201

    # Точный регистронезависимый фильтр по department (не подстрока "Разработка")
    by_dept = await client.get("/api/v1/employees", params={"department": "  отдел разработки  "})
    assert by_dept.status_code == 200
    assert [emp["email"] for emp in by_dept.json()["items"]] == ["abramov@company.ru"]

    # Пустой/пробельный department игнорируется
    blank_dept = await client.get("/api/v1/employees", params={"department": "   "})
    assert blank_dept.status_code == 200
    assert blank_dept.json()["total"] == 4

    # Поиск q по tab_number (включая экранирование _ и %)
    by_tab = await client.get("/api/v1/employees", params={"q": "tn_01"})
    assert by_tab.status_code == 200
    assert [emp["email"] for emp in by_tab.json()["items"]] == ["abramov@company.ru"]

    by_tab_percent = await client.get("/api/v1/employees", params={"q": "100%fin"})
    assert by_tab_percent.status_code == 200
    assert [emp["email"] for emp in by_tab_percent.json()["items"]] == ["volkov@company.ru"]

    # Поиск q по подстроке department
    by_q_dept = await client.get("/api/v1/employees", params={"q": "разработ"})
    assert by_q_dept.status_code == 200
    assert [emp["email"] for emp in by_q_dept.json()["items"]] == ["abramov@company.ru", "borisov@company.ru"]

    # Поиск q по подстроке position
    by_q_pos = await client.get("/api/v1/employees", params={"q": "аналитик"})
    assert by_q_pos.status_code == 200
    assert [emp["email"] for emp in by_q_pos.json()["items"]] == ["borisov@company.ru"]

    # Комбинация фильтров department + q
    combined = await client.get("/api/v1/employees", params={"department": "разработка", "q": "аналитик"})
    assert combined.status_code == 200
    assert [emp["email"] for emp in combined.json()["items"]] == ["borisov@company.ru"]

    combined_empty = await client.get("/api/v1/employees", params={"department": "разработка", "q": "ведущий"})
    assert combined_empty.status_code == 200
    assert combined_empty.json()["total"] == 0

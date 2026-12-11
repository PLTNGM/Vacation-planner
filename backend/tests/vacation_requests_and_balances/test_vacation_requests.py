import asyncio

from httpx import AsyncClient


async def _create_employee(
    client: AsyncClient,
    last_name: str,
    first_name: str,
    email: str,
    *,
    middle_name: str | None = None,
    annual_vacation_days: int = 28,
) -> dict[str, object]:
    """Создаёт сотрудника через публичный HTTP API."""
    payload: dict[str, object] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
        "annual_vacation_days": annual_vacation_days,
    }
    if middle_name is not None:
        payload["middle_name"] = middle_name
    response = await client.post("/api/v1/employees", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, object] = response.json()
    return result


async def _accrue_year(client: AsyncClient, employee_id: object, year: int) -> None:
    """Начисляет годовую норму отпуска сотруднику через публичный HTTP API."""
    response = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/accruals",
        json={"year": year},
    )
    assert response.status_code == 201, response.text


async def _import_xml(client: AsyncClient, xml_bytes: bytes, *, filename: str = "calendar.xml") -> None:
    """Импортирует тестовый XML-календарь через публичный HTTP API."""
    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": (filename, xml_bytes, "application/xml")},
    )
    assert response.status_code == 200, response.text


async def test_create_vacation_request_and_get_by_id(client: AsyncClient) -> None:
    """POST создаёт pending-заявку со снэпшотом расчёта, а GET/{id} возвращает её или 404."""
    assert (await client.get("/api/v1/vacation-requests/999")).status_code == 404
    assert (await client.get("/api/v1/vacation-requests/0")).status_code == 422

    emp = await _create_employee(
        client,
        "Иванов",
        "Иван",
        "ivanov@company.ru",
        middle_name="Иванович",
        annual_vacation_days=28,
    )
    await _accrue_year(client, emp["id"], 2026)

    create_res = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": emp["id"],
            "start_date": "2026-07-06",
            "end_date": "2026-07-19",
            "comment": "  Летний отпуск  ",
        },
    )
    assert create_res.status_code == 201, create_res.text
    created = create_res.json()
    assert isinstance(created["id"], int)
    assert created["employee_id"] == emp["id"]
    assert created["employee_full_name"] == "Иванов Иван Иванович"
    assert created["start_date"] == "2026-07-06"
    assert created["end_date"] == "2026-07-19"
    assert created["status"] == "pending"
    assert created["calendar_days"] == 14
    assert created["vacation_days"] == 14
    assert created["excluded_holidays"] == 0
    assert created["unverified_years"] == [2026]
    assert created["comment"] == "Летний отпуск"
    assert created["reviewer_id"] is None
    assert created["reviewer_full_name"] is None
    assert created["reviewed_at"] is None
    assert created["decision_comment"] is None
    assert created["created_at"] is not None
    assert created["updated_at"] is not None

    detail_res = await client.get(f"/api/v1/vacation-requests/{created['id']}")
    assert detail_res.status_code == 200, detail_res.text
    assert detail_res.json() == created


async def test_create_vacation_request_calendar_holidays_cross_year_past_and_zero_vacation_days(
    client: AsyncClient,
) -> None:
    """Заявка учитывает праздники и unverified_years, разрешает переходящие/прошлые даты и отклоняет 0 дней с 422."""
    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.09.30" country="ru">
    <holidays>
        <holiday id="1" title="Праздник Весны и Труда"/>
        <holiday id="2" title="День Победы"/>
        <holiday id="3" title="Новый год"/>
    </holidays>
    <days>
        <day d="05.01" t="1" h="1"/>
        <day d="05.08" t="2"/>
        <day d="05.09" t="1" h="2"/>
        <day d="05.11" t="3"/>
        <day d="12.31" t="1" h="3"/>
    </days>
</calendar>""".encode()
    await _import_xml(client, xml_2026, filename="2026.xml")

    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "Новый год 2027"})).json()
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2027-01-01", "day_type": "holiday", "holiday_id": holiday["id"]},
        )
    ).status_code == 201

    emp = await _create_employee(client, "Петрова", "Анна", "petrova@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp["id"], 2026)
    await _accrue_year(client, emp["id"], 2027)

    # Период целиком из праздничного дня -> 422 (vacation_days == 0)
    zero_days_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2026-05-01", "end_date": "2026-05-01"},
    )
    assert zero_days_res.status_code == 422
    assert isinstance(zero_days_res.json()["detail"], list)

    # Подтверждённый 2026 год: исключается только праздник 05-09, day_off (05-08) и shortened (05-11) списываются
    verified_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2026-05-08", "end_date": "2026-05-12"},
    )
    assert verified_res.status_code == 201, verified_res.text
    verified = verified_res.json()
    assert verified["calendar_days"] == 5
    assert verified["excluded_holidays"] == 1
    assert verified["vacation_days"] == 4
    assert verified["unverified_years"] == []

    # Переходящий через границу года отпуск: 2026 подтверждён, 2027 не подтверждён (ручной праздник 01-01 учтён)
    cross_year_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2026-12-28", "end_date": "2027-01-05"},
    )
    assert cross_year_res.status_code == 201, cross_year_res.text
    cross_year = cross_year_res.json()
    assert cross_year["calendar_days"] == 9
    assert cross_year["excluded_holidays"] == 2
    assert cross_year["vacation_days"] == 7
    assert cross_year["unverified_years"] == [2027]

    # Прошедшие даты разрешены
    past_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2020-05-04", "end_date": "2020-05-08"},
    )
    assert past_res.status_code == 201, past_res.text
    past = past_res.json()
    assert past["calendar_days"] == 5
    assert past["vacation_days"] == 5
    assert past["excluded_holidays"] == 0
    assert past["unverified_years"] == [2020]


async def test_create_vacation_request_validation_and_employee_guards(client: AsyncClient) -> None:
    """POST валидирует даты (1900..2100, <=3660 дней, start<=end), comment и проверяет существование/активность сотрудника."""
    emp = await _create_employee(client, "Сидоров", "Олег", "sidorov@company.ru", annual_vacation_days=366)
    adj_res = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
        json={"days_delta": 4000, "comment": "Стартовый запас для теста 3660 дней"},
    )
    assert adj_res.status_code == 201

    # Невалидные входные данные -> 422
    invalid_payloads = [
        {"employee_id": 0, "start_date": "2026-06-01", "end_date": "2026-06-05"},
        {"employee_id": True, "start_date": "2026-06-01", "end_date": "2026-06-05"},
        {"employee_id": emp["id"], "start_date": "1899-12-31", "end_date": "1900-01-05"},
        {"employee_id": emp["id"], "start_date": "2100-12-28", "end_date": "2101-01-01"},
        {"employee_id": emp["id"], "start_date": "2026-06-10", "end_date": "2026-06-01"},
        {"employee_id": emp["id"], "start_date": "2020-01-01", "end_date": "2030-01-08"},
        {"employee_id": emp["id"], "start_date": "2026-06-01", "end_date": "2026-06-05", "comment": "x" * 501},
    ]
    for bad in invalid_payloads:
        res = await client.post("/api/v1/vacation-requests", json=bad)
        assert res.status_code == 422, f"Expected 422 for {bad}, got {res.status_code}: {res.text}"

    # Несуществующий сотрудник -> 404
    missing_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": 999, "start_date": "2026-06-01", "end_date": "2026-06-05"},
    )
    assert missing_res.status_code == 404

    # Ровно 3660 календарных дней и пустой пробельный комментарий -> 201, comment=None
    max_len_res = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": emp["id"],
            "start_date": "2020-01-01",
            "end_date": "2030-01-07",
            "comment": "   ",
        },
    )
    assert max_len_res.status_code == 201, max_len_res.text
    assert max_len_res.json()["calendar_days"] == 3660
    assert max_len_res.json()["comment"] is None

    # Границы 1900..2100 включительно разрешены
    boundary_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "1900-01-01", "end_date": "1900-01-01"},
    )
    assert boundary_res.status_code == 201

    # Архивный сотрудник -> 409 Conflict
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    archived_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2026-08-01", "end_date": "2026-08-05"},
    )
    assert archived_res.status_code == 409


async def test_vacation_request_reserves_days_checks_balance_and_blocks_overdraw_adjustments(client: AsyncClient) -> None:
    """pending-заявки увеличивают reserved_days, уменьшают available_balance и блокируют перерасход в заявках и корректировках."""
    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.09.30" country="ru">
    <holidays><holiday id="1" title="Праздник Весны и Труда"/></holidays>
    <days><day d="05.01" t="1" h="1"/></days>
</calendar>""".encode()
    await _import_xml(client, xml_2026, filename="2026.xml")

    emp_a = await _create_employee(client, "Алексеев", "Иван", "a@company.ru", annual_vacation_days=14)
    emp_b = await _create_employee(client, "Борисов", "Пётр", "b@company.ru", annual_vacation_days=28)
    emp_zero = await _create_employee(client, "Ветров", "Олег", "zero@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp_a["id"], 2026)
    await _accrue_year(client, emp_b["id"], 2026)

    # При нулевом балансе подача заявки отклоняется с 409
    zero_bal_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_zero["id"], "start_date": "2026-06-01", "end_date": "2026-06-01"},
    )
    assert zero_bal_res.status_code == 409

    # Подаём заявку на 10 календарных дней с 1 праздником -> резервируется 9 списываемых дней из 14
    req1_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_a["id"], "start_date": "2026-05-01", "end_date": "2026-05-10"},
    )
    assert req1_res.status_code == 201, req1_res.text
    assert req1_res.json()["vacation_days"] == 9

    bal_a = await client.get(f"/api/v1/employees/{emp_a['id']}/vacation-balance")
    assert bal_a.status_code == 200
    assert bal_a.json() == {
        "employee_id": emp_a["id"],
        "employee_full_name": "Алексеев Иван",
        "is_active": True,
        "annual_vacation_days": 14,
        "total_balance": 14,
        "reserved_days": 9,
        "available_balance": 5,
        "used_days": 0,
        "accrued_years": [2026],
    }

    # Заявка на 6 дней при доступных 5 -> 409 Conflict
    over_req = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_a["id"], "start_date": "2026-06-01", "end_date": "2026-06-06"},
    )
    assert over_req.status_code == 409

    # Отрицательная корректировка -6 при доступных 5 -> 409 Conflict
    over_adj = await client.post(
        f"/api/v1/employees/{emp_a['id']}/vacation-balance/adjustments",
        json={"days_delta": -6, "comment": "Слишком большое списание"},
    )
    assert over_adj.status_code == 409

    # Корректировка -2 допустима -> остаётся 3 доступных дня
    ok_adj = await client.post(
        f"/api/v1/employees/{emp_a['id']}/vacation-balance/adjustments",
        json={"days_delta": -2, "comment": "Допустимое списание"},
    )
    assert ok_adj.status_code == 201

    # Заявка ровно на оставшиеся 3 дня -> 201 Created, available_balance = 0
    req2_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_a["id"], "start_date": "2026-06-01", "end_date": "2026-06-03"},
    )
    assert req2_res.status_code == 201, req2_res.text

    # Сводный список балансов корректно отражает reserved_days и available_balance
    list_res = await client.get("/api/v1/vacation-balances")
    assert list_res.status_code == 200
    items_by_id = {item["employee_id"]: item for item in list_res.json()["items"]}
    assert items_by_id[emp_a["id"]]["total_balance"] == 12
    assert items_by_id[emp_a["id"]]["reserved_days"] == 12
    assert items_by_id[emp_a["id"]]["available_balance"] == 0
    assert items_by_id[emp_b["id"]]["total_balance"] == 28
    assert items_by_id[emp_b["id"]]["reserved_days"] == 0
    assert items_by_id[emp_b["id"]]["available_balance"] == 28
    assert items_by_id[emp_zero["id"]]["reserved_days"] == 0
    assert items_by_id[emp_zero["id"]]["available_balance"] == 0


async def test_vacation_request_personal_overlaps_and_adjacent_periods(client: AsyncClient) -> None:
    """Пересечение с личными pending-заявками отклоняется с 409, смежные даты встык и чужие пересечения разрешены."""
    emp_a = await _create_employee(client, "Громов", "Илья", "gromov@company.ru", annual_vacation_days=28)
    emp_b = await _create_employee(client, "Данилов", "Сергей", "danilov@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp_a["id"], 2026)
    await _accrue_year(client, emp_b["id"], 2026)

    base = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_a["id"], "start_date": "2026-07-10", "end_date": "2026-07-14"},
    )
    assert base.status_code == 201

    overlapping_ranges = [
        ("2026-07-10", "2026-07-14"),  # полное совпадение
        ("2026-07-05", "2026-07-10"),  # касание левой границы
        ("2026-07-14", "2026-07-18"),  # касание правой границы
        ("2026-07-11", "2026-07-12"),  # вложенный
        ("2026-07-08", "2026-07-16"),  # охватывающий
    ]
    for start_str, end_str in overlapping_ranges:
        conflict_res = await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_a["id"], "start_date": start_str, "end_date": end_str},
        )
        assert conflict_res.status_code == 409, f"Expected 409 for {start_str}..{end_str}"

    # Смежные периоды встык до и после разрешены
    adj_before = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_a["id"], "start_date": "2026-07-05", "end_date": "2026-07-09"},
    )
    assert adj_before.status_code == 201, adj_before.text

    adj_after = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_a["id"], "start_date": "2026-07-15", "end_date": "2026-07-17"},
    )
    assert adj_after.status_code == 201, adj_after.text

    # Пересечение дат у другого сотрудника разрешено
    other_emp_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_b["id"], "start_date": "2026-07-10", "end_date": "2026-07-14"},
    )
    assert other_emp_res.status_code == 201, other_emp_res.text


async def test_list_vacation_requests_filters_pagination_ordering_and_openapi_tags(client: AsyncClient) -> None:
    """GET /vacation-requests фильтрует, сортирует по start_date DESC, id DESC и пагинирует; OpenAPI тег корректен."""
    empty_res = await client.get("/api/v1/vacation-requests")
    assert empty_res.status_code == 200, empty_res.text
    assert empty_res.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    openapi_res = await client.get("/openapi.json")
    assert openapi_res.status_code == 200
    paths = openapi_res.json()["paths"]
    assert paths["/api/v1/vacation-requests"]["post"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests"]["get"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests/{request_id}"]["get"]["tags"] == ["vacation-requests"]

    emp1 = await _create_employee(client, "Иванов", "Иван", "ivanov_list@company.ru", middle_name="Петрович")
    emp2 = await _create_employee(client, "Смирнова", "Елена", "smirnova_list@company.ru")
    await _accrue_year(client, emp1["id"], 2026)
    await _accrue_year(client, emp2["id"], 2026)

    r1 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp1["id"], "start_date": "2026-05-10", "end_date": "2026-05-12"},
        )
    ).json()
    r2 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp1["id"], "start_date": "2026-06-10", "end_date": "2026-06-14"},
        )
    ).json()
    r3 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp2["id"], "start_date": "2026-06-10", "end_date": "2026-06-12"},
        )
    ).json()
    r4 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp1["id"], "start_date": "2026-08-01", "end_date": "2026-08-05"},
        )
    ).json()

    # Сортировка по умолчанию: start_date DESC, id DESC -> [r4, r3, r2, r1]
    all_res = await client.get("/api/v1/vacation-requests")
    assert all_res.status_code == 200
    all_body = all_res.json()
    assert all_body["total"] == 4
    assert all_body["limit"] == 50
    assert all_body["offset"] == 0
    assert [item["id"] for item in all_body["items"]] == [r4["id"], r3["id"], r2["id"], r1["id"]]
    assert [item["employee_full_name"] for item in all_body["items"]] == [
        "Иванов Иван Петрович",
        "Смирнова Елена",
        "Иванов Иван Петрович",
        "Иванов Иван Петрович",
    ]

    # Пагинация
    page = await client.get("/api/v1/vacation-requests", params={"limit": 2, "offset": 1})
    assert page.status_code == 200
    assert page.json()["total"] == 4
    assert page.json()["limit"] == 2
    assert page.json()["offset"] == 1
    assert [item["id"] for item in page.json()["items"]] == [r3["id"], r2["id"]]

    # Фильтры по employee_id и status
    emp1_id = emp1["id"]
    assert isinstance(emp1_id, int)
    by_emp = await client.get("/api/v1/vacation-requests", params={"employee_id": emp1_id})
    assert by_emp.status_code == 200
    assert by_emp.json()["total"] == 3
    assert [item["id"] for item in by_emp.json()["items"]] == [r4["id"], r2["id"], r1["id"]]

    pending_res = await client.get("/api/v1/vacation-requests", params={"status": "pending"})
    assert pending_res.status_code == 200
    assert pending_res.json()["total"] == 4

    approved_res = await client.get("/api/v1/vacation-requests", params={"status": "approved"})
    assert approved_res.status_code == 200
    assert approved_res.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    # Фильтрация по пересечению с диапазоном дат (date_from / date_to)
    from_boundary = await client.get("/api/v1/vacation-requests", params={"date_from": "2026-06-14"})
    assert from_boundary.status_code == 200
    assert [item["id"] for item in from_boundary.json()["items"]] == [r4["id"], r2["id"]]

    to_boundary = await client.get("/api/v1/vacation-requests", params={"date_to": "2026-06-10"})
    assert to_boundary.status_code == 200
    assert [item["id"] for item in to_boundary.json()["items"]] == [r3["id"], r2["id"], r1["id"]]

    overlap_window = await client.get(
        "/api/v1/vacation-requests",
        params={"date_from": "2026-05-12", "date_to": "2026-06-10"},
    )
    assert overlap_window.status_code == 200
    assert [item["id"] for item in overlap_window.json()["items"]] == [r3["id"], r2["id"], r1["id"]]

    gap_window = await client.get(
        "/api/v1/vacation-requests",
        params={"date_from": "2026-05-13", "date_to": "2026-06-09"},
    )
    assert gap_window.status_code == 200
    assert gap_window.json()["total"] == 0
    assert gap_window.json()["items"] == []

    combined = await client.get(
        "/api/v1/vacation-requests",
        params={"employee_id": emp1_id, "date_from": "2026-06-01", "date_to": "2026-06-30"},
    )
    assert combined.status_code == 200
    assert [item["id"] for item in combined.json()["items"]] == [r2["id"]]

    # Невалидные query-параметры -> 422
    for bad_params in (
        {"limit": 0},
        {"limit": 201},
        {"offset": -1},
        {"employee_id": 0},
        {"status": "unknown"},
        {"date_from": "2026-06-10", "date_to": "2026-06-01"},
    ):
        assert (await client.get("/api/v1/vacation-requests", params=bad_params)).status_code == 422


async def test_concurrent_vacation_requests_and_adjustments_preserve_invariants(client: AsyncClient) -> None:
    """Параллельные заявки и корректировки сериализуются блокировкой сотрудника без двойного списания и пересечений."""
    emp_bal = await _create_employee(client, "Гонкин", "Баланс", "race_bal@company.ru", annual_vacation_days=10)
    await _accrue_year(client, emp_bal["id"], 2026)

    # Два параллельных непересекающихся запроса по 6 дней при балансе 10 -> один 201, второй 409
    bal_race = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_bal["id"], "start_date": "2026-06-01", "end_date": "2026-06-06"},
        ),
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_bal["id"], "start_date": "2026-07-01", "end_date": "2026-07-06"},
        ),
    )
    assert sorted(res.status_code for res in bal_race) == [201, 409]

    summary1 = (await client.get(f"/api/v1/employees/{emp_bal['id']}/vacation-balance")).json()
    assert summary1["reserved_days"] == 6
    assert summary1["available_balance"] == 4

    # Параллельная заявка на оставшиеся 4 дня и отрицательная корректировка -2 -> одна 201, вторая 409
    mixed_race = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_bal["id"], "start_date": "2026-08-01", "end_date": "2026-08-04"},
        ),
        client.post(
            f"/api/v1/employees/{emp_bal['id']}/vacation-balance/adjustments",
            json={"days_delta": -2, "comment": "Конкурентное списание"},
        ),
    )
    assert sorted(res.status_code for res in mixed_race) == [201, 409]

    summary2 = (await client.get(f"/api/v1/employees/{emp_bal['id']}/vacation-balance")).json()
    assert summary2["available_balance"] >= 0

    # Два параллельных пересекающихся запроса при достаточном балансе -> один 201, второй 409
    emp_ov = await _create_employee(client, "Гонкин", "Пересечение", "race_ov@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp_ov["id"], 2026)

    overlap_race = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_ov["id"], "start_date": "2026-07-01", "end_date": "2026-07-05"},
        ),
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_ov["id"], "start_date": "2026-07-04", "end_date": "2026-07-08"},
        ),
    )
    assert sorted(res.status_code for res in overlap_race) == [201, 409]

import asyncio

from httpx import AsyncClient

from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    add_holiday_day,
    adjust_balance,
    create_employee,
    create_vacation_request,
    get_vacation_balance,
    get_vacation_request,
    import_xml,
)


async def test_vacation_requests_openapi_tags(client: AsyncClient) -> None:
    """Эндпоинты создания, чтения и списка заявок помечены тегом vacation-requests в OpenAPI."""
    openapi_response = await client.get("/openapi.json")
    assert openapi_response.status_code == 200
    paths = openapi_response.json()["paths"]
    assert paths["/api/v1/vacation-requests"]["post"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests"]["get"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests/{request_id}"]["get"]["tags"] == ["vacation-requests"]


async def test_create_vacation_request_returns_snapshot_and_detail(client: AsyncClient) -> None:
    """POST создаёт pending-заявку со снэпшотом расчёта, а GET/{id} возвращает её или 404/422."""
    assert (await client.get("/api/v1/vacation-requests/999")).status_code == 404
    assert (await client.get("/api/v1/vacation-requests/0")).status_code == 422

    employee = await create_employee(
        client,
        "Иванов",
        "Иван",
        "ivanov@company.ru",
        middle_name="Иванович",
        annual_vacation_days=28,
    )
    await accrue_year(client, employee["id"], 2026)

    created = await create_vacation_request(
        client,
        employee["id"],
        "2026-07-06",
        "2026-07-19",
        comment="  Летний отпуск  ",
    )
    assert isinstance(created["id"], int)
    assert created["employee_id"] == employee["id"]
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

    detail = await get_vacation_request(client, created["id"])
    assert detail == created


async def test_create_vacation_request_applies_calendar_holidays_and_unverified_years(client: AsyncClient) -> None:
    """Заявка исключает только holiday из подтверждённого календаря, а day_off и shortened списывает."""
    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.09.30" country="ru">
    <holidays>
        <holiday id="1" title="Праздник Весны и Труда"/>
        <holiday id="2" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.01" t="1" h="1"/>
        <day d="05.08" t="2"/>
        <day d="05.09" t="1" h="2"/>
        <day d="05.11" t="3"/>
    </days>
</calendar>""".encode()
    await import_xml(client, xml_2026, filename="2026.xml")

    employee = await create_employee(client, "Петрова", "Анна", "petrova@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    verified_request = await create_vacation_request(client, employee["id"], "2026-05-08", "2026-05-12")
    assert verified_request["calendar_days"] == 5
    assert verified_request["excluded_holidays"] == 1
    assert verified_request["vacation_days"] == 4
    assert verified_request["unverified_years"] == []


async def test_create_vacation_request_allows_cross_year_and_past_periods(client: AsyncClient) -> None:
    """Разрешены переходящие через границу года и прошедшие периоды с расчётом unverified_years."""
    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.09.30" country="ru">
    <holidays><holiday id="1" title="Новый год"/></holidays>
    <days><day d="12.31" t="1" h="1"/></days>
</calendar>""".encode()
    await import_xml(client, xml_2026, filename="2026.xml")
    await add_holiday_day(client, "2027-01-01", title="Новый год 2027")

    employee = await create_employee(client, "Петрова", "Анна", "petrova_cross@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    await accrue_year(client, employee["id"], 2027)

    cross_year_request = await create_vacation_request(client, employee["id"], "2026-12-28", "2027-01-05")
    assert cross_year_request["calendar_days"] == 9
    assert cross_year_request["excluded_holidays"] == 2
    assert cross_year_request["vacation_days"] == 7
    assert cross_year_request["unverified_years"] == [2027]

    past_request = await create_vacation_request(client, employee["id"], "2020-05-04", "2020-05-08")
    assert past_request["calendar_days"] == 5
    assert past_request["vacation_days"] == 5
    assert past_request["excluded_holidays"] == 0
    assert past_request["unverified_years"] == [2020]


async def test_create_vacation_request_rejects_holiday_only_period_with_422(client: AsyncClient) -> None:
    """Период, состоящий только из праздничных дней (vacation_days = 0), отклоняется с 422."""
    await add_holiday_day(client, "2026-05-01", title="Праздник Весны и Труда")
    employee = await create_employee(client, "Праздников", "Иван", "holiday_zero@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    zero_days_response = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": employee["id"], "start_date": "2026-05-01", "end_date": "2026-05-01"},
    )
    assert zero_days_response.status_code == 422
    assert isinstance(zero_days_response.json()["detail"], list)


async def test_create_vacation_request_validates_payload_limits_and_employee_state(client: AsyncClient) -> None:
    """POST валидирует даты (1900..2100, <=3660 дней, start<=end), comment и активность сотрудника."""
    employee = await create_employee(client, "Сидоров", "Олег", "sidorov@company.ru", annual_vacation_days=366)
    await adjust_balance(client, employee["id"], 4000, "Стартовый запас для теста 3660 дней")

    invalid_payloads = [
        {"employee_id": 0, "start_date": "2026-06-01", "end_date": "2026-06-05"},
        {"employee_id": True, "start_date": "2026-06-01", "end_date": "2026-06-05"},
        {"employee_id": employee["id"], "start_date": "1899-12-31", "end_date": "1900-01-05"},
        {"employee_id": employee["id"], "start_date": "2100-12-28", "end_date": "2101-01-01"},
        {"employee_id": employee["id"], "start_date": "2026-06-10", "end_date": "2026-06-01"},
        {"employee_id": employee["id"], "start_date": "2020-01-01", "end_date": "2030-01-08"},
        {"employee_id": employee["id"], "start_date": "2026-06-01", "end_date": "2026-06-05", "comment": "x" * 501},
    ]
    for bad_payload in invalid_payloads:
        bad_response = await client.post("/api/v1/vacation-requests", json=bad_payload)
        assert bad_response.status_code == 422, f"Expected 422 for {bad_payload}, got {bad_response.status_code}"

    missing_employee = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": 999, "start_date": "2026-06-01", "end_date": "2026-06-05"},
    )
    assert missing_employee.status_code == 404

    max_duration_request = await create_vacation_request(
        client,
        employee["id"],
        "2020-01-01",
        "2030-01-07",
        comment="   ",
    )
    assert max_duration_request["calendar_days"] == 3660
    assert max_duration_request["comment"] is None

    boundary_request = await create_vacation_request(client, employee["id"], "1900-01-01", "1900-01-01")
    assert boundary_request["calendar_days"] == 1

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    archived_response = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": employee["id"], "start_date": "2026-08-01", "end_date": "2026-08-05"},
    )
    assert archived_response.status_code == 409


async def test_vacation_request_reserves_days_and_blocks_balance_overdraw(client: AsyncClient) -> None:
    """pending-заявки увеличивают reserved_days, уменьшают available_balance и блокируют перерасход (409)."""
    await add_holiday_day(client, "2026-05-01", title="Праздник Весны и Труда")

    first_employee = await create_employee(client, "Алексеев", "Иван", "a@company.ru", annual_vacation_days=14)
    second_employee = await create_employee(client, "Борисов", "Пётр", "b@company.ru", annual_vacation_days=28)
    zero_balance_employee = await create_employee(client, "Ветров", "Олег", "zero@company.ru", annual_vacation_days=28)
    await accrue_year(client, first_employee["id"], 2026)
    await accrue_year(client, second_employee["id"], 2026)

    zero_balance_attempt = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": zero_balance_employee["id"], "start_date": "2026-06-01", "end_date": "2026-06-01"},
    )
    assert zero_balance_attempt.status_code == 409

    may_request = await create_vacation_request(client, first_employee["id"], "2026-05-01", "2026-05-10")
    assert may_request["vacation_days"] == 9

    assert await get_vacation_balance(client, first_employee["id"]) == {
        "employee_id": first_employee["id"],
        "employee_full_name": "Алексеев Иван",
        "is_active": True,
        "annual_vacation_days": 14,
        "total_balance": 14,
        "reserved_days": 9,
        "available_balance": 5,
        "used_days": 0,
        "accrued_years": [2026],
    }

    over_request = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": first_employee["id"], "start_date": "2026-06-01", "end_date": "2026-06-06"},
    )
    assert over_request.status_code == 409

    over_adjustment = await client.post(
        f"/api/v1/employees/{first_employee['id']}/vacation-balance/adjustments",
        json={"days_delta": -6, "comment": "Слишком большое списание"},
    )
    assert over_adjustment.status_code == 409

    await adjust_balance(client, first_employee["id"], -2, "Допустимое списание")
    exact_remaining_request = await create_vacation_request(client, first_employee["id"], "2026-06-01", "2026-06-03")
    assert exact_remaining_request["vacation_days"] == 3

    list_response = await client.get("/api/v1/vacation-balances")
    assert list_response.status_code == 200
    items_by_id = {item["employee_id"]: item for item in list_response.json()["items"]}
    assert items_by_id[first_employee["id"]]["total_balance"] == 12
    assert items_by_id[first_employee["id"]]["reserved_days"] == 12
    assert items_by_id[first_employee["id"]]["available_balance"] == 0
    assert items_by_id[second_employee["id"]]["total_balance"] == 28
    assert items_by_id[second_employee["id"]]["reserved_days"] == 0
    assert items_by_id[second_employee["id"]]["available_balance"] == 28
    assert items_by_id[zero_balance_employee["id"]]["reserved_days"] == 0
    assert items_by_id[zero_balance_employee["id"]]["available_balance"] == 0


async def test_create_vacation_request_blocks_personal_overlaps_but_allows_adjacent_and_colleagues(
    client: AsyncClient,
) -> None:
    """Пересечение с личными pending-заявками отклоняется с 409, смежные даты встык и чужие периоды разрешены."""
    employee = await create_employee(client, "Громов", "Илья", "gromov@company.ru", annual_vacation_days=28)
    colleague = await create_employee(client, "Данилов", "Сергей", "danilov@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    await accrue_year(client, colleague["id"], 2026)

    await create_vacation_request(client, employee["id"], "2026-07-10", "2026-07-14")

    overlapping_ranges = [
        ("2026-07-10", "2026-07-14"),
        ("2026-07-05", "2026-07-10"),
        ("2026-07-14", "2026-07-18"),
        ("2026-07-11", "2026-07-12"),
        ("2026-07-08", "2026-07-16"),
    ]
    for start_str, end_str in overlapping_ranges:
        conflict_response = await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "start_date": start_str, "end_date": end_str},
        )
        assert conflict_response.status_code == 409, f"Expected 409 for {start_str}..{end_str}"

    await create_vacation_request(client, employee["id"], "2026-07-05", "2026-07-09")
    await create_vacation_request(client, employee["id"], "2026-07-15", "2026-07-17")
    await create_vacation_request(client, colleague["id"], "2026-07-10", "2026-07-14")


async def test_list_vacation_requests_returns_empty_and_paginated_reverse_chronological_items(
    client: AsyncClient,
) -> None:
    """GET /vacation-requests возвращает пустой список или заявки с сортировкой start_date DESC, id DESC и пагинацией."""
    empty_response = await client.get("/api/v1/vacation-requests")
    assert empty_response.status_code == 200, empty_response.text
    assert empty_response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    first_employee = await create_employee(
        client,
        "Иванов",
        "Иван",
        "ivanov_list@company.ru",
        middle_name="Петрович",
    )
    second_employee = await create_employee(client, "Смирнова", "Елена", "smirnova_list@company.ru")
    await accrue_year(client, first_employee["id"], 2026)
    await accrue_year(client, second_employee["id"], 2026)

    may_request = await create_vacation_request(client, first_employee["id"], "2026-05-10", "2026-05-12")
    june_first_request = await create_vacation_request(client, first_employee["id"], "2026-06-10", "2026-06-14")
    june_second_request = await create_vacation_request(client, second_employee["id"], "2026-06-10", "2026-06-12")
    august_request = await create_vacation_request(client, first_employee["id"], "2026-08-01", "2026-08-05")

    all_response = await client.get("/api/v1/vacation-requests")
    assert all_response.status_code == 200
    all_body = all_response.json()
    assert all_body["total"] == 4
    assert all_body["limit"] == 50
    assert all_body["offset"] == 0
    assert [item["id"] for item in all_body["items"]] == [
        august_request["id"],
        june_second_request["id"],
        june_first_request["id"],
        may_request["id"],
    ]
    assert [item["employee_full_name"] for item in all_body["items"]] == [
        "Иванов Иван Петрович",
        "Смирнова Елена",
        "Иванов Иван Петрович",
        "Иванов Иван Петрович",
    ]

    page_response = await client.get("/api/v1/vacation-requests", params={"limit": 2, "offset": 1})
    assert page_response.status_code == 200
    assert page_response.json()["total"] == 4
    assert page_response.json()["limit"] == 2
    assert page_response.json()["offset"] == 1
    assert [item["id"] for item in page_response.json()["items"]] == [
        june_second_request["id"],
        june_first_request["id"],
    ]


async def test_list_vacation_requests_filters_by_employee_status_and_date_window(client: AsyncClient) -> None:
    """GET /vacation-requests фильтрует по employee_id, status и пересечению с диапазоном date_from..date_to."""
    first_employee = await create_employee(client, "Иванов", "Иван", "ivanov_filter@company.ru")
    second_employee = await create_employee(client, "Смирнова", "Елена", "smirnova_filter@company.ru")
    await accrue_year(client, first_employee["id"], 2026)
    await accrue_year(client, second_employee["id"], 2026)

    may_request = await create_vacation_request(client, first_employee["id"], "2026-05-10", "2026-05-12")
    june_first_request = await create_vacation_request(client, first_employee["id"], "2026-06-10", "2026-06-14")
    june_second_request = await create_vacation_request(client, second_employee["id"], "2026-06-10", "2026-06-12")
    august_request = await create_vacation_request(client, first_employee["id"], "2026-08-01", "2026-08-05")

    first_employee_id = first_employee["id"]
    assert isinstance(first_employee_id, int)

    by_employee = await client.get("/api/v1/vacation-requests", params={"employee_id": first_employee_id})
    assert by_employee.status_code == 200
    assert by_employee.json()["total"] == 3
    assert [item["id"] for item in by_employee.json()["items"]] == [
        august_request["id"],
        june_first_request["id"],
        may_request["id"],
    ]

    pending_list = await client.get("/api/v1/vacation-requests", params={"status": "pending"})
    assert pending_list.status_code == 200
    assert pending_list.json()["total"] == 4

    approved_list = await client.get("/api/v1/vacation-requests", params={"status": "approved"})
    assert approved_list.status_code == 200
    assert approved_list.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    from_boundary = await client.get("/api/v1/vacation-requests", params={"date_from": "2026-06-14"})
    assert from_boundary.status_code == 200
    assert [item["id"] for item in from_boundary.json()["items"]] == [august_request["id"], june_first_request["id"]]

    to_boundary = await client.get("/api/v1/vacation-requests", params={"date_to": "2026-06-10"})
    assert to_boundary.status_code == 200
    assert [item["id"] for item in to_boundary.json()["items"]] == [
        june_second_request["id"],
        june_first_request["id"],
        may_request["id"],
    ]

    overlap_window = await client.get(
        "/api/v1/vacation-requests",
        params={"date_from": "2026-05-12", "date_to": "2026-06-10"},
    )
    assert overlap_window.status_code == 200
    assert [item["id"] for item in overlap_window.json()["items"]] == [
        june_second_request["id"],
        june_first_request["id"],
        may_request["id"],
    ]

    gap_window = await client.get(
        "/api/v1/vacation-requests",
        params={"date_from": "2026-05-13", "date_to": "2026-06-09"},
    )
    assert gap_window.status_code == 200
    assert gap_window.json()["total"] == 0
    assert gap_window.json()["items"] == []

    combined = await client.get(
        "/api/v1/vacation-requests",
        params={"employee_id": first_employee_id, "date_from": "2026-06-01", "date_to": "2026-06-30"},
    )
    assert combined.status_code == 200
    assert [item["id"] for item in combined.json()["items"]] == [june_first_request["id"]]


async def test_list_vacation_requests_rejects_invalid_query_params(client: AsyncClient) -> None:
    """GET /vacation-requests отклоняет невалидные параметры пагинации, фильтров и диапазона дат с 422."""
    for bad_params in (
        {"limit": 0},
        {"limit": 201},
        {"offset": -1},
        {"employee_id": 0},
        {"status": "unknown"},
        {"date_from": "2026-06-10", "date_to": "2026-06-01"},
    ):
        assert (await client.get("/api/v1/vacation-requests", params=bad_params)).status_code == 422


async def test_concurrent_vacation_requests_prevent_balance_overdraw(client: AsyncClient) -> None:
    """Параллельные заявки на один остаток баланса не допускают двойного резервирования."""
    employee = await create_employee(client, "Гонкин", "Баланс", "race_bal@company.ru", annual_vacation_days=10)
    await accrue_year(client, employee["id"], 2026)

    results = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "start_date": "2026-06-01", "end_date": "2026-06-06"},
        ),
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "start_date": "2026-07-01", "end_date": "2026-07-06"},
        ),
    )
    assert sorted(response.status_code for response in results) == [201, 409]

    summary = await get_vacation_balance(client, employee["id"])
    assert summary["reserved_days"] == 6
    assert summary["available_balance"] == 4


async def test_concurrent_vacation_request_and_negative_adjustment_preserve_non_negative_balance(
    client: AsyncClient,
) -> None:
    """Параллельные создание заявки и отрицательная корректировка сохраняют неотрицательный остаток."""
    employee = await create_employee(client, "Гонкин", "Смесь", "race_mix@company.ru", annual_vacation_days=4)
    await accrue_year(client, employee["id"], 2026)

    results = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "start_date": "2026-08-01", "end_date": "2026-08-04"},
        ),
        client.post(
            f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
            json={"days_delta": -2, "comment": "Конкурентное списание"},
        ),
    )
    assert sorted(response.status_code for response in results) == [201, 409]

    summary = await get_vacation_balance(client, employee["id"])
    available_balance = summary["available_balance"]
    assert isinstance(available_balance, int)
    assert available_balance >= 0


async def test_concurrent_overlapping_vacation_requests_allow_only_one(client: AsyncClient) -> None:
    """Параллельные пересекающиеся заявки одного сотрудника разрешают только одну (201 и 409)."""
    employee = await create_employee(client, "Гонкин", "Пересечение", "race_ov@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    results = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "start_date": "2026-07-01", "end_date": "2026-07-05"},
        ),
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "start_date": "2026-07-04", "end_date": "2026-07-08"},
        ),
    )
    assert sorted(response.status_code for response in results) == [201, 409]

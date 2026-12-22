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
    """Эндпоинты создания, чтения, удаления, отправки и списка заявок помечены тегом vacation-requests."""
    openapi_response = await client.get("/openapi.json")
    assert openapi_response.status_code == 200
    paths = openapi_response.json()["paths"]
    assert paths["/api/v1/vacation-requests"]["post"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests"]["get"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests/{request_id}"]["get"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests/{request_id}"]["delete"]["tags"] == ["vacation-requests"]
    assert paths["/api/v1/vacation-requests/{request_id}/submit"]["post"]["tags"] == ["vacation-requests"]


async def test_create_draft_and_submit_returns_multi_period_snapshot(client: AsyncClient) -> None:
    """POST создаёт draft без резерва и submitted_at, а /submit переводит заявку в pending с резервом."""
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

    draft_resp = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": employee["id"],
            "periods": [
                {"start_date": "2026-09-07", "end_date": "2026-09-13"},
                {"start_date": "2026-07-06", "end_date": "2026-07-19"},
            ],
            "comment": "  Пакет отпусков  ",
        },
    )
    assert draft_resp.status_code == 201, draft_resp.text
    draft = draft_resp.json()
    assert isinstance(draft["id"], int)
    assert draft["employee_id"] == employee["id"]
    assert draft["employee_full_name"] == "Иванов Иван Иванович"
    assert draft["planning_year"] == 2026
    assert draft["status"] == "draft"
    assert draft["submitted_at"] is None
    assert draft["total_calendar_days"] == 21
    assert draft["total_vacation_days"] == 21
    assert draft["total_excluded_holidays"] == 0
    assert draft["unverified_years"] == [2026]
    assert draft["comment"] == "Пакет отпусков"
    assert len(draft["periods"]) == 2
    assert draft["periods"][0]["start_date"] == "2026-07-06"
    assert draft["periods"][0]["sort_order"] == 0
    assert draft["periods"][0]["needs_revision"] is False
    assert draft["periods"][0]["revision_note"] is None
    assert draft["periods"][1]["start_date"] == "2026-09-07"
    assert draft["periods"][1]["sort_order"] == 1
    assert await get_vacation_request(client, draft["id"]) == draft

    balance_draft = await get_vacation_balance(client, employee["id"])
    assert balance_draft["reserved_days"] == 0
    assert balance_draft["available_balance"] == 28

    submit_resp = await client.post(f"/api/v1/vacation-requests/{draft['id']}/submit")
    assert submit_resp.status_code == 200, submit_resp.text
    submitted = submit_resp.json()
    assert submitted["status"] == "pending"
    assert submitted["submitted_at"] is not None
    assert (await get_vacation_balance(client, employee["id"]))["reserved_days"] == 21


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
    assert verified_request["total_calendar_days"] == 5
    assert verified_request["total_excluded_holidays"] == 1
    assert verified_request["total_vacation_days"] == 4
    assert verified_request["unverified_years"] == []
    periods = verified_request["periods"]
    assert isinstance(periods, list)
    assert periods[0]["unverified_years"] == []


async def test_create_vacation_request_allows_cross_year_and_past_periods(client: AsyncClient) -> None:
    """Разрешены переходящие дек->янв и прошедшие периоды с расчётом unverified_years по каждому периоду."""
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
    assert cross_year_request["planning_year"] == 2026
    assert cross_year_request["total_calendar_days"] == 9
    assert cross_year_request["total_excluded_holidays"] == 2
    assert cross_year_request["total_vacation_days"] == 7
    assert cross_year_request["unverified_years"] == [2027]

    past_request = await create_vacation_request(client, employee["id"], "2020-05-04", "2020-05-08")
    assert past_request["planning_year"] == 2020
    assert past_request["total_calendar_days"] == 5
    assert past_request["total_vacation_days"] == 5
    assert past_request["total_excluded_holidays"] == 0
    assert past_request["unverified_years"] == [2020]


async def test_create_vacation_request_rejects_holiday_only_period_and_flat_payload_with_422(client: AsyncClient) -> None:
    """POST отклоняет старый плоский формат, дубли/самопересечения, разные годы и vacation_days = 0 (422)."""
    await add_holiday_day(client, "2026-05-01", title="Праздник Весны и Труда")
    employee = await create_employee(client, "Праздников", "Иван", "holiday_zero@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    bad_payloads = [
        {"employee_id": employee["id"], "start_date": "2026-05-04", "end_date": "2026-05-08"},
        {"employee_id": employee["id"], "periods": []},
        {"employee_id": employee["id"], "periods": [{"start_date": "2026-05-01", "end_date": "2026-05-01"}]},
        {
            "employee_id": employee["id"],
            "periods": [
                {"start_date": "2026-07-01", "end_date": "2026-07-05"},
                {"start_date": "2026-07-05", "end_date": "2026-07-10"},
            ],
        },
        {
            "employee_id": employee["id"],
            "periods": [
                {"start_date": "2026-07-01", "end_date": "2026-07-05"},
                {"start_date": "2027-01-10", "end_date": "2027-01-15"},
            ],
        },
        {
            "employee_id": employee["id"],
            "periods": [{"start_date": "2026-07-01", "end_date": "2026-07-05"}],
            "comment": "x" * 801,
        },
    ]
    for bad_payload in bad_payloads:
        bad_response = await client.post("/api/v1/vacation-requests", json=bad_payload)
        assert bad_response.status_code == 422, f"Expected 422 for {bad_payload!r}, got {bad_response.status_code}"


async def test_create_vacation_request_validates_payload_limits_and_employee_state(client: AsyncClient) -> None:
    """POST валидирует даты (1900..2100, <=3660 дней, start<=end), comment (800) и активность сотрудника."""
    employee = await create_employee(client, "Сидоров", "Олег", "sidorov@company.ru", annual_vacation_days=366)
    await adjust_balance(client, employee["id"], 4000, "Стартовый запас для теста 3660 дней")

    invalid_payloads = [
        {"employee_id": 0, "periods": [{"start_date": "2026-06-01", "end_date": "2026-06-05"}]},
        {"employee_id": True, "periods": [{"start_date": "2026-06-01", "end_date": "2026-06-05"}]},
        {"employee_id": employee["id"], "periods": [{"start_date": "1899-12-31", "end_date": "1900-01-05"}]},
        {"employee_id": employee["id"], "periods": [{"start_date": "2100-12-28", "end_date": "2101-01-01"}]},
        {"employee_id": employee["id"], "periods": [{"start_date": "2026-06-10", "end_date": "2026-06-01"}]},
        {"employee_id": employee["id"], "periods": [{"start_date": "2020-01-01", "end_date": "2030-01-08"}]},
    ]
    for bad_payload in invalid_payloads:
        bad_response = await client.post("/api/v1/vacation-requests", json=bad_payload)
        assert bad_response.status_code == 422, f"Expected 422 for {bad_payload}, got {bad_response.status_code}"

    missing_employee = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": 999, "periods": [{"start_date": "2026-06-01", "end_date": "2026-06-05"}]},
    )
    assert missing_employee.status_code == 404

    max_duration_request = await create_vacation_request(
        client,
        employee["id"],
        "2020-01-01",
        "2030-01-07",
        comment="x" * 800,
    )
    assert max_duration_request["total_calendar_days"] == 3660
    assert isinstance(max_duration_request["comment"], str) and len(max_duration_request["comment"]) == 800

    boundary_request = await create_vacation_request(client, employee["id"], "1900-01-01", "1900-01-01", comment="   ")
    assert boundary_request["total_calendar_days"] == 1
    assert boundary_request["comment"] is None

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    archived_response = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": employee["id"], "periods": [{"start_date": "2026-08-01", "end_date": "2026-08-05"}]},
    )
    assert archived_response.status_code == 409


async def test_submit_reserves_days_and_blocks_balance_overdraw(client: AsyncClient) -> None:
    """submit резервирует total_vacation_days, уменьшает available_balance и блокирует перерасход (409)."""
    await add_holiday_day(client, "2026-05-01", title="Праздник Весны и Труда")

    first_employee = await create_employee(client, "Алексеев", "Иван", "a@company.ru", annual_vacation_days=14)
    second_employee = await create_employee(client, "Борисов", "Пётр", "b@company.ru", annual_vacation_days=28)
    zero_balance_employee = await create_employee(client, "Ветров", "Олег", "zero@company.ru", annual_vacation_days=28)
    await accrue_year(client, first_employee["id"], 2026)
    await accrue_year(client, second_employee["id"], 2026)

    zero_draft = await create_vacation_request(
        client,
        zero_balance_employee["id"],
        "2026-06-01",
        "2026-06-01",
        submit=False,
    )
    assert zero_draft["status"] == "draft"
    assert (await client.post(f"/api/v1/vacation-requests/{zero_draft['id']}/submit")).status_code == 409

    may_request = await create_vacation_request(client, first_employee["id"], "2026-05-01", "2026-05-10")
    assert may_request["total_vacation_days"] == 9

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

    over_draft = await create_vacation_request(client, first_employee["id"], "2026-06-01", "2026-06-06", submit=False)
    assert (await client.post(f"/api/v1/vacation-requests/{over_draft['id']}/submit")).status_code == 409
    assert (await get_vacation_request(client, over_draft["id"]))["status"] == "draft"

    over_adjustment = await client.post(
        f"/api/v1/employees/{first_employee['id']}/vacation-balance/adjustments",
        json={"days_delta": -6, "comment": "Слишком большое списание"},
    )
    assert over_adjustment.status_code == 409

    await adjust_balance(client, first_employee["id"], -2, "Допустимое списание")
    exact_remaining_request = await create_vacation_request(client, first_employee["id"], "2026-06-01", "2026-06-03")
    assert exact_remaining_request["total_vacation_days"] == 3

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


async def test_submit_blocks_personal_overlaps_but_allows_adjacent_and_colleagues(client: AsyncClient) -> None:
    """Пересечение с личными активными заявками на submit -> 409, смежные даты встык и чужие периоды разрешены."""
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
        draft = await create_vacation_request(client, employee["id"], start_str, end_str, submit=False)
        conflict_response = await client.post(f"/api/v1/vacation-requests/{draft['id']}/submit")
        assert conflict_response.status_code == 409, f"Expected 409 for {start_str}..{end_str}"

    await create_vacation_request(client, employee["id"], "2026-07-05", "2026-07-09")
    await create_vacation_request(client, employee["id"], "2026-07-15", "2026-07-17")
    await create_vacation_request(client, colleague["id"], "2026-07-10", "2026-07-14")


async def test_list_vacation_requests_returns_empty_and_paginated_reverse_chronological_items(
    client: AsyncClient,
) -> None:
    """GET /vacation-requests возвращает пустой список или заявки с сортировкой MIN(period.start_date) DESC, id DESC."""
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
    assert [item["id"] for item in all_body["items"]] == [
        august_request["id"],
        june_second_request["id"],
        june_first_request["id"],
        may_request["id"],
    ]

    page_response = await client.get("/api/v1/vacation-requests", params={"limit": 2, "offset": 1})
    assert page_response.status_code == 200
    assert [item["id"] for item in page_response.json()["items"]] == [
        june_second_request["id"],
        june_first_request["id"],
    ]


async def test_list_vacation_requests_filters_by_employee_year_status_and_date_window(client: AsyncClient) -> None:
    """GET /vacation-requests фильтрует по employee_id, planning_year, status и пересечению периодов."""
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
    assert [item["id"] for item in by_employee.json()["items"]] == [
        august_request["id"],
        june_first_request["id"],
        may_request["id"],
    ]

    by_year = await client.get("/api/v1/vacation-requests", params={"planning_year": 2026})
    assert by_year.json()["total"] == 4
    by_other_year = await client.get("/api/v1/vacation-requests", params={"planning_year": 2027})
    assert by_other_year.json()["total"] == 0

    pending_list = await client.get("/api/v1/vacation-requests", params={"status": "pending"})
    assert pending_list.json()["total"] == 4

    from_boundary = await client.get("/api/v1/vacation-requests", params={"date_from": "2026-06-14"})
    assert [item["id"] for item in from_boundary.json()["items"]] == [august_request["id"], june_first_request["id"]]

    to_boundary = await client.get("/api/v1/vacation-requests", params={"date_to": "2026-06-10"})
    assert [item["id"] for item in to_boundary.json()["items"]] == [
        june_second_request["id"],
        june_first_request["id"],
        may_request["id"],
    ]

    gap_window = await client.get(
        "/api/v1/vacation-requests",
        params={"date_from": "2026-05-13", "date_to": "2026-06-09"},
    )
    assert gap_window.json()["total"] == 0


async def test_list_vacation_requests_rejects_invalid_query_params(client: AsyncClient) -> None:
    """GET /vacation-requests отклоняет невалидные параметры пагинации, фильтров и диапазона дат с 422."""
    for bad_params in (
        {"limit": 0},
        {"limit": 201},
        {"offset": -1},
        {"employee_id": 0},
        {"status": "on_check"},
        {"status": "unknown"},
        {"date_from": "2026-06-10", "date_to": "2026-06-01"},
    ):
        assert (await client.get("/api/v1/vacation-requests", params=bad_params)).status_code == 422


async def test_concurrent_submit_prevents_balance_overdraw_and_overlap(client: AsyncClient) -> None:
    """Параллельные submit черновиков не допускают двойного резервирования и пересечений."""
    employee = await create_employee(client, "Гонкин", "Баланс", "race_bal@company.ru", annual_vacation_days=10)
    await accrue_year(client, employee["id"], 2026)

    d1 = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-06", submit=False)
    d2 = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-06", submit=False)
    results = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{d1['id']}/submit"),
        client.post(f"/api/v1/vacation-requests/{d2['id']}/submit"),
    )
    assert sorted(response.status_code for response in results) == [200, 409]
    summary = await get_vacation_balance(client, employee["id"])
    assert summary["reserved_days"] == 6
    assert summary["available_balance"] == 4

    ov_emp = await create_employee(client, "Гонкин", "Пересечение", "race_ov@company.ru", annual_vacation_days=28)
    await accrue_year(client, ov_emp["id"], 2026)
    ov1 = await create_vacation_request(client, ov_emp["id"], "2026-07-01", "2026-07-05", submit=False)
    ov2 = await create_vacation_request(client, ov_emp["id"], "2026-07-04", "2026-07-08", submit=False)
    ov_results = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{ov1['id']}/submit"),
        client.post(f"/api/v1/vacation-requests/{ov2['id']}/submit"),
    )
    assert sorted(response.status_code for response in ov_results) == [200, 409]

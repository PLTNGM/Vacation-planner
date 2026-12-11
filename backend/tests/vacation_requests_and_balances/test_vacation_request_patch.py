import asyncio

from httpx import AsyncClient

from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    add_holiday_day,
    adjust_balance,
    approve_vacation_request,
    cancel_vacation_request,
    create_employee,
    create_vacation_request,
    get_vacation_balance,
    get_vacation_request,
    import_xml,
    reject_vacation_request,
)


async def test_patch_vacation_request_openapi_tag(client: AsyncClient) -> None:
    """Эндпоинт PATCH /api/v1/vacation-requests/{request_id} помечен тегом vacation-requests в OpenAPI."""
    openapi_response = await client.get("/openapi.json")
    assert openapi_response.status_code == 200
    patch_spec = openapi_response.json()["paths"]["/api/v1/vacation-requests/{request_id}"]["patch"]
    assert patch_spec["tags"] == ["vacation-requests"]


async def test_patch_vacation_request_updates_and_clears_comment_without_recalculation(client: AsyncClient) -> None:
    """PATCH с одним comment (или пустым телом) не пересчитывает снэпшот и резерв и очищает null/пробелы."""
    employee = await create_employee(client, "Петров", "Иван", "petrov_patch@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)

    target_request = await create_vacation_request(
        client,
        employee["id"],
        "2026-07-06",
        "2026-07-10",
        comment="Исходный комментарий",
    )
    assert target_request["vacation_days"] == 5
    assert target_request["unverified_years"] == [2026]

    await add_holiday_day(client, "2026-07-08", title="Корпоративный день")

    comment_response = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"comment": "  Обновлённый комментарий  "},
    )
    assert comment_response.status_code == 200, comment_response.text
    updated = comment_response.json()
    assert updated["comment"] == "Обновлённый комментарий"
    assert updated["start_date"] == "2026-07-06"
    assert updated["end_date"] == "2026-07-10"
    assert updated["calendar_days"] == 5
    assert updated["vacation_days"] == 5
    assert updated["excluded_holidays"] == 0
    assert updated["unverified_years"] == [2026]
    assert (await get_vacation_balance(client, employee["id"]))["reserved_days"] == 5

    noop_response = await client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json={})
    assert noop_response.status_code == 200
    assert noop_response.json()["comment"] == "Обновлённый комментарий"

    clear_null_response = await client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json={"comment": None})
    assert clear_null_response.status_code == 200
    assert clear_null_response.json()["comment"] is None
    assert (await get_vacation_request(client, target_request["id"]))["comment"] is None

    assert (
        await client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json={"comment": "Временный"})
    ).status_code == 200
    clear_blank_response = await client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json={"comment": "   "})
    assert clear_blank_response.status_code == 200
    assert clear_blank_response.json()["comment"] is None


async def test_patch_vacation_request_rejects_invalid_inputs_and_missing_request(client: AsyncClient) -> None:
    """PATCH отклоняет отсутствующую заявку (404), невалидный ID, явный null в датах и длинный comment (422)."""
    assert (await client.patch("/api/v1/vacation-requests/999", json={"comment": "Нет"})).status_code == 404
    assert (await client.patch("/api/v1/vacation-requests/0", json={"comment": "Нет"})).status_code == 422

    employee = await create_employee(client, "Петров", "Иван", "petrov_patch_val@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)
    target_request = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-10")

    for bad_payload in (
        {"start_date": None},
        {"end_date": None},
        {"start_date": None, "end_date": None},
        {"comment": "x" * 501},
    ):
        bad_response = await client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json=bad_payload)
        assert bad_response.status_code == 422, f"Expected 422 for {bad_payload}, got {bad_response.status_code}"


async def test_patch_vacation_request_rejects_non_pending_statuses(client: AsyncClient) -> None:
    """PATCH отклоняет редактирование заявок в статусах approved, rejected и cancelled с 409 Conflict."""
    employee = await create_employee(client, "Петров", "Иван", "petrov_patch_stat@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)

    approved_request = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-10")
    await approve_vacation_request(client, approved_request["id"])
    assert (
        await client.patch(f"/api/v1/vacation-requests/{approved_request['id']}", json={"comment": "Нельзя"})
    ).status_code == 409

    rejected_request = await create_vacation_request(client, employee["id"], "2026-08-03", "2026-08-05")
    await reject_vacation_request(client, rejected_request["id"])
    assert (
        await client.patch(f"/api/v1/vacation-requests/{rejected_request['id']}", json={"comment": "Нельзя"})
    ).status_code == 409

    cancelled_request = await create_vacation_request(client, employee["id"], "2026-09-01", "2026-09-03")
    await cancel_vacation_request(client, cancelled_request["id"])
    assert (
        await client.patch(f"/api/v1/vacation-requests/{cancelled_request['id']}", json={"comment": "Нельзя"})
    ).status_code == 409


async def test_patch_vacation_request_rejects_deactivated_and_archived_employee(client: AsyncClient) -> None:
    """Деактивация через PATCH is_active=false и архивация DELETE отменяют pending-заявку и блокируют PATCH с 409."""
    employee = await create_employee(client, "Петров", "Иван", "petrov_patch_arch@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)

    deactivated_request = await create_vacation_request(client, employee["id"], "2026-10-01", "2026-10-03")
    assert (await client.patch(f"/api/v1/employees/{employee['id']}", json={"is_active": False})).status_code == 200
    assert (await get_vacation_request(client, deactivated_request["id"]))["status"] == "cancelled"
    assert (
        await client.patch(f"/api/v1/vacation-requests/{deactivated_request['id']}", json={"comment": "Архив"})
    ).status_code == 409

    assert (await client.patch(f"/api/v1/employees/{employee['id']}", json={"is_active": True})).status_code == 200
    assert (
        await client.patch(f"/api/v1/vacation-requests/{deactivated_request['id']}", json={"comment": "После реактивации"})
    ).status_code == 409

    archived_request = await create_vacation_request(client, employee["id"], "2026-10-10", "2026-10-12")
    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    assert (await get_vacation_request(client, archived_request["id"]))["status"] == "cancelled"
    assert (
        await client.patch(f"/api/v1/vacation-requests/{archived_request['id']}", json={"comment": "Удалён"})
    ).status_code == 409


async def test_patch_vacation_request_recalculates_snapshot_on_date_updates(client: AsyncClient) -> None:
    """PATCH с датами (включая частичные и те же самые даты) пересчитывает снэпшот, unverified_years и резерв."""
    employee = await create_employee(client, "Сидорова", "Елена", "sidorova_patch@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)

    target_request = await create_vacation_request(
        client,
        employee["id"],
        "2026-05-04",
        "2026-05-08",
        comment="Майский отпуск",
    )
    assert target_request["calendar_days"] == 5
    assert target_request["vacation_days"] == 5
    assert target_request["excluded_holidays"] == 0
    assert target_request["unverified_years"] == [2026]

    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.09.30" country="ru">
    <holidays>
        <holiday id="1" title="Праздник Весны и Труда"/>
        <holiday id="2" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.01" t="1" h="1"/>
        <day d="05.09" t="1" h="2"/>
    </days>
</calendar>""".encode()
    await import_xml(client, xml_2026, filename="2026.xml")
    await add_holiday_day(client, "2026-05-06", title="Локальный праздник")

    recalculated_same = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"start_date": "2026-05-04", "end_date": "2026-05-08"},
    )
    assert recalculated_same.status_code == 200, recalculated_same.text
    same_body = recalculated_same.json()
    assert same_body["start_date"] == "2026-05-04"
    assert same_body["end_date"] == "2026-05-08"
    assert same_body["calendar_days"] == 5
    assert same_body["excluded_holidays"] == 1
    assert same_body["vacation_days"] == 4
    assert same_body["unverified_years"] == []
    assert same_body["comment"] == "Майский отпуск"
    balance_after_same = await get_vacation_balance(client, employee["id"])
    assert balance_after_same["reserved_days"] == 4
    assert balance_after_same["available_balance"] == 10

    only_start = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"start_date": "2026-05-01", "comment": "Расширенный май"},
    )
    assert only_start.status_code == 200, only_start.text
    assert only_start.json()["start_date"] == "2026-05-01"
    assert only_start.json()["end_date"] == "2026-05-08"
    assert only_start.json()["calendar_days"] == 8
    assert only_start.json()["excluded_holidays"] == 2
    assert only_start.json()["vacation_days"] == 6
    assert only_start.json()["comment"] == "Расширенный май"
    assert (await get_vacation_balance(client, employee["id"]))["reserved_days"] == 6

    only_end = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"end_date": "2026-05-10"},
    )
    assert only_end.status_code == 200, only_end.text
    assert only_end.json()["start_date"] == "2026-05-01"
    assert only_end.json()["end_date"] == "2026-05-10"
    assert only_end.json()["calendar_days"] == 10
    assert only_end.json()["excluded_holidays"] == 3
    assert only_end.json()["vacation_days"] == 7
    assert only_end.json()["comment"] == "Расширенный май"

    assert (await client.delete("/api/v1/calendar/days/2026-05-06")).status_code == 204
    recalculated_single = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"end_date": "2026-05-10"},
    )
    assert recalculated_single.status_code == 200
    assert recalculated_single.json()["excluded_holidays"] == 2
    assert recalculated_single.json()["vacation_days"] == 8
    assert (await get_vacation_balance(client, employee["id"]))["reserved_days"] == 8

    cross_year = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"start_date": "2026-12-30", "end_date": "2027-01-02", "comment": None},
    )
    assert cross_year.status_code == 200, cross_year.text
    assert cross_year.json()["calendar_days"] == 4
    assert cross_year.json()["vacation_days"] == 4
    assert cross_year.json()["unverified_years"] == [2027]
    assert cross_year.json()["comment"] is None


async def test_patch_vacation_request_rejects_holiday_only_period_and_keeps_snapshot(client: AsyncClient) -> None:
    """PATCH отклоняет период с vacation_days = 0 (422) и сохраняет исходный снэпшот заявки."""
    await add_holiday_day(client, "2026-05-01", title="Праздник Весны и Труда")
    employee = await create_employee(client, "Сидорова", "Елена", "sidorova_zero_patch@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)

    target_request = await create_vacation_request(client, employee["id"], "2026-05-04", "2026-05-07")
    zero_days_response = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"start_date": "2026-05-01", "end_date": "2026-05-01"},
    )
    assert zero_days_response.status_code == 422

    persisted = await get_vacation_request(client, target_request["id"])
    assert persisted["start_date"] == "2026-05-04"
    assert persisted["end_date"] == "2026-05-07"
    assert persisted["vacation_days"] == 4


async def test_patch_vacation_request_validates_date_range_order_and_max_days(client: AsyncClient) -> None:
    """PATCH валидирует диапазон лет (1900..2100), порядок дат и лимит 3660 дней для полных и частичных правок."""
    employee = await create_employee(client, "Воронов", "Сергей", "voronov_patch@company.ru", annual_vacation_days=366)
    await adjust_balance(client, employee["id"], 5000, "Запас на 3660 дней")

    target_request = await create_vacation_request(client, employee["id"], "2020-01-01", "2020-01-10")

    invalid_payloads = [
        {"start_date": "1899-12-31"},
        {"end_date": "2101-01-01"},
        {"start_date": "1899-12-31", "end_date": "1900-01-05"},
        {"start_date": "2100-12-28", "end_date": "2101-01-01"},
        {"start_date": "2020-01-20", "end_date": "2020-01-15"},
        {"start_date": "2020-01-11"},
        {"end_date": "2019-12-31"},
        {"start_date": "2020-01-01", "end_date": "2030-01-08"},
        {"end_date": "2030-01-08"},
        {"start_date": "2010-01-01"},
    ]
    for bad_payload in invalid_payloads:
        bad_response = await client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json=bad_payload)
        assert bad_response.status_code == 422, f"Expected 422 for {bad_payload}, got {bad_response.status_code}"

    exact_max = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"end_date": "2030-01-07"},
    )
    assert exact_max.status_code == 200, exact_max.text
    assert exact_max.json()["calendar_days"] == 3660

    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{target_request['id']}",
            json={"start_date": "1900-01-01", "end_date": "1900-01-02"},
        )
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{target_request['id']}",
            json={"start_date": "2100-12-30", "end_date": "2100-12-31"},
        )
    ).status_code == 200


async def test_patch_vacation_request_overlap_excludes_self_and_blocks_other_active_requests(
    client: AsyncClient,
) -> None:
    """PATCH исключает саму заявку из проверки пересечений, но блокирует наложение на другие active-заявки (409)."""
    employee = await create_employee(client, "Кузнецов", "Дмитрий", "kuznetsov_patch@company.ru", annual_vacation_days=28)
    colleague = await create_employee(client, "Никитин", "Павел", "nikitin_patch@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    await accrue_year(client, colleague["id"], 2026)

    target_request = await create_vacation_request(client, employee["id"], "2026-07-10", "2026-07-14")
    other_pending = await create_vacation_request(client, employee["id"], "2026-07-20", "2026-07-24")
    approved_request = await create_vacation_request(client, employee["id"], "2026-08-10", "2026-08-14")
    await approve_vacation_request(client, approved_request["id"])

    rejected_request = await create_vacation_request(client, employee["id"], "2026-09-01", "2026-09-03")
    await reject_vacation_request(client, rejected_request["id"])

    cancelled_request = await create_vacation_request(client, employee["id"], "2026-09-10", "2026-09-12")
    await cancel_vacation_request(client, cancelled_request["id"])

    await create_vacation_request(client, colleague["id"], "2026-06-01", "2026-06-05")

    shift_self = await client.patch(
        f"/api/v1/vacation-requests/{target_request['id']}",
        json={"start_date": "2026-07-12", "end_date": "2026-07-19"},
    )
    assert shift_self.status_code == 200, shift_self.text
    assert shift_self.json()["start_date"] == "2026-07-12"
    assert shift_self.json()["end_date"] == "2026-07-19"

    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{target_request['id']}",
            json={"end_date": other_pending["start_date"]},
        )
    ).status_code == 409
    assert (await get_vacation_request(client, target_request["id"]))["end_date"] == "2026-07-19"

    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{target_request['id']}",
            json={"start_date": "2026-08-14", "end_date": "2026-08-18"},
        )
    ).status_code == 409

    for allowed_dates in (
        {"start_date": "2026-09-01", "end_date": "2026-09-03"},
        {"start_date": "2026-09-10", "end_date": "2026-09-12"},
        {"start_date": "2026-06-01", "end_date": "2026-06-05"},
    ):
        assert (await client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json=allowed_dates)).status_code == 200


async def test_patch_vacation_request_balance_check_accounts_for_old_reserve(client: AsyncClient) -> None:
    """PATCH учитывает освобождение прежнего резерва заявки при проверке достаточности баланса (409 при нехватке)."""
    employee = await create_employee(client, "Федоров", "Илья", "fedorov_patch@company.ru", annual_vacation_days=10)
    await accrue_year(client, employee["id"], 2026)
    await add_holiday_day(client, "2026-05-05", title="Майский тест")

    first_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-06")
    second_request = await create_vacation_request(client, employee["id"], "2026-05-04", "2026-05-06")
    assert second_request["vacation_days"] == 2
    assert (await get_vacation_balance(client, employee["id"]))["available_balance"] == 2

    extend_exact = await client.patch(
        f"/api/v1/vacation-requests/{first_request['id']}",
        json={"end_date": "2026-07-08"},
    )
    assert extend_exact.status_code == 200, extend_exact.text
    assert extend_exact.json()["vacation_days"] == 8
    zero_balance = await get_vacation_balance(client, employee["id"])
    assert zero_balance["reserved_days"] == 10
    assert zero_balance["available_balance"] == 0

    over_extend = await client.patch(
        f"/api/v1/vacation-requests/{first_request['id']}",
        json={"end_date": "2026-07-09"},
    )
    assert over_extend.status_code == 409
    assert (await get_vacation_request(client, first_request["id"]))["vacation_days"] == 8

    assert (await client.delete("/api/v1/calendar/days/2026-05-05")).status_code == 204
    assert (
        await client.patch(f"/api/v1/vacation-requests/{second_request['id']}", json={"comment": "Без пересчёта"})
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{second_request['id']}",
            json={"start_date": "2026-05-04", "end_date": "2026-05-06"},
        )
    ).status_code == 409
    assert (await get_vacation_request(client, second_request["id"]))["vacation_days"] == 2

    shrink_response = await client.patch(
        f"/api/v1/vacation-requests/{first_request['id']}",
        json={"end_date": "2026-07-05"},
    )
    assert shrink_response.status_code == 200
    assert shrink_response.json()["vacation_days"] == 5

    recalculated_second = await client.patch(
        f"/api/v1/vacation-requests/{second_request['id']}",
        json={"start_date": "2026-05-04"},
    )
    assert recalculated_second.status_code == 200, recalculated_second.text
    assert recalculated_second.json()["vacation_days"] == 3
    assert recalculated_second.json()["excluded_holidays"] == 0

    final_balance = await get_vacation_balance(client, employee["id"])
    assert final_balance["reserved_days"] == 8
    assert final_balance["available_balance"] == 2


async def test_concurrent_patch_extending_reserve_allows_only_one(client: AsyncClient) -> None:
    """Параллельные PATCH двух заявок, претендующих на общий остаток, сохраняют неотрицательный баланс."""
    employee = await create_employee(client, "Конкур", "ПатчБал", "conc_pbal@company.ru", annual_vacation_days=10)
    await accrue_year(client, employee["id"], 2026)

    first_request = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-04")
    second_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-04")

    results = await asyncio.gather(
        client.patch(f"/api/v1/vacation-requests/{first_request['id']}", json={"end_date": "2026-06-06"}),
        client.patch(f"/api/v1/vacation-requests/{second_request['id']}", json={"end_date": "2026-07-06"}),
    )
    assert sorted(response.status_code for response in results) == [200, 409]

    summary = await get_vacation_balance(client, employee["id"])
    assert summary["reserved_days"] == 10
    assert summary["available_balance"] == 0


async def test_concurrent_patch_to_overlapping_dates_allows_only_one(client: AsyncClient) -> None:
    """Параллельные PATCH двух заявок одного сотрудника на пересекающиеся даты разрешают только один перенос."""
    employee = await create_employee(client, "Конкур", "ПатчОв", "conc_pov@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    first_request = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-03")
    second_request = await create_vacation_request(client, employee["id"], "2026-06-10", "2026-06-12")

    results = await asyncio.gather(
        client.patch(
            f"/api/v1/vacation-requests/{first_request['id']}",
            json={"start_date": "2026-08-01", "end_date": "2026-08-05"},
        ),
        client.patch(
            f"/api/v1/vacation-requests/{second_request['id']}",
            json={"start_date": "2026-08-04", "end_date": "2026-08-08"},
        ),
    )
    assert sorted(response.status_code for response in results) == [200, 409]

    employee_id = employee["id"]
    assert isinstance(employee_id, int)
    requests = (await client.get("/api/v1/vacation-requests", params={"employee_id": employee_id})).json()["items"]
    assert len(requests) == 2
    earlier_request, later_request = sorted(requests, key=lambda item: item["start_date"])
    assert earlier_request["end_date"] < later_request["start_date"]


async def test_concurrent_patch_and_approve_keep_balance_consistent(client: AsyncClient) -> None:
    """Параллельные PATCH и approve одной заявки оставляют нулевой резерв и согласованное списание."""
    employee = await create_employee(client, "Конкур", "ПатчАппрув", "conc_pa@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    target_request = await create_vacation_request(client, employee["id"], "2026-09-01", "2026-09-05")

    patch_response, approve_response = await asyncio.gather(
        client.patch(f"/api/v1/vacation-requests/{target_request['id']}", json={"end_date": "2026-09-07"}),
        client.post(f"/api/v1/vacation-requests/{target_request['id']}/approve"),
    )
    assert approve_response.status_code == 200
    assert patch_response.status_code in (200, 409)

    detail = await get_vacation_request(client, target_request["id"])
    assert detail["status"] == "approved"
    summary = await get_vacation_balance(client, employee["id"])
    assert summary["reserved_days"] == 0
    assert summary["used_days"] == detail["vacation_days"]
    total_balance = summary["total_balance"]
    used_days = summary["used_days"]
    assert isinstance(total_balance, int) and isinstance(used_days, int)
    assert total_balance + used_days == 28

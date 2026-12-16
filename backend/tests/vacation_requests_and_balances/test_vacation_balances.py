import asyncio

from httpx import AsyncClient

from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    adjust_balance,
    create_employee,
    get_vacation_balance,
)


async def test_vacation_balances_openapi_tags(client: AsyncClient) -> None:
    """Эндпоинты балансов и операций баланса помечены тегом vacation-balances в OpenAPI."""
    openapi_response = await client.get("/openapi.json")
    assert openapi_response.status_code == 200
    paths = openapi_response.json()["paths"]
    assert paths["/api/v1/vacation-balances"]["get"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/vacation-balances/accrue-year"]["post"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance"]["get"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance/entries"]["get"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance/adjustments"]["post"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance/accruals"]["post"]["tags"] == ["vacation-balances"]


async def test_employee_annual_vacation_days_default_and_custom_values(client: AsyncClient) -> None:
    """Годовая норма отпуска по умолчанию равна 28, настраивается от 0 до 366 и видна в карточке и списке."""
    default_employee = await create_employee(client, "Иванов", "Иван", "ivanov@company.ru")
    assert default_employee["annual_vacation_days"] == 28

    custom_employee = await create_employee(
        client,
        "Петрова",
        "Анна",
        "petrova@company.ru",
        annual_vacation_days=31,
    )
    assert custom_employee["annual_vacation_days"] == 31

    zero_norm_employee = await create_employee(
        client,
        "Сидоров",
        "Олег",
        "sidorov@company.ru",
        annual_vacation_days=0,
    )
    assert zero_norm_employee["annual_vacation_days"] == 0

    max_norm_employee = await create_employee(
        client,
        "Козлов",
        "Пётр",
        "kozlov@company.ru",
        annual_vacation_days=366,
    )
    assert max_norm_employee["annual_vacation_days"] == 366

    detail_response = await client.get(f"/api/v1/employees/{custom_employee['id']}")
    assert detail_response.status_code == 200
    assert detail_response.json()["annual_vacation_days"] == 31

    list_response = await client.get("/api/v1/employees", params={"q": "petrova@company.ru"})
    assert list_response.status_code == 200
    assert list_response.json()["items"][0]["annual_vacation_days"] == 31


async def test_employee_annual_vacation_days_patch_and_validation(client: AsyncClient) -> None:
    """Годовая норма отпуска обновляется через PATCH и отклоняет невалидные значения при создании и правке."""
    for bad_value in (-1, 367, None, True):
        bad_create = await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Тест",
                "first_name": "Тест",
                "email": f"bad_{bad_value}@company.ru",
                "annual_vacation_days": bad_value,
            },
        )
        assert bad_create.status_code == 422

    employee = await create_employee(client, "Иванов", "Иван", "ivanov_norm@company.ru")
    updated_response = await client.patch(
        f"/api/v1/employees/{employee['id']}",
        json={"annual_vacation_days": 35},
    )
    assert updated_response.status_code == 200
    assert updated_response.json()["annual_vacation_days"] == 35

    noop_response = await client.patch(
        f"/api/v1/employees/{employee['id']}",
        json={"first_name": "Иван"},
    )
    assert noop_response.status_code == 200
    assert noop_response.json()["annual_vacation_days"] == 35

    for bad_patch in (None, -1, 367, True):
        bad_patch_response = await client.patch(
            f"/api/v1/employees/{employee['id']}",
            json={"annual_vacation_days": bad_patch},
        )
        assert bad_patch_response.status_code == 422


async def test_get_employee_vacation_balance_empty_archived_and_not_found(client: AsyncClient) -> None:
    """GET /employees/{id}/vacation-balance возвращает нулевую сводку, читает архивного сотрудника и отдаёт 404."""
    missing_response = await client.get("/api/v1/employees/999/vacation-balance")
    assert missing_response.status_code == 404

    employee = await create_employee(
        client,
        "Смирнов",
        "Алексей",
        "smirnov@company.ru",
        middle_name="Игоревич",
        annual_vacation_days=30,
    )
    summary = await get_vacation_balance(client, employee["id"])
    assert summary == {
        "employee_id": employee["id"],
        "employee_full_name": "Смирнов Алексей Игоревич",
        "is_active": True,
        "annual_vacation_days": 30,
        "total_balance": 0,
        "reserved_days": 0,
        "available_balance": 0,
        "used_days": 0,
        "accrued_years": [],
    }

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    archived_summary = await get_vacation_balance(client, employee["id"])
    assert archived_summary["is_active"] is False


async def test_spot_annual_accrual_records_entry_and_isolates_norm_changes(client: AsyncClient) -> None:
    """Точечное начисление фиксирует годовую норму в журнале и не переписывается при последующем изменении нормы."""
    author = await create_employee(client, "Админов", "Борис", "adminov@company.ru")
    employee = await create_employee(client, "Орлов", "Денис", "orlov@company.ru", annual_vacation_days=28)

    accrual_2027 = await accrue_year(
        client,
        employee["id"],
        2027,
        comment="   ",
        created_by_employee_id=author["id"],
    )
    assert accrual_2027["employee_id"] == employee["id"]
    assert accrual_2027["entry_type"] == "annual_accrual"
    assert accrual_2027["days_delta"] == 28
    assert accrual_2027["accrual_year"] == 2027
    assert accrual_2027["comment"] is None
    assert accrual_2027["created_by_employee_id"] == author["id"]
    assert accrual_2027["created_by_employee_full_name"] == "Админов Борис"
    assert accrual_2027["created_at"] is not None

    assert (await client.patch(f"/api/v1/employees/{employee['id']}", json={"annual_vacation_days": 35})).status_code == 200

    accrual_2026 = await accrue_year(client, employee["id"], 2026, comment="  Годовая норма 2026  ")
    assert accrual_2026["days_delta"] == 35
    assert accrual_2026["comment"] == "Годовая норма 2026"
    assert accrual_2026["created_by_employee_id"] is None
    assert accrual_2026["created_by_employee_full_name"] is None

    summary = await get_vacation_balance(client, employee["id"])
    assert summary == {
        "employee_id": employee["id"],
        "employee_full_name": "Орлов Денис",
        "is_active": True,
        "annual_vacation_days": 35,
        "total_balance": 63,
        "reserved_days": 0,
        "available_balance": 63,
        "used_days": 0,
        "accrued_years": [2026, 2027],
    }

    zero_norm_employee = await create_employee(client, "Нолев", "Пётр", "nolev@company.ru", annual_vacation_days=0)
    zero_accrual = await accrue_year(client, zero_norm_employee["id"], 2026)
    assert zero_accrual["days_delta"] == 0


async def test_spot_annual_accrual_rejects_duplicates_invalid_inputs_and_archived(client: AsyncClient) -> None:
    """Точечное начисление отклоняет дубль года (409), архивного сотрудника (409), 404 и невалидные данные (422)."""
    employee = await create_employee(client, "Орлов", "Денис", "orlov_guards@company.ru", annual_vacation_days=28)

    assert (await client.post("/api/v1/employees/999/vacation-balance/accruals", json={"year": 2026})).status_code == 404
    assert (
        await client.post(
            f"/api/v1/employees/{employee['id']}/vacation-balance/accruals",
            json={"year": 2026, "created_by_employee_id": 999},
        )
    ).status_code == 404

    for bad_payload in (
        {"year": 1899},
        {"year": 2101},
        {"year": True},
        {"year": 2026, "comment": "x" * 501},
    ):
        assert (
            await client.post(f"/api/v1/employees/{employee['id']}/vacation-balance/accruals", json=bad_payload)
        ).status_code == 422

    await accrue_year(client, employee["id"], 2027)
    duplicate_response = await client.post(
        f"/api/v1/employees/{employee['id']}/vacation-balance/accruals",
        json={"year": 2027},
    )
    assert duplicate_response.status_code == 409

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    archived_response = await client.post(
        f"/api/v1/employees/{employee['id']}/vacation-balance/accruals",
        json={"year": 2028},
    )
    assert archived_response.status_code == 409


async def test_manual_adjustment_updates_balance_and_allows_exact_zero(client: AsyncClient) -> None:
    """Ручные положительные и отрицательные корректировки обновляют баланс и допускают списание ровно до 0."""
    author = await create_employee(client, "Админов", "Иван", "admin_adj@company.ru")
    employee = await create_employee(client, "Волков", "Сергей", "volkov@company.ru")

    positive_entry = await adjust_balance(
        client,
        employee["id"],
        10,
        "  Перенос остатка с 2025  ",
        created_by_employee_id=author["id"],
    )
    assert positive_entry["entry_type"] == "manual_adjustment"
    assert positive_entry["days_delta"] == 10
    assert positive_entry["accrual_year"] is None
    assert positive_entry["comment"] == "Перенос остатка с 2025"
    assert positive_entry["created_by_employee_id"] == author["id"]
    assert positive_entry["created_by_employee_full_name"] == "Админов Иван"

    partial_deduction = await adjust_balance(client, employee["id"], -4, "Корректировка ошибки")
    assert partial_deduction["days_delta"] == -4

    exact_zero_deduction = await adjust_balance(client, employee["id"], -6, "Обнуление остатка")
    assert exact_zero_deduction["days_delta"] == -6

    summary = await get_vacation_balance(client, employee["id"])
    assert summary["total_balance"] == 0
    assert summary["available_balance"] == 0
    assert summary["used_days"] == 0
    assert summary["accrued_years"] == []


async def test_manual_adjustment_rejects_overdraw_invalid_inputs_and_archived(client: AsyncClient) -> None:
    """Ручные корректировки отклоняют перерасход (409), архивного сотрудника (409), 404 и ошибки валидации (422)."""
    employee = await create_employee(client, "Волков", "Сергей", "volkov_guards@company.ru")

    assert (
        await client.post(
            "/api/v1/employees/999/vacation-balance/adjustments",
            json={"days_delta": 5, "comment": "Начальный остаток"},
        )
    ).status_code == 404
    assert (
        await client.post(
            f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
            json={"days_delta": 5, "comment": "Начальный остаток", "created_by_employee_id": 999},
        )
    ).status_code == 404

    for bad_payload in (
        {"days_delta": 0, "comment": "Причина"},
        {"days_delta": True, "comment": "Причина"},
        {"days_delta": 5, "comment": ""},
        {"days_delta": 5, "comment": "   "},
        {"days_delta": 5},
        {"days_delta": 5, "comment": "x" * 501},
    ):
        assert (
            await client.post(
                f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
                json=bad_payload,
            )
        ).status_code == 422

    overdraw_empty = await client.post(
        f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
        json={"days_delta": -1, "comment": "Списание"},
    )
    assert overdraw_empty.status_code == 409

    await adjust_balance(client, employee["id"], 10, "Начальный остаток")
    overdraw = await client.post(
        f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
        json={"days_delta": -11, "comment": "Лишнее списание"},
    )
    assert overdraw.status_code == 409

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    archived_adjustment = await client.post(
        f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
        json={"days_delta": 5, "comment": "После архивации"},
    )
    assert archived_adjustment.status_code == 409


async def test_list_balance_entries_supports_pagination_type_filter_and_archived_history(client: AsyncClient) -> None:
    """GET /employees/{id}/vacation-balance/entries фильтрует по entry_type, пагинирует и сохраняет историю в архиве."""
    assert (await client.get("/api/v1/employees/999/vacation-balance/entries")).status_code == 404

    author = await create_employee(client, "Бухгалтеров", "Антон", "buh@company.ru")
    employee = await create_employee(client, "Соколов", "Максим", "sokolov@company.ru", annual_vacation_days=28)
    other_employee = await create_employee(client, "Чужой", "Сотрудник", "other@company.ru")

    empty_response = await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries")
    assert empty_response.status_code == 200
    assert empty_response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    accrual_entry = await accrue_year(
        client,
        employee["id"],
        2026,
        comment="Начисление 2026",
        created_by_employee_id=author["id"],
    )
    bonus_entry = await adjust_balance(client, employee["id"], 3, "Бонус")
    deduction_entry = await adjust_balance(
        client,
        employee["id"],
        -2,
        "Списание",
        created_by_employee_id=author["id"],
    )
    await accrue_year(client, other_employee["id"], 2026)

    all_entries = await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries")
    assert all_entries.status_code == 200
    body = all_entries.json()
    assert body["total"] == 3
    assert body["limit"] == 50
    assert body["offset"] == 0
    assert [item["id"] for item in body["items"]] == [deduction_entry["id"], bonus_entry["id"], accrual_entry["id"]]
    assert [item["created_by_employee_full_name"] for item in body["items"]] == [
        "Бухгалтеров Антон",
        None,
        "Бухгалтеров Антон",
    ]

    page_response = await client.get(
        f"/api/v1/employees/{employee['id']}/vacation-balance/entries",
        params={"limit": 1, "offset": 1},
    )
    assert page_response.status_code == 200
    assert page_response.json()["total"] == 3
    assert [item["id"] for item in page_response.json()["items"]] == [bonus_entry["id"]]

    only_adjustments = await client.get(
        f"/api/v1/employees/{employee['id']}/vacation-balance/entries",
        params={"entry_type": "manual_adjustment"},
    )
    assert only_adjustments.status_code == 200
    assert only_adjustments.json()["total"] == 2
    assert [item["id"] for item in only_adjustments.json()["items"]] == [deduction_entry["id"], bonus_entry["id"]]

    for bad_params in ({"limit": 0}, {"limit": 201}, {"offset": -1}, {"entry_type": "unknown"}):
        assert (
            await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries", params=bad_params)
        ).status_code == 422

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    archived_history = await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries")
    assert archived_history.status_code == 200
    assert archived_history.json()["total"] == 3


async def test_mass_accrue_year_handles_empty_company_and_skips_accrued_and_archived(client: AsyncClient) -> None:
    """POST /vacation-balances/accrue-year идемпотентно начисляет только активным без начисления за год."""
    empty_response = await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2026})
    assert empty_response.status_code == 200
    assert empty_response.json() == {
        "year": 2026,
        "accrued_count": 0,
        "skipped_count": 0,
        "accrued_employee_ids": [],
        "skipped_employee_ids": [],
    }

    first_employee = await create_employee(client, "Первый", "Иван", "first@company.ru", annual_vacation_days=28)
    second_employee = await create_employee(client, "Второй", "Пётр", "second@company.ru", annual_vacation_days=31)
    archived_employee = await create_employee(client, "Третий", "Архив", "third@company.ru", annual_vacation_days=28)
    assert (await client.delete(f"/api/v1/employees/{archived_employee['id']}")).status_code == 204

    await accrue_year(client, first_employee["id"], 2026)

    first_mass = await client.post(
        "/api/v1/vacation-balances/accrue-year",
        json={
            "year": 2026,
            "comment": "  Массовое открытие 2026  ",
            "created_by_employee_id": first_employee["id"],
        },
    )
    assert first_mass.status_code == 200, first_mass.text
    assert first_mass.json() == {
        "year": 2026,
        "accrued_count": 1,
        "skipped_count": 1,
        "accrued_employee_ids": [second_employee["id"]],
        "skipped_employee_ids": [first_employee["id"]],
    }

    newcomer = await create_employee(client, "Четвёртый", "Новичок", "fourth@company.ru", annual_vacation_days=35)
    second_mass = await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2026})
    assert second_mass.status_code == 200
    assert second_mass.json() == {
        "year": 2026,
        "accrued_count": 1,
        "skipped_count": 2,
        "accrued_employee_ids": [newcomer["id"]],
        "skipped_employee_ids": [first_employee["id"], second_employee["id"]],
    }

    second_balance = await get_vacation_balance(client, second_employee["id"])
    assert second_balance["total_balance"] == 31
    second_entries = (await client.get(f"/api/v1/employees/{second_employee['id']}/vacation-balance/entries")).json()
    assert second_entries["items"][0]["comment"] == "Массовое открытие 2026"
    assert second_entries["items"][0]["created_by_employee_id"] == first_employee["id"]

    archived_balance = await get_vacation_balance(client, archived_employee["id"])
    assert archived_balance["total_balance"] == 0
    assert archived_balance["accrued_years"] == []


async def test_mass_accrue_year_validates_author_and_year(client: AsyncClient) -> None:
    """POST /vacation-balances/accrue-year отклоняет несуществующего автора (404) и невалидный год (422)."""
    missing_author = await client.post(
        "/api/v1/vacation-balances/accrue-year",
        json={"year": 2026, "created_by_employee_id": 999},
    )
    assert missing_author.status_code == 404

    invalid_year = await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 1899})
    assert invalid_year.status_code == 422


async def test_list_vacation_balances_filters_searches_and_paginates(client: AsyncClient) -> None:
    """GET /vacation-balances возвращает сводки по всем сотрудникам с фильтрацией по status/q и пагинацией."""
    empty_response = await client.get("/api/v1/vacation-balances")
    assert empty_response.status_code == 200
    assert empty_response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    ivanov = await create_employee(client, "Иванов", "Пётр", "ivanov@company.ru", annual_vacation_days=28)
    alekseev = await create_employee(
        client,
        "Алексеев",
        "Дмитрий",
        "alekseev@company.ru",
        middle_name="Сергеевич",
        annual_vacation_days=31,
    )
    archived_employee = await create_employee(client, "Архивов", "Олег", "archived@company.ru", annual_vacation_days=28)

    await accrue_year(client, ivanov["id"], 2027)
    await accrue_year(client, ivanov["id"], 2026)
    await adjust_balance(client, ivanov["id"], -3, "Корректировка")
    await accrue_year(client, archived_employee["id"], 2026)
    await adjust_balance(client, alekseev["id"], 5, "Стартовый остаток")
    assert (await client.delete(f"/api/v1/employees/{archived_employee['id']}")).status_code == 204

    active_list = await client.get("/api/v1/vacation-balances")
    assert active_list.status_code == 200
    assert active_list.json() == {
        "items": [
            {
                "employee_id": alekseev["id"],
                "employee_full_name": "Алексеев Дмитрий Сергеевич",
                "is_active": True,
                "annual_vacation_days": 31,
                "total_balance": 5,
                "reserved_days": 0,
                "available_balance": 5,
                "used_days": 0,
                "accrued_years": [],
            },
            {
                "employee_id": ivanov["id"],
                "employee_full_name": "Иванов Пётр",
                "is_active": True,
                "annual_vacation_days": 28,
                "total_balance": 53,
                "reserved_days": 0,
                "available_balance": 53,
                "used_days": 0,
                "accrued_years": [2026, 2027],
            },
        ],
        "total": 2,
        "limit": 50,
        "offset": 0,
    }

    archived_list = await client.get("/api/v1/vacation-balances", params={"status": "archived"})
    assert archived_list.status_code == 200
    assert archived_list.json()["total"] == 1
    assert archived_list.json()["items"][0]["employee_id"] == archived_employee["id"]
    assert archived_list.json()["items"][0]["total_balance"] == 28

    all_list = await client.get("/api/v1/vacation-balances", params={"status": "all", "limit": 1, "offset": 1})
    assert all_list.status_code == 200
    assert all_list.json()["total"] == 3
    assert [item["employee_id"] for item in all_list.json()["items"]] == [archived_employee["id"]]

    search_response = await client.get("/api/v1/vacation-balances", params={"q": "  сергеевич  "})
    assert search_response.status_code == 200
    assert [item["employee_id"] for item in search_response.json()["items"]] == [alekseev["id"]]

    for bad_params in ({"limit": 0}, {"limit": 201}, {"offset": -1}, {"status": "bad"}):
        assert (await client.get("/api/v1/vacation-balances", params=bad_params)).status_code == 422


async def test_concurrent_spot_accruals_allow_only_one_per_year(client: AsyncClient) -> None:
    """Параллельные точечные начисления за один год выполняются только один раз (201 и 409)."""
    employee = await create_employee(client, "Гонкин", "Тест", "race_accrual@company.ru", annual_vacation_days=28)

    accrual_results = await asyncio.gather(
        client.post(f"/api/v1/employees/{employee['id']}/vacation-balance/accruals", json={"year": 2026}),
        client.post(f"/api/v1/employees/{employee['id']}/vacation-balance/accruals", json={"year": 2026}),
    )
    assert sorted(response.status_code for response in accrual_results) == [201, 409]

    summary = await get_vacation_balance(client, employee["id"])
    assert summary["total_balance"] == 28
    assert summary["accrued_years"] == [2026]


async def test_concurrent_manual_adjustments_prevent_negative_balance(client: AsyncClient) -> None:
    """Параллельные отрицательные корректировки не допускают отрицательного доступного баланса."""
    employee = await create_employee(client, "Гонкин", "Баланс", "race_adj@company.ru", annual_vacation_days=10)
    await accrue_year(client, employee["id"], 2026)

    adjustment_results = await asyncio.gather(
        client.post(
            f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
            json={"days_delta": -6, "comment": "Списание А"},
        ),
        client.post(
            f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
            json={"days_delta": -6, "comment": "Списание Б"},
        ),
    )
    assert sorted(response.status_code for response in adjustment_results) == [201, 409]

    summary = await get_vacation_balance(client, employee["id"])
    assert summary["available_balance"] == 4

import asyncio

from httpx import AsyncClient


async def _create_employee(
    client: AsyncClient,
    last_name: str,
    first_name: str,
    email: str,
    *,
    middle_name: str | None = None,
    annual_vacation_days: int | None = None,
) -> dict[str, object]:
    """Создаёт сотрудника через публичный API и возвращает JSON-представление."""
    payload: dict[str, object] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
    }
    if middle_name is not None:
        payload["middle_name"] = middle_name
    if annual_vacation_days is not None:
        payload["annual_vacation_days"] = annual_vacation_days
    response = await client.post("/api/v1/employees", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, object] = response.json()
    return result


async def test_employee_annual_vacation_days_default_create_patch_and_validation(client: AsyncClient) -> None:
    """Годовая норма отпуска сотрудника по умолчанию равна 28, настраивается при создании/PATCH и валидируется."""
    default_emp = await _create_employee(client, "Иванов", "Иван", "ivanov@company.ru")
    assert default_emp["annual_vacation_days"] == 28

    custom_emp = await _create_employee(
        client,
        "Петрова",
        "Анна",
        "petrova@company.ru",
        annual_vacation_days=31,
    )
    assert custom_emp["annual_vacation_days"] == 31

    zero_emp = await _create_employee(
        client,
        "Сидоров",
        "Олег",
        "sidorov@company.ru",
        annual_vacation_days=0,
    )
    assert zero_emp["annual_vacation_days"] == 0

    max_emp = await _create_employee(
        client,
        "Козлов",
        "Пётр",
        "kozlov@company.ru",
        annual_vacation_days=366,
    )
    assert max_emp["annual_vacation_days"] == 366

    # Невалидные значения при создании -> 422
    for bad_value in (-1, 367, None, True):
        bad_res = await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Тест",
                "first_name": "Тест",
                "email": f"bad_{bad_value}@company.ru",
                "annual_vacation_days": bad_value,
            },
        )
        assert bad_res.status_code == 422

    # Детальная карточка и список включают annual_vacation_days
    detail_res = await client.get(f"/api/v1/employees/{custom_emp['id']}")
    assert detail_res.status_code == 200
    assert detail_res.json()["annual_vacation_days"] == 31

    list_res = await client.get("/api/v1/employees", params={"q": "petrova@company.ru"})
    assert list_res.status_code == 200
    assert list_res.json()["items"][0]["annual_vacation_days"] == 31

    # PATCH обновляет annual_vacation_days и отклоняет явный null / выход за диапазон с 422
    updated_res = await client.patch(
        f"/api/v1/employees/{default_emp['id']}",
        json={"annual_vacation_days": 35},
    )
    assert updated_res.status_code == 200
    assert updated_res.json()["annual_vacation_days"] == 35

    # Повторный PATCH без annual_vacation_days сохраняет текущее значение
    noop_res = await client.patch(
        f"/api/v1/employees/{default_emp['id']}",
        json={"first_name": "Иван"},
    )
    assert noop_res.status_code == 200
    assert noop_res.json()["annual_vacation_days"] == 35

    for bad_patch in (None, -1, 367, True):
        bad_patch_res = await client.patch(
            f"/api/v1/employees/{default_emp['id']}",
            json={"annual_vacation_days": bad_patch},
        )
        assert bad_patch_res.status_code == 422


async def test_get_employee_vacation_balance_empty_and_not_found(client: AsyncClient) -> None:
    """GET /employees/{id}/vacation-balance возвращает нулевую сводку или 404 для несуществующего сотрудника."""
    missing = await client.get("/api/v1/employees/999/vacation-balance")
    assert missing.status_code == 404

    emp = await _create_employee(
        client,
        "Смирнов",
        "Алексей",
        "smirnov@company.ru",
        middle_name="Игоревич",
        annual_vacation_days=30,
    )
    res = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")
    assert res.status_code == 200
    assert res.json() == {
        "employee_id": emp["id"],
        "employee_full_name": "Смирнов Алексей Игоревич",
        "is_active": True,
        "annual_vacation_days": 30,
        "total_balance": 0,
        "reserved_days": 0,
        "available_balance": 0,
        "used_days": 0,
        "accrued_years": [],
    }

    # Архивный сотрудник по-прежнему доступен для чтения баланса
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    archived_res = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")
    assert archived_res.status_code == 200
    assert archived_res.json()["is_active"] is False


async def test_spot_annual_accrual_and_norm_change_isolation(client: AsyncClient) -> None:
    """Точечное годовое начисление создаёт annual_accrual, защищено от дублей и не переписывается при смене нормы."""
    author = await _create_employee(client, "Админов", "Борис", "adminov@company.ru")
    emp = await _create_employee(client, "Орлов", "Денис", "orlov@company.ru", annual_vacation_days=28)

    # Несуществующий сотрудник или автор -> 404
    assert (await client.post("/api/v1/employees/999/vacation-balance/accruals", json={"year": 2026})).status_code == 404
    assert (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
            json={"year": 2026, "created_by_employee_id": 999},
        )
    ).status_code == 404

    # Невалидный год/комментарий -> 422
    for bad_payload in (
        {"year": 1899},
        {"year": 2101},
        {"year": True},
        {"year": 2026, "comment": "x" * 501},
    ):
        assert (
            await client.post(f"/api/v1/employees/{emp['id']}/vacation-balance/accruals", json=bad_payload)
        ).status_code == 422

    # Сначала начисляем 2027 год с пустым пробельным комментарием (нормализуется в None)
    accrual_2027 = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
        json={"year": 2027, "comment": "   ", "created_by_employee_id": author["id"]},
    )
    assert accrual_2027.status_code == 201, accrual_2027.text
    body_2027 = accrual_2027.json()
    assert body_2027["employee_id"] == emp["id"]
    assert body_2027["entry_type"] == "annual_accrual"
    assert body_2027["days_delta"] == 28
    assert body_2027["accrual_year"] == 2027
    assert body_2027["comment"] is None
    assert body_2027["created_by_employee_id"] == author["id"]
    assert body_2027["created_by_employee_full_name"] == "Админов Борис"
    assert body_2027["created_at"] is not None

    # Повторное начисление за 2027 год -> 409 Conflict
    dup_2027 = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
        json={"year": 2027},
    )
    assert dup_2027.status_code == 409

    # Меняем годовую норму сотрудника на 35 дней и начисляем 2026 год
    assert (await client.patch(f"/api/v1/employees/{emp['id']}", json={"annual_vacation_days": 35})).status_code == 200

    accrual_2026 = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
        json={"year": 2026, "comment": "  Квота 2026  "},
    )
    assert accrual_2026.status_code == 201
    assert accrual_2026.json()["days_delta"] == 35
    assert accrual_2026.json()["comment"] == "Квота 2026"
    assert accrual_2026.json()["created_by_employee_id"] is None
    assert accrual_2026.json()["created_by_employee_full_name"] is None

    # Сводка: 28 + 35 = 63, accrued_years отсортирован по возрастанию [2026, 2027]
    summary = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")
    assert summary.status_code == 200
    assert summary.json() == {
        "employee_id": emp["id"],
        "employee_full_name": "Орлов Денис",
        "is_active": True,
        "annual_vacation_days": 35,
        "total_balance": 63,
        "reserved_days": 0,
        "available_balance": 63,
        "used_days": 0,
        "accrued_years": [2026, 2027],
    }

    # Допускается годовая норма 0 дней при начислении
    zero_emp = await _create_employee(client, "Нолев", "Пётр", "nolev@company.ru", annual_vacation_days=0)
    zero_accrual = await client.post(
        f"/api/v1/employees/{zero_emp['id']}/vacation-balance/accruals",
        json={"year": 2026},
    )
    assert zero_accrual.status_code == 201
    assert zero_accrual.json()["days_delta"] == 0

    # Архивация запрещает точечное начисление -> 409
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    archived_accrual = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
        json={"year": 2028},
    )
    assert archived_accrual.status_code == 409


async def test_manual_adjustments_validation_balance_guard_and_archived(client: AsyncClient) -> None:
    """Ручные корректировки требуют непустой comment, days_delta != 0 и блокируют уход баланса в минус."""
    author = await _create_employee(client, "Админов", "Иван", "admin_adj@company.ru")
    emp = await _create_employee(client, "Волков", "Сергей", "volkov@company.ru")

    # 404 для отсутствующего сотрудника и отсутствующего автора
    assert (
        await client.post(
            "/api/v1/employees/999/vacation-balance/adjustments",
            json={"days_delta": 5, "comment": "Начальный остаток"},
        )
    ).status_code == 404
    assert (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": 5, "comment": "Начальный остаток", "created_by_employee_id": 999},
        )
    ).status_code == 404

    # 422 для days_delta = 0 / bool и пустого/отсутствующего/слишком длинного comment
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
                f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
                json=bad_payload,
            )
        ).status_code == 422

    # Отрицательная корректировка при нулевом балансе -> 409
    overdraw_empty = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
        json={"days_delta": -1, "comment": "Списание"},
    )
    assert overdraw_empty.status_code == 409

    # Положительная корректировка +10
    pos_res = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
        json={"days_delta": 10, "comment": "  Перенос остатка с 2025  ", "created_by_employee_id": author["id"]},
    )
    assert pos_res.status_code == 201, pos_res.text
    pos_body = pos_res.json()
    assert pos_body["entry_type"] == "manual_adjustment"
    assert pos_body["days_delta"] == 10
    assert pos_body["accrual_year"] is None
    assert pos_body["comment"] == "Перенос остатка с 2025"
    assert pos_body["created_by_employee_id"] == author["id"]
    assert pos_body["created_by_employee_full_name"] == "Админов Иван"

    # Попытка списать -11 при доступном балансе 10 -> 409
    overdraw = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
        json={"days_delta": -11, "comment": "Лишнее списание"},
    )
    assert overdraw.status_code == 409

    # Списание -4 оставляет 6, затем -6 ровно до 0 разрешено
    neg_partial = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
        json={"days_delta": -4, "comment": "Корректировка ошибки"},
    )
    assert neg_partial.status_code == 201
    assert neg_partial.json()["days_delta"] == -4

    neg_exact_zero = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
        json={"days_delta": -6, "comment": "Обнуление остатка"},
    )
    assert neg_exact_zero.status_code == 201

    summary = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")
    assert summary.status_code == 200
    assert summary.json()["total_balance"] == 0
    assert summary.json()["available_balance"] == 0
    assert summary.json()["used_days"] == 0
    assert summary.json()["accrued_years"] == []

    # Архивация запрещает корректировки -> 409
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    archived_adj = await client.post(
        f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
        json={"days_delta": 5, "comment": "После архивации"},
    )
    assert archived_adj.status_code == 409


async def test_list_balance_entries_pagination_filtering_and_ordering(client: AsyncClient) -> None:
    """GET /employees/{id}/vacation-balance/entries возвращает историю в порядке created_at DESC, id DESC."""
    assert (await client.get("/api/v1/employees/999/vacation-balance/entries")).status_code == 404

    author = await _create_employee(client, "Бухгалтеров", "Антон", "buh@company.ru")
    emp = await _create_employee(client, "Соколов", "Максим", "sokolov@company.ru", annual_vacation_days=28)
    other = await _create_employee(client, "Чужой", "Сотрудник", "other@company.ru")

    # Пустая история
    empty_res = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance/entries")
    assert empty_res.status_code == 200
    assert empty_res.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    # Создаём операции для emp (и одну для other, которая не должна попасть в выборку)
    e1 = (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
            json={"year": 2026, "comment": "Начисление 2026", "created_by_employee_id": author["id"]},
        )
    ).json()
    e2 = (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": 3, "comment": "Бонус"},
        )
    ).json()
    e3 = (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": -2, "comment": "Списание", "created_by_employee_id": author["id"]},
        )
    ).json()
    assert (
        await client.post(
            f"/api/v1/employees/{other['id']}/vacation-balance/accruals",
            json={"year": 2026},
        )
    ).status_code == 201

    all_entries = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance/entries")
    assert all_entries.status_code == 200
    body = all_entries.json()
    assert body["total"] == 3
    assert body["limit"] == 50
    assert body["offset"] == 0
    assert [item["id"] for item in body["items"]] == [e3["id"], e2["id"], e1["id"]]
    assert [item["created_by_employee_full_name"] for item in body["items"]] == [
        "Бухгалтеров Антон",
        None,
        "Бухгалтеров Антон",
    ]

    # Пагинация
    page = await client.get(
        f"/api/v1/employees/{emp['id']}/vacation-balance/entries",
        params={"limit": 1, "offset": 1},
    )
    assert page.status_code == 200
    assert page.json()["total"] == 3
    assert [item["id"] for item in page.json()["items"]] == [e2["id"]]

    # Фильтр по entry_type
    only_adjustments = await client.get(
        f"/api/v1/employees/{emp['id']}/vacation-balance/entries",
        params={"entry_type": "manual_adjustment"},
    )
    assert only_adjustments.status_code == 200
    assert only_adjustments.json()["total"] == 2
    assert [item["id"] for item in only_adjustments.json()["items"]] == [e3["id"], e2["id"]]

    # Невалидные query-параметры -> 422
    for bad_params in (
        {"limit": 0},
        {"limit": 201},
        {"offset": -1},
        {"entry_type": "unknown"},
    ):
        assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance/entries", params=bad_params)).status_code == 422

    # Архивация сотрудника сохраняет историю операций
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    archived_history = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance/entries")
    assert archived_history.status_code == 200
    assert archived_history.json()["total"] == 3


async def test_mass_accrue_year_is_idempotent_skips_archived_and_respects_norms(client: AsyncClient) -> None:
    """POST /vacation-balances/accrue-year начисляет активным по ORDER BY id, пропускает начисленных и архивных."""
    # Когда нет сотрудников -> пустая сводка 200 OK
    empty_res = await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2026})
    assert empty_res.status_code == 200
    assert empty_res.json() == {
        "year": 2026,
        "accrued_count": 0,
        "skipped_count": 0,
        "accrued_employee_ids": [],
        "skipped_employee_ids": [],
    }

    emp1 = await _create_employee(client, "Первый", "Иван", "first@company.ru", annual_vacation_days=28)
    emp2 = await _create_employee(client, "Второй", "Пётр", "second@company.ru", annual_vacation_days=31)
    emp3_archived = await _create_employee(client, "Третий", "Архив", "third@company.ru", annual_vacation_days=28)
    assert (await client.delete(f"/api/v1/employees/{emp3_archived['id']}")).status_code == 204

    # Несуществующий автор -> 404; невалидный год -> 422
    assert (
        await client.post(
            "/api/v1/vacation-balances/accrue-year",
            json={"year": 2026, "created_by_employee_id": 999},
        )
    ).status_code == 404
    assert (
        await client.post(
            "/api/v1/vacation-balances/accrue-year",
            json={"year": 1899},
        )
    ).status_code == 422

    # Точечно начисляем emp1 за 2026 заранее
    assert (
        await client.post(
            f"/api/v1/employees/{emp1['id']}/vacation-balance/accruals",
            json={"year": 2026},
        )
    ).status_code == 201

    # Массовое начисление: emp1 пропускается, emp2 начисляется 31 день, emp3_archived не участвует
    first_mass = await client.post(
        "/api/v1/vacation-balances/accrue-year",
        json={"year": 2026, "comment": "  Массовое открытие 2026  ", "created_by_employee_id": emp1["id"]},
    )
    assert first_mass.status_code == 200, first_mass.text
    assert first_mass.json() == {
        "year": 2026,
        "accrued_count": 1,
        "skipped_count": 1,
        "accrued_employee_ids": [emp2["id"]],
        "skipped_employee_ids": [emp1["id"]],
    }

    # Добавляем новичка emp4 и повторяем вызов за 2026: идемпотентно пропускает emp1 и emp2, начисляет emp4
    emp4 = await _create_employee(client, "Четвёртый", "Новичок", "fourth@company.ru", annual_vacation_days=35)
    second_mass = await client.post(
        "/api/v1/vacation-balances/accrue-year",
        json={"year": 2026},
    )
    assert second_mass.status_code == 200
    assert second_mass.json() == {
        "year": 2026,
        "accrued_count": 1,
        "skipped_count": 2,
        "accrued_employee_ids": [emp4["id"]],
        "skipped_employee_ids": [emp1["id"], emp2["id"]],
    }

    # Проверяем балансы и авторство записи у emp2
    emp2_bal = await client.get(f"/api/v1/employees/{emp2['id']}/vacation-balance")
    assert emp2_bal.json()["total_balance"] == 31
    emp2_entries = await client.get(f"/api/v1/employees/{emp2['id']}/vacation-balance/entries")
    assert emp2_entries.json()["items"][0]["comment"] == "Массовое открытие 2026"
    assert emp2_entries.json()["items"][0]["created_by_employee_id"] == emp1["id"]

    emp3_bal = await client.get(f"/api/v1/employees/{emp3_archived['id']}/vacation-balance")
    assert emp3_bal.json()["total_balance"] == 0
    assert emp3_bal.json()["accrued_years"] == []


async def test_list_vacation_balances_filters_search_pagination_and_aggregates(client: AsyncClient) -> None:
    """GET /vacation-balances фильтрует по status/q, пагинирует и возвращает пакетные агрегаты балансов."""
    empty = await client.get("/api/v1/vacation-balances")
    assert empty.status_code == 200
    assert empty.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    e_ivanov = await _create_employee(client, "Иванов", "Пётр", "ivanov@company.ru", annual_vacation_days=28)
    e_alekseev = await _create_employee(
        client,
        "Алексеев",
        "Дмитрий",
        "alekseev@company.ru",
        middle_name="Сергеевич",
        annual_vacation_days=31,
    )
    e_archived = await _create_employee(client, "Архивов", "Олег", "archived@company.ru", annual_vacation_days=28)

    # Начисления и корректировки
    assert (
        await client.post(f"/api/v1/employees/{e_ivanov['id']}/vacation-balance/accruals", json={"year": 2027})
    ).status_code == 201
    assert (
        await client.post(f"/api/v1/employees/{e_ivanov['id']}/vacation-balance/accruals", json={"year": 2026})
    ).status_code == 201
    assert (
        await client.post(
            f"/api/v1/employees/{e_ivanov['id']}/vacation-balance/adjustments",
            json={"days_delta": -3, "comment": "Корректировка"},
        )
    ).status_code == 201
    # Для e_archived начисляем до архивации, у e_alekseev только ручная корректировка (0 начисленных лет)
    assert (
        await client.post(f"/api/v1/employees/{e_archived['id']}/vacation-balance/accruals", json={"year": 2026})
    ).status_code == 201
    assert (
        await client.post(
            f"/api/v1/employees/{e_alekseev['id']}/vacation-balance/adjustments",
            json={"days_delta": 5, "comment": "Стартовый остаток"},
        )
    ).status_code == 201
    assert (await client.delete(f"/api/v1/employees/{e_archived['id']}")).status_code == 204

    # По умолчанию status=active, сортировка по ФИО
    active_list = await client.get("/api/v1/vacation-balances")
    assert active_list.status_code == 200
    assert active_list.json() == {
        "items": [
            {
                "employee_id": e_alekseev["id"],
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
                "employee_id": e_ivanov["id"],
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

    # status=archived и status=all
    archived_list = await client.get("/api/v1/vacation-balances", params={"status": "archived"})
    assert archived_list.status_code == 200
    assert archived_list.json()["total"] == 1
    assert archived_list.json()["items"][0]["employee_id"] == e_archived["id"]
    assert archived_list.json()["items"][0]["total_balance"] == 28

    all_list = await client.get("/api/v1/vacation-balances", params={"status": "all", "limit": 1, "offset": 1})
    assert all_list.status_code == 200
    assert all_list.json()["total"] == 3
    assert [item["employee_id"] for item in all_list.json()["items"]] == [e_archived["id"]]

    # Поиск q по полному ФИО / email / отчеству
    search_res = await client.get("/api/v1/vacation-balances", params={"q": "  сергеевич  "})
    assert search_res.status_code == 200
    assert [item["employee_id"] for item in search_res.json()["items"]] == [e_alekseev["id"]]

    # Невалидные параметры -> 422
    for bad_params in ({"limit": 0}, {"limit": 201}, {"offset": -1}, {"status": "bad"}):
        assert (await client.get("/api/v1/vacation-balances", params=bad_params)).status_code == 422


async def test_concurrent_adjustments_and_accruals_and_openapi_tags(client: AsyncClient) -> None:
    """Параллельные корректировки и начисления сериализуются блокировкой строки сотрудника; тег OpenAPI корректен."""
    openapi_res = await client.get("/openapi.json")
    assert openapi_res.status_code == 200
    paths = openapi_res.json()["paths"]
    assert paths["/api/v1/vacation-balances"]["get"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/vacation-balances/accrue-year"]["post"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance"]["get"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance/entries"]["get"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance/adjustments"]["post"]["tags"] == ["vacation-balances"]
    assert paths["/api/v1/employees/{employee_id}/vacation-balance/accruals"]["post"]["tags"] == ["vacation-balances"]

    emp = await _create_employee(client, "Гонкин", "Тест", "race@company.ru", annual_vacation_days=28)

    # Два параллельных точечных начисления за один и тот же год -> одно 201, второе 409
    accrual_results = await asyncio.gather(
        client.post(f"/api/v1/employees/{emp['id']}/vacation-balance/accruals", json={"year": 2026}),
        client.post(f"/api/v1/employees/{emp['id']}/vacation-balance/accruals", json={"year": 2026}),
    )
    assert sorted(res.status_code for res in accrual_results) == [201, 409]

    # Оставляем 10 дней на балансе и запускаем два параллельных списания по -6 дней
    assert (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": -18, "comment": "Подготовка баланса 10"},
        )
    ).status_code == 201

    adj_results = await asyncio.gather(
        client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": -6, "comment": "Списание А"},
        ),
        client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": -6, "comment": "Списание Б"},
        ),
    )
    assert sorted(res.status_code for res in adj_results) == [201, 409]

    summary = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")
    assert summary.status_code == 200
    assert summary.json()["available_balance"] == 4

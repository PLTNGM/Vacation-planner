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


async def test_approve_vacation_request_deducts_balance_and_updates_used_days(client: AsyncClient) -> None:
    """POST /approve переводит pending-заявку в approved, списывает дни в журнал и сохраняет available_balance."""
    emp = await _create_employee(client, "Иванов", "Иван", "ivanov_app@company.ru", annual_vacation_days=28)
    reviewer = await _create_employee(
        client,
        "Руководителев",
        "Пётр",
        "boss_app@company.ru",
        middle_name="Сергеевич",
    )
    await _accrue_year(client, emp["id"], 2026)

    req_res = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": emp["id"],
            "start_date": "2026-07-06",
            "end_date": "2026-07-12",
            "comment": "Июльский отпуск",
        },
    )
    assert req_res.status_code == 201, req_res.text
    req = req_res.json()
    assert req["vacation_days"] == 7

    approve_res = await client.post(
        f"/api/v1/vacation-requests/{req['id']}/approve",
        json={"reviewer_id": reviewer["id"], "comment": "  Согласовано  "},
    )
    assert approve_res.status_code == 200, approve_res.text
    approved = approve_res.json()
    assert approved["id"] == req["id"]
    assert approved["status"] == "approved"
    assert approved["reviewer_id"] == reviewer["id"]
    assert approved["reviewer_full_name"] == "Руководителев Пётр Сергеевич"
    assert approved["reviewed_at"] is not None
    assert approved["decision_comment"] == "Согласовано"

    detail_res = await client.get(f"/api/v1/vacation-requests/{req['id']}")
    assert detail_res.status_code == 200
    assert detail_res.json() == approved

    # Пересечение с approved-заявкой запрещено (409), а фильтр status=approved находит её
    overlap_approved = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2026-07-10", "end_date": "2026-07-14"},
    )
    assert overlap_approved.status_code == 409
    approved_list = await client.get("/api/v1/vacation-requests", params={"status": "approved"})
    assert approved_list.status_code == 200
    assert [item["id"] for item in approved_list.json()["items"]] == [req["id"]]

    balance_res = await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")
    assert balance_res.status_code == 200
    assert balance_res.json() == {
        "employee_id": emp["id"],
        "employee_full_name": "Иванов Иван",
        "is_active": True,
        "annual_vacation_days": 28,
        "total_balance": 21,
        "reserved_days": 0,
        "available_balance": 21,
        "used_days": 7,
        "accrued_years": [2026],
    }

    list_bal_res = await client.get("/api/v1/vacation-balances", params={"q": "ivanov_app@company.ru"})
    assert list_bal_res.status_code == 200
    assert list_bal_res.json()["items"][0]["used_days"] == 7
    assert list_bal_res.json()["items"][0]["available_balance"] == 21

    entries_res = await client.get(
        f"/api/v1/employees/{emp['id']}/vacation-balance/entries",
        params={"entry_type": "vacation_deduction"},
    )
    assert entries_res.status_code == 200
    entries_body = entries_res.json()
    assert entries_body["total"] == 1
    deduction = entries_body["items"][0]
    assert deduction["employee_id"] == emp["id"]
    assert deduction["entry_type"] == "vacation_deduction"
    assert deduction["days_delta"] == -7
    assert deduction["accrual_year"] is None
    assert deduction["vacation_request_id"] == req["id"]
    assert deduction["comment"] == "Согласовано"
    assert deduction["created_by_employee_id"] == reviewer["id"]
    assert deduction["created_by_employee_full_name"] == "Руководителев Пётр Сергеевич"


async def test_approve_vacation_request_validation_optional_body_and_guards(client: AsyncClient) -> None:
    """POST /approve поддерживает пустое тело, сохраняет available_balance и отклоняет ошибки 404/409/422."""
    emp = await _create_employee(client, "Волков", "Максим", "volkov_app@company.ru", annual_vacation_days=28)
    archived_reviewer = await _create_employee(client, "Бывший", "Начальник", "old_boss@company.ru")
    assert (await client.delete(f"/api/v1/employees/{archived_reviewer['id']}")).status_code == 204
    await _accrue_year(client, emp["id"], 2026)

    req1 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-06-01", "end_date": "2026-06-07"},
        )
    ).json()
    req2 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-08-01", "end_date": "2026-08-05"},
        )
    ).json()

    # Утверждение без тела запроса (None) -> 200 OK, available_balance (16) не меняется
    no_body_res = await client.post(f"/api/v1/vacation-requests/{req1['id']}/approve")
    assert no_body_res.status_code == 200, no_body_res.text
    assert no_body_res.json()["status"] == "approved"
    assert no_body_res.json()["reviewer_id"] is None
    assert no_body_res.json()["reviewer_full_name"] is None
    assert no_body_res.json()["decision_comment"] is None
    assert no_body_res.json()["reviewed_at"] is not None

    bal = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal["total_balance"] == 21
    assert bal["reserved_days"] == 5
    assert bal["available_balance"] == 16
    assert bal["used_days"] == 7

    # Повторное утверждение уже approved-заявки -> 409 Conflict
    assert (await client.post(f"/api/v1/vacation-requests/{req1['id']}/approve", json={})).status_code == 409

    # Несуществующая заявка или ревьюер -> 404; некорректный ID пути -> 422
    assert (await client.post("/api/v1/vacation-requests/999/approve", json={})).status_code == 404
    assert (await client.post("/api/v1/vacation-requests/0/approve", json={})).status_code == 422
    assert (await client.post(f"/api/v1/vacation-requests/{req2['id']}/approve", json={"reviewer_id": 999})).status_code == 404

    # Невалидный payload и самосогласование (reviewer_id == employee_id) -> 422
    for bad_payload in (
        {"reviewer_id": 0},
        {"reviewer_id": True},
        {"comment": "x" * 501},
        {"reviewer_id": emp["id"]},
    ):
        bad_res = await client.post(f"/api/v1/vacation-requests/{req2['id']}/approve", json=bad_payload)
        assert bad_res.status_code == 422, f"Expected 422 for {bad_payload}, got {bad_res.status_code}"

    # Архивный ревьюер -> 409 Conflict
    archived_rev_res = await client.post(
        f"/api/v1/vacation-requests/{req2['id']}/approve",
        json={"reviewer_id": archived_reviewer["id"]},
    )
    assert archived_rev_res.status_code == 409

    # Пробельный комментарий нормализуется в None
    blank_comment_res = await client.post(
        f"/api/v1/vacation-requests/{req2['id']}/approve",
        json={"comment": "   "},
    )
    assert blank_comment_res.status_code == 200
    assert blank_comment_res.json()["decision_comment"] is None


async def test_reject_vacation_request_frees_reserve_and_enforces_guards(client: AsyncClient) -> None:
    """POST /reject переводит pending-заявку в rejected, освобождает резерв без записи в журнал и валидирует статусы."""
    emp = await _create_employee(client, "Соколов", "Артём", "sokolov_rej@company.ru", annual_vacation_days=14)
    reviewer = await _create_employee(client, "Директоров", "Игорь", "dir_rej@company.ru")
    archived_reviewer = await _create_employee(client, "Архивов", "Борис", "arch_rej@company.ru")
    assert (await client.delete(f"/api/v1/employees/{archived_reviewer['id']}")).status_code == 204
    await _accrue_year(client, emp["id"], 2026)

    req1 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-07-06", "end_date": "2026-07-12"},
        )
    ).json()
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["reserved_days"] == 7

    # Отклонение с ревьюером и комментарием
    rej_res = await client.post(
        f"/api/v1/vacation-requests/{req1['id']}/reject",
        json={"reviewer_id": reviewer["id"], "comment": "  Критичный релиз в июле  "},
    )
    assert rej_res.status_code == 200, rej_res.text
    rejected = rej_res.json()
    assert rejected["status"] == "rejected"
    assert rejected["reviewer_id"] == reviewer["id"]
    assert rejected["reviewer_full_name"] == "Директоров Игорь"
    assert rejected["reviewed_at"] is not None
    assert rejected["decision_comment"] == "Критичный релиз в июле"

    # Резерв освобождён, в журнале только 1 запись (annual_accrual)
    bal = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal["total_balance"] == 14
    assert bal["reserved_days"] == 0
    assert bal["available_balance"] == 14
    assert bal["used_days"] == 0
    entries = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance/entries")).json()
    assert entries["total"] == 1
    assert entries["items"][0]["entry_type"] == "annual_accrual"

    # Терминальный статус rejected запрещает повторное отклонение и утверждение -> 409
    assert (await client.post(f"/api/v1/vacation-requests/{req1['id']}/reject", json={})).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{req1['id']}/approve", json={})).status_code == 409

    # Повторная подача заявки на те же даты после reject разрешена -> 201
    recreate_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2026-07-06", "end_date": "2026-07-12"},
    )
    assert recreate_res.status_code == 201
    req2 = recreate_res.json()

    # Ошибки валидации и доступов для reject
    assert (await client.post("/api/v1/vacation-requests/999/reject")).status_code == 404
    assert (await client.post("/api/v1/vacation-requests/0/reject")).status_code == 422
    assert (await client.post(f"/api/v1/vacation-requests/{req2['id']}/reject", json={"reviewer_id": 999})).status_code == 404
    assert (
        await client.post(f"/api/v1/vacation-requests/{req2['id']}/reject", json={"reviewer_id": emp["id"]})
    ).status_code == 422
    assert (await client.post(f"/api/v1/vacation-requests/{req2['id']}/reject", json={"comment": "x" * 501})).status_code == 422
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req2['id']}/reject",
            json={"reviewer_id": archived_reviewer["id"]},
        )
    ).status_code == 409

    # Отклонение без тела запроса и невозможность отклонить approved-заявку
    assert (await client.post(f"/api/v1/vacation-requests/{req2['id']}/reject")).status_code == 200
    req3 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-09-01", "end_date": "2026-09-03"},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{req3['id']}/approve")).status_code == 200
    assert (await client.post(f"/api/v1/vacation-requests/{req3['id']}/reject")).status_code == 409


async def test_cancel_vacation_request_from_pending_and_approved_with_refund(client: AsyncClient) -> None:
    """POST /cancel отменяет pending (без журнала) и approved независимо от даты (с возвратом vacation_refund)."""
    emp = await _create_employee(client, "Орлова", "Мария", "orlova_can@company.ru", annual_vacation_days=28)
    boss = await _create_employee(client, "Начальников", "Олег", "boss_can@company.ru")
    await _accrue_year(client, emp["id"], 2026)

    # 1. Отмена pending самим сотрудником (actor_employee_id == employee_id) -> 200, резерв снят, записей возврата нет
    pending_req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-07-01", "end_date": "2026-07-05"},
        )
    ).json()
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["reserved_days"] == 5

    cancel_pending_res = await client.post(
        f"/api/v1/vacation-requests/{pending_req['id']}/cancel",
        json={"actor_employee_id": emp["id"], "comment": "  Изменились планы  "},
    )
    assert cancel_pending_res.status_code == 200, cancel_pending_res.text
    cancelled_pending = cancel_pending_res.json()
    assert cancelled_pending["status"] == "cancelled"
    assert cancelled_pending["reviewer_id"] is None
    assert cancelled_pending["reviewer_full_name"] is None
    assert cancelled_pending["reviewed_at"] is not None
    assert cancelled_pending["decision_comment"] == "Изменились планы"

    bal_after_pending_cancel = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal_after_pending_cancel["total_balance"] == 28
    assert bal_after_pending_cancel["reserved_days"] == 0
    assert bal_after_pending_cancel["available_balance"] == 28
    assert bal_after_pending_cancel["used_days"] == 0
    entries_after_pending = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance/entries")).json()
    assert entries_after_pending["total"] == 1  # только annual_accrual

    # Повторная отмена, approve или reject отменённой заявки -> 409; подача на те же даты -> 201
    assert (await client.post(f"/api/v1/vacation-requests/{pending_req['id']}/cancel")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{pending_req['id']}/approve")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{pending_req['id']}/reject")).status_code == 409
    reused_res = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp["id"], "start_date": "2026-07-01", "end_date": "2026-07-04"},
    )
    assert reused_res.status_code == 201
    # Отмена pending без тела запроса
    assert (await client.post(f"/api/v1/vacation-requests/{reused_res.json()['id']}/cancel")).status_code == 200

    # 2. Создаём и утверждаем две заявки: прошлую (2020) на 5 дней и будущую (2026) на 4 дня
    past_req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2020-05-04", "end_date": "2020-05-08"},
        )
    ).json()
    future_req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-08-10", "end_date": "2026-08-13"},
        )
    ).json()
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{past_req['id']}/approve",
            json={"reviewer_id": boss["id"], "comment": "Прошлый период"},
        )
    ).status_code == 200
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{future_req['id']}/approve",
            json={"reviewer_id": boss["id"]},
        )
    ).status_code == 200

    bal_before_refund = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal_before_refund["total_balance"] == 19
    assert bal_before_refund["available_balance"] == 19
    assert bal_before_refund["used_days"] == 9

    # Отмена прошедшей approved-заявки разрешена и создаёт vacation_refund (+5)
    cancel_past_res = await client.post(
        f"/api/v1/vacation-requests/{past_req['id']}/cancel",
        json={"actor_employee_id": boss["id"], "comment": "  Исправление исторической ошибки  "},
    )
    assert cancel_past_res.status_code == 200, cancel_past_res.text
    cancelled_past = cancel_past_res.json()
    assert cancelled_past["status"] == "cancelled"
    assert cancelled_past["reviewer_id"] == boss["id"]
    assert cancelled_past["reviewer_full_name"] == "Начальников Олег"
    assert cancelled_past["decision_comment"] == "Исправление исторической ошибки"
    assert cancelled_past["reviewed_at"] is not None
    assert (await client.get(f"/api/v1/vacation-requests/{past_req['id']}")).json() == cancelled_past

    bal_after_first_refund = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal_after_first_refund["total_balance"] == 24
    assert bal_after_first_refund["reserved_days"] == 0
    assert bal_after_first_refund["available_balance"] == 24
    assert bal_after_first_refund["used_days"] == 4

    list_bal = (await client.get("/api/v1/vacation-balances", params={"q": "orlova_can@company.ru"})).json()["items"][0]
    assert list_bal["used_days"] == 4
    assert list_bal["available_balance"] == 24

    refund_entries = (
        await client.get(
            f"/api/v1/employees/{emp['id']}/vacation-balance/entries",
            params={"entry_type": "vacation_refund"},
        )
    ).json()
    assert refund_entries["total"] == 1
    refund = refund_entries["items"][0]
    assert refund["days_delta"] == 5
    assert refund["accrual_year"] is None
    assert refund["vacation_request_id"] == past_req["id"]
    assert refund["comment"] == "Исправление исторической ошибки"
    assert refund["created_by_employee_id"] == boss["id"]
    assert refund["created_by_employee_full_name"] == "Начальников Олег"

    # Отмена второй approved-заявки самим сотрудником без комментария -> used_days = 0, даты освобождаются
    cancel_future_res = await client.post(
        f"/api/v1/vacation-requests/{future_req['id']}/cancel",
        json={"actor_employee_id": emp["id"]},
    )
    assert cancel_future_res.status_code == 200
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["used_days"] == 0
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["available_balance"] == 28
    assert (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-08-10", "end_date": "2026-08-13"},
        )
    ).status_code == 201

    # Ошибки 404 / 422 / 409 для cancel
    assert (await client.post("/api/v1/vacation-requests/999/cancel")).status_code == 404
    assert (await client.post("/api/v1/vacation-requests/0/cancel")).status_code == 422

    pending_for_errors = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-10-01", "end_date": "2026-10-03"},
        )
    ).json()
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{pending_for_errors['id']}/cancel",
            json={"actor_employee_id": 999},
        )
    ).status_code == 404
    for bad_payload in ({"actor_employee_id": 0}, {"actor_employee_id": True}, {"comment": "x" * 501}):
        assert (
            await client.post(
                f"/api/v1/vacation-requests/{pending_for_errors['id']}/cancel",
                json=bad_payload,
            )
        ).status_code == 422

    # Отмена rejected-заявки -> 409 Conflict
    assert (await client.post(f"/api/v1/vacation-requests/{pending_for_errors['id']}/reject")).status_code == 200
    assert (await client.post(f"/api/v1/vacation-requests/{pending_for_errors['id']}/cancel")).status_code == 409


async def test_archive_employee_cancels_pending_requests_preserves_approved_and_blocks_mutations(
    client: AsyncClient,
) -> None:
    """Архивация сотрудника отменяет его pending-заявки, сохраняет approved и историю, блокирует мутации (409)."""
    emp = await _create_employee(client, "Морозов", "Иван", "morozov_arch@company.ru", annual_vacation_days=28)
    boss = await _create_employee(client, "Главов", "Сергей", "boss_arch@company.ru")
    await _accrue_year(client, emp["id"], 2026)

    # Создаём 1 approved (5 дней), 1 rejected (3 дня) и 2 pending (4 + 6 дней) заявки
    approved_req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-05-04", "end_date": "2026-05-08"},
        )
    ).json()
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{approved_req['id']}/approve",
            json={"reviewer_id": boss["id"], "comment": "Утверждено до архивации"},
        )
    ).status_code == 200

    rejected_req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-06-01", "end_date": "2026-06-03"},
        )
    ).json()
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{rejected_req['id']}/reject",
            json={"reviewer_id": boss["id"], "comment": "Отклонено до архивации"},
        )
    ).status_code == 200

    pending1 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-07-06", "end_date": "2026-07-09"},
        )
    ).json()
    pending2 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-08-10", "end_date": "2026-08-15"},
        )
    ).json()

    bal_before = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal_before["total_balance"] == 23
    assert bal_before["reserved_days"] == 10
    assert bal_before["available_balance"] == 13
    assert bal_before["used_days"] == 5

    # Архивация сотрудника -> 204; повторная архивация идемпотентна -> 204
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204

    # Оба pending переведены в cancelled с системным decision_comment и reviewed_at
    for p_id in (pending1["id"], pending2["id"]):
        p_detail = (await client.get(f"/api/v1/vacation-requests/{p_id}")).json()
        assert p_detail["status"] == "cancelled"
        assert p_detail["reviewer_id"] is None
        assert p_detail["reviewed_at"] is not None
        assert isinstance(p_detail["decision_comment"], str) and p_detail["decision_comment"].strip()

    # approved и rejected сохранены без изменений
    app_after = (await client.get(f"/api/v1/vacation-requests/{approved_req['id']}")).json()
    assert app_after["status"] == "approved"
    assert app_after["decision_comment"] == "Утверждено до архивации"
    rej_after = (await client.get(f"/api/v1/vacation-requests/{rejected_req['id']}")).json()
    assert rej_after["status"] == "rejected"
    assert rej_after["decision_comment"] == "Отклонено до архивации"

    # Резерв освобождён, used_days=5 и история операций сохранены
    bal_after = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal_after["is_active"] is False
    assert bal_after["total_balance"] == 23
    assert bal_after["reserved_days"] == 0
    assert bal_after["available_balance"] == 23
    assert bal_after["used_days"] == 5
    entries_after = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance/entries")).json()
    assert entries_after["total"] == 2  # annual_accrual + vacation_deduction

    # Для архивного сотрудника операции с заявками и балансом блокируются с 409
    assert (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-09-01", "end_date": "2026-09-03"},
        )
    ).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{approved_req['id']}/cancel")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{pending1['id']}/approve")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{pending1['id']}/reject")).status_code == 409
    assert (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/accruals",
            json={"year": 2027},
        )
    ).status_code == 409
    assert (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": 1, "comment": "Запрещено"},
        )
    ).status_code == 409

    # Самосогласование даже для архивного автора сохраняет 422 при передаче reviewer_id == employee_id
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{pending1['id']}/approve",
            json={"reviewer_id": emp["id"]},
        )
    ).status_code == 422

    # Реактивация возвращает возможность отменить approved и подавать новые заявки, но отменённые pending не воскрешаются
    assert (await client.patch(f"/api/v1/employees/{emp['id']}", json={"is_active": True})).status_code == 200
    assert (await client.get(f"/api/v1/vacation-requests/{pending1['id']}")).json()["status"] == "cancelled"
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{approved_req['id']}/cancel",
            json={"actor_employee_id": emp["id"], "comment": "Отмена после реактивации"},
        )
    ).status_code == 200
    assert (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-07-06", "end_date": "2026-07-09"},
        )
    ).status_code == 201
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["used_days"] == 0


async def test_concurrent_lifecycle_transitions_archival_and_openapi_tags(client: AsyncClient) -> None:
    """Параллельные approve/reject/cancel и архивация сериализуются блокировкой сотрудника без гонок баланса."""
    openapi_res = await client.get("/openapi.json")
    assert openapi_res.status_code == 200
    paths = openapi_res.json()["paths"]
    for suffix in ("approve", "reject", "cancel"):
        assert paths[f"/api/v1/vacation-requests/{{request_id}}/{suffix}"]["post"]["tags"] == ["vacation-requests"]

    boss = await _create_employee(client, "Старший", "Ревьюер", "boss_race@company.ru")

    # 1. Два параллельных approve одной заявки -> [200, 409], ровно одно списание
    emp1 = await _create_employee(client, "Гонка", "Аппрув", "race_app@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp1["id"], 2026)
    r_app = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp1["id"], "start_date": "2026-07-01", "end_date": "2026-07-05"},
        )
    ).json()
    app_race = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{r_app['id']}/approve", json={"reviewer_id": boss["id"]}),
        client.post(f"/api/v1/vacation-requests/{r_app['id']}/approve", json={"reviewer_id": boss["id"]}),
    )
    assert sorted(res.status_code for res in app_race) == [200, 409]
    bal1 = (await client.get(f"/api/v1/employees/{emp1['id']}/vacation-balance")).json()
    assert bal1["used_days"] == 5
    assert bal1["available_balance"] == 23

    # 2. Параллельные approve и reject -> [200, 409], консистентный баланс и reserved_days == 0
    emp2 = await _create_employee(client, "Гонка", "Реджект", "race_rej@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp2["id"], 2026)
    r_ar = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp2["id"], "start_date": "2026-07-01", "end_date": "2026-07-05"},
        )
    ).json()
    ar_race = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{r_ar['id']}/approve", json={"reviewer_id": boss["id"]}),
        client.post(f"/api/v1/vacation-requests/{r_ar['id']}/reject", json={"reviewer_id": boss["id"]}),
    )
    assert sorted(res.status_code for res in ar_race) == [200, 409]
    bal2 = (await client.get(f"/api/v1/employees/{emp2['id']}/vacation-balance")).json()
    assert bal2["reserved_days"] == 0
    assert bal2["available_balance"] in (23, 28)
    assert bal2["total_balance"] + bal2["used_days"] == 28

    # 3. Параллельные approve и cancel pending-заявки -> итоговый статус cancelled, баланс полностью сохранён
    emp3 = await _create_employee(client, "Гонка", "Отмена", "race_ac@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp3["id"], 2026)
    r_ac = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp3["id"], "start_date": "2026-07-01", "end_date": "2026-07-05"},
        )
    ).json()
    res_app, res_can = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{r_ac['id']}/approve", json={"reviewer_id": boss["id"]}),
        client.post(f"/api/v1/vacation-requests/{r_ac['id']}/cancel", json={"actor_employee_id": emp3["id"]}),
    )
    assert res_app.status_code in (200, 409)
    assert res_can.status_code == 200
    assert (await client.get(f"/api/v1/vacation-requests/{r_ac['id']}")).json()["status"] == "cancelled"
    bal3 = (await client.get(f"/api/v1/employees/{emp3['id']}/vacation-balance")).json()
    assert bal3["total_balance"] == 28
    assert bal3["reserved_days"] == 0
    assert bal3["available_balance"] == 28
    assert bal3["used_days"] == 0

    # 4. Два параллельных cancel одной approved-заявки -> [200, 409], ровно один возврат
    r_cc = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp3["id"], "start_date": "2026-08-01", "end_date": "2026-08-04"},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{r_cc['id']}/approve")).status_code == 200
    cc_race = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{r_cc['id']}/cancel"),
        client.post(f"/api/v1/vacation-requests/{r_cc['id']}/cancel"),
    )
    assert sorted(res.status_code for res in cc_race) == [200, 409]
    bal3_after = (await client.get(f"/api/v1/employees/{emp3['id']}/vacation-balance")).json()
    assert bal3_after["total_balance"] == 28
    assert bal3_after["used_days"] == 0

    # 5. Параллельные создание заявки и архивация сотрудника -> резерв не зависает
    emp4 = await _create_employee(client, "Гонка", "Архив", "race_arch@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp4["id"], 2026)
    res_create, res_del = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp4["id"], "start_date": "2026-09-01", "end_date": "2026-09-05"},
        ),
        client.delete(f"/api/v1/employees/{emp4['id']}"),
    )
    assert res_del.status_code == 204
    assert res_create.status_code in (201, 409)
    if res_create.status_code == 201:
        assert (await client.get(f"/api/v1/vacation-requests/{res_create.json()['id']}")).json()["status"] == "cancelled"
    bal4 = (await client.get(f"/api/v1/employees/{emp4['id']}/vacation-balance")).json()
    assert bal4["is_active"] is False
    assert bal4["reserved_days"] == 0

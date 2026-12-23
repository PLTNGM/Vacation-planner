import asyncio

from httpx import AsyncClient

from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    approve_vacation_request,
    cancel_vacation_request,
    create_employee,
    create_vacation_request,
    get_vacation_balance,
    get_vacation_request,
    reject_vacation_request,
)


async def test_vacation_request_lifecycle_openapi_tags(client: AsyncClient) -> None:
    """Эндпоинты согласования и отмены заявок помечены тегом vacation-requests в OpenAPI."""
    openapi_response = await client.get("/openapi.json")
    assert openapi_response.status_code == 200
    paths = openapi_response.json()["paths"]
    for suffix in ("approve", "reject", "cancel"):
        assert paths[f"/api/v1/vacation-requests/{{request_id}}/{suffix}"]["post"]["tags"] == ["vacation-requests"]


async def test_approve_vacation_request_deducts_balance_and_blocks_overlap(client: AsyncClient) -> None:
    """POST /approve переводит pending-заявку в approved, списывает дни в журнал и блокирует пересечение."""
    employee = await create_employee(client, "Иванов", "Иван", "ivanov_app@company.ru", annual_vacation_days=28)
    reviewer = await create_employee(
        client,
        "Руководителев",
        "Пётр",
        "boss_app@company.ru",
        middle_name="Сергеевич",
    )
    await accrue_year(client, employee["id"], 2026)

    pending_request = await create_vacation_request(
        client,
        employee["id"],
        "2026-07-06",
        "2026-07-12",
        comment="Июльский отпуск",
    )
    assert pending_request["total_vacation_days"] == 7

    approved = await approve_vacation_request(
        client,
        pending_request["id"],
        reviewer_id=reviewer["id"],
        comment="  Согласовано  ",
    )
    assert approved["id"] == pending_request["id"]
    assert approved["status"] == "approved"
    assert approved["reviewer_id"] == reviewer["id"]
    assert approved["reviewer_full_name"] == "Руководителев Пётр Сергеевич"
    assert approved["reviewed_at"] is not None
    assert approved["decision_comment"] == "Согласовано"

    assert await get_vacation_request(client, pending_request["id"]) == approved

    overlap_draft = await create_vacation_request(client, employee["id"], "2026-07-10", "2026-07-14", submit=False)
    overlap_attempt = await client.post(f"/api/v1/vacation-requests/{overlap_draft['id']}/submit")
    assert overlap_attempt.status_code == 409

    approved_list = await client.get("/api/v1/vacation-requests", params={"status": "approved"})
    assert approved_list.status_code == 200
    assert [item["id"] for item in approved_list.json()["items"]] == [pending_request["id"]]

    assert await get_vacation_balance(client, employee["id"]) == {
        "employee_id": employee["id"],
        "employee_full_name": "Иванов Иван",
        "is_active": True,
        "annual_vacation_days": 28,
        "total_balance": 21,
        "reserved_days": 0,
        "available_balance": 21,
        "used_days": 7,
        "accrued_years": [2026],
    }

    list_balance = await client.get("/api/v1/vacation-balances", params={"q": "ivanov_app@company.ru"})
    assert list_balance.status_code == 200
    assert list_balance.json()["items"][0]["used_days"] == 7
    assert list_balance.json()["items"][0]["available_balance"] == 21

    entries_response = await client.get(
        f"/api/v1/employees/{employee['id']}/vacation-balance/entries",
        params={"entry_type": "vacation_deduction"},
    )
    assert entries_response.status_code == 200
    entries_body = entries_response.json()
    assert entries_body["total"] == 1
    deduction = entries_body["items"][0]
    assert deduction["employee_id"] == employee["id"]
    assert deduction["entry_type"] == "vacation_deduction"
    assert deduction["days_delta"] == -7
    assert deduction["accrual_year"] is None
    assert deduction["vacation_request_id"] == pending_request["id"]
    assert deduction["comment"] == "Согласовано"
    assert deduction["created_by_employee_id"] == reviewer["id"]
    assert deduction["created_by_employee_full_name"] == "Руководителев Пётр Сергеевич"


async def test_approve_vacation_request_supports_empty_body_and_preserves_available_balance(
    client: AsyncClient,
) -> None:
    """POST /approve работает без тела запроса, нормализует пробельный комментарий и не меняет available_balance."""
    employee = await create_employee(client, "Волков", "Максим", "volkov_app_empty@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    first_request = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-07")
    second_request = await create_vacation_request(client, employee["id"], "2026-08-01", "2026-08-05")

    empty_body_response = await client.post(f"/api/v1/vacation-requests/{first_request['id']}/approve")
    assert empty_body_response.status_code == 200, empty_body_response.text
    approved_first = empty_body_response.json()
    assert approved_first["status"] == "approved"
    assert approved_first["reviewer_id"] is None
    assert approved_first["reviewer_full_name"] is None
    assert approved_first["decision_comment"] is None
    assert approved_first["reviewed_at"] is not None

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["total_balance"] == 21
    assert balance["reserved_days"] == 5
    assert balance["available_balance"] == 16
    assert balance["used_days"] == 7

    blank_comment = await approve_vacation_request(client, second_request["id"], comment="   ")
    assert blank_comment["decision_comment"] is None


async def test_approve_vacation_request_rejects_invalid_inputs_self_review_and_archived_reviewer(
    client: AsyncClient,
) -> None:
    """POST /approve отклоняет повторное утверждение (409), самосогласование (422), архивного ревьюера (409) и 404."""
    employee = await create_employee(client, "Волков", "Максим", "volkov_app_guard@company.ru", annual_vacation_days=28)
    archived_reviewer = await create_employee(client, "Бывший", "Начальник", "old_boss@company.ru")
    assert (await client.delete(f"/api/v1/employees/{archived_reviewer['id']}")).status_code == 204
    await accrue_year(client, employee["id"], 2026)

    approved_request = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-07")
    await approve_vacation_request(client, approved_request["id"])
    assert (await client.post(f"/api/v1/vacation-requests/{approved_request['id']}/approve", json={})).status_code == 409

    pending_request = await create_vacation_request(client, employee["id"], "2026-08-01", "2026-08-05")

    assert (await client.post("/api/v1/vacation-requests/999/approve", json={})).status_code == 404
    assert (await client.post("/api/v1/vacation-requests/0/approve", json={})).status_code == 422
    assert (
        await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/approve", json={"reviewer_id": 999})
    ).status_code == 404

    for bad_payload in (
        {"reviewer_id": 0},
        {"reviewer_id": True},
        {"comment": "x" * 801},
        {"reviewer_id": employee["id"]},
    ):
        bad_response = await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/approve", json=bad_payload)
        assert bad_response.status_code == 422, f"Expected 422 for {bad_payload}, got {bad_response.status_code}"

    archived_reviewer_response = await client.post(
        f"/api/v1/vacation-requests/{pending_request['id']}/approve",
        json={"reviewer_id": archived_reviewer["id"]},
    )
    assert archived_reviewer_response.status_code == 409


async def test_reject_vacation_request_frees_reserve_without_ledger_entry_and_allows_recreation(
    client: AsyncClient,
) -> None:
    """POST /reject переводит pending-заявку в rejected, освобождает резерв без записи в журнал и открывает даты."""
    employee = await create_employee(client, "Соколов", "Артём", "sokolov_rej@company.ru", annual_vacation_days=14)
    reviewer = await create_employee(client, "Директоров", "Игорь", "dir_rej@company.ru")
    await accrue_year(client, employee["id"], 2026)

    pending_request = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-12")
    assert (await get_vacation_balance(client, employee["id"]))["reserved_days"] == 7

    rejected = await reject_vacation_request(
        client,
        pending_request["id"],
        reviewer_id=reviewer["id"],
        comment="  Критичный релиз в июле  ",
    )
    assert rejected["status"] == "rejected"
    assert rejected["reviewer_id"] == reviewer["id"]
    assert rejected["reviewer_full_name"] == "Директоров Игорь"
    assert rejected["reviewed_at"] is not None
    assert rejected["decision_comment"] == "Критичный релиз в июле"

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["total_balance"] == 14
    assert balance["reserved_days"] == 0
    assert balance["available_balance"] == 14
    assert balance["used_days"] == 0

    entries = (await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries")).json()
    assert entries["total"] == 1
    assert entries["items"][0]["entry_type"] == "annual_accrual"

    recreated = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-12")
    assert recreated["status"] == "pending"

    empty_body_reject = await client.post(f"/api/v1/vacation-requests/{recreated['id']}/reject")
    assert empty_body_reject.status_code == 200
    assert empty_body_reject.json()["status"] == "rejected"


async def test_reject_vacation_request_enforces_status_and_reviewer_guards(client: AsyncClient) -> None:
    """POST /reject отклоняет не-pending статусы (409), самосогласование (422), архивного ревьюера (409) и 404."""
    employee = await create_employee(client, "Соколов", "Артём", "sokolov_rej_guard@company.ru", annual_vacation_days=14)
    archived_reviewer = await create_employee(client, "Архивов", "Борис", "arch_rej@company.ru")
    assert (await client.delete(f"/api/v1/employees/{archived_reviewer['id']}")).status_code == 204
    await accrue_year(client, employee["id"], 2026)

    rejected_request = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-12")
    await reject_vacation_request(client, rejected_request["id"])
    assert (await client.post(f"/api/v1/vacation-requests/{rejected_request['id']}/reject", json={})).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{rejected_request['id']}/approve", json={})).status_code == 409

    approved_request = await create_vacation_request(client, employee["id"], "2026-09-01", "2026-09-03")
    await approve_vacation_request(client, approved_request["id"])
    assert (await client.post(f"/api/v1/vacation-requests/{approved_request['id']}/reject")).status_code == 409

    pending_request = await create_vacation_request(client, employee["id"], "2026-10-01", "2026-10-03")
    assert (await client.post("/api/v1/vacation-requests/999/reject")).status_code == 404
    assert (await client.post("/api/v1/vacation-requests/0/reject")).status_code == 422
    assert (
        await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/reject", json={"reviewer_id": 999})
    ).status_code == 404
    assert (
        await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/reject", json={"reviewer_id": employee["id"]})
    ).status_code == 422
    assert (
        await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/reject", json={"comment": "x" * 801})
    ).status_code == 422
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{pending_request['id']}/reject",
            json={"reviewer_id": archived_reviewer["id"]},
        )
    ).status_code == 409


async def test_cancel_pending_vacation_request_frees_reserve_without_ledger_entry(client: AsyncClient) -> None:
    """POST /cancel отменяет pending-заявку (включая самого сотрудника и пустое тело) без записи в журнал."""
    employee = await create_employee(client, "Орлова", "Мария", "orlova_can_p@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    pending_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-05")
    assert (await get_vacation_balance(client, employee["id"]))["reserved_days"] == 5

    cancelled = await cancel_vacation_request(
        client,
        pending_request["id"],
        actor_employee_id=employee["id"],
        comment="  Изменились планы  ",
    )
    assert cancelled["status"] == "cancelled"
    assert cancelled["reviewer_id"] is None
    assert cancelled["reviewer_full_name"] is None
    assert cancelled["reviewed_at"] is not None
    assert cancelled["decision_comment"] == "Изменились планы"

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["total_balance"] == 28
    assert balance["reserved_days"] == 0
    assert balance["available_balance"] == 28
    assert balance["used_days"] == 0

    entries = (await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries")).json()
    assert entries["total"] == 1

    reused_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-04")
    empty_cancel = await client.post(f"/api/v1/vacation-requests/{reused_request['id']}/cancel")
    assert empty_cancel.status_code == 200
    assert empty_cancel.json()["status"] == "cancelled"


async def test_cancel_approved_vacation_request_refunds_balance_including_past_dates(client: AsyncClient) -> None:
    """POST /cancel отменяет approved-заявку (включая прошедшие даты) с возвратом дней vacation_refund в журнал."""
    employee = await create_employee(client, "Орлова", "Мария", "orlova_can_a@company.ru", annual_vacation_days=28)
    boss = await create_employee(client, "Начальников", "Олег", "boss_can@company.ru")
    await accrue_year(client, employee["id"], 2026)

    past_request = await create_vacation_request(client, employee["id"], "2020-05-04", "2020-05-08")
    future_request = await create_vacation_request(client, employee["id"], "2026-08-10", "2026-08-13")
    await approve_vacation_request(client, past_request["id"], reviewer_id=boss["id"], comment="Прошлый период")
    await approve_vacation_request(client, future_request["id"], reviewer_id=boss["id"])

    balance_before = await get_vacation_balance(client, employee["id"])
    assert balance_before["total_balance"] == 19
    assert balance_before["available_balance"] == 19
    assert balance_before["used_days"] == 9

    cancelled_past = await cancel_vacation_request(
        client,
        past_request["id"],
        actor_employee_id=boss["id"],
        comment="  Исправление исторической ошибки  ",
    )
    assert cancelled_past["status"] == "cancelled"
    assert cancelled_past["reviewer_id"] == boss["id"]
    assert cancelled_past["reviewer_full_name"] == "Начальников Олег"
    assert cancelled_past["decision_comment"] == "Исправление исторической ошибки"
    assert cancelled_past["reviewed_at"] is not None
    assert await get_vacation_request(client, past_request["id"]) == cancelled_past

    balance_after_first = await get_vacation_balance(client, employee["id"])
    assert balance_after_first["total_balance"] == 24
    assert balance_after_first["reserved_days"] == 0
    assert balance_after_first["available_balance"] == 24
    assert balance_after_first["used_days"] == 4

    list_balance = (await client.get("/api/v1/vacation-balances", params={"q": "orlova_can_a@company.ru"})).json()["items"][0]
    assert list_balance["used_days"] == 4
    assert list_balance["available_balance"] == 24

    refund_entries = (
        await client.get(
            f"/api/v1/employees/{employee['id']}/vacation-balance/entries",
            params={"entry_type": "vacation_refund"},
        )
    ).json()
    assert refund_entries["total"] == 1
    refund = refund_entries["items"][0]
    assert refund["days_delta"] == 5
    assert refund["accrual_year"] is None
    assert refund["vacation_request_id"] == past_request["id"]
    assert refund["comment"] == "Исправление исторической ошибки"
    assert refund["created_by_employee_id"] == boss["id"]
    assert refund["created_by_employee_full_name"] == "Начальников Олег"

    await cancel_vacation_request(
        client,
        future_request["id"],
        actor_employee_id=employee["id"],
        comment="Отмена второго отпуска",
    )
    balance_after_second = await get_vacation_balance(client, employee["id"])
    assert balance_after_second["used_days"] == 0
    assert balance_after_second["available_balance"] == 28

    recreated = await create_vacation_request(client, employee["id"], "2026-08-10", "2026-08-13")
    assert recreated["status"] == "pending"


async def test_cancel_vacation_request_enforces_guards_and_reports_missing_actor(client: AsyncClient) -> None:
    """POST /cancel отклоняет терминальные статусы (409), 404 (с текстом про инициатора отмены) и 422."""
    employee = await create_employee(client, "Орлова", "Мария", "orlova_can_guard@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    assert (await client.post("/api/v1/vacation-requests/999/cancel")).status_code == 404
    assert (await client.post("/api/v1/vacation-requests/0/cancel")).status_code == 422

    pending_request = await create_vacation_request(client, employee["id"], "2026-10-01", "2026-10-03")
    missing_actor = await client.post(
        f"/api/v1/vacation-requests/{pending_request['id']}/cancel",
        json={"actor_employee_id": 999},
    )
    assert missing_actor.status_code == 404
    assert "Инициатор отмены" in missing_actor.json()["detail"]

    for bad_payload in ({"actor_employee_id": 0}, {"actor_employee_id": True}, {"comment": "x" * 801}):
        assert (
            await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/cancel", json=bad_payload)
        ).status_code == 422

    await cancel_vacation_request(client, pending_request["id"])
    assert (await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/cancel")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/approve")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{pending_request['id']}/reject")).status_code == 409

    rejected_request = await create_vacation_request(client, employee["id"], "2026-11-01", "2026-11-03")
    await reject_vacation_request(client, rejected_request["id"])
    assert (await client.post(f"/api/v1/vacation-requests/{rejected_request['id']}/cancel")).status_code == 409


async def test_archive_employee_via_delete_cancels_pending_and_preserves_approved(client: AsyncClient) -> None:
    """DELETE /employees/{id} отменяет pending-заявки, сохраняет approved/историю и блокирует мутации (409)."""
    employee = await create_employee(client, "Морозов", "Иван", "morozov_arch@company.ru", annual_vacation_days=28)
    boss = await create_employee(client, "Главов", "Сергей", "boss_arch@company.ru")
    await accrue_year(client, employee["id"], 2026)

    approved_request = await create_vacation_request(client, employee["id"], "2026-05-04", "2026-05-08")
    await approve_vacation_request(
        client,
        approved_request["id"],
        reviewer_id=boss["id"],
        comment="Утверждено до архивации",
    )

    rejected_request = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-03")
    await reject_vacation_request(
        client,
        rejected_request["id"],
        reviewer_id=boss["id"],
        comment="Отклонено до архивации",
    )

    first_pending = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-09")
    second_pending = await create_vacation_request(client, employee["id"], "2026-08-10", "2026-08-15")

    balance_before = await get_vacation_balance(client, employee["id"])
    assert balance_before["total_balance"] == 23
    assert balance_before["reserved_days"] == 10
    assert balance_before["available_balance"] == 13
    assert balance_before["used_days"] == 5

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204

    for pending_id in (first_pending["id"], second_pending["id"]):
        pending_detail = await get_vacation_request(client, pending_id)
        assert pending_detail["status"] == "cancelled"
        assert pending_detail["reviewer_id"] is None
        assert pending_detail["reviewed_at"] is not None
        assert isinstance(pending_detail["decision_comment"], str) and pending_detail["decision_comment"].strip()

    approved_after = await get_vacation_request(client, approved_request["id"])
    assert approved_after["status"] == "approved"
    assert approved_after["decision_comment"] == "Утверждено до архивации"
    rejected_after = await get_vacation_request(client, rejected_request["id"])
    assert rejected_after["status"] == "rejected"
    assert rejected_after["decision_comment"] == "Отклонено до архивации"

    balance_after = await get_vacation_balance(client, employee["id"])
    assert balance_after["is_active"] is False
    assert balance_after["total_balance"] == 23
    assert balance_after["reserved_days"] == 0
    assert balance_after["available_balance"] == 23
    assert balance_after["used_days"] == 5

    entries_after = (await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries")).json()
    assert entries_after["total"] == 2

    assert (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "periods": [{"start_date": "2026-09-01", "end_date": "2026-09-03"}]},
        )
    ).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{approved_request['id']}/cancel")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{first_pending['id']}/approve")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{first_pending['id']}/reject")).status_code == 409
    assert (
        await client.post(f"/api/v1/employees/{employee['id']}/vacation-balance/accruals", json={"year": 2027})
    ).status_code == 409
    assert (
        await client.post(
            f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
            json={"days_delta": 1, "comment": "Запрещено"},
        )
    ).status_code == 409
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{first_pending['id']}/approve",
            json={"reviewer_id": employee["id"]},
        )
    ).status_code == 422


async def test_repeated_delete_employee_is_idempotent_and_preserves_state(client: AsyncClient) -> None:
    """Повторный DELETE /employees/{id} (в том числе после деактивации) идемпотентно возвращает 204 без висячего резерва."""
    employee = await create_employee(client, "Повторов", "Олег", "repeat_delete@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    approved_request = await create_vacation_request(client, employee["id"], "2026-05-04", "2026-05-08")
    await approve_vacation_request(client, approved_request["id"])
    pending_request = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-09")

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204

    assert (await get_vacation_request(client, pending_request["id"]))["status"] == "cancelled"
    assert (await get_vacation_request(client, approved_request["id"]))["status"] == "approved"
    balance = await get_vacation_balance(client, employee["id"])
    assert balance["is_active"] is False
    assert balance["reserved_days"] == 0
    assert balance["used_days"] == 5


async def test_deactivate_employee_via_patch_cancels_pending_and_preserves_approved(client: AsyncClient) -> None:
    """PATCH /employees/{id} с is_active=false отменяет pending-заявки, освобождает резерв и сохраняет approved."""
    employee = await create_employee(client, "Семёнов", "Павел", "semenov_patch_arch@company.ru", annual_vacation_days=28)
    reviewer = await create_employee(client, "Контролёров", "Иван", "boss_patch_arch@company.ru")
    await accrue_year(client, employee["id"], 2026)

    approved_request = await create_vacation_request(client, employee["id"], "2026-05-04", "2026-05-08")
    await approve_vacation_request(
        client,
        approved_request["id"],
        reviewer_id=reviewer["id"],
        comment="Утверждено до деактивации",
    )

    first_pending = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-09")
    second_pending = await create_vacation_request(client, employee["id"], "2026-08-10", "2026-08-15")

    deactivate_response = await client.patch(f"/api/v1/employees/{employee['id']}", json={"is_active": False})
    assert deactivate_response.status_code == 200
    assert deactivate_response.json()["is_active"] is False

    for pending_id in (first_pending["id"], second_pending["id"]):
        detail = await get_vacation_request(client, pending_id)
        assert detail["status"] == "cancelled"
        assert detail["reviewer_id"] is None
        assert detail["reviewed_at"] is not None
        assert isinstance(detail["decision_comment"], str) and detail["decision_comment"].strip()

    approved_after = await get_vacation_request(client, approved_request["id"])
    assert approved_after["status"] == "approved"
    assert approved_after["decision_comment"] == "Утверждено до деактивации"

    balance_after = await get_vacation_balance(client, employee["id"])
    assert balance_after["is_active"] is False
    assert balance_after["total_balance"] == 23
    assert balance_after["reserved_days"] == 0
    assert balance_after["available_balance"] == 23
    assert balance_after["used_days"] == 5

    entries_after = (await client.get(f"/api/v1/employees/{employee['id']}/vacation-balance/entries")).json()
    assert entries_after["total"] == 2

    assert (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "periods": [{"start_date": "2026-09-01", "end_date": "2026-09-03"}]},
        )
    ).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{approved_request['id']}/cancel")).status_code == 409
    assert (await client.post(f"/api/v1/vacation-requests/{first_pending['id']}/approve")).status_code == 409
    assert (await client.patch(f"/api/v1/vacation-requests/{first_pending['id']}", json={"comment": "Нет"})).status_code == 409
    assert (
        await client.post(f"/api/v1/employees/{employee['id']}/vacation-balance/accruals", json={"year": 2027})
    ).status_code == 409
    assert (
        await client.post(
            f"/api/v1/employees/{employee['id']}/vacation-balance/adjustments",
            json={"days_delta": 1, "comment": "Запрещено"},
        )
    ).status_code == 409
    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204


async def test_deactivate_via_patch_email_conflict_rolls_back_pending_cancellation(client: AsyncClient) -> None:
    """Конфликт email (409) при PATCH с is_active=false не отменяет pending-заявки и сохраняет резерв."""
    other_employee = await create_employee(client, "Занятов", "Олег", "taken@company.ru")
    employee = await create_employee(client, "Свободов", "Иван", "free@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    pending_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-05")

    conflict_response = await client.patch(
        f"/api/v1/employees/{employee['id']}",
        json={"is_active": False, "email": other_employee["email"]},
    )
    assert conflict_response.status_code == 409

    detail = await get_vacation_request(client, pending_request["id"])
    assert detail["status"] == "pending"
    balance = await get_vacation_balance(client, employee["id"])
    assert balance["is_active"] is True
    assert balance["reserved_days"] == 5


async def test_reactivate_employee_allows_new_mutations_without_restoring_cancelled_requests(
    client: AsyncClient,
) -> None:
    """Реактивация сотрудника разрешает отмену approved и подачу новых заявок, не воскрешая отменённые."""
    employee = await create_employee(client, "Морозов", "Иван", "morozov_react@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    approved_request = await create_vacation_request(client, employee["id"], "2026-05-04", "2026-05-08")
    await approve_vacation_request(client, approved_request["id"])
    auto_cancelled_request = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-09")

    assert (await client.delete(f"/api/v1/employees/{employee['id']}")).status_code == 204
    assert (await client.patch(f"/api/v1/employees/{employee['id']}", json={"is_active": True})).status_code == 200

    assert (await get_vacation_request(client, auto_cancelled_request["id"]))["status"] == "cancelled"
    await cancel_vacation_request(
        client,
        approved_request["id"],
        actor_employee_id=employee["id"],
        comment="Отмена после реактивации",
    )
    reopened_request = await create_vacation_request(client, employee["id"], "2026-07-06", "2026-07-09")
    assert reopened_request["status"] == "pending"
    assert (await get_vacation_balance(client, employee["id"]))["used_days"] == 0


async def test_concurrent_approve_allows_single_deduction(client: AsyncClient) -> None:
    """Два параллельных POST /approve одной заявки приводят ровно к одному списанию (200 и 409)."""
    boss = await create_employee(client, "Старший", "Ревьюер", "boss_race_app@company.ru")
    employee = await create_employee(client, "Гонка", "Аппрув", "race_app@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    target_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-05")

    results = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{target_request['id']}/approve", json={"reviewer_id": boss["id"]}),
        client.post(f"/api/v1/vacation-requests/{target_request['id']}/approve", json={"reviewer_id": boss["id"]}),
    )
    assert sorted(response.status_code for response in results) == [200, 409]

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["used_days"] == 5
    assert balance["available_balance"] == 23


async def test_concurrent_approve_and_reject_leave_consistent_balance(client: AsyncClient) -> None:
    """Параллельные approve и reject одной заявки дают 200 и 409 с нулевым резервом и согласованным балансом."""
    boss = await create_employee(client, "Старший", "Ревьюер", "boss_race_ar@company.ru")
    employee = await create_employee(client, "Гонка", "Реджект", "race_rej@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    target_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-05")

    results = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{target_request['id']}/approve", json={"reviewer_id": boss["id"]}),
        client.post(f"/api/v1/vacation-requests/{target_request['id']}/reject", json={"reviewer_id": boss["id"]}),
    )
    assert sorted(response.status_code for response in results) == [200, 409]

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["reserved_days"] == 0
    assert balance["available_balance"] in (23, 28)
    total_balance = balance["total_balance"]
    used_days = balance["used_days"]
    assert isinstance(total_balance, int) and isinstance(used_days, int)
    assert total_balance + used_days == 28


async def test_concurrent_approve_and_cancel_leave_cancelled_and_full_balance(client: AsyncClient) -> None:
    """Параллельные approve и cancel переводят заявку в cancelled с полностью восстановленным балансом."""
    boss = await create_employee(client, "Старший", "Ревьюер", "boss_race_ac@company.ru")
    employee = await create_employee(client, "Гонка", "Отмена", "race_ac@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    target_request = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-05")

    approve_response, cancel_response = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{target_request['id']}/approve", json={"reviewer_id": boss["id"]}),
        client.post(
            f"/api/v1/vacation-requests/{target_request['id']}/cancel",
            json={"actor_employee_id": employee["id"], "comment": "Конкурентная отмена"},
        ),
    )
    assert approve_response.status_code in (200, 409)
    assert cancel_response.status_code == 200
    assert (await get_vacation_request(client, target_request["id"]))["status"] == "cancelled"

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["total_balance"] == 28
    assert balance["reserved_days"] == 0
    assert balance["available_balance"] == 28
    assert balance["used_days"] == 0


async def test_concurrent_cancel_approved_creates_single_refund(client: AsyncClient) -> None:
    """Два параллельных POST /cancel для approved-заявки создают ровно один возврат дней (200 и 409)."""
    employee = await create_employee(client, "Гонка", "Возврат", "race_cc@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)
    approved_request = await create_vacation_request(client, employee["id"], "2026-08-01", "2026-08-04")
    await approve_vacation_request(client, approved_request["id"])

    results = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{approved_request['id']}/cancel", json={"comment": "Конкурентная отмена"}),
        client.post(f"/api/v1/vacation-requests/{approved_request['id']}/cancel", json={"comment": "Конкурентная отмена"}),
    )
    assert sorted(response.status_code for response in results) == [200, 409]

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["total_balance"] == 28
    assert balance["used_days"] == 0


async def test_concurrent_create_request_and_delete_employee_leave_zero_reserved_days(client: AsyncClient) -> None:
    """Параллельное создание заявки и архивация сотрудника через DELETE не оставляют висячего резерва."""
    employee = await create_employee(client, "Гонка", "Архив", "race_arch@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    create_response, delete_response = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "periods": [{"start_date": "2026-09-01", "end_date": "2026-09-05"}]},
        ),
        client.delete(f"/api/v1/employees/{employee['id']}"),
    )
    assert delete_response.status_code == 204
    assert create_response.status_code in (201, 409)
    if create_response.status_code == 201:
        assert (await get_vacation_request(client, create_response.json()["id"]))["status"] == "cancelled"

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["is_active"] is False
    assert balance["reserved_days"] == 0


async def test_concurrent_create_request_and_deactivate_via_patch_leave_zero_reserved_days(
    client: AsyncClient,
) -> None:
    """Параллельное создание заявки и деактивация через PATCH is_active=false не оставляют висячего резерва."""
    employee = await create_employee(client, "Гонкин", "ПатчАрхив", "race_patch_arch@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    create_response, patch_response = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": employee["id"], "periods": [{"start_date": "2026-09-01", "end_date": "2026-09-05"}]},
        ),
        client.patch(f"/api/v1/employees/{employee['id']}", json={"is_active": False}),
    )
    assert patch_response.status_code == 200
    assert create_response.status_code in (201, 409)
    if create_response.status_code == 201:
        assert (await get_vacation_request(client, create_response.json()["id"]))["status"] == "cancelled"

    balance = await get_vacation_balance(client, employee["id"])
    assert balance["is_active"] is False
    assert balance["reserved_days"] == 0

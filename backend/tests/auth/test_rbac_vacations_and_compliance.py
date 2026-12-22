from httpx import AsyncClient

from src.models.account import SystemRole
from tests.conftest import AuthClientFactory


async def test_unauthenticated_requests_return_401(anon_client: AsyncClient) -> None:
    """Все эндпоинты vacation_requests, vacation_balances и compliance без токена возвращают 401."""
    unauth_calls = (
        ("GET", "/api/v1/vacation-requests", None),
        (
            "POST",
            "/api/v1/vacation-requests",
            {"employee_id": 1, "periods": [{"start_date": "2026-07-01", "end_date": "2026-07-14"}]},
        ),
        (
            "POST",
            "/api/v1/vacation-requests/preview-collisions",
            {"employee_id": 1, "periods": [{"start_date": "2026-07-01", "end_date": "2026-07-14"}]},
        ),
        ("GET", "/api/v1/vacation-requests/1", None),
        ("PATCH", "/api/v1/vacation-requests/1", {"comment": "test"}),
        ("DELETE", "/api/v1/vacation-requests/1", None),
        ("POST", "/api/v1/vacation-requests/1/submit", None),
        ("POST", "/api/v1/vacation-requests/1/approve", None),
        ("POST", "/api/v1/vacation-requests/1/reject", None),
        ("POST", "/api/v1/vacation-requests/1/cancel", None),
        ("GET", "/api/v1/employees/1/vacation-balance", None),
        ("GET", "/api/v1/employees/1/vacation-balance/entries", None),
        ("POST", "/api/v1/employees/1/vacation-balance/accruals", {"year": 2026}),
        (
            "POST",
            "/api/v1/employees/1/vacation-balance/adjustments",
            {"days_delta": 1, "comment": "test"},
        ),
        ("POST", "/api/v1/vacation-balances/accrue-year", {"year": 2026}),
        ("GET", "/api/v1/vacation-balances", None),
        ("GET", "/api/v1/employees/1/compliance?year=2026", None),
    )

    for method, url, payload in unauth_calls:
        response = await anon_client.request(method, url, json=payload)
        assert response.status_code == 401, f"{method} {url} returned {response.status_code}: {response.text}"
        assert response.headers.get("www-authenticate") == "Bearer"


async def test_balance_and_compliance_read_rbac_and_ownership(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """employee читает только свои баланс и compliance; сводка балансов доступна только Manager+."""
    emp1_client, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, emp2_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, _ = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)

    assert emp1_acc.employee_id is not None
    assert emp2_acc.employee_id is not None

    # Свой баланс, журнал и compliance доступны employee
    assert (await emp1_client.get(f"/api/v1/employees/{emp1_acc.employee_id}/vacation-balance")).status_code == 200
    assert (await emp1_client.get(f"/api/v1/employees/{emp1_acc.employee_id}/vacation-balance/entries")).status_code == 200
    assert (
        await emp1_client.get(f"/api/v1/employees/{emp1_acc.employee_id}/compliance", params={"year": 2026})
    ).status_code == 200

    # Чужие и несуществующие employee_id для employee -> 403
    for target_id in (emp2_acc.employee_id, 999999):
        assert (await emp1_client.get(f"/api/v1/employees/{target_id}/vacation-balance")).status_code == 403
        assert (await emp1_client.get(f"/api/v1/employees/{target_id}/vacation-balance/entries")).status_code == 403
        assert (await emp1_client.get(f"/api/v1/employees/{target_id}/compliance", params={"year": 2026})).status_code == 403

    # Массовая сводка балансов запрещена для employee (403)
    assert (await emp1_client.get("/api/v1/vacation-balances")).status_code == 403

    # manager и admin видят массовую сводку и чужие балансы/compliance
    for privileged_client in (mgr_client, client):
        balances_resp = await privileged_client.get("/api/v1/vacation-balances")
        assert balances_resp.status_code == 200
        assert balances_resp.json()["total"] >= 2
        assert (await privileged_client.get(f"/api/v1/employees/{emp1_acc.employee_id}/vacation-balance")).status_code == 200
        assert (
            await privileged_client.get(f"/api/v1/employees/{emp1_acc.employee_id}/vacation-balance/entries")
        ).status_code == 200
        assert (
            await privileged_client.get(f"/api/v1/employees/{emp1_acc.employee_id}/compliance", params={"year": 2026})
        ).status_code == 200
        assert (await privileged_client.get("/api/v1/employees/999999/compliance", params={"year": 2026})).status_code == 404


async def test_balance_mutations_admin_only_and_actor_autofill(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Мутации балансов доступны только admin; created_by_employee_id автоподставляется при пропуске поля."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, mgr_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    admin_with_emp_client, admin_with_emp_acc = await auth_client_factory(
        system_role=SystemRole.ADMIN,
        create_employee=True,
    )

    assert emp_acc.employee_id is not None
    assert mgr_acc.employee_id is not None
    assert admin_with_emp_acc.employee_id is not None

    # employee и manager не могут изменять балансы -> 403
    for denied_client in (emp_client, mgr_client):
        assert (
            await denied_client.post(
                f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/accruals",
                json={"year": 2026},
            )
        ).status_code == 403
        assert (
            await denied_client.post(
                f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/adjustments",
                json={"days_delta": 2, "comment": "Запрещено"},
            )
        ).status_code == 403
        assert (
            await denied_client.post(
                "/api/v1/vacation-balances/accrue-year",
                json={"year": 2026},
            )
        ).status_code == 403

    # admin с привязанным employee_id:
    # 1) created_by_employee_id не передан -> подставляется admin_with_emp_acc.employee_id
    accrual_auto = await admin_with_emp_client.post(
        f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/accruals",
        json={"year": 2026},
    )
    assert accrual_auto.status_code == 201, accrual_auto.text
    assert accrual_auto.json()["created_by_employee_id"] == admin_with_emp_acc.employee_id

    adj_auto = await admin_with_emp_client.post(
        f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/adjustments",
        json={"days_delta": 3, "comment": "Автоподстановка"},
    )
    assert adj_auto.status_code == 201, adj_auto.text
    assert adj_auto.json()["created_by_employee_id"] == admin_with_emp_acc.employee_id

    # 2) явный null -> остаётся None
    accrual_null = await admin_with_emp_client.post(
        f"/api/v1/employees/{mgr_acc.employee_id}/vacation-balance/accruals",
        json={"year": 2026, "created_by_employee_id": None},
    )
    assert accrual_null.status_code == 201, accrual_null.text
    assert accrual_null.json()["created_by_employee_id"] is None

    adj_null = await admin_with_emp_client.post(
        f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/adjustments",
        json={"days_delta": 1, "comment": "Явный null", "created_by_employee_id": None},
    )
    assert adj_null.status_code == 201, adj_null.text
    assert adj_null.json()["created_by_employee_id"] is None

    # 3) явный другой ID -> используется переданный ID
    adj_explicit = await admin_with_emp_client.post(
        f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/adjustments",
        json={"days_delta": 1, "comment": "Явный ID", "created_by_employee_id": mgr_acc.employee_id},
    )
    assert adj_explicit.status_code == 201, adj_explicit.text
    assert adj_explicit.json()["created_by_employee_id"] == mgr_acc.employee_id

    # 4) массовое начисление: без поля -> подставляется admin_with_emp_acc.employee_id
    mass_auto = await admin_with_emp_client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2027})
    assert mass_auto.status_code == 200, mass_auto.text
    entries_2027 = await admin_with_emp_client.get(f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/entries")
    assert entries_2027.status_code == 200
    items_2027 = [item for item in entries_2027.json()["items"] if item["accrual_year"] == 2027]
    assert len(items_2027) == 1
    assert items_2027[0]["created_by_employee_id"] == admin_with_emp_acc.employee_id

    # 5) технический admin (employee_id=None) -> None по умолчанию или явный ID
    tech_mass = await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2028})
    assert tech_mass.status_code == 200, tech_mass.text
    entries_2028 = await client.get(f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/entries")
    items_2028 = [item for item in entries_2028.json()["items"] if item["accrual_year"] == 2028]
    assert len(items_2028) == 1
    assert items_2028[0]["created_by_employee_id"] is None

    tech_adj = await client.post(
        f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/adjustments",
        json={"days_delta": 2, "comment": "От имени руководителя", "created_by_employee_id": mgr_acc.employee_id},
    )
    assert tech_adj.status_code == 201, tech_adj.text
    assert tech_adj.json()["created_by_employee_id"] == mgr_acc.employee_id


async def test_vacation_requests_list_create_and_preview_ownership(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """employee создаёт/предпросматривает/фильтрует только свои заявки; manager видит все."""
    emp1_client, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    emp2_client, emp2_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, _ = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)

    assert emp1_acc.employee_id is not None
    assert emp2_acc.employee_id is not None

    assert (await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2026})).status_code == 200

    # employee может создавать и предпросматривать только для своего employee_id
    create_other = await emp1_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp2_acc.employee_id, "periods": [{"start_date": "2026-07-01", "end_date": "2026-07-07"}]},
    )
    assert create_other.status_code == 403

    preview_other = await emp1_client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": emp2_acc.employee_id, "periods": [{"start_date": "2026-07-01", "end_date": "2026-07-07"}]},
    )
    assert preview_other.status_code == 403

    create_own1 = await emp1_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp1_acc.employee_id, "periods": [{"start_date": "2026-07-01", "end_date": "2026-07-07"}]},
    )
    assert create_own1.status_code == 201, create_own1.text
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{create_own1.json()['id']}/submit")).status_code == 200

    create_own2 = await emp2_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp2_acc.employee_id, "periods": [{"start_date": "2026-08-01", "end_date": "2026-08-07"}]},
    )
    assert create_own2.status_code == 201, create_own2.text
    assert (await emp2_client.post(f"/api/v1/vacation-requests/{create_own2.json()['id']}/submit")).status_code == 200

    preview_own = await emp1_client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": emp1_acc.employee_id, "periods": [{"start_date": "2026-09-01", "end_date": "2026-09-07"}]},
    )
    assert preview_own.status_code == 200, preview_own.text

    # GET /vacation-requests: employee без фильтра видит только свои; с чужим фильтром -> 403
    list_emp1 = await emp1_client.get("/api/v1/vacation-requests")
    assert list_emp1.status_code == 200
    assert list_emp1.json()["total"] == 1
    assert [item["employee_id"] for item in list_emp1.json()["items"]] == [emp1_acc.employee_id]

    list_emp1_self = await emp1_client.get("/api/v1/vacation-requests", params={"employee_id": emp1_acc.employee_id})
    assert list_emp1_self.status_code == 200
    assert list_emp1_self.json()["total"] == 1

    list_emp1_other = await emp1_client.get("/api/v1/vacation-requests", params={"employee_id": emp2_acc.employee_id})
    assert list_emp1_other.status_code == 403

    # manager видит все отправленные заявки, может фильтровать по любому сотруднику, создавать и предпросматривать
    list_mgr = await mgr_client.get("/api/v1/vacation-requests")
    assert list_mgr.status_code == 200
    assert list_mgr.json()["total"] == 2

    list_mgr_filtered = await mgr_client.get("/api/v1/vacation-requests", params={"employee_id": emp1_acc.employee_id})
    assert list_mgr_filtered.status_code == 200
    assert list_mgr_filtered.json()["total"] == 1

    mgr_preview_emp1 = await mgr_client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": emp1_acc.employee_id, "periods": [{"start_date": "2026-10-01", "end_date": "2026-10-07"}]},
    )
    assert mgr_preview_emp1.status_code == 200

    mgr_create_emp1 = await mgr_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp1_acc.employee_id, "periods": [{"start_date": "2026-10-01", "end_date": "2026-10-07"}]},
    )
    assert mgr_create_emp1.status_code == 201


async def test_vacation_request_get_and_patch_ownership_and_404_precedence(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """GET/PATCH/DELETE заявки проверяют 404/403, приватность черновика от manager и запрет правки pending."""
    emp1_client, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    emp2_client, emp2_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, _ = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)

    assert emp1_acc.employee_id is not None
    assert emp2_acc.employee_id is not None
    assert (await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2026})).status_code == 200

    req1 = (
        await emp1_client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp1_acc.employee_id, "periods": [{"start_date": "2026-07-01", "end_date": "2026-07-07"}]},
        )
    ).json()
    req2_pending = (
        await emp2_client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp2_acc.employee_id, "periods": [{"start_date": "2026-08-01", "end_date": "2026-08-07"}]},
        )
    ).json()
    assert (await emp2_client.post(f"/api/v1/vacation-requests/{req2_pending['id']}/submit")).status_code == 200
    req2_approved = (
        await emp2_client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp2_acc.employee_id, "periods": [{"start_date": "2026-09-01", "end_date": "2026-09-07"}]},
        )
    ).json()
    assert (await emp2_client.post(f"/api/v1/vacation-requests/{req2_approved['id']}/submit")).status_code == 200
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{req2_approved['id']}/approve")).status_code == 200

    # Несуществующая заявка -> 404 (раньше 403)
    assert (await emp1_client.get("/api/v1/vacation-requests/999999")).status_code == 404
    assert (await emp1_client.patch("/api/v1/vacation-requests/999999", json={"comment": "x"})).status_code == 404

    # Свой черновик -> 200 на GET/PATCH, а manager к чужому draft -> 403
    assert (await emp1_client.get(f"/api/v1/vacation-requests/{req1['id']}")).status_code == 200
    patch_own = await emp1_client.patch(f"/api/v1/vacation-requests/{req1['id']}", json={"comment": "Обновлено"})
    assert patch_own.status_code == 200
    assert patch_own.json()["comment"] == "Обновлено"
    assert (await mgr_client.get(f"/api/v1/vacation-requests/{req1['id']}")).status_code == 403
    assert (await mgr_client.patch(f"/api/v1/vacation-requests/{req1['id']}", json={"comment": "Нет"})).status_code == 403
    assert (await mgr_client.delete(f"/api/v1/vacation-requests/{req1['id']}")).status_code == 403

    # Чужая заявка (pending, approved, и даже при невалидном null в PATCH) -> 403, не 409 и не 422
    assert (await emp1_client.get(f"/api/v1/vacation-requests/{req2_pending['id']}")).status_code == 403
    assert (
        await emp1_client.patch(f"/api/v1/vacation-requests/{req2_pending['id']}", json={"comment": "Взлом"})
    ).status_code == 403
    assert (
        await emp1_client.patch(f"/api/v1/vacation-requests/{req2_approved['id']}", json={"comment": "Взлом"})
    ).status_code == 403
    assert (await emp1_client.patch(f"/api/v1/vacation-requests/{req2_pending['id']}", json={"periods": None})).status_code == 403

    # Заявка второго сотрудника не изменилась
    req2_after = await emp2_client.get(f"/api/v1/vacation-requests/{req2_pending['id']}")
    assert req2_after.status_code == 200
    assert req2_after.json()["comment"] is None

    # manager может читать чужую pending-заявку, но редактировать pending запрещено (409)
    assert (await mgr_client.get(f"/api/v1/vacation-requests/{req2_pending['id']}")).status_code == 200
    assert (
        await mgr_client.patch(f"/api/v1/vacation-requests/{req2_pending['id']}", json={"comment": "Правка менеджером"})
    ).status_code == 409


async def test_vacation_request_cancel_ownership_and_actor_rules(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """cancel проверяет 404/403, отмену pending и approved, а также подстановку/подмену actor_employee_id."""
    emp1_client, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    emp2_client, emp2_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, mgr_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    admin_emp_client, admin_emp_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)

    assert emp1_acc.employee_id is not None
    assert emp2_acc.employee_id is not None
    assert mgr_acc.employee_id is not None
    assert admin_emp_acc.employee_id is not None

    assert (await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2026})).status_code == 200

    # Создаём заявки для emp1 и emp2 (POST -> submit)
    async def _create_submitted(c: AsyncClient, emp_id: int, start: str, end: str) -> dict[str, object]:
        created = (
            await c.post(
                "/api/v1/vacation-requests",
                json={"employee_id": emp_id, "periods": [{"start_date": start, "end_date": end}]},
            )
        ).json()
        submitted = await c.post(f"/api/v1/vacation-requests/{created['id']}/submit")
        assert submitted.status_code == 200, submitted.text
        res: dict[str, object] = submitted.json()
        return res

    emp1_pending = await _create_submitted(emp1_client, emp1_acc.employee_id, "2026-07-01", "2026-07-05")
    emp1_approved = await _create_submitted(emp1_client, emp1_acc.employee_id, "2026-08-01", "2026-08-05")
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{emp1_approved['id']}/approve")).status_code == 200

    emp2_rejected = await _create_submitted(emp2_client, emp2_acc.employee_id, "2026-09-01", "2026-09-05")
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{emp2_rejected['id']}/reject")).status_code == 200

    emp2_approved_1 = await _create_submitted(emp2_client, emp2_acc.employee_id, "2026-10-01", "2026-10-05")
    emp2_approved_2 = await _create_submitted(emp2_client, emp2_acc.employee_id, "2026-11-01", "2026-11-05")
    emp2_approved_3 = await _create_submitted(emp2_client, emp2_acc.employee_id, "2026-12-01", "2026-12-05")
    for req in (emp2_approved_1, emp2_approved_2, emp2_approved_3):
        assert (await mgr_client.post(f"/api/v1/vacation-requests/{req['id']}/approve")).status_code == 200

    # employee: /cancel запрещён (403), используется /withdraw
    assert (await emp1_client.post("/api/v1/vacation-requests/999999/cancel")).status_code == 403
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{emp1_pending['id']}/cancel")).status_code == 403
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{emp1_approved['id']}/cancel")).status_code == 403
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{emp2_rejected['id']}/cancel")).status_code == 403
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{emp2_approved_1['id']}/cancel")).status_code == 403

    # employee: /withdraw (404 для отсутствующей, 403 для чужой, 200 для своей pending, 409 для approved)
    assert (await emp1_client.post("/api/v1/vacation-requests/999999/withdraw")).status_code == 404
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{emp2_rejected['id']}/withdraw")).status_code == 403
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{emp2_approved_1['id']}/withdraw")).status_code == 403

    withdraw_emp1_pending = await emp1_client.post(f"/api/v1/vacation-requests/{emp1_pending['id']}/withdraw")
    assert withdraw_emp1_pending.status_code == 200
    assert withdraw_emp1_pending.json()["status"] == "withdrawn"
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{emp1_approved['id']}/withdraw")).status_code == 409

    # manager: /cancel на approved запрещён (403, строго admin), но pending в scope отменять можно (без подмены actor_employee_id)
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{emp2_approved_1['id']}/cancel",
            json={"comment": "Нет прав"},
        )
    ).status_code == 403
    emp2_pending = await _create_submitted(emp2_client, emp2_acc.employee_id, "2026-07-10", "2026-07-12")
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{emp2_pending['id']}/cancel",
            json={"actor_employee_id": emp1_acc.employee_id},
        )
    ).status_code == 403
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{emp2_pending['id']}/cancel")).status_code == 200

    # admin: отмена approved требует обоснования (422 без comment); автоподстановка и explicit null для actor_employee_id
    assert (await admin_emp_client.post(f"/api/v1/vacation-requests/{emp2_approved_1['id']}/cancel", json={})).status_code == 422
    assert (
        await admin_emp_client.post(
            f"/api/v1/vacation-requests/{emp2_approved_1['id']}/cancel",
            json={"comment": "Отмена администратором"},
        )
    ).status_code == 200
    assert (
        await admin_emp_client.post(
            f"/api/v1/vacation-requests/{emp2_approved_2['id']}/cancel",
            json={"comment": "Отмена с автоподстановкой"},
        )
    ).status_code == 200
    assert (
        await admin_emp_client.post(
            f"/api/v1/vacation-requests/{emp2_approved_3['id']}/cancel",
            json={"actor_employee_id": None, "comment": "Отмена без актора"},
        )
    ).status_code == 200

    emp2_refunds = {
        item["vacation_request_id"]: item["created_by_employee_id"]
        for item in (await client.get(f"/api/v1/employees/{emp2_acc.employee_id}/vacation-balance/entries")).json()["items"]
        if item["entry_type"] == "vacation_refund"
    }
    assert emp2_refunds[emp2_approved_1["id"]] == admin_emp_acc.employee_id
    assert emp2_refunds[emp2_approved_2["id"]] == admin_emp_acc.employee_id
    assert emp2_refunds[emp2_approved_3["id"]] is None


async def test_vacation_request_approve_and_reject_rbac_and_actor_rules(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """approve/reject доступны только Manager+; проверяется reviewer_id и запрет самосогласования 422."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, mgr_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    admin_emp_client, admin_emp_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)

    assert emp_acc.employee_id is not None
    assert mgr_acc.employee_id is not None
    assert admin_emp_acc.employee_id is not None
    assert (await client.post("/api/v1/vacation-balances/accrue-year", json={"year": 2026})).status_code == 200

    async def _create_submitted(c: AsyncClient, emp_id: int, start: str, end: str) -> dict[str, object]:
        created = (
            await c.post(
                "/api/v1/vacation-requests",
                json={"employee_id": emp_id, "periods": [{"start_date": start, "end_date": end}]},
            )
        ).json()
        submitted = await c.post(f"/api/v1/vacation-requests/{created['id']}/submit")
        assert submitted.status_code == 200, submitted.text
        res: dict[str, object] = submitted.json()
        return res

    emp_req_1 = await _create_submitted(emp_client, emp_acc.employee_id, "2026-07-01", "2026-07-03")
    emp_req_2 = await _create_submitted(emp_client, emp_acc.employee_id, "2026-07-10", "2026-07-12")
    emp_req_3 = await _create_submitted(emp_client, emp_acc.employee_id, "2026-07-20", "2026-07-22")
    emp_req_4 = await _create_submitted(emp_client, emp_acc.employee_id, "2026-08-01", "2026-08-03")
    emp_req_5 = await _create_submitted(emp_client, emp_acc.employee_id, "2026-08-10", "2026-08-12")

    mgr_own_req = await _create_submitted(client, mgr_acc.employee_id, "2026-09-01", "2026-09-05")
    admin_own_req = await _create_submitted(admin_emp_client, admin_emp_acc.employee_id, "2026-10-01", "2026-10-05")

    # employee не может approve/reject (даже чужую или свою) -> 403
    assert (await emp_client.post(f"/api/v1/vacation-requests/{emp_req_1['id']}/approve")).status_code == 403
    assert (await emp_client.post(f"/api/v1/vacation-requests/{emp_req_1['id']}/reject")).status_code == 403

    # manager не может подменить reviewer_id -> 403
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{emp_req_1['id']}/approve",
            json={"reviewer_id": admin_emp_acc.employee_id},
        )
    ).status_code == 403
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{emp_req_1['id']}/reject",
            json={"reviewer_id": admin_emp_acc.employee_id},
        )
    ).status_code == 403

    # manager: при отсутствии или null reviewer_id подставляется свой, что блокирует самосогласование с 422
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{mgr_own_req['id']}/approve")).status_code == 422
    assert (
        await mgr_client.post(f"/api/v1/vacation-requests/{mgr_own_req['id']}/approve", json={"reviewer_id": None})
    ).status_code == 422
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{mgr_own_req['id']}/reject")).status_code == 422

    # manager: успешные approve и reject чужой заявки с автоподстановкой reviewer_id
    mgr_approve = await mgr_client.post(f"/api/v1/vacation-requests/{emp_req_1['id']}/approve")
    assert mgr_approve.status_code == 200
    assert mgr_approve.json()["reviewer_id"] == mgr_acc.employee_id

    mgr_reject = await mgr_client.post(f"/api/v1/vacation-requests/{emp_req_2['id']}/reject")
    assert mgr_reject.status_code == 200
    assert mgr_reject.json()["reviewer_id"] == mgr_acc.employee_id

    # admin с employee_id:
    # 1) без reviewer_id (пустой body / {}) -> автоподстановка admin_emp_acc.employee_id
    adm_approve_auto = await admin_emp_client.post(f"/api/v1/vacation-requests/{emp_req_3['id']}/approve", json={})
    assert adm_approve_auto.status_code == 200
    assert adm_approve_auto.json()["reviewer_id"] == admin_emp_acc.employee_id

    adm_reject_auto = await admin_emp_client.post(f"/api/v1/vacation-requests/{emp_req_4['id']}/reject")
    assert adm_reject_auto.status_code == 200
    assert adm_reject_auto.json()["reviewer_id"] == admin_emp_acc.employee_id

    # 2) явный reviewer_id=None -> остаётся None (даже на собственной заявке admin!), а пустой {} -> 422
    assert (await admin_emp_client.post(f"/api/v1/vacation-requests/{admin_own_req['id']}/approve", json={})).status_code == 422
    adm_approve_null = await admin_emp_client.post(
        f"/api/v1/vacation-requests/{admin_own_req['id']}/approve",
        json={"reviewer_id": None},
    )
    assert adm_approve_null.status_code == 200
    assert adm_approve_null.json()["reviewer_id"] is None

    # 3) явный reviewer_id другого сотрудника -> используется переданный ID
    adm_approve_explicit = await admin_emp_client.post(
        f"/api/v1/vacation-requests/{emp_req_5['id']}/approve",
        json={"reviewer_id": mgr_acc.employee_id},
    )
    assert adm_approve_explicit.status_code == 200
    assert adm_approve_explicit.json()["reviewer_id"] == mgr_acc.employee_id

    # технический admin (employee_id=None) -> None по умолчанию, или явный ID
    tech_approve = await client.post(f"/api/v1/vacation-requests/{mgr_own_req['id']}/approve")
    assert tech_approve.status_code == 200
    assert tech_approve.json()["reviewer_id"] is None

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import Account, SystemRole
from src.models.employee import Employee
from tests.conftest import AuthClientFactory


async def test_list_and_get_accounts_rbac_filters_and_search(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """GET /api/v1/accounts и /{id} доступны только admin и поддерживают фильтры и поиск q."""
    # RBAC: 401 без токена, 403 для employee/manager
    assert (await anon_client.get("/api/v1/accounts")).status_code == 401
    assert (await employee_client.get("/api/v1/accounts")).status_code == 403
    assert (await manager_client.get("/api/v1/accounts")).status_code == 403

    assert (await anon_client.get("/api/v1/accounts/1")).status_code == 401
    assert (await employee_client.get("/api/v1/accounts/1")).status_code == 403
    assert (await manager_client.get("/api/v1/accounts/1")).status_code == 403

    # Создаём сотрудников и привязанные учётные записи с разными ролями и активностью
    emp1_resp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Соколова",
            "first_name": "Елена",
            "middle_name": "Игоревна",
            "email": "e.sokolova@company.ru",
        },
    )
    assert emp1_resp.status_code == 201
    emp1_id = emp1_resp.json()["id"]

    _, sokolova_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        email="e.sokolova@company.ru",
        employee_id=emp1_id,
        is_active=True,
    )

    emp2_resp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Волков",
            "first_name": "Дмитрий",
            "email": "d.volkov@company.ru",
        },
    )
    assert emp2_resp.status_code == 201
    emp2_id = emp2_resp.json()["id"]

    _, volkov_acc = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="d.volkov@company.ru",
        employee_id=emp2_id,
        is_active=False,
    )

    # Полный список (включает технического admin из client, employee_client, manager_client, Соколову и Волкова)
    all_resp = await client.get("/api/v1/accounts")
    assert all_resp.status_code == 200
    all_body = all_resp.json()
    assert all_body["total"] == 5
    assert all_body["limit"] == 50
    assert all_body["offset"] == 0
    assert len(all_body["items"]) == 5

    # Фильтр по system_role=manager
    mgr_resp = await client.get("/api/v1/accounts", params={"system_role": "manager"})
    assert mgr_resp.status_code == 200
    mgr_emails = {item["email"] for item in mgr_resp.json()["items"]}
    assert "e.sokolova@company.ru" in mgr_emails
    assert all(item["system_role"] == "manager" for item in mgr_resp.json()["items"])

    # Фильтр по is_active=false
    blocked_resp = await client.get("/api/v1/accounts", params={"is_active": "false"})
    assert blocked_resp.status_code == 200
    blocked_body = blocked_resp.json()
    assert blocked_body["total"] == 1
    assert blocked_body["items"][0]["id"] == volkov_acc.id
    assert blocked_body["items"][0]["is_active"] is False

    # Поиск q по ФИО сотрудника (включая полное ФИО) и по email
    q_name_resp = await client.get("/api/v1/accounts", params={"q": "Соколова Елена"})
    assert q_name_resp.status_code == 200
    assert q_name_resp.json()["total"] == 1
    assert q_name_resp.json()["items"][0]["id"] == sokolova_acc.id
    assert q_name_resp.json()["items"][0]["employee_full_name"] == "Соколова Елена Игоревна"

    q_email_resp = await client.get("/api/v1/accounts", params={"q": "test-admin@"})
    assert q_email_resp.status_code == 200
    assert q_email_resp.json()["total"] == 1
    assert q_email_resp.json()["items"][0]["employee_id"] is None
    assert q_email_resp.json()["items"][0]["employee_full_name"] is None

    # Фильтр по employee_id (учётная запись есть, нет, несуществующий ID, AND с другими фильтрами, 422)
    emp_without_account_resp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Новикова",
            "first_name": "Анна",
            "email": "a.novikova@company.ru",
        },
    )
    assert emp_without_account_resp.status_code == 201
    emp_without_account_id = emp_without_account_resp.json()["id"]

    by_emp_resp = await client.get("/api/v1/accounts", params={"employee_id": emp1_id})
    assert by_emp_resp.status_code == 200
    assert by_emp_resp.json()["total"] == 1
    assert [item["id"] for item in by_emp_resp.json()["items"]] == [sokolova_acc.id]

    assert (await client.get("/api/v1/accounts", params={"employee_id": emp_without_account_id})).json() == {
        "items": [],
        "total": 0,
        "limit": 50,
        "offset": 0,
    }
    assert (await client.get("/api/v1/accounts", params={"employee_id": 999999})).json() == {
        "items": [],
        "total": 0,
        "limit": 50,
        "offset": 0,
    }

    combined_match = await client.get(
        "/api/v1/accounts",
        params={"employee_id": emp2_id, "system_role": "employee", "is_active": "false", "q": "Волков"},
    )
    assert combined_match.status_code == 200
    assert combined_match.json()["total"] == 1
    assert [item["id"] for item in combined_match.json()["items"]] == [volkov_acc.id]

    combined_miss = await client.get(
        "/api/v1/accounts",
        params={"employee_id": emp1_id, "system_role": "employee"},
    )
    assert combined_miss.status_code == 200
    assert combined_miss.json()["total"] == 0
    assert combined_miss.json()["items"] == []

    for invalid_employee_id in (0, -1, "abc"):
        invalid_resp = await client.get("/api/v1/accounts", params={"employee_id": invalid_employee_id})
        assert invalid_resp.status_code == 422

    # Пагинация
    page_resp = await client.get("/api/v1/accounts", params={"limit": 2, "offset": 1})
    assert page_resp.status_code == 200
    assert page_resp.json()["total"] == 5
    assert len(page_resp.json()["items"]) == 2
    assert page_resp.json()["limit"] == 2
    assert page_resp.json()["offset"] == 1

    # Карточка по ID (200 и 404)
    detail_resp = await client.get(f"/api/v1/accounts/{sokolova_acc.id}")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["id"] == sokolova_acc.id
    assert detail["employee_id"] == emp1_id
    assert detail["employee_full_name"] == "Соколова Елена Игоревна"
    assert detail["email"] == "e.sokolova@company.ru"
    assert detail["system_role"] == "manager"
    assert detail["is_active"] is True
    assert detail["responsibility_scope"] == "all"
    assert detail["scope_department_id"] is None
    assert detail["scope_group_ids"] == []

    assert (await client.get("/api/v1/accounts/999999")).status_code == 404
    assert (await client.get("/api/v1/accounts/invites")).status_code == 200


async def test_create_account_for_employee_and_technical_admin(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
) -> None:
    """POST /api/v1/accounts создаёт УЗ для активного сотрудника (отзывая инвайты) и технического admin."""
    emp_resp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Морозова",
            "first_name": "Анна",
            "email": "A.Morozova@Company.RU",
        },
    )
    assert emp_resp.status_code == 201
    emp_id = emp_resp.json()["id"]

    # RBAC: 401/403
    payload = {
        "employee_id": emp_id,
        "password": "  ValidPass123! ",
        "system_role": "manager",
        "responsibility_scope": "all",
    }
    assert (await anon_client.post("/api/v1/accounts", json=payload)).status_code == 401
    assert (await employee_client.post("/api/v1/accounts", json=payload)).status_code == 403
    assert (await manager_client.post("/api/v1/accounts", json=payload)).status_code == 403

    # Выпускаем инвайт для сотрудника — он должен быть отозван при прямом создании УЗ
    invite_resp = await client.post("/api/v1/accounts/invites", json={"employee_id": emp_id})
    assert invite_resp.status_code == 201
    invite_token = invite_resp.json()["invite_token"]

    create_resp = await client.post("/api/v1/accounts", json=payload)
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["employee_id"] == emp_id
    assert created["employee_full_name"] == "Морозова Анна"
    assert created["email"] == "a.morozova@company.ru"
    assert created["system_role"] == "manager"
    assert created["is_active"] is True
    assert created["responsibility_scope"] == "all"
    assert created["scope_department_id"] is None
    assert created["scope_group_ids"] == []

    # Инвайт отозван
    invites_list = await client.get("/api/v1/accounts/invites", params={"employee_id": emp_id})
    assert invites_list.status_code == 200
    assert invites_list.json()["items"][0]["status"] == "revoked"
    reg_resp = await anon_client.post(
        "/api/v1/auth/register",
        json={"invite_token": invite_token, "password": "AnotherPass123!"},
    )
    assert reg_resp.status_code == 400

    # Вход по созданному паролю (без strip пробелов) работает
    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "a.morozova@company.ru", "password": "  ValidPass123! "},
    )
    assert login_resp.status_code == 200

    # Создание сотрудника с явно переданным совпадающим email (в другом регистре)
    emp2_resp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Новиков", "first_name": "Илья", "email": "i.novikov@company.ru"},
    )
    assert emp2_resp.status_code == 201
    create2_resp = await client.post(
        "/api/v1/accounts",
        json={
            "employee_id": emp2_resp.json()["id"],
            "email": "  I.Novikov@Company.RU ",
            "password": "StrongPass123!",
        },
    )
    assert create2_resp.status_code == 201
    assert create2_resp.json()["email"] == "i.novikov@company.ru"
    assert create2_resp.json()["system_role"] == "employee"

    # Создание технического администратора без employee_id
    tech_resp = await client.post(
        "/api/v1/accounts",
        json={
            "employee_id": None,
            "email": "  Tech.Admin@Company.RU ",
            "password": "AdminPass123!",
            "system_role": "admin",
        },
    )
    assert tech_resp.status_code == 201
    tech = tech_resp.json()
    assert tech["employee_id"] is None
    assert tech["employee_full_name"] is None
    assert tech["email"] == "tech.admin@company.ru"
    assert tech["system_role"] == "admin"
    assert tech["is_active"] is True
    assert tech["responsibility_scope"] == "all"
    assert tech["scope_department_id"] is None
    assert tech["scope_group_ids"] == []


async def test_create_account_validation_and_conflicts(client: AsyncClient) -> None:
    """POST /api/v1/accounts соблюдает ограничения 404/409/422."""
    # 422: не-admin без employee_id
    for role in ("employee", "manager"):
        resp = await client.post(
            "/api/v1/accounts",
            json={"email": "no-emp@company.ru", "password": "Password123!", "system_role": role},
        )
        assert resp.status_code == 422

    # 422: технический admin без email или с пустым email
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"system_role": "admin", "password": "Password123!"},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"system_role": "admin", "email": "   ", "password": "Password123!"},
        )
    ).status_code == 422

    # 422: слабый или пробельный пароль
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"system_role": "admin", "email": "weak@company.ru", "password": "short"},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"system_role": "admin", "email": "space@company.ru", "password": "        "},
        )
    ).status_code == 422

    # 404: несуществующий сотрудник
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"employee_id": 999999, "password": "Password123!"},
        )
    ).status_code == 404

    # 409: архивный сотрудник
    arch_emp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Архивов", "first_name": "Пётр", "email": "arch.emp@company.ru"},
    )
    assert arch_emp.status_code == 201
    arch_emp_id = arch_emp.json()["id"]
    assert (await client.delete(f"/api/v1/employees/{arch_emp_id}")).status_code == 204
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"employee_id": arch_emp_id, "password": "Password123!"},
        )
    ).status_code == 409

    # 422: явно переданный email не совпадает с email сотрудника
    emp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Орлов", "first_name": "Кирилл", "email": "k.orlov@company.ru"},
    )
    assert emp.status_code == 201
    emp_id = emp.json()["id"]
    mismatch_resp = await client.post(
        "/api/v1/accounts",
        json={
            "employee_id": emp_id,
            "email": "other@company.ru",
            "password": "Password123!",
        },
    )
    assert mismatch_resp.status_code == 422

    # Успешное создание и последующий 409 при повторном создании для того же сотрудника
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"employee_id": emp_id, "password": "Password123!"},
        )
    ).status_code == 201
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"employee_id": emp_id, "password": "Password123!"},
        )
    ).status_code == 409

    # 409: конфликт LOWER(email) для технического admin и для сотрудника с email существующего admin
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"system_role": "admin", "email": "K.ORLOV@company.ru", "password": "Password123!"},
        )
    ).status_code == 409
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"system_role": "admin", "email": "TEST-ADMIN@example.com", "password": "Password123!"},
        )
    ).status_code == 409

    # 422: ограничения области ответственности при прямом создании УЗ
    dept_for_create = await client.post("/api/v1/departments", json={"name": "Финансы"})
    assert dept_for_create.status_code == 201
    dept_create_id = dept_for_create.json()["id"]
    group_for_create = await client.post("/api/v1/control-groups", json={"name": "Группа Создания"})
    assert group_for_create.status_code == 201
    group_create_id = group_for_create.json()["id"]

    emp_scope = await client.post(
        "/api/v1/employees",
        json={"last_name": "Скоупов", "first_name": "Алексей", "email": "a.scoupov@company.ru"},
    )
    assert emp_scope.status_code == 201
    emp_scope_id = emp_scope.json()["id"]

    assert (
        await client.post(
            "/api/v1/accounts",
            json={"employee_id": emp_scope_id, "password": "Password123!", "system_role": "manager"},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "employee_id": emp_scope_id,
                "password": "Password123!",
                "system_role": "manager",
                "responsibility_scope": "none",
            },
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "employee_id": emp_scope_id,
                "password": "Password123!",
                "system_role": "employee",
                "responsibility_scope": "all",
            },
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "employee_id": emp_scope_id,
                "password": "Password123!",
                "system_role": "employee",
                "scope_department_id": dept_create_id,
            },
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts",
            json={
                "employee_id": emp_scope_id,
                "password": "Password123!",
                "system_role": "admin",
                "responsibility_scope": "department",
                "scope_department_id": dept_create_id,
            },
        )
    ).status_code == 422
    created_mgr_groups = await client.post(
        "/api/v1/accounts",
        json={
            "employee_id": emp_scope_id,
            "password": "Password123!",
            "system_role": "manager",
            "responsibility_scope": "groups",
            "scope_group_ids": [group_create_id, group_create_id],
        },
    )
    assert created_mgr_groups.status_code == 201
    assert created_mgr_groups.json()["responsibility_scope"] == "groups"
    assert created_mgr_groups.json()["scope_group_ids"] == [group_create_id]

    emp_collision = await client.post(
        "/api/v1/employees",
        json={"last_name": "Дубль", "first_name": "Иван", "email": "test-admin@example.com"},
    )
    assert emp_collision.status_code == 201
    assert (
        await client.post(
            "/api/v1/accounts",
            json={"employee_id": emp_collision.json()["id"], "password": "Password123!"},
        )
    ).status_code == 409


async def test_patch_account_role_status_refresh_revocation_and_invariants(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """PATCH /api/v1/accounts/{id} меняет роль/статус, отзывает сессии и соблюдает 409/422-инварианты."""
    # Создаём сотрудника и учётную запись
    emp_resp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Киселёв", "first_name": "Роман", "email": "r.kiselev@company.ru"},
    )
    assert emp_resp.status_code == 201
    emp_id = emp_resp.json()["id"]

    acc_resp = await client.post(
        "/api/v1/accounts",
        json={"employee_id": emp_id, "password": "Password123!", "system_role": "employee"},
    )
    assert acc_resp.status_code == 201
    acc_id = acc_resp.json()["id"]

    # RBAC и 404/422
    assert (await anon_client.patch(f"/api/v1/accounts/{acc_id}", json={"system_role": "manager"})).status_code == 401
    assert (await employee_client.patch(f"/api/v1/accounts/{acc_id}", json={"system_role": "manager"})).status_code == 403
    assert (await manager_client.patch(f"/api/v1/accounts/{acc_id}", json={"system_role": "manager"})).status_code == 403
    assert (await client.patch("/api/v1/accounts/999999", json={"system_role": "manager"})).status_code == 404
    assert (await client.patch(f"/api/v1/accounts/{acc_id}", json={"system_role": None})).status_code == 422
    assert (await client.patch(f"/api/v1/accounts/{acc_id}", json={"is_active": None})).status_code == 422

    # Входим пользователем, получаем access и refresh токены
    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "r.kiselev@company.ru", "password": "Password123!"},
    )
    assert login_resp.status_code == 200
    user_access = login_resp.json()["access_token"]
    user_refresh = login_resp.json()["refresh_token"]

    # Повышаем роль до admin -> 200
    promote_resp = await client.patch(f"/api/v1/accounts/{acc_id}", json={"system_role": "admin"})
    assert promote_resp.status_code == 200
    assert promote_resp.json()["system_role"] == "admin"

    # Получаем id текущего администратора через /auth/me
    me_resp = await client.get("/api/v1/auth/me")
    assert me_resp.status_code == 200
    self_id = me_resp.json()["id"]

    # Запрет блокировки и понижения самого себя -> 409
    assert (await client.patch(f"/api/v1/accounts/{self_id}", json={"is_active": False})).status_code == 409
    assert (await client.patch(f"/api/v1/accounts/{self_id}", json={"system_role": "manager"})).status_code == 409

    # Второй активный admin (привязанный к сотруднику) может быть понижен и заблокирован, пока остаётся другой активный admin
    demote_other = await client.patch(
        f"/api/v1/accounts/{acc_id}",
        json={"system_role": "manager", "responsibility_scope": "all"},
    )
    assert demote_other.status_code == 200
    assert demote_other.json()["system_role"] == "manager"
    assert demote_other.json()["responsibility_scope"] == "all"

    # Блокировка учётной записи немедленно отзывает active refresh_tokens и access_token
    block_resp = await client.patch(f"/api/v1/accounts/{acc_id}", json={"is_active": False})
    assert block_resp.status_code == 200
    assert block_resp.json()["is_active"] is False

    assert (await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {user_access}"})).status_code == 401
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": user_refresh})).status_code == 401

    # Разблокировка активного сотрудника работает -> 200
    unblock_resp = await client.patch(f"/api/v1/accounts/{acc_id}", json={"is_active": True})
    assert unblock_resp.status_code == 200
    assert unblock_resp.json()["is_active"] is True

    # Нельзя понизить технического admin (без employee_id) -> 409
    tech_resp = await client.post(
        "/api/v1/accounts",
        json={"email": "tech2@company.ru", "password": "Password123!", "system_role": "admin"},
    )
    assert tech_resp.status_code == 201
    tech_id = tech_resp.json()["id"]
    assert (await client.patch(f"/api/v1/accounts/{tech_id}", json={"system_role": "employee"})).status_code == 409
    assert (await client.patch(f"/api/v1/accounts/{tech_id}", json={"system_role": "manager"})).status_code == 409

    # Нельзя разблокировать учётную запись архивного сотрудника -> 409
    arch_emp_resp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Старый", "first_name": "Сотрудник", "email": "old.emp@company.ru"},
    )
    assert arch_emp_resp.status_code == 201
    arch_emp_id = arch_emp_resp.json()["id"]
    _, blocked_arch_acc = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="old.emp@company.ru",
        employee_id=arch_emp_id,
        is_active=False,
    )
    assert (await client.delete(f"/api/v1/employees/{arch_emp_id}")).status_code == 204
    assert (await client.patch(f"/api/v1/accounts/{blocked_arch_acc.id}", json={"is_active": True})).status_code == 409


async def test_reset_password_by_admin_and_session_revocation(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """POST /api/v1/accounts/{id}/reset-password обновляет пароль и отзывает все active refresh_tokens."""
    _, target_acc = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="reset.target@company.ru",
        password="OldPassword123!",
        create_employee=True,
    )

    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "reset.target@company.ru", "password": "OldPassword123!"},
    )
    assert login_resp.status_code == 200
    old_refresh = login_resp.json()["refresh_token"]

    reset_url = f"/api/v1/accounts/{target_acc.id}/reset-password"
    assert (await anon_client.post(reset_url, json={"new_password": "NewPassword123!"})).status_code == 401
    assert (await employee_client.post(reset_url, json={"new_password": "NewPassword123!"})).status_code == 403
    assert (await manager_client.post(reset_url, json={"new_password": "NewPassword123!"})).status_code == 403
    assert (
        await client.post(
            "/api/v1/accounts/999999/reset-password",
            json={"new_password": "NewPassword123!"},
        )
    ).status_code == 404

    # 422 на невалидный пароль
    assert (await client.post(reset_url, json={"new_password": "short"})).status_code == 422
    assert (await client.post(reset_url, json={"new_password": "        "})).status_code == 422

    # Успешный сброс пароля -> 204
    reset_resp = await client.post(reset_url, json={"new_password": " NewPassword123! "})
    assert reset_resp.status_code == 204
    assert reset_resp.content == b""

    # Старый refresh-токен отозван, старый пароль не подходит, новый (с пробелами) работает
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})).status_code == 401
    assert (
        await anon_client.post(
            "/api/v1/auth/login",
            json={"email": "reset.target@company.ru", "password": "OldPassword123!"},
        )
    ).status_code == 401
    assert (
        await anon_client.post(
            "/api/v1/auth/login",
            json={"email": "reset.target@company.ru", "password": " NewPassword123! "},
        )
    ).status_code == 200


async def test_employee_archive_and_reactivation_sync_with_accounts_and_invites(
    anon_client: AsyncClient,
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Архивация сотрудника (DELETE и PATCH) блокирует УЗ и отзывает сессии/инвайты; реактивация УЗ не включает."""
    # 1. Архивация через DELETE: сотрудник с активной УЗ и сессией
    emp1 = await client.post(
        "/api/v1/employees",
        json={"last_name": "Тихонов", "first_name": "Глеб", "email": "g.tikhonov@company.ru"},
    )
    assert emp1.status_code == 201
    emp1_id = emp1.json()["id"]
    acc1 = await client.post(
        "/api/v1/accounts",
        json={"employee_id": emp1_id, "password": "Password123!"},
    )
    assert acc1.status_code == 201
    acc1_id = acc1.json()["id"]

    login1 = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "g.tikhonov@company.ru", "password": "Password123!"},
    )
    assert login1.status_code == 200
    access1 = login1.json()["access_token"]
    refresh1 = login1.json()["refresh_token"]

    assert (await client.delete(f"/api/v1/employees/{emp1_id}")).status_code == 204

    acc1_after = await client.get(f"/api/v1/accounts/{acc1_id}")
    assert acc1_after.status_code == 200
    assert acc1_after.json()["is_active"] is False
    assert (await anon_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access1}"})).status_code == 401
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": refresh1})).status_code == 401
    assert (
        await anon_client.post(
            "/api/v1/auth/login",
            json={"email": "g.tikhonov@company.ru", "password": "Password123!"},
        )
    ).status_code == 403

    # 2. Архивация через DELETE: сотрудник с ожидающим инвайтом (без УЗ)
    emp2 = await client.post(
        "/api/v1/employees",
        json={"last_name": "Жукова", "first_name": "Ольга", "email": "o.zhukova@company.ru"},
    )
    assert emp2.status_code == 201
    emp2_id = emp2.json()["id"]
    inv2 = await client.post("/api/v1/accounts/invites", json={"employee_id": emp2_id})
    assert inv2.status_code == 201

    assert (await client.delete(f"/api/v1/employees/{emp2_id}")).status_code == 204
    inv2_list = await client.get("/api/v1/accounts/invites", params={"employee_id": emp2_id})
    assert inv2_list.status_code == 200
    assert inv2_list.json()["items"][0]["status"] == "revoked"
    assert (
        await anon_client.post(
            "/api/v1/auth/register",
            json={"invite_token": inv2.json()["invite_token"], "password": "Password123!"},
        )
    ).status_code == 400

    # 3. Повторный DELETE для уже архивного сотрудника коммитит деактивацию УЗ, если она оставалась активной
    async with db_session_factory() as session:
        await session.execute(update(Account).where(Account.id == acc1_id).values(is_active=True))
        await session.commit()
    assert (await client.delete(f"/api/v1/employees/{emp1_id}")).status_code == 204
    acc1_rearchived = await client.get(f"/api/v1/accounts/{acc1_id}")
    assert acc1_rearchived.status_code == 200
    assert acc1_rearchived.json()["is_active"] is False

    # 4. Архивация через PATCH is_active=false и реактивация PATCH is_active=true
    emp3 = await client.post(
        "/api/v1/employees",
        json={"last_name": "Белова", "first_name": "Дарья", "email": "d.belova@company.ru"},
    )
    assert emp3.status_code == 201
    emp3_id = emp3.json()["id"]
    acc3 = await client.post(
        "/api/v1/accounts",
        json={"employee_id": emp3_id, "password": "Password123!"},
    )
    assert acc3.status_code == 201
    acc3_id = acc3.json()["id"]

    login3 = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "d.belova@company.ru", "password": "Password123!"},
    )
    assert login3.status_code == 200
    refresh3 = login3.json()["refresh_token"]

    emp4 = await client.post(
        "/api/v1/employees",
        json={"last_name": "Зайцев", "first_name": "Павел", "email": "p.zaitsev@company.ru"},
    )
    assert emp4.status_code == 201
    emp4_id = emp4.json()["id"]
    inv4 = await client.post("/api/v1/accounts/invites", json={"employee_id": emp4_id})
    assert inv4.status_code == 201

    assert (await client.patch(f"/api/v1/employees/{emp3_id}", json={"is_active": False})).status_code == 200
    assert (await client.get(f"/api/v1/accounts/{acc3_id}")).json()["is_active"] is False
    assert (await anon_client.post("/api/v1/auth/refresh", json={"refresh_token": refresh3})).status_code == 401

    assert (await client.patch(f"/api/v1/employees/{emp4_id}", json={"is_active": False})).status_code == 200
    assert (await client.get("/api/v1/accounts/invites", params={"employee_id": emp4_id})).json()["items"][0][
        "status"
    ] == "revoked"

    # Реактивация сотрудника НЕ включает УЗ автоматически
    reactivate_resp = await client.patch(f"/api/v1/employees/{emp3_id}", json={"is_active": True})
    assert reactivate_resp.status_code == 200
    assert reactivate_resp.json()["is_active"] is True
    assert (await client.get(f"/api/v1/accounts/{acc3_id}")).json()["is_active"] is False
    assert (
        await anon_client.post(
            "/api/v1/auth/login",
            json={"email": "d.belova@company.ru", "password": "Password123!"},
        )
    ).status_code == 403

    # Администратор может разблокировать УЗ явно после реактивации сотрудника
    assert (await client.patch(f"/api/v1/accounts/{acc3_id}", json={"is_active": True})).status_code == 200
    assert (
        await anon_client.post(
            "/api/v1/auth/login",
            json={"email": "d.belova@company.ru", "password": "Password123!"},
        )
    ).status_code == 200

    # Проверка, что Employee действительно активен в БД
    async with db_session_factory() as session:
        emp3_row = await session.get(Employee, emp3_id)
        assert emp3_row is not None and emp3_row.is_active is True


async def test_employee_email_update_syncs_account_and_rolls_back_on_conflict(
    anon_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """Изменение Employee.email синхронизирует accounts.email и откатывается с 409 при конфликте."""
    emp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Фёдоров",
            "first_name": "Максим",
            "email": "m.fedorov@company.ru",
            "department": "Разработка",
        },
    )
    assert emp.status_code == 201
    emp_id = emp.json()["id"]

    acc = await client.post(
        "/api/v1/accounts",
        json={"employee_id": emp_id, "password": "Password123!"},
    )
    assert acc.status_code == 201
    acc_id = acc.json()["id"]

    # Успешная смена email синхронизируется с accounts.email
    upd = await client.patch(
        f"/api/v1/employees/{emp_id}",
        json={"email": "  M.Fedorov.New@Company.RU "},
    )
    assert upd.status_code == 200
    assert upd.json()["email"] == "m.fedorov.new@company.ru"
    assert (await client.get(f"/api/v1/accounts/{acc_id}")).json()["email"] == "m.fedorov.new@company.ru"

    assert (
        await anon_client.post(
            "/api/v1/auth/login",
            json={"email": "m.fedorov@company.ru", "password": "Password123!"},
        )
    ).status_code == 401
    assert (
        await anon_client.post(
            "/api/v1/auth/login",
            json={"email": "m.fedorov.new@company.ru", "password": "Password123!"},
        )
    ).status_code == 200

    # Конфликт с email технического администратора (test-admin@example.com) откатывает транзакцию с 409
    conflict_resp = await client.patch(
        f"/api/v1/employees/{emp_id}",
        json={"email": "TEST-ADMIN@example.com", "department": "Аналитика"},
    )
    assert conflict_resp.status_code == 409

    # Проверяем полный откат: и email, и department, и accounts.email не изменились
    emp_after = await client.get(f"/api/v1/employees/{emp_id}")
    assert emp_after.status_code == 200
    assert emp_after.json()["email"] == "m.fedorov.new@company.ru"
    assert emp_after.json()["department"] == "Разработка"
    assert (await client.get(f"/api/v1/accounts/{acc_id}")).json()["email"] == "m.fedorov.new@company.ru"


async def test_patch_account_responsibility_scope_validation_and_persistence(
    client: AsyncClient,
    anon_client: AsyncClient,
) -> None:
    """PATCH /api/v1/accounts/{id} сохраняет и валидирует область ответственности."""
    emp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Соколов", "first_name": "Антон", "email": "a.sokolov@company.ru"},
    )
    assert emp.status_code == 201
    acc = await client.post(
        "/api/v1/accounts",
        json={"employee_id": emp.json()["id"], "password": "Password123!"},
    )
    assert acc.status_code == 201
    account_id = acc.json()["id"]
    assert acc.json()["responsibility_scope"] == "none"
    assert acc.json()["scope_department_id"] is None
    assert acc.json()["scope_group_ids"] == []

    # Для employee допустима только область none; для manager нельзя без области
    assert (await client.patch(f"/api/v1/accounts/{account_id}", json={"system_role": "manager"})).status_code == 422
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"system_role": "manager", "responsibility_scope": "none"},
        )
    ).status_code == 422
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "all"},
        )
    ).status_code == 422
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "department"},
        )
    ).status_code == 422
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "groups", "scope_group_ids": []},
        )
    ).status_code == 422
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": None},
        )
    ).status_code == 422

    # Руководитель со scope=all и валидация пустых department/groups
    manager_all = await client.patch(
        f"/api/v1/accounts/{account_id}",
        json={"system_role": "manager", "responsibility_scope": "all"},
    )
    assert manager_all.status_code == 200
    assert manager_all.json()["responsibility_scope"] == "all"
    assert manager_all.json()["scope_department_id"] is None
    assert manager_all.json()["scope_group_ids"] == []
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "department"},
        )
    ).status_code == 422
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "groups", "scope_group_ids": []},
        )
    ).status_code == 422

    # Конкретное подразделение: несуществующее -> 404, архивное -> 409
    dept = await client.post("/api/v1/departments", json={"name": "Платформа"})
    assert dept.status_code == 201
    dept_id = dept.json()["id"]
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "department", "scope_department_id": 999999},
        )
    ).status_code == 404
    dept_scope = await client.patch(
        f"/api/v1/accounts/{account_id}",
        json={"responsibility_scope": "department", "scope_department_id": dept_id},
    )
    assert dept_scope.status_code == 200
    assert dept_scope.json()["responsibility_scope"] == "department"
    assert dept_scope.json()["scope_department_id"] == dept_id
    assert dept_scope.json()["scope_group_ids"] == []

    assert (await client.delete(f"/api/v1/departments/{dept_id}")).status_code == 409
    assert (await client.patch(f"/api/v1/departments/{dept_id}", json={"is_active": False})).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "department", "scope_department_id": dept_id},
        )
    ).status_code == 409

    # Контрольные группы: несуществующая -> 404, дубликаты дедуплицируются, архивная -> 409
    group1 = await client.post("/api/v1/control-groups", json={"name": "Группа А"})
    group2 = await client.post("/api/v1/control-groups", json={"name": "Группа Б"})
    assert group1.status_code == 201
    assert group2.status_code == 201
    group1_id = group1.json()["id"]
    group2_id = group2.json()["id"]
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "groups", "scope_group_ids": [999999]},
        )
    ).status_code == 404
    groups_scope = await client.patch(
        f"/api/v1/accounts/{account_id}",
        json={
            "responsibility_scope": "groups",
            "scope_department_id": dept_id,
            "scope_group_ids": [group2_id, group1_id, group2_id],
        },
    )
    assert groups_scope.status_code == 200
    assert groups_scope.json()["responsibility_scope"] == "groups"
    assert groups_scope.json()["scope_department_id"] is None
    assert groups_scope.json()["scope_group_ids"] == sorted([group1_id, group2_id])

    # Смена области на all очищает вложенные ссылки
    all_scope = await client.patch(
        f"/api/v1/accounts/{account_id}",
        json={"responsibility_scope": "all"},
    )
    assert all_scope.status_code == 200
    assert all_scope.json()["scope_department_id"] is None
    assert all_scope.json()["scope_group_ids"] == []

    # Архивная группа недопустима в области
    assert (await client.delete(f"/api/v1/control-groups/{group1_id}")).status_code == 204
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "groups", "scope_group_ids": [group1_id, group2_id]},
        )
    ).status_code == 409
    only_active_group = await client.patch(
        f"/api/v1/accounts/{account_id}",
        json={"responsibility_scope": "groups", "scope_group_ids": [group2_id]},
    )
    assert only_active_group.status_code == 200
    assert only_active_group.json()["scope_group_ids"] == [group2_id]

    # /auth/login, /auth/refresh и /auth/me возвращают загруженные scope_group_ids без lazy="selectin"
    login_resp = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "a.sokolov@company.ru", "password": "Password123!"},
    )
    assert login_resp.status_code == 200
    login_data = login_resp.json()
    assert login_data["account"]["responsibility_scope"] == "groups"
    assert login_data["account"]["scope_group_ids"] == [group2_id]

    me_resp = await anon_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {login_data['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["responsibility_scope"] == "groups"
    assert me_resp.json()["scope_group_ids"] == [group2_id]

    refresh_resp = await anon_client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": login_data["refresh_token"]},
    )
    assert refresh_resp.status_code == 200
    assert refresh_resp.json()["account"]["responsibility_scope"] == "groups"
    assert refresh_resp.json()["account"]["scope_group_ids"] == [group2_id]

    # Изменение только статуса не ломает область руководителя; список отдаёт актуальные поля
    block_resp = await client.patch(f"/api/v1/accounts/{account_id}", json={"is_active": False})
    assert block_resp.status_code == 200
    assert block_resp.json()["responsibility_scope"] == "groups"
    assert block_resp.json()["scope_group_ids"] == [group2_id]

    list_resp = await client.get("/api/v1/accounts", params={"q": "a.sokolov"})
    assert list_resp.status_code == 200
    item = list_resp.json()["items"][0]
    assert item["responsibility_scope"] == "groups"
    assert item["scope_group_ids"] == [group2_id]

    # Понижение manager -> employee с несовместимой областью отклоняется (422), без scope сбрасывается в none
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"system_role": "employee", "responsibility_scope": "groups", "scope_group_ids": [group2_id]},
        )
    ).status_code == 422
    demoted_emp = await client.patch(f"/api/v1/accounts/{account_id}", json={"system_role": "employee"})
    assert demoted_emp.status_code == 200
    assert demoted_emp.json()["system_role"] == "employee"
    assert demoted_emp.json()["responsibility_scope"] == "none"
    assert demoted_emp.json()["scope_department_id"] is None
    assert demoted_emp.json()["scope_group_ids"] == []

    # Повышение employee -> admin автоматически выставляет all; попытка сменить область admin -> 422
    promoted_admin = await client.patch(f"/api/v1/accounts/{account_id}", json={"system_role": "admin"})
    assert promoted_admin.status_code == 200
    assert promoted_admin.json()["system_role"] == "admin"
    assert promoted_admin.json()["responsibility_scope"] == "all"
    assert (
        await client.patch(
            f"/api/v1/accounts/{account_id}",
            json={"responsibility_scope": "none"},
        )
    ).status_code == 422

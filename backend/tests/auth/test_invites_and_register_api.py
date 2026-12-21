from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import Account, AccountInvite, ResponsibilityScope, SystemRole
from src.models.employee import Employee
from src.services.security import hash_password, hash_token
from tests.conftest import AuthClientFactory


async def test_create_invite_success_and_rbac(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
) -> None:
    """Только admin может выпустить одноразовое приглашение для активного сотрудника."""
    emp_resp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Иванова",
            "first_name": "Мария",
            "middle_name": "Сергеевна",
            "email": "M.Ivanova@Company.RU",
        },
    )
    assert emp_resp.status_code == 201
    emp_id = emp_resp.json()["id"]

    payload = {"employee_id": emp_id, "system_role": "manager", "responsibility_scope": "all"}

    anon_resp = await anon_client.post("/api/v1/accounts/invites", json=payload)
    assert anon_resp.status_code == 401

    emp_forbidden = await employee_client.post("/api/v1/accounts/invites", json=payload)
    assert emp_forbidden.status_code == 403

    mgr_forbidden = await manager_client.post("/api/v1/accounts/invites", json=payload)
    assert mgr_forbidden.status_code == 403

    create_resp = await client.post("/api/v1/accounts/invites", json=payload)
    assert create_resp.status_code == 201
    body = create_resp.json()
    assert body["id"] >= 1
    assert body["employee_id"] == emp_id
    assert body["employee_full_name"] == "Иванова Мария Сергеевна"
    assert body["employee_email"] == "m.ivanova@company.ru"
    assert body["system_role"] == "manager"
    assert body["responsibility_scope"] == "all"
    assert body["scope_department_id"] is None
    assert body["scope_group_ids"] == []
    assert body["status"] == "pending"
    assert body["created_by_account_id"] >= 1
    assert body["used_at"] is None
    assert body["revoked_at"] is None
    assert body["expires_at"] is not None
    assert body["created_at"] is not None
    assert isinstance(body["invite_token"], str)
    assert len(body["invite_token"]) >= 32

    # По умолчанию system_role = "employee"
    emp2_resp = await client.post(
        "/api/v1/employees",
        json={
            "last_name": "Петров",
            "first_name": "Иван",
            "email": "i.petrov@company.ru",
        },
    )
    assert emp2_resp.status_code == 201
    default_role_resp = await client.post(
        "/api/v1/accounts/invites",
        json={"employee_id": emp2_resp.json()["id"]},
    )
    assert default_role_resp.status_code == 201
    assert default_role_resp.json()["system_role"] == "employee"
    assert default_role_resp.json()["responsibility_scope"] == "none"
    assert default_role_resp.json()["scope_department_id"] is None
    assert default_role_resp.json()["scope_group_ids"] == []


async def test_create_invite_conflicts_validation_and_reissue(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяет ошибки 404/409/422 и отзыв предыдущего инвайта при перевыпуске."""
    # 422 на невалидных данных
    bad_id = await client.post("/api/v1/accounts/invites", json={"employee_id": 0})
    assert bad_id.status_code == 422
    bad_role = await client.post("/api/v1/accounts/invites", json={"employee_id": 1, "system_role": "superadmin"})
    assert bad_role.status_code == 422

    # 404 для несуществующего сотрудника
    missing_resp = await client.post("/api/v1/accounts/invites", json={"employee_id": 999999})
    assert missing_resp.status_code == 404

    # 409 для архивного сотрудника
    archived_emp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Архивов", "first_name": "Олег", "email": "archived@company.ru"},
    )
    assert archived_emp.status_code == 201
    archived_emp_id = archived_emp.json()["id"]
    assert (await client.delete(f"/api/v1/employees/{archived_emp_id}")).status_code == 204
    archived_invite = await client.post("/api/v1/accounts/invites", json={"employee_id": archived_emp_id})
    assert archived_invite.status_code == 409

    # 409 для сотрудника с уже существующей учётной записью
    _, existing_acc = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email="has-account@company.ru",
        create_employee=True,
    )
    existing_emp_invite = await client.post("/api/v1/accounts/invites", json={"employee_id": existing_acc.employee_id})
    assert existing_emp_invite.status_code == 409

    # 409 при конфликте LOWER(employee.email) с существующей учётной записью (например, техническим admin)
    await auth_client_factory(
        system_role=SystemRole.ADMIN,
        email="taken-email@company.ru",
        create_employee=False,
    )
    conflict_emp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Конфликтов", "first_name": "Денис", "email": "Taken-Email@Company.RU"},
    )
    assert conflict_emp.status_code == 201
    email_conflict_invite = await client.post(
        "/api/v1/accounts/invites",
        json={"employee_id": conflict_emp.json()["id"]},
    )
    assert email_conflict_invite.status_code == 409

    # Перевыпуск инвайта для активного сотрудника отзывает предыдущий активный инвайт
    active_emp = await client.post(
        "/api/v1/employees",
        json={"last_name": "Соколов", "first_name": "Антон", "email": "a.sokolov@company.ru"},
    )
    assert active_emp.status_code == 201
    active_emp_id = active_emp.json()["id"]

    first_resp = await client.post(
        "/api/v1/accounts/invites",
        json={"employee_id": active_emp_id, "system_role": "employee"},
    )
    assert first_resp.status_code == 201
    first_id = first_resp.json()["id"]

    second_resp = await client.post(
        "/api/v1/accounts/invites",
        json={"employee_id": active_emp_id, "system_role": "manager", "responsibility_scope": "all"},
    )
    assert second_resp.status_code == 201
    assert second_resp.json()["id"] != first_id
    assert second_resp.json()["system_role"] == "manager"
    assert second_resp.json()["invite_token"] != first_resp.json()["invite_token"]

    async with db_session_factory() as session:
        first_row = (await session.execute(select(AccountInvite).where(AccountInvite.id == first_id))).scalar_one()
        second_row = (
            await session.execute(select(AccountInvite).where(AccountInvite.id == second_resp.json()["id"]))
        ).scalar_one()
        assert first_row.revoked_at is not None
        assert second_row.revoked_at is None


async def test_list_invites_filters_pagination_and_rbac(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """GET /api/v1/accounts/invites доступен только admin, вычисляет статусы, фильтрует и пагинирует."""
    assert (await anon_client.get("/api/v1/accounts/invites")).status_code == 401
    assert (await employee_client.get("/api/v1/accounts/invites")).status_code == 403
    assert (await manager_client.get("/api/v1/accounts/invites")).status_code == 403

    emp1 = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Первый", "first_name": "Сотрудник", "email": "emp1@company.ru"},
        )
    ).json()
    emp2 = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Второй", "first_name": "Сотрудник", "email": "emp2@company.ru"},
        )
    ).json()

    # 1) Выпускаем и перевыпускаем для emp1 -> первый станет revoked, второй pending
    inv_revoked = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp1["id"]})).json()
    inv_pending = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp1["id"]})).json()

    # 2) Выпускаем два для emp2 -> один пометим used, другой expired
    inv_used = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp2["id"]})).json()
    async with db_session_factory() as session:
        now = datetime.now(UTC)
        await session.execute(
            update(AccountInvite).where(AccountInvite.id == inv_used["id"]).values(used_at=now - timedelta(minutes=5))
        )
        expired_row = AccountInvite(
            employee_id=emp2["id"],
            system_role=SystemRole.EMPLOYEE,
            token_hash=hash_token("expired-direct-token"),
            expires_at=now - timedelta(minutes=1),
        )
        session.add(expired_row)
        await session.commit()
        await session.refresh(expired_row)
        expired_id = expired_row.id

    all_resp = await client.get("/api/v1/accounts/invites")
    assert all_resp.status_code == 200
    all_body = all_resp.json()
    assert all_body["total"] == 4
    assert all_body["limit"] == 50
    assert all_body["offset"] == 0
    by_id = {item["id"]: item for item in all_body["items"]}
    assert by_id[inv_revoked["id"]]["status"] == "revoked"
    assert by_id[inv_pending["id"]]["status"] == "pending"
    assert by_id[inv_used["id"]]["status"] == "used"
    assert by_id[expired_id]["status"] == "expired"
    for item in all_body["items"]:
        assert "invite_token" not in item

    for expected_status, expected_id in [
        ("pending", inv_pending["id"]),
        ("revoked", inv_revoked["id"]),
        ("used", inv_used["id"]),
        ("expired", expired_id),
    ]:
        filtered = await client.get("/api/v1/accounts/invites", params={"status": expected_status})
        assert filtered.status_code == 200
        assert filtered.json()["total"] == 1
        assert filtered.json()["items"][0]["id"] == expected_id

    by_emp1 = await client.get("/api/v1/accounts/invites", params={"employee_id": emp1["id"]})
    assert by_emp1.status_code == 200
    assert by_emp1.json()["total"] == 2
    assert {item["id"] for item in by_emp1.json()["items"]} == {inv_revoked["id"], inv_pending["id"]}

    paged = await client.get("/api/v1/accounts/invites", params={"status": "all", "limit": 2, "offset": 1})
    assert paged.status_code == 200
    assert paged.json()["total"] == 4
    assert paged.json()["limit"] == 2
    assert paged.json()["offset"] == 1
    assert len(paged.json()["items"]) == 2

    invalid_status = await client.get("/api/v1/accounts/invites", params={"status": "unknown"})
    assert invalid_status.status_code == 422


async def test_revoke_invite_rbac_and_errors(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """DELETE /api/v1/accounts/invites/{invite_id} отзывает активный инвайт (204) или возвращает 404/409."""
    emp = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Волков", "first_name": "Сергей", "email": "s.volkov@company.ru"},
        )
    ).json()
    invite = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp["id"]})).json()
    invite_id = invite["id"]

    assert (await anon_client.delete(f"/api/v1/accounts/invites/{invite_id}")).status_code == 401
    assert (await employee_client.delete(f"/api/v1/accounts/invites/{invite_id}")).status_code == 403
    assert (await manager_client.delete(f"/api/v1/accounts/invites/{invite_id}")).status_code == 403
    assert (await client.delete("/api/v1/accounts/invites/0")).status_code == 422
    assert (await client.delete("/api/v1/accounts/invites/999999")).status_code == 404

    # Успешный отзыв активного приглашения -> 204
    revoke_resp = await client.delete(f"/api/v1/accounts/invites/{invite_id}")
    assert revoke_resp.status_code == 204
    assert revoke_resp.content == b""

    listed = (await client.get("/api/v1/accounts/invites", params={"employee_id": emp["id"]})).json()
    assert listed["items"][0]["status"] == "revoked"
    assert listed["items"][0]["revoked_at"] is not None

    # Повторный отзыв уже отозванного -> 409
    assert (await client.delete(f"/api/v1/accounts/invites/{invite_id}")).status_code == 409

    # Использованный и истёкший инвайты -> 409
    async with db_session_factory() as session:
        now = datetime.now(UTC)
        used_row = AccountInvite(
            employee_id=emp["id"],
            system_role=SystemRole.EMPLOYEE,
            token_hash=hash_token("used-for-delete"),
            expires_at=now + timedelta(hours=10),
            used_at=now,
        )
        expired_row = AccountInvite(
            employee_id=emp["id"],
            system_role=SystemRole.EMPLOYEE,
            token_hash=hash_token("expired-for-delete"),
            expires_at=now - timedelta(minutes=1),
        )
        session.add_all([used_row, expired_row])
        await session.commit()
        await session.refresh(used_row)
        await session.refresh(expired_row)
        used_id = used_row.id
        expired_id = expired_row.id

    assert (await client.delete(f"/api/v1/accounts/invites/{used_id}")).status_code == 409
    assert (await client.delete(f"/api/v1/accounts/invites/{expired_id}")).status_code == 409


async def test_register_by_invite_success_and_autologin(
    anon_client: AsyncClient,
    client: AsyncClient,
) -> None:
    """Публичная регистрация по invite_token создаёт учётную запись, погашает инвайт и выдаёт токены."""
    emp = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Морозова",
                "first_name": "Ксения",
                "middle_name": "Андреевна",
                "email": "K.Morozova@Company.RU",
            },
        )
    ).json()
    invite = (
        await client.post(
            "/api/v1/accounts/invites",
            json={"employee_id": emp["id"], "system_role": "manager", "responsibility_scope": "all"},
        )
    ).json()
    raw_token = invite["invite_token"]
    password_with_spaces = "  MySecretPass123!  "

    reg_resp = await anon_client.post(
        "/api/v1/auth/register",
        json={"invite_token": f"  {raw_token}  ", "password": password_with_spaces},
    )
    assert reg_resp.status_code == 201
    body = reg_resp.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in"] > 0
    assert len(body["access_token"]) > 20
    assert len(body["refresh_token"]) > 20
    account = body["account"]
    assert account["employee_id"] == emp["id"]
    assert account["employee_full_name"] == "Морозова Ксения Андреевна"
    assert account["email"] == "k.morozova@company.ru"
    assert account["system_role"] == "manager"
    assert account["responsibility_scope"] == "all"
    assert account["scope_department_id"] is None
    assert account["scope_group_ids"] == []
    assert account["is_active"] is True
    assert account["last_login_at"] is not None

    # Выданный access_token сразу работает на /auth/me
    me_resp = await anon_client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {body['access_token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["id"] == account["id"]

    # Выданный refresh_token работает на /auth/refresh
    refresh_resp = await anon_client.post(
        "/api/v1/auth/refresh",
        json={"refresh_token": body["refresh_token"]},
    )
    assert refresh_resp.status_code == 200

    # Пароль сохранён без обрезки пробелов
    login_trimmed_fail = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "k.morozova@company.ru", "password": password_with_spaces.strip()},
    )
    assert login_trimmed_fail.status_code == 401
    login_ok = await anon_client.post(
        "/api/v1/auth/login",
        json={"email": "k.morozova@company.ru", "password": password_with_spaces},
    )
    assert login_ok.status_code == 200

    # Инвайт получил статус used
    used_list = (await client.get("/api/v1/accounts/invites", params={"status": "used"})).json()
    assert used_list["total"] == 1
    assert used_list["items"][0]["id"] == invite["id"]
    assert used_list["items"][0]["used_at"] is not None


async def test_register_by_invite_negative_cases(
    anon_client: AsyncClient,
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяет отклонение невалидных, отозванных, истёкших, повторно используемых инвайтов и конфликтов."""
    # 422 валидация входных данных
    assert (
        await anon_client.post("/api/v1/auth/register", json={"invite_token": "   ", "password": "ValidPass123!"})
    ).status_code == 422
    assert (await anon_client.post("/api/v1/auth/register", json={"invite_token": "tok", "password": "short"})).status_code == 422
    assert (
        await anon_client.post("/api/v1/auth/register", json={"invite_token": "tok", "password": "a" * 129})
    ).status_code == 422
    assert (
        await anon_client.post("/api/v1/auth/register", json={"invite_token": "tok", "password": "        "})
    ).status_code == 422

    # 400 неизвестный токен
    assert (
        await anon_client.post("/api/v1/auth/register", json={"invite_token": "nonexistent-token", "password": "ValidPass123!"})
    ).status_code == 400

    # 400 для отозванного через DELETE и перевыпущенного (вытесненного) инвайта
    emp1 = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Орлов", "first_name": "Дмитрий", "email": "d.orlov@company.ru"},
        )
    ).json()
    inv_old = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp1["id"]})).json()
    inv_new = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp1["id"]})).json()
    assert (
        await anon_client.post(
            "/api/v1/auth/register", json={"invite_token": inv_old["invite_token"], "password": "ValidPass123!"}
        )
    ).status_code == 400

    assert (await client.delete(f"/api/v1/accounts/invites/{inv_new['id']}")).status_code == 204
    assert (
        await anon_client.post(
            "/api/v1/auth/register", json={"invite_token": inv_new["invite_token"], "password": "ValidPass123!"}
        )
    ).status_code == 400

    # 400 для истёкшего инвайта
    inv_exp = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp1["id"]})).json()
    async with db_session_factory() as session:
        await session.execute(
            update(AccountInvite)
            .where(AccountInvite.id == inv_exp["id"])
            .values(expires_at=datetime.now(UTC) - timedelta(seconds=5))
        )
        await session.commit()
    assert (
        await anon_client.post(
            "/api/v1/auth/register", json={"invite_token": inv_exp["invite_token"], "password": "ValidPass123!"}
        )
    ).status_code == 400

    # 409 при повторном использовании уже погашенного инвайта
    inv_use = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp1["id"]})).json()
    assert (
        await anon_client.post(
            "/api/v1/auth/register", json={"invite_token": inv_use["invite_token"], "password": "ValidPass123!"}
        )
    ).status_code == 201
    assert (
        await anon_client.post(
            "/api/v1/auth/register", json={"invite_token": inv_use["invite_token"], "password": "ValidPass123!"}
        )
    ).status_code == 409

    # При архивации сотрудника через DELETE инвайт отзывается (400 при регистрации),
    # а при неактивном сотруднике в БД с неотозванным инвайтом срабатывает защита 409
    emp2 = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Зайцева", "first_name": "Елена", "email": "e.zaitseva@company.ru"},
        )
    ).json()
    inv_emp2 = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp2["id"]})).json()
    assert (await client.delete(f"/api/v1/employees/{emp2['id']}")).status_code == 204
    assert (
        await anon_client.post(
            "/api/v1/auth/register", json={"invite_token": inv_emp2["invite_token"], "password": "ValidPass123!"}
        )
    ).status_code == 400

    emp2_race = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Зайцева", "first_name": "Ольга", "email": "o.zaitseva@company.ru"},
        )
    ).json()
    inv_emp2_race = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp2_race["id"]})).json()
    async with db_session_factory() as session:
        await session.execute(update(Employee).where(Employee.id == emp2_race["id"]).values(is_active=False))
        await session.commit()
    assert (
        await anon_client.post(
            "/api/v1/auth/register",
            json={"invite_token": inv_emp2_race["invite_token"], "password": "ValidPass123!"},
        )
    ).status_code == 409

    # 409 если после выпуска инвайта для сотрудника или его email появилась учётная запись
    emp3 = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Громов", "first_name": "Павел", "email": "p.gromov@company.ru"},
        )
    ).json()
    inv_emp3 = (await client.post("/api/v1/accounts/invites", json={"employee_id": emp3["id"]})).json()
    async with db_session_factory() as session:
        session.add(
            Account(
                employee_id=None,
                email="p.gromov@company.ru",
                password_hash=hash_password("AdminPass123!"),
                system_role=SystemRole.ADMIN,
                is_active=True,
                responsibility_scope=ResponsibilityScope.ALL,
            )
        )
        await session.commit()
    assert (
        await anon_client.post(
            "/api/v1/auth/register", json={"invite_token": inv_emp3["invite_token"], "password": "ValidPass123!"}
        )
    ).status_code == 409


async def test_invite_responsibility_scope_validation_and_transfer(
    anon_client: AsyncClient,
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Инвайт валидирует область ответственности, защищает департамент от удаления и переносит scope при регистрации."""
    import pytest
    from sqlalchemy.exc import IntegrityError

    dept = (await client.post("/api/v1/departments", json={"name": "Инфраструктура"})).json()
    archived_dept = (await client.post("/api/v1/departments", json={"name": "Архивный отдел"})).json()
    assert (await client.patch(f"/api/v1/departments/{archived_dept['id']}", json={"is_active": False})).status_code == 200
    grp1 = (await client.post("/api/v1/control-groups", json={"name": "Группа 1"})).json()
    grp2 = (await client.post("/api/v1/control-groups", json={"name": "Группа 2"})).json()
    archived_grp = (await client.post("/api/v1/control-groups", json={"name": "Архивная группа"})).json()
    assert (await client.delete(f"/api/v1/control-groups/{archived_grp['id']}")).status_code == 204

    emp_dept = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Департов", "first_name": "Илья", "email": "dept.inv@company.ru"},
        )
    ).json()
    emp_grp = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Группов", "first_name": "Олег", "email": "grp.inv@company.ru"},
        )
    ).json()

    # 422: manager без области / с none; employee/admin с чужой областью
    assert (
        await client.post("/api/v1/accounts/invites", json={"employee_id": emp_dept["id"], "system_role": "manager"})
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts/invites",
            json={"employee_id": emp_dept["id"], "system_role": "manager", "responsibility_scope": "none"},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts/invites",
            json={"employee_id": emp_dept["id"], "system_role": "employee", "responsibility_scope": "all"},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/accounts/invites",
            json={
                "employee_id": emp_dept["id"],
                "system_role": "admin",
                "responsibility_scope": "department",
                "scope_department_id": dept["id"],
            },
        )
    ).status_code == 422

    # 404/409 на несуществующих или архивных ссылках
    assert (
        await client.post(
            "/api/v1/accounts/invites",
            json={
                "employee_id": emp_dept["id"],
                "system_role": "manager",
                "responsibility_scope": "department",
                "scope_department_id": 999999,
            },
        )
    ).status_code == 404
    assert (
        await client.post(
            "/api/v1/accounts/invites",
            json={
                "employee_id": emp_dept["id"],
                "system_role": "manager",
                "responsibility_scope": "department",
                "scope_department_id": archived_dept["id"],
            },
        )
    ).status_code == 409
    assert (
        await client.post(
            "/api/v1/accounts/invites",
            json={
                "employee_id": emp_grp["id"],
                "system_role": "manager",
                "responsibility_scope": "groups",
                "scope_group_ids": [999999],
            },
        )
    ).status_code == 404
    assert (
        await client.post(
            "/api/v1/accounts/invites",
            json={
                "employee_id": emp_grp["id"],
                "system_role": "manager",
                "responsibility_scope": "groups",
                "scope_group_ids": [archived_grp["id"]],
            },
        )
    ).status_code == 409

    # Выпуск manager-инвайта с department блокирует DELETE подразделения (409) и переносит область при регистрации
    inv_dept = (
        await client.post(
            "/api/v1/accounts/invites",
            json={
                "employee_id": emp_dept["id"],
                "system_role": "manager",
                "responsibility_scope": "department",
                "scope_department_id": dept["id"],
            },
        )
    ).json()
    assert inv_dept["responsibility_scope"] == "department"
    assert inv_dept["scope_department_id"] == dept["id"]
    assert inv_dept["scope_group_ids"] == []
    assert (await client.delete(f"/api/v1/departments/{dept['id']}")).status_code == 409

    reg_dept = await anon_client.post(
        "/api/v1/auth/register",
        json={"invite_token": inv_dept["invite_token"], "password": "Password123!"},
    )
    assert reg_dept.status_code == 201
    assert reg_dept.json()["account"]["responsibility_scope"] == "department"
    assert reg_dept.json()["account"]["scope_department_id"] == dept["id"]
    assert reg_dept.json()["account"]["scope_group_ids"] == []

    # Выпуск manager-инвайта с groups дедуплицирует/сортирует ID и переносит их в созданную УЗ
    inv_grp_resp = await client.post(
        "/api/v1/accounts/invites",
        json={
            "employee_id": emp_grp["id"],
            "system_role": "manager",
            "responsibility_scope": "groups",
            "scope_group_ids": [grp2["id"], grp1["id"], grp2["id"]],
        },
    )
    assert inv_grp_resp.status_code == 201
    inv_grp = inv_grp_resp.json()
    assert inv_grp["responsibility_scope"] == "groups"
    assert inv_grp["scope_department_id"] is None
    assert inv_grp["scope_group_ids"] == sorted([grp1["id"], grp2["id"]])

    listed = await client.get("/api/v1/accounts/invites", params={"employee_id": emp_grp["id"]})
    assert listed.status_code == 200
    assert listed.json()["items"][0]["scope_group_ids"] == sorted([grp1["id"], grp2["id"]])

    reg_grp = await anon_client.post(
        "/api/v1/auth/register",
        json={"invite_token": inv_grp["invite_token"], "password": "Password123!"},
    )
    assert reg_grp.status_code == 201
    assert reg_grp.json()["account"]["responsibility_scope"] == "groups"
    assert reg_grp.json()["account"]["scope_department_id"] is None
    assert reg_grp.json()["account"]["scope_group_ids"] == sorted([grp1["id"], grp2["id"]])

    # CHECK-ограничения на уровне БД отклоняют несогласованные пары role <-> scope
    async with db_session_factory() as session:
        session.add(
            Account(
                employee_id=None,
                email="bad-admin@company.ru",
                password_hash=hash_password("Password123!"),
                system_role=SystemRole.ADMIN,
                is_active=True,
                responsibility_scope=ResponsibilityScope.NONE,
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()

        session.add(
            AccountInvite(
                employee_id=emp_grp["id"],
                system_role=SystemRole.MANAGER,
                responsibility_scope=ResponsibilityScope.NONE,
                token_hash=hash_token("bad-manager-invite"),
                expires_at=datetime.now(UTC) + timedelta(hours=1),
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()

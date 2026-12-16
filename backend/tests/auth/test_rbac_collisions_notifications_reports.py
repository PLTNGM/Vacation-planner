from datetime import date, timedelta

from httpx import AsyncClient

from src.models.account import SystemRole
from tests.conftest import AuthClientFactory
from tests.vacation_collisions_gantt_and_notifications._helpers import (
    accrue_year,
    assign_member_roles,
    create_control_group,
    create_employee,
    create_role,
    create_vacation_request,
    next_monday,
)


async def test_collisions_rbac_requires_manager_or_admin(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
) -> None:
    """Аналитика коллизий отклоняет анонимов (401) и employee (403), но доступна manager и admin."""
    today = date.today()
    group = await create_control_group(client, "Платформа")

    for url in (
        f"/api/v1/collisions?year={today.year}",
        f"/api/v1/control-groups/{group['id']}/collisions?year={today.year}",
    ):
        anon_resp = await anon_client.get(url)
        assert anon_resp.status_code == 401
        assert anon_resp.headers.get("www-authenticate") == "Bearer"

        emp_resp = await employee_client.get(url)
        assert emp_resp.status_code == 403

        mgr_resp = await manager_client.get(url)
        assert mgr_resp.status_code == 200, mgr_resp.text

        admin_resp = await client.get(url)
        assert admin_resp.status_code == 200, admin_resp.text


async def test_reports_xlsx_rbac_requires_manager_or_admin(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
) -> None:
    """Выгрузка графика отпусков в .xlsx отклоняет анонимов (401) и employee (403), но доступна manager и admin."""
    url = f"/api/v1/reports/vacation-schedule.xlsx?year={date.today().year}"

    anon_resp = await anon_client.get(url)
    assert anon_resp.status_code == 401
    assert anon_resp.headers.get("www-authenticate") == "Bearer"

    emp_resp = await employee_client.get(url)
    assert emp_resp.status_code == 403

    for privileged_client in (manager_client, client):
        resp = await privileged_client.get(url)
        assert resp.status_code == 200, resp.text
        assert resp.headers["content-type"] == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def _setup_collision_group(
    admin_client: AsyncClient,
    *,
    group_name: str = "Платформа",
) -> tuple[dict[str, object], dict[str, object], dict[str, object], dict[str, object]]:
    """Создаёт группу с ролью и двумя сотрудниками, у которых пересекаются будущие отпуска."""
    today = date.today()
    mon = next_monday(today + timedelta(days=14))
    fri = mon + timedelta(days=4)

    role = await create_role(admin_client, f"Роль-{group_name}", "#1E88E5")
    group = await create_control_group(admin_client, group_name)
    emp1 = await create_employee(
        admin_client,
        "Иванов",
        "Иван",
        f"ivanov-{group['id']}@example.com",
    )
    emp2 = await create_employee(
        admin_client,
        "Петров",
        "Пётр",
        f"petrov-{group['id']}@example.com",
    )
    await assign_member_roles(admin_client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(admin_client, group["id"], emp2["id"], [role["id"]])
    await accrue_year(admin_client, emp1["id"], mon.year)
    await accrue_year(admin_client, emp2["id"], mon.year)
    await create_vacation_request(admin_client, emp1["id"], mon.isoformat(), fri.isoformat())
    await create_vacation_request(admin_client, emp2["id"], mon.isoformat(), fri.isoformat())
    return group, role, emp1, emp2


async def test_list_notifications_rbac_and_employee_filtering(
    anon_client: AsyncClient,
    client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """GET /notifications требует токен; employee видит только свои уведомления (403 на чужой фильтр)."""
    anon_resp = await anon_client.get("/api/v1/notifications")
    assert anon_resp.status_code == 401
    assert anon_resp.headers.get("www-authenticate") == "Bearer"

    group, _role, emp1, emp2 = await _setup_collision_group(client)
    emp1_id = int(str(emp1["id"]))
    emp2_id = int(str(emp2["id"]))

    dispatch_resp = await client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group["id"]},
    )
    assert dispatch_resp.status_code == 200, dispatch_resp.text
    assert dispatch_resp.json()["created"] == 2

    emp1_client, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email=str(emp1["email"]),
        employee_id=emp1_id,
    )

    own_implicit = await emp1_client.get("/api/v1/notifications")
    assert own_implicit.status_code == 200, own_implicit.text
    assert own_implicit.json()["total"] == 1
    assert [item["recipient_employee_id"] for item in own_implicit.json()["items"]] == [emp1_id]

    own_explicit = await emp1_client.get("/api/v1/notifications", params={"recipient_employee_id": emp1_id})
    assert own_explicit.status_code == 200, own_explicit.text
    assert own_explicit.json()["total"] == 1
    assert [item["recipient_employee_id"] for item in own_explicit.json()["items"]] == [emp1_id]

    foreign_resp = await emp1_client.get("/api/v1/notifications", params={"recipient_employee_id": emp2_id})
    assert foreign_resp.status_code == 403

    for privileged_client in (manager_client, client):
        all_resp = await privileged_client.get("/api/v1/notifications")
        assert all_resp.status_code == 200
        assert all_resp.json()["total"] == 2

        filtered_resp = await privileged_client.get(
            "/api/v1/notifications",
            params={"recipient_employee_id": emp2_id},
        )
        assert filtered_resp.status_code == 200
        assert filtered_resp.json()["total"] == 1
        assert [item["recipient_employee_id"] for item in filtered_resp.json()["items"]] == [emp2_id]


async def test_dispatch_collision_notifications_rbac_and_sender_rules(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """POST /notifications/collisions: 401/403, автоподстановка и антиспуфинг manager, явный null у admin."""
    group1, _role1, emp1, emp2 = await _setup_collision_group(client, group_name="Группа-1")
    group2, _role2, _emp3, _emp4 = await _setup_collision_group(client, group_name="Группа-2")
    group3, _role3, _emp5, _emp6 = await _setup_collision_group(client, group_name="Группа-3")

    anon_resp = await anon_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group1["id"]},
    )
    assert anon_resp.status_code == 401
    assert anon_resp.headers.get("www-authenticate") == "Bearer"

    emp_resp = await employee_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group1["id"]},
    )
    assert emp_resp.status_code == 403

    mgr_client, mgr_account = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
    )
    assert mgr_account.employee_id is not None

    # Попытка manager подменить sender_employee_id отклоняется с 403
    spoof_resp = await mgr_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group1["id"], "sender_employee_id": emp1["id"]},
    )
    assert spoof_resp.status_code == 403

    # Без sender_employee_id и с явным null у manager подставляется current_account.employee_id
    mgr_auto_resp = await mgr_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group1["id"]},
    )
    assert mgr_auto_resp.status_code == 200, mgr_auto_resp.text
    assert mgr_auto_resp.json()["created"] == 2
    assert {item["sender_employee_id"] for item in mgr_auto_resp.json()["items"]} == {mgr_account.employee_id}

    mgr_null_resp = await mgr_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group1["id"], "sender_employee_id": None, "message": "Обновление от руководителя"},
    )
    assert mgr_null_resp.status_code == 200, mgr_null_resp.text
    assert mgr_null_resp.json()["updated"] == 2
    assert {item["sender_employee_id"] for item in mgr_null_resp.json()["items"]} == {mgr_account.employee_id}

    # Явная передача собственного employee_id у manager разрешена
    mgr_explicit_resp = await mgr_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group1["id"], "sender_employee_id": mgr_account.employee_id},
    )
    assert mgr_explicit_resp.status_code == 200, mgr_explicit_resp.text

    # Технический admin без employee_id: при отсутствии sender остаётся None, при указании — ставится переданный
    tech_admin_auto = await client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group2["id"]},
    )
    assert tech_admin_auto.status_code == 200, tech_admin_auto.text
    assert tech_admin_auto.json()["created"] == 2
    assert {item["sender_employee_id"] for item in tech_admin_auto.json()["items"]} == {None}

    tech_admin_explicit = await client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group2["id"], "sender_employee_id": emp1["id"]},
    )
    assert tech_admin_explicit.status_code == 200, tech_admin_explicit.text
    assert {item["sender_employee_id"] for item in tech_admin_explicit.json()["items"]} == {emp1["id"]}

    # Admin с привязанным employee_id:
    # - если sender_employee_id не передан -> подставляется свой;
    # - если явно передан null -> остаётся None;
    # - если передан произвольный ID -> используется переданный.
    admin_emp_client, admin_emp_account = await auth_client_factory(
        system_role=SystemRole.ADMIN,
        create_employee=True,
    )
    assert admin_emp_account.employee_id is not None

    admin_emp_explicit_null = await admin_emp_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group3["id"], "sender_employee_id": None},
    )
    assert admin_emp_explicit_null.status_code == 200, admin_emp_explicit_null.text
    assert admin_emp_explicit_null.json()["created"] == 2
    assert {item["sender_employee_id"] for item in admin_emp_explicit_null.json()["items"]} == {None}

    admin_emp_omitted = await admin_emp_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group3["id"]},
    )
    assert admin_emp_omitted.status_code == 200, admin_emp_omitted.text
    assert admin_emp_omitted.json()["updated"] == 2
    assert {item["sender_employee_id"] for item in admin_emp_omitted.json()["items"]} == {admin_emp_account.employee_id}

    admin_emp_arbitrary = await admin_emp_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group3["id"], "sender_employee_id": emp2["id"]},
    )
    assert admin_emp_arbitrary.status_code == 200, admin_emp_arbitrary.text
    assert {item["sender_employee_id"] for item in admin_emp_arbitrary.json()["items"]} == {emp2["id"]}


async def test_notifications_read_and_read_all_rbac_and_ownership(
    anon_client: AsyncClient,
    client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """read и read-all требуют токен; employee отмечает только свои уведомления без мутации чужих при 403."""
    group1, _role1, emp1, emp2 = await _setup_collision_group(client, group_name="Чтение-1")
    group2, _role2, emp3, emp4 = await _setup_collision_group(client, group_name="Чтение-2")
    emp1_id = int(str(emp1["id"]))
    emp2_id = int(str(emp2["id"]))
    emp3_id = int(str(emp3["id"]))
    emp4_id = int(str(emp4["id"]))

    d1 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group1["id"]})
    assert d1.status_code == 200 and d1.json()["created"] == 2
    by_recipient_1 = {item["recipient_employee_id"]: item["id"] for item in d1.json()["items"]}
    notif_emp1_id = by_recipient_1[emp1_id]
    notif_emp2_id = by_recipient_1[emp2_id]

    d2 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group2["id"]})
    assert d2.status_code == 200 and d2.json()["created"] == 2
    by_recipient_2 = {item["recipient_employee_id"]: item["id"] for item in d2.json()["items"]}
    notif_emp4_id = by_recipient_2[emp4_id]

    emp1_client, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email=str(emp1["email"]),
        employee_id=emp1_id,
    )
    emp2_client, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        email=str(emp2["email"]),
        employee_id=emp2_id,
    )

    # Анонимные запросы отклоняются с 401
    anon_single = await anon_client.post(f"/api/v1/notifications/{notif_emp1_id}/read")
    assert anon_single.status_code == 401
    assert anon_single.headers.get("www-authenticate") == "Bearer"

    anon_all = await anon_client.post("/api/v1/notifications/read-all", json={"recipient_employee_id": emp1_id})
    assert anon_all.status_code == 401
    assert anon_all.headers.get("www-authenticate") == "Bearer"

    # Несуществующее уведомление возвращает 404 даже для employee
    assert (await emp1_client.post("/api/v1/notifications/999999/read")).status_code == 404

    # Попытка employee отметить чужое уведомление -> 403 без изменения read_at в БД
    foreign_single = await emp1_client.post(f"/api/v1/notifications/{notif_emp2_id}/read")
    assert foreign_single.status_code == 403

    emp2_before = await emp2_client.get("/api/v1/notifications")
    assert emp2_before.status_code == 200
    assert emp2_before.json()["unread_count"] == 1
    assert emp2_before.json()["items"][0]["is_read"] is False
    assert emp2_before.json()["items"][0]["read_at"] is None

    # Попытка employee выполнить read-all для чужого сотрудника -> 403
    foreign_all = await emp1_client.post("/api/v1/notifications/read-all", json={"recipient_employee_id": emp2_id})
    assert foreign_all.status_code == 403

    emp2_after_forbidden_all = await emp2_client.get("/api/v1/notifications")
    assert emp2_after_forbidden_all.json()["unread_count"] == 1

    # Собственное одиночное и массовое прочтение для employee разрешено
    own_single = await emp1_client.post(f"/api/v1/notifications/{notif_emp1_id}/read")
    assert own_single.status_code == 200, own_single.text
    assert own_single.json()["is_read"] is True

    own_all = await emp1_client.post("/api/v1/notifications/read-all", json={"recipient_employee_id": emp1_id})
    assert own_all.status_code == 200, own_all.text
    assert own_all.json()["updated_count"] == 0

    # manager и admin могут отмечать любые уведомления (одиночно и массово)
    mgr_single = await manager_client.post(f"/api/v1/notifications/{notif_emp2_id}/read")
    assert mgr_single.status_code == 200, mgr_single.text
    assert mgr_single.json()["is_read"] is True

    mgr_all = await manager_client.post("/api/v1/notifications/read-all", json={"recipient_employee_id": emp3_id})
    assert mgr_all.status_code == 200, mgr_all.text
    assert mgr_all.json()["updated_count"] == 1

    admin_single = await client.post(f"/api/v1/notifications/{notif_emp4_id}/read")
    assert admin_single.status_code == 200, admin_single.text
    assert admin_single.json()["is_read"] is True

    admin_all = await client.post("/api/v1/notifications/read-all", json={"recipient_employee_id": emp4_id})
    assert admin_all.status_code == 200, admin_all.text
    assert admin_all.json()["updated_count"] == 0

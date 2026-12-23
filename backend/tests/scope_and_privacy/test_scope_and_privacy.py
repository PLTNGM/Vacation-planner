from datetime import date, timedelta

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import ResponsibilityScope, SystemRole
from src.models.department import Department
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from tests.conftest import AuthClientFactory
from tests.vacation_collisions_gantt_and_notifications._helpers import (
    accrue_year,
    approve_vacation_request,
    assign_member_roles,
    create_control_group,
    create_employee,
    create_role,
    create_vacation_request,
    next_monday,
)


async def _create_department(admin_client: AsyncClient, name: str, parent_id: int | None = None) -> dict[str, object]:
    payload: dict[str, object] = {"name": name}
    if parent_id is not None:
        payload["parent_id"] = parent_id
    resp = await admin_client.post("/api/v1/departments", json=payload)
    assert resp.status_code == 201, resp.text
    return dict(resp.json())


async def test_manager_groups_scope_empty_and_isolated(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """manager с scope=groups и пустым списком получает пустые выборки; с группами — только свой контур и 403 на чужой."""
    role = await create_role(client, "Разработчик", "#1976D2")
    group_a = await create_control_group(client, "Группа А")
    group_b = await create_control_group(client, "Группа Б")

    emp_a = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Альфов", "first_name": "Алексей", "email": "alpha@company.ru", "tab_number": "TAB-A"},
        )
    ).json()
    emp_a2 = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Альфов2", "first_name": "Антон", "email": "alpha2@company.ru", "tab_number": "TAB-A2"},
        )
    ).json()
    emp_b = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Бетов", "first_name": "Борис", "email": "beta@company.ru", "tab_number": "TAB-B"},
        )
    ).json()
    emp_b2 = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Бетов2", "first_name": "Богдан", "email": "beta2@company.ru", "tab_number": "TAB-B2"},
        )
    ).json()
    await assign_member_roles(client, group_a["id"], emp_a["id"], [role["id"]])
    await assign_member_roles(client, group_a["id"], emp_a2["id"], [role["id"]])
    await assign_member_roles(client, group_b["id"], emp_b["id"], [role["id"]])
    await assign_member_roles(client, group_b["id"], emp_b2["id"], [role["id"]])

    mon = next_monday(date.today() + timedelta(days=20))
    fri = mon + timedelta(days=4)
    for emp in (emp_a, emp_a2, emp_b, emp_b2):
        await accrue_year(client, emp["id"], mon.year)
    req_a = await create_vacation_request(client, emp_a["id"], mon.isoformat(), fri.isoformat())
    await create_vacation_request(client, emp_a2["id"], mon.isoformat(), fri.isoformat())
    req_b = await create_vacation_request(client, emp_b["id"], mon.isoformat(), fri.isoformat())
    await create_vacation_request(client, emp_b2["id"], mon.isoformat(), fri.isoformat())

    dispatch_b = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group_b["id"]})
    assert dispatch_b.status_code == 200, dispatch_b.text
    notif_b_id = dispatch_b.json()["items"][0]["id"]
    dispatch_a = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group_a["id"]})
    assert dispatch_a.status_code == 200, dispatch_a.text

    # Пустой список групп
    empty_mgr, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[],
    )
    assert (await empty_mgr.get("/api/v1/control-groups")).json()["items"] == []
    assert (await empty_mgr.get("/api/v1/employees")).json()["items"] == []
    assert (await empty_mgr.get("/api/v1/vacation-requests")).json()["items"] == []
    assert (await empty_mgr.get("/api/v1/vacation-balances")).json()["items"] == []
    assert (await empty_mgr.get("/api/v1/collisions", params={"year": mon.year})).json() == []
    assert (await empty_mgr.get("/api/v1/notifications")).json()["items"] == []
    assert (await empty_mgr.get(f"/api/v1/control-groups/{group_a['id']}")).status_code == 403
    assert (await empty_mgr.get(f"/api/v1/control-groups/{group_a['id']}/gantt", params={"year": mon.year})).status_code == 403
    assert (await empty_mgr.get(f"/api/v1/employees/{emp_a['id']}")).status_code == 403
    assert (await empty_mgr.get(f"/api/v1/vacation-requests/{req_a['id']}")).status_code == 403
    assert (await empty_mgr.get(f"/api/v1/employees/{emp_a['id']}/vacation-balance")).status_code == 403
    assert (await empty_mgr.get(f"/api/v1/employees/{emp_a['id']}/compliance", params={"year": mon.year})).status_code == 403

    # Назначена только группа А
    mgr_a, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group_a["id"]],
    )
    me_resp = await mgr_a.get("/api/v1/auth/me")
    assert me_resp.status_code == 200
    assert me_resp.json()["scope_group_ids"] == [group_a["id"]]

    assert [g["id"] for g in (await mgr_a.get("/api/v1/control-groups")).json()["items"]] == [group_a["id"]]
    assert {e["id"] for e in (await mgr_a.get("/api/v1/employees")).json()["items"]} == {emp_a["id"], emp_a2["id"]}
    assert req_a["id"] in {r["id"] for r in (await mgr_a.get("/api/v1/vacation-requests")).json()["items"]}
    assert req_b["id"] not in {r["id"] for r in (await mgr_a.get("/api/v1/vacation-requests")).json()["items"]}
    assert {b["employee_id"] for b in (await mgr_a.get("/api/v1/vacation-balances")).json()["items"]} == {
        emp_a["id"],
        emp_a2["id"],
    }
    assert {c["control_group_id"] for c in (await mgr_a.get("/api/v1/collisions", params={"year": mon.year})).json()} == {
        group_a["id"]
    }
    assert {n["control_group_id"] for n in (await mgr_a.get("/api/v1/notifications")).json()["items"]} == {group_a["id"]}

    # Своя группа и сотрудник доступны
    assert (await mgr_a.get(f"/api/v1/control-groups/{group_a['id']}")).status_code == 200
    assert (await mgr_a.get(f"/api/v1/control-groups/{group_a['id']}/gantt", params={"year": mon.year})).status_code == 200
    assert (await mgr_a.get(f"/api/v1/control-groups/{group_a['id']}/collisions", params={"year": mon.year})).status_code == 200
    assert (await mgr_a.get(f"/api/v1/employees/{emp_a['id']}")).status_code == 200
    assert (await mgr_a.get(f"/api/v1/vacation-requests/{req_a['id']}")).status_code == 200
    assert (await mgr_a.get(f"/api/v1/employees/{emp_a['id']}/vacation-balance")).status_code == 200
    assert (await mgr_a.get(f"/api/v1/employees/{emp_a['id']}/vacation-balance/entries")).status_code == 200
    assert (await mgr_a.get(f"/api/v1/employees/{emp_a['id']}/compliance", params={"year": mon.year})).status_code == 200
    assert (
        await mgr_a.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": mon.year, "control_group_id": group_a["id"]},
        )
    ).status_code == 200

    # Чужие сущности -> 403
    assert (await mgr_a.get(f"/api/v1/control-groups/{group_b['id']}")).status_code == 403
    assert (await mgr_a.get(f"/api/v1/control-groups/{group_b['id']}/gantt", params={"year": mon.year})).status_code == 403
    assert (await mgr_a.get(f"/api/v1/control-groups/{group_b['id']}/collisions", params={"year": mon.year})).status_code == 403
    assert (await mgr_a.get(f"/api/v1/employees/{emp_b['id']}")).status_code == 403
    assert (await mgr_a.get("/api/v1/employees", params={"control_group_id": group_b["id"]})).status_code == 403
    assert (await mgr_a.get(f"/api/v1/vacation-requests/{req_b['id']}")).status_code == 403
    assert (await mgr_a.get("/api/v1/vacation-requests", params={"employee_id": emp_b["id"]})).status_code == 403
    assert (await mgr_a.patch(f"/api/v1/vacation-requests/{req_b['id']}", json={"comment": "нет"})).status_code == 403
    assert (await mgr_a.post(f"/api/v1/vacation-requests/{req_b['id']}/approve")).status_code == 403
    assert (await mgr_a.post(f"/api/v1/vacation-requests/{req_b['id']}/reject")).status_code == 403
    assert (await mgr_a.post(f"/api/v1/vacation-requests/{req_b['id']}/cancel")).status_code == 403
    assert (
        await mgr_a.post(
            "/api/v1/vacation-requests",
            json={
                "employee_id": emp_b["id"],
                "periods": [
                    {
                        "start_date": (mon + timedelta(days=14)).isoformat(),
                        "end_date": (fri + timedelta(days=14)).isoformat(),
                    }
                ],
            },
        )
    ).status_code == 403
    assert (await mgr_a.get(f"/api/v1/employees/{emp_b['id']}/vacation-balance")).status_code == 403
    assert (await mgr_a.get(f"/api/v1/employees/{emp_b['id']}/vacation-balance/entries")).status_code == 403
    assert (await mgr_a.get(f"/api/v1/employees/{emp_b['id']}/compliance", params={"year": mon.year})).status_code == 403
    assert (
        await mgr_a.get(
            "/api/v1/reports/vacation-schedule.xlsx",
            params={"year": mon.year, "control_group_id": group_b["id"]},
        )
    ).status_code == 403
    assert (await mgr_a.post("/api/v1/notifications/collisions", json={"control_group_id": group_b["id"]})).status_code == 403
    assert (await mgr_a.post(f"/api/v1/notifications/{notif_b_id}/read")).status_code == 403
    assert (await mgr_a.post("/api/v1/notifications/read-all", json={"recipient_employee_id": emp_b["id"]})).status_code == 403
    assert (await mgr_a.get("/api/v1/employees/999999")).status_code == 404
    assert (await mgr_a.get("/api/v1/vacation-requests/999999")).status_code == 404
    assert (await mgr_a.get("/api/v1/control-groups/999999")).status_code == 404


async def test_manager_department_recursive_union_and_cross_dept_readonly(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """manager с scope=department видит дерево подразделений (UNION без зацикливания) и read-only контекст на Ганте."""
    root = await _create_department(client, "Департамент ИТ")
    child = await _create_department(client, "Отдел разработки", parent_id=int(str(root["id"])))
    grandchild = await _create_department(client, "Группа бэкенда", parent_id=int(str(child["id"])))
    other = await _create_department(client, "Бухгалтерия")

    # Искусственный цикл в БД (другой подграф) не должен приводить к зависанию из-за UNION CTE
    root_id = int(str(root["id"]))
    grandchild_id = int(str(grandchild["id"]))
    async with db_session_factory() as session:
        session_typed: AsyncSession = session
        await session_typed.execute(update(Department).where(Department.id == root_id).values(parent_id=grandchild_id))
        await session_typed.commit()

    role = await create_role(client, "Инженер", "#2E7D32")
    role_support = await create_role(client, "Поддержка", "#546E7A")
    cross_group = await create_control_group(client, "Кросс-отдельная")
    other_group = await create_control_group(client, "Чужая бухгалтерия")

    emp_root = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Корнев", "first_name": "Кирилл", "email": "root@company.ru", "department_id": root_id},
        )
    ).json()
    emp_grandchild = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Внуков",
                "first_name": "Виктор",
                "email": "grandchild@company.ru",
                "department_id": grandchild_id,
            },
        )
    ).json()
    emp_other = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Чужов",
                "first_name": "Чеслав",
                "email": "other@company.ru",
                "tab_number": "FIN-01",
                "department_id": int(str(other["id"])),
            },
        )
    ).json()

    await assign_member_roles(client, cross_group["id"], emp_root["id"], [role["id"]])
    await assign_member_roles(client, cross_group["id"], emp_grandchild["id"], [role_support["id"]])
    await assign_member_roles(client, cross_group["id"], emp_other["id"], [role["id"]])
    await assign_member_roles(client, other_group["id"], emp_other["id"], [role["id"]])

    mon = next_monday(date.today() + timedelta(days=20))
    fri = mon + timedelta(days=4)
    for emp in (emp_root, emp_grandchild, emp_other):
        await accrue_year(client, emp["id"], mon.year)
    req_root = await create_vacation_request(client, emp_root["id"], mon.isoformat(), fri.isoformat())
    req_other = await create_vacation_request(client, emp_other["id"], mon.isoformat(), fri.isoformat())

    mgr_dept, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.DEPARTMENT,
        scope_department_id=root_id,
    )

    # Списки строго ограничены своим деревом (без emp_other)
    emp_list = (await mgr_dept.get("/api/v1/employees")).json()["items"]
    assert {e["id"] for e in emp_list} == {emp_root["id"], emp_grandchild["id"]}
    assert [r["id"] for r in (await mgr_dept.get("/api/v1/vacation-requests")).json()["items"]] == [req_root["id"]]
    assert {b["employee_id"] for b in (await mgr_dept.get("/api/v1/vacation-balances")).json()["items"]} == {
        emp_root["id"],
        emp_grandchild["id"],
    }

    # Группы: кросс-отдельная видна, чисто чужая — нет (403)
    assert [g["id"] for g in (await mgr_dept.get("/api/v1/control-groups")).json()["items"]] == [cross_group["id"]]
    assert (await mgr_dept.get(f"/api/v1/control-groups/{other_group['id']}")).status_code == 403
    assert (await mgr_dept.get(f"/api/v1/control-groups/{cross_group['id']}")).status_code == 200
    group_detail = (await mgr_dept.get(f"/api/v1/control-groups/{cross_group['id']}")).json()
    members_by_id = {m["employee_id"]: m for m in group_detail["members"]}
    assert "email" not in members_by_id[emp_other["id"]]
    assert members_by_id[emp_root["id"]]["email"] == "root@company.ru"

    # Гант кросс-отдельной группы: чужой сотрудник как read-only контекст, compliance=None, коллизия считается!
    gantt_resp = await mgr_dept.get(f"/api/v1/control-groups/{cross_group['id']}/gantt", params={"year": mon.year})
    assert gantt_resp.status_code == 200, gantt_resp.text
    gantt = gantt_resp.json()
    gantt_members = {m["employee_id"]: m for m in gantt["members"]}
    assert set(gantt_members) == {emp_root["id"], emp_grandchild["id"], emp_other["id"]}
    assert gantt_members[emp_root["id"]]["compliance"] is not None
    assert gantt_members[emp_root["id"]]["is_read_only"] is False
    assert gantt_members[emp_other["id"]]["compliance"] is None
    assert gantt_members[emp_other["id"]]["is_read_only"] is True
    assert len(gantt_members[emp_other["id"]]["vacations"]) == 1
    assert len(gantt["collisions"]) == 1

    # Прямой доступ и мутации по emp_other -> 403
    assert (await mgr_dept.get(f"/api/v1/employees/{emp_other['id']}")).status_code == 403
    assert (await mgr_dept.get(f"/api/v1/vacation-requests/{req_other['id']}")).status_code == 403
    assert (await mgr_dept.post(f"/api/v1/vacation-requests/{req_other['id']}/approve")).status_code == 403
    assert (await mgr_dept.get(f"/api/v1/employees/{emp_other['id']}/vacation-balance")).status_code == 403
    assert (await mgr_dept.get(f"/api/v1/employees/{emp_other['id']}/compliance", params={"year": mon.year})).status_code == 403

    # Выгрузка Excel по кросс-отдельной группе включает только сотрудников своего дерева
    from io import BytesIO

    from openpyxl import load_workbook

    xlsx_resp = await mgr_dept.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": mon.year, "control_group_id": cross_group["id"], "status": "pending"},
    )
    assert xlsx_resp.status_code == 200
    wb = load_workbook(BytesIO(xlsx_resp.content))
    ws = wb["График отпусков"]
    sheet_text = " ".join(str(cell) for row in ws.iter_rows(values_only=True) for cell in row if cell is not None)
    assert "Корнев" in sheet_text
    assert "Чужов" not in sheet_text

    # Поправляем цикл обратно, чтобы дальнейший код не мешал (необязательно, TRUNCATE чистит)
    async with db_session_factory() as session:
        session_typed = session
        await session_typed.execute(update(Department).where(Department.id == root_id).values(parent_id=None))
        await session_typed.commit()
    _ = (VacationRequest, VacationRequestStatus, approve_vacation_request, create_employee)


async def test_employee_privacy_groups_directory_and_gantt(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """employee видит только свои группы, усечённых коллег без HR-полей и приватный Гант без коллизий."""
    role = await create_role(client, "Аналитик", "#EF6C00")
    own_group = await create_control_group(client, "Своя группа")
    shared_extra_group = await create_control_group(client, "Другая группа коллеги")
    foreign_group = await create_control_group(client, "Чужая группа")

    emp_self_client, emp_self_acc = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        create_employee=True,
    )
    assert emp_self_acc.employee_id is not None
    emp_self_id = emp_self_acc.employee_id

    colleague = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Коллегин",
                "first_name": "Константин",
                "email": "secret-colleague@company.ru",
                "tab_number": "COL-999",
                "annual_vacation_days": 35,
            },
        )
    ).json()
    outsider = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Посторонний",
                "first_name": "Павел",
                "email": "outsider@company.ru",
                "tab_number": "OUT-111",
            },
        )
    ).json()
    reviewer = await create_employee(client, "Ревьюеров", "Роман", "rev@company.ru")

    await assign_member_roles(client, own_group["id"], emp_self_id, [role["id"]])
    await assign_member_roles(client, own_group["id"], colleague["id"], [role["id"]])
    await assign_member_roles(client, shared_extra_group["id"], colleague["id"], [role["id"]])
    await assign_member_roles(client, foreign_group["id"], outsider["id"], [role["id"]])

    mon = next_monday(date.today() + timedelta(days=20))
    fri = mon + timedelta(days=4)
    for emp_id in (emp_self_id, colleague["id"]):
        await accrue_year(client, emp_id, mon.year)

    # Свои заявки: pending и rejected
    req_self_pending = await create_vacation_request(client, emp_self_id, mon.isoformat(), fri.isoformat())
    req_self_rejected = await create_vacation_request(
        client,
        emp_self_id,
        (mon + timedelta(days=14)).isoformat(),
        (fri + timedelta(days=14)).isoformat(),
    )
    rej_resp = await client.post(
        f"/api/v1/vacation-requests/{req_self_rejected['id']}/reject",
        json={"reviewer_id": reviewer["id"]},
    )
    assert rej_resp.status_code == 200

    # Заявки коллеги: pending (должна быть видна, создаёт пересечение с emp_self) и rejected (скрыта!)
    req_col_pending = await create_vacation_request(client, colleague["id"], mon.isoformat(), fri.isoformat())
    req_col_rejected = await create_vacation_request(
        client,
        colleague["id"],
        (mon + timedelta(days=21)).isoformat(),
        (fri + timedelta(days=21)).isoformat(),
    )
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req_col_rejected['id']}/reject",
            json={"reviewer_id": reviewer["id"]},
        )
    ).status_code == 200

    # Контрольные группы
    assert [g["id"] for g in (await emp_self_client.get("/api/v1/control-groups")).json()["items"]] == [own_group["id"]]
    assert (await emp_self_client.get(f"/api/v1/control-groups/{foreign_group['id']}")).status_code == 403
    assert (
        await emp_self_client.get(f"/api/v1/control-groups/{foreign_group['id']}/gantt", params={"year": mon.year})
    ).status_code == 403

    # Карточка своей группы скрывает email коллеги
    own_group_detail = (await emp_self_client.get(f"/api/v1/control-groups/{own_group['id']}")).json()
    gm_by_id = {m["employee_id"]: m for m in own_group_detail["members"]}
    assert "email" in gm_by_id[emp_self_id]
    assert "email" not in gm_by_id[colleague["id"]]

    # Список сотрудников: своя полная карточка + усечённая карточка коллеги (без постороннего)
    emp_list_resp = await emp_self_client.get("/api/v1/employees")
    assert emp_list_resp.status_code == 200
    emp_by_id = {item["id"]: item for item in emp_list_resp.json()["items"]}
    assert set(emp_by_id) == {emp_self_id, colleague["id"]}
    assert "email" in emp_by_id[emp_self_id]
    assert "tab_number" in emp_by_id[emp_self_id]
    assert "annual_vacation_days" in emp_by_id[emp_self_id]
    assert "email" not in emp_by_id[colleague["id"]]
    assert "tab_number" not in emp_by_id[colleague["id"]]
    assert "annual_vacation_days" not in emp_by_id[colleague["id"]]

    # Поиск по email/tab_number коллеги не должен находить коллегу
    assert (await emp_self_client.get("/api/v1/employees", params={"q": "secret-colleague"})).json()["items"] == []
    assert (await emp_self_client.get("/api/v1/employees", params={"q": "COL-999"})).json()["items"] == []

    # Карточка коллеги: усечённая, только общие группы; чужой сотрудник -> 403
    col_detail = (await emp_self_client.get(f"/api/v1/employees/{colleague['id']}")).json()
    assert "email" not in col_detail
    assert "tab_number" not in col_detail
    assert "annual_vacation_days" not in col_detail
    assert [g["control_group_id"] for g in col_detail["control_groups"]] == [own_group["id"]]
    assert (await emp_self_client.get(f"/api/v1/employees/{outsider['id']}")).status_code == 403

    # Гант своей группы: свои периоды во всех статусах, у коллеги только pending|approved, collisions=[], compliance=None
    gantt_resp = await emp_self_client.get(f"/api/v1/control-groups/{own_group['id']}/gantt", params={"year": mon.year})
    assert gantt_resp.status_code == 200, gantt_resp.text
    gantt = gantt_resp.json()
    assert gantt["collisions"] == []
    by_id = {m["employee_id"]: m for m in gantt["members"]}
    assert {v["request_id"] for v in by_id[emp_self_id]["vacations"]} == {req_self_pending["id"], req_self_rejected["id"]}
    assert by_id[emp_self_id]["compliance"] is not None
    assert by_id[emp_self_id]["is_read_only"] is False
    assert {v["request_id"] for v in by_id[colleague["id"]]["vacations"]} == {req_col_pending["id"]}
    assert by_id[colleague["id"]]["compliance"] is None
    assert by_id[colleague["id"]]["is_read_only"] is True


async def test_responsible_managers_priority_and_admin_fallback(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Ответственные руководители вычисляются по приоритету groups -> department -> all -> admin_fallback."""
    root = await _create_department(client, "Корень")
    child = await _create_department(client, "Отдел", parent_id=int(str(root["id"])))
    group = await create_control_group(client, "Команда X")
    role = await create_role(client, "Бэкенд", "#123456")

    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp_acc.employee_id is not None
    emp_id = emp_acc.employee_id
    patch_emp = await client.patch(f"/api/v1/employees/{emp_id}", json={"department_id": int(str(child["id"]))})
    assert patch_emp.status_code == 200
    await assign_member_roles(client, group["id"], emp_id, [role["id"]])

    # 1. Нет ни одного manager -> фоллбэк на активных admin (и без раскрытия email тех. админа сотруднику)
    fallback_resp = await emp_client.get(f"/api/v1/employees/{emp_id}/responsible-managers")
    assert fallback_resp.status_code == 200, fallback_resp.text
    assert fallback_resp.json()["scope_tier"] == "admin_fallback"
    assert len(fallback_resp.json()["items"]) == 1
    assert fallback_resp.json()["items"][0]["display_name"] == "Администратор системы"

    admin_view_fallback = await client.get(f"/api/v1/employees/{emp_id}/responsible-managers")
    assert admin_view_fallback.json()["items"][0]["display_name"] == "test-admin@example.com"

    # 2. Есть manager(all) -> приоритет 'all'
    _, mgr_all = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.ALL,
    )
    resp_all = (await emp_client.get(f"/api/v1/employees/{emp_id}/responsible-managers")).json()
    assert resp_all["scope_tier"] == "all"
    assert [i["account_id"] for i in resp_all["items"]] == [mgr_all.id]

    # 3. Добавляем неактивного manager(department) — не должен перебивать all
    await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        is_active=False,
        responsibility_scope=ResponsibilityScope.DEPARTMENT,
        scope_department_id=int(str(root["id"])),
    )
    resp_still_all = (await emp_client.get(f"/api/v1/employees/{emp_id}/responsible-managers")).json()
    assert resp_still_all["scope_tier"] == "all"

    # 4. Активный manager(department) на родительском подразделении -> приоритет 'department'
    _, mgr_dept = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.DEPARTMENT,
        scope_department_id=int(str(root["id"])),
    )
    resp_dept = (await emp_client.get(f"/api/v1/employees/{emp_id}/responsible-managers")).json()
    assert resp_dept["scope_tier"] == "department"
    assert [i["account_id"] for i in resp_dept["items"]] == [mgr_dept.id]

    # 5. Активный manager(groups) на группе сотрудника -> приоритет 'groups'
    _, mgr_grp = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group["id"]],
    )
    resp_grp = (await emp_client.get(f"/api/v1/employees/{emp_id}/responsible-managers")).json()
    assert resp_grp["scope_tier"] == "groups"
    assert [i["account_id"] for i in resp_grp["items"]] == [mgr_grp.id]

    # 6. Чужой сотрудник для employee -> 403
    outsider = await create_employee(client, "Другой", "Дмитрий", "other-rm@company.ru")
    assert (await emp_client.get(f"/api/v1/employees/{outsider['id']}/responsible-managers")).status_code == 403


async def test_manager_department_cross_dept_collisions_hide_revision_and_redact_ids(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """manager(department) не видит чужой revision и получает is_read_only/None ID для чужих pending|approved в коллизиях."""
    dept_it = await _create_department(client, "ИТ-коллизии")
    dept_fin = await _create_department(client, "Финансы-коллизии")
    dept_it_id = int(str(dept_it["id"]))
    dept_fin_id = int(str(dept_fin["id"]))

    role = await create_role(client, "Разработчик-кросс", "#1976D2")
    group = await create_control_group(client, "Кросс-коллизии")

    emp_it = (
        await client.post(
            "/api/v1/employees",
            json={"last_name": "Свой", "first_name": "Сергей", "email": "own-col@company.ru", "department_id": dept_it_id},
        )
    ).json()
    emp_fin = (
        await client.post(
            "/api/v1/employees",
            json={
                "last_name": "Чужой",
                "first_name": "Фёдор",
                "email": "foreign-col@company.ru",
                "department_id": dept_fin_id,
            },
        )
    ).json()
    await assign_member_roles(client, group["id"], emp_it["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp_fin["id"], [role["id"]])

    mon_pending = next_monday(date.today() + timedelta(days=20))
    fri_pending = mon_pending + timedelta(days=4)
    mon_rev = mon_pending + timedelta(days=14)
    fri_rev = mon_rev + timedelta(days=4)
    mon_appr = mon_pending + timedelta(days=28)
    fri_appr = mon_appr + timedelta(days=4)

    for emp in (emp_it, emp_fin):
        await accrue_year(client, emp["id"], mon_appr.year)
        if mon_pending.year != mon_appr.year:
            await accrue_year(client, emp["id"], mon_pending.year)

    # 1. pending + pending -> коллизия видна, но чужой участник помечен is_read_only=True, request_id/period_id=None
    req_it_pending = await create_vacation_request(client, emp_it["id"], mon_pending.isoformat(), fri_pending.isoformat())
    await create_vacation_request(client, emp_fin["id"], mon_pending.isoformat(), fri_pending.isoformat())

    # 2. pending (in-dept) + revision (out-of-dept) -> коллизия должна быть скрыта для manager(department)
    await create_vacation_request(client, emp_it["id"], mon_rev.isoformat(), fri_rev.isoformat())
    req_fin_rev = await create_vacation_request(client, emp_fin["id"], mon_rev.isoformat(), fri_rev.isoformat())
    rev_period_id = req_fin_rev["periods"][0]["id"]
    ret_resp = await client.post(
        f"/api/v1/vacation-requests/{req_fin_rev['id']}/return",
        json={"reason": "collision", "period_ids": [rev_period_id], "comment": "Сдвиньте даты"},
    )
    assert ret_resp.status_code == 200, ret_resp.text

    # 3. approved (in-dept) + approved (out-of-dept) -> коллизия видна, чужой участник redacted
    req_it_appr = await create_vacation_request(client, emp_it["id"], mon_appr.isoformat(), fri_appr.isoformat())
    req_fin_appr = await create_vacation_request(client, emp_fin["id"], mon_appr.isoformat(), fri_appr.isoformat())
    await approve_vacation_request(client, req_it_appr["id"])
    await approve_vacation_request(client, req_fin_appr["id"], force=True)

    mgr_dept, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.DEPARTMENT,
        scope_department_id=dept_it_id,
    )

    date_params = {"date_from": mon_pending.isoformat(), "date_to": fri_appr.isoformat()}
    group_col_resp = await mgr_dept.get(f"/api/v1/control-groups/{group['id']}/collisions", params=date_params)
    assert group_col_resp.status_code == 200, group_col_resp.text
    group_cols = group_col_resp.json()

    summary_col_resp = await mgr_dept.get("/api/v1/collisions", params=date_params)
    assert summary_col_resp.status_code == 200, summary_col_resp.text
    summary_cols = summary_col_resp.json()

    gantt_resp = await mgr_dept.get(f"/api/v1/control-groups/{group['id']}/gantt", params={"year": mon_pending.year})
    assert gantt_resp.status_code == 200, gantt_resp.text
    gantt = gantt_resp.json()
    gantt_cols = [item for item in gantt["collisions"] if mon_pending.isoformat() <= item["start_date"] <= fri_appr.isoformat()]

    # Явный запрос status=revision не должен раскрывать чужую revision-заявку
    rev_only_resp = await mgr_dept.get(
        f"/api/v1/control-groups/{group['id']}/collisions",
        params={**date_params, "status": "revision"},
    )
    assert rev_only_resp.status_code == 200, rev_only_resp.text
    assert rev_only_resp.json() == []

    # На Ганте у чужого сотрудника нет revision-полосы
    gantt_members = {m["employee_id"]: m for m in gantt["members"]}
    assert all(v["status"] != "revision" for v in gantt_members[emp_fin["id"]]["vacations"])

    for source_cols in (group_cols, summary_cols, gantt_cols):
        assert [c["start_date"] for c in source_cols] == [
            mon_pending.isoformat(),
            mon_appr.isoformat(),
        ]
        for col, expected_own_req in zip(source_cols, (req_it_pending, req_it_appr), strict=True):
            by_emp = {p["employee_id"]: p for p in col["participants"]}
            own_p = by_emp[emp_it["id"]]
            foreign_p = by_emp[emp_fin["id"]]
            assert own_p["is_read_only"] is False
            assert own_p["request_id"] == expected_own_req["id"]
            assert own_p["period_id"] == expected_own_req["periods"][0]["id"]
            assert foreign_p["is_read_only"] is True
            assert foreign_p["request_id"] is None
            assert foreign_p["period_id"] is None

    # Для admin видны все 3 коллизии (включая чужой revision) и без редактирования ID
    admin_cols = (await client.get(f"/api/v1/control-groups/{group['id']}/collisions", params=date_params)).json()
    assert len(admin_cols) == 3
    admin_rev_col = next(c for c in admin_cols if c["start_date"] == mon_rev.isoformat())
    admin_foreign = next(p for p in admin_rev_col["participants"] if p["employee_id"] == emp_fin["id"])
    assert admin_foreign["is_read_only"] is False
    assert admin_foreign["request_id"] == req_fin_rev["id"]
    assert admin_foreign["period_id"] == rev_period_id

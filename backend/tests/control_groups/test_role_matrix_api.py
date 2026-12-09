from typing import Any

from httpx import AsyncClient


async def _create_role(client: AsyncClient, name: str, color: str = "#3B82F6") -> dict[str, Any]:
    """Создаёт роль через API и возвращает её JSON."""
    res = await client.post("/api/v1/roles", json={"name": name, "color": color})
    assert res.status_code == 201
    return dict(res.json())


async def _create_employee(
    client: AsyncClient,
    last_name: str,
    first_name: str,
    email: str,
    middle_name: str | None = None,
) -> dict[str, Any]:
    """Создаёт сотрудника через API и возвращает его JSON."""
    res = await client.post(
        "/api/v1/employees",
        json={
            "last_name": last_name,
            "first_name": first_name,
            "middle_name": middle_name,
            "email": email,
        },
    )
    assert res.status_code == 201
    return dict(res.json())


async def _create_group(client: AsyncClient, name: str) -> dict[str, Any]:
    """Создаёт контрольную группу через API и возвращает её JSON."""
    res = await client.post("/api/v1/control-groups", json={"name": name})
    assert res.status_code == 201
    return dict(res.json())


async def test_put_member_roles_assigns_and_returns_sorted_roles(client: AsyncClient) -> None:
    """PUT .../members/{employee_id}/roles назначает роли и возвращает участника с отсортированными ролями."""
    group = await _create_group(client, "Платформа")
    emp = await _create_employee(client, "Иванов", "Иван", "ivan@company.ru", middle_name="Иванович")
    r_dev = await _create_role(client, "Разработчик", "#10B981")
    r_analyst = await _create_role(client, "Аналитик", "#3B82F6")

    response = await client.put(
        f"/api/v1/control-groups/{group['id']}/members/{emp['id']}/roles",
        json={"role_ids": [r_dev["id"], r_analyst["id"]]},
    )
    assert response.status_code == 200
    assert response.json() == {
        "employee_id": emp["id"],
        "last_name": "Иванов",
        "first_name": "Иван",
        "middle_name": "Иванович",
        "full_name": "Иванов Иван Иванович",
        "email": "ivan@company.ru",
        "is_active": True,
        "roles": [
            {"id": r_analyst["id"], "name": "Аналитик", "color": "#3B82F6"},
            {"id": r_dev["id"], "name": "Разработчик", "color": "#10B981"},
        ],
    }


async def test_put_member_roles_idempotent_replace_validation_and_errors(client: AsyncClient) -> None:
    """PUT .../roles идемпотентно синхронизирует роли и обрабатывает 422/404/409."""
    g1 = await _create_group(client, "Группа 1")
    g2 = await _create_group(client, "Группа 2")
    emp = await _create_employee(client, "Петров", "Пётр", "petr@company.ru")
    r_a = await _create_role(client, "Аналитик", "#3B82F6")
    r_b = await _create_role(client, "Разработчик", "#10B981")
    r_c = await _create_role(client, "Тестировщик", "#F59E0B")

    # Первичное назначение и повторный идемпотентный PUT
    first = await client.put(
        f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
        json={"role_ids": [r_a["id"], r_b["id"]]},
    )
    assert first.status_code == 200
    same = await client.put(
        f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
        json={"role_ids": [r_b["id"], r_a["id"]]},
    )
    assert same.status_code == 200
    assert [r["id"] for r in same.json()["roles"]] == [r_a["id"], r_b["id"]]

    # Замена набора: убираем r_a, оставляем r_b, добавляем r_c
    replaced = await client.put(
        f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
        json={"role_ids": [r_c["id"], r_b["id"]]},
    )
    assert replaced.status_code == 200
    assert [r["name"] for r in replaced.json()["roles"]] == ["Разработчик", "Тестировщик"]

    # В другой группе этот же сотрудник может иметь другой набор ролей
    other_group = await client.put(
        f"/api/v1/control-groups/{g2['id']}/members/{emp['id']}/roles",
        json={"role_ids": [r_a["id"]]},
    )
    assert other_group.status_code == 200
    assert [r["id"] for r in other_group.json()["roles"]] == [r_a["id"]]

    # 422 на пустой список, дубликаты, неположительные ID и path params
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
            json={"role_ids": []},
        )
    ).status_code == 422
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
            json={"role_ids": [r_a["id"], r_a["id"]]},
        )
    ).status_code == 422
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
            json={"role_ids": [0]},
        )
    ).status_code == 422
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
            json={"role_ids": [-1]},
        )
    ).status_code == 422
    assert (
        await client.put(
            f"/api/v1/control-groups/0/members/{emp['id']}/roles",
            json={"role_ids": [r_a["id"]]},
        )
    ).status_code == 422

    # 404 при отсутствии группы, сотрудника или одной из ролей
    assert (
        await client.put(
            f"/api/v1/control-groups/999/members/{emp['id']}/roles",
            json={"role_ids": [r_a["id"]]},
        )
    ).status_code == 404
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/999/roles",
            json={"role_ids": [r_a["id"]]},
        )
    ).status_code == 404
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
            json={"role_ids": [r_a["id"], 999]},
        )
    ).status_code == 404

    # 409 при архивной группе
    assert (await client.delete(f"/api/v1/control-groups/{g2['id']}")).status_code == 204
    archived_group_res = await client.put(
        f"/api/v1/control-groups/{g2['id']}/members/{emp['id']}/roles",
        json={"role_ids": [r_a["id"]]},
    )
    assert archived_group_res.status_code == 409

    # 409 при архивном сотруднике
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    archived_emp_res = await client.put(
        f"/api/v1/control-groups/{g1['id']}/members/{emp['id']}/roles",
        json={"role_ids": [r_a["id"]]},
    )
    assert archived_emp_res.status_code == 409


async def test_delete_group_member_and_archived_cleanup(client: AsyncClient) -> None:
    """DELETE .../members/{employee_id} снимает участника с группы (включая архивные) или возвращает 404."""
    g1 = await _create_group(client, "Группа 1")
    g2 = await _create_group(client, "Группа 2")
    emp1 = await _create_employee(client, "Иванов", "Иван", "ivan@company.ru")
    emp2 = await _create_employee(client, "Сидоров", "Сидор", "sidor@company.ru")
    role = await _create_role(client, "Аналитик", "#3B82F6")

    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{emp1['id']}/roles",
            json={"role_ids": [role["id"]]},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/control-groups/{g2['id']}/members/{emp1['id']}/roles",
            json={"role_ids": [role["id"]]},
        )
    ).status_code == 200

    # Успешное исключение из g1 -> 204 и пустое тело
    deleted = await client.delete(f"/api/v1/control-groups/{g1['id']}/members/{emp1['id']}")
    assert deleted.status_code == 204
    assert deleted.content == b""

    # Повторное исключение из g1 -> 404 (уже не состоит)
    assert (await client.delete(f"/api/v1/control-groups/{g1['id']}/members/{emp1['id']}")).status_code == 404

    # Несуществующая группа / сотрудник / несостоящий сотрудник -> 404
    assert (await client.delete(f"/api/v1/control-groups/999/members/{emp1['id']}")).status_code == 404
    assert (await client.delete(f"/api/v1/control-groups/{g1['id']}/members/999")).status_code == 404
    assert (await client.delete(f"/api/v1/control-groups/{g1['id']}/members/{emp2['id']}")).status_code == 404

    # Очистка архивного сотрудника в архивной группе допустима -> 204
    assert (await client.delete(f"/api/v1/employees/{emp1['id']}")).status_code == 204
    assert (await client.delete(f"/api/v1/control-groups/{g2['id']}")).status_code == 204
    archived_cleanup = await client.delete(f"/api/v1/control-groups/{g2['id']}/members/{emp1['id']}")
    assert archived_cleanup.status_code == 204


async def test_delete_assigned_role_returns_409_until_unassigned(client: AsyncClient) -> None:
    """DELETE /api/v1/roles/{id} возвращает 409 при наличии назначений (включая архивные) и 204 после снятия."""
    group = await _create_group(client, "Платформа")
    emp = await _create_employee(client, "Иванов", "Иван", "ivan@company.ru")
    role = await _create_role(client, "Аналитик", "#3B82F6")

    assert (
        await client.put(
            f"/api/v1/control-groups/{group['id']}/members/{emp['id']}/roles",
            json={"role_ids": [role["id"]]},
        )
    ).status_code == 200

    # Удаление назначенной роли -> 409 Conflict
    blocked = await client.delete(f"/api/v1/roles/{role['id']}")
    assert blocked.status_code == 409

    # Даже после архивации сотрудника историческая привязка сохраняется и блокирует удаление роли
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    blocked_archived = await client.delete(f"/api/v1/roles/{role['id']}")
    assert blocked_archived.status_code == 409

    # После снятия сотрудника с группы роль можно удалить
    assert (await client.delete(f"/api/v1/control-groups/{group['id']}/members/{emp['id']}")).status_code == 204
    deleted = await client.delete(f"/api/v1/roles/{role['id']}")
    assert deleted.status_code == 204


async def test_control_groups_list_active_members_count_and_detail_summary(client: AsyncClient) -> None:
    """GET /control-groups считает active_members_count, а GET /{id} возвращает members, role_summary и include_archived."""
    g1 = await _create_group(client, "Альфа")
    g2 = await _create_group(client, "Бета")
    e_petrov = await _create_employee(client, "Петров", "Пётр", "petrov@company.ru")
    e_ivanov_a = await _create_employee(client, "Иванов", "Алексей", "a.ivanov@company.ru")
    e_ivanov_ab = await _create_employee(client, "Иванов", "Алексей", "ab.ivanov@company.ru", middle_name="Борисович")
    r_dev = await _create_role(client, "Разработчик", "#10B981")
    r_analyst = await _create_role(client, "Аналитик", "#3B82F6")
    r_qa = await _create_role(client, "QA-инженер", "#F59E0B")

    # В Альфа: e_petrov (Аналитик + Разработчик), e_ivanov_a (Разработчик), e_ivanov_ab (Аналитик + QA)
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{e_petrov['id']}/roles",
            json={"role_ids": [r_dev["id"], r_analyst["id"]]},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{e_ivanov_a['id']}/roles",
            json={"role_ids": [r_dev["id"]]},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{e_ivanov_ab['id']}/roles",
            json={"role_ids": [r_qa["id"], r_analyst["id"]]},
        )
    ).status_code == 200
    # В Бета: только e_petrov (Аналитик)
    assert (
        await client.put(
            f"/api/v1/control-groups/{g2['id']}/members/{e_petrov['id']}/roles",
            json={"role_ids": [r_analyst["id"]]},
        )
    ).status_code == 200

    # Архивируем e_ivanov_ab (у которого QA-инженер и Аналитик)
    assert (await client.delete(f"/api/v1/employees/{e_ivanov_ab['id']}")).status_code == 204

    # Список групп считает уникальных активных участников: Альфа=2, Бета=1
    listed = await client.get("/api/v1/control-groups")
    assert listed.status_code == 200
    items = listed.json()["items"]
    assert [(item["name"], item["active_members_count"]) for item in items] == [
        ("Альфа", 2),
        ("Бета", 1),
    ]

    # Детальная карточка Альфа по умолчанию (include_archived=false): только 2 активных участника, QA не в summary
    detail_default = await client.get(f"/api/v1/control-groups/{g1['id']}")
    assert detail_default.status_code == 200
    body_default = detail_default.json()
    assert [m["employee_id"] for m in body_default["members"]] == [e_ivanov_a["id"], e_petrov["id"]]
    assert [r["name"] for r in body_default["members"][1]["roles"]] == ["Аналитик", "Разработчик"]
    assert body_default["role_summary"] == [
        {"role": {"id": r_analyst["id"], "name": "Аналитик", "color": "#3B82F6"}, "active_employees_count": 1},
        {"role": {"id": r_dev["id"], "name": "Разработчик", "color": "#10B981"}, "active_employees_count": 2},
    ]

    # Детальная карточка с include_archived=true: включает e_ivanov_ab, QA в summary с active_employees_count=0
    detail_with_archived = await client.get(
        f"/api/v1/control-groups/{g1['id']}",
        params={"include_archived": True},
    )
    assert detail_with_archived.status_code == 200
    body_arch = detail_with_archived.json()
    assert [m["employee_id"] for m in body_arch["members"]] == [
        e_ivanov_a["id"],
        e_ivanov_ab["id"],
        e_petrov["id"],
    ]
    assert body_arch["members"][1]["is_active"] is False
    assert body_arch["role_summary"] == [
        {"role": {"id": r_qa["id"], "name": "QA-инженер", "color": "#F59E0B"}, "active_employees_count": 0},
        {"role": {"id": r_analyst["id"], "name": "Аналитик", "color": "#3B82F6"}, "active_employees_count": 1},
        {"role": {"id": r_dev["id"], "name": "Разработчик", "color": "#10B981"}, "active_employees_count": 2},
    ]

    # Реактивация сотрудника увеличивает счётчик и сводку
    assert (await client.patch(f"/api/v1/employees/{e_ivanov_ab['id']}", json={"is_active": True})).status_code == 200
    listed_after = await client.get("/api/v1/control-groups")
    assert [(item["name"], item["active_members_count"]) for item in listed_after.json()["items"]] == [
        ("Альфа", 3),
        ("Бета", 1),
    ]


async def test_employee_detail_control_groups_and_include_archived(client: AsyncClient) -> None:
    """GET /employees/{id} возвращает отсортированные control_groups и roles с учётом include_archived."""
    emp = await _create_employee(client, "Смирнов", "Олег", "smirnov@company.ru")
    g_beta = await _create_group(client, "Бета")
    g_alpha = await _create_group(client, "альфа")
    r_dev = await _create_role(client, "Разработчик", "#10B981")
    r_analyst = await _create_role(client, "Аналитик", "#3B82F6")

    assert (
        await client.put(
            f"/api/v1/control-groups/{g_beta['id']}/members/{emp['id']}/roles",
            json={"role_ids": [r_dev["id"], r_analyst["id"]]},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/control-groups/{g_alpha['id']}/members/{emp['id']}/roles",
            json={"role_ids": [r_dev["id"]]},
        )
    ).status_code == 200

    # Архивируем группу альфа — историческая привязка сохраняется, но по умолчанию скрыта
    assert (await client.delete(f"/api/v1/control-groups/{g_alpha['id']}")).status_code == 204

    detail_default = await client.get(f"/api/v1/employees/{emp['id']}")
    assert detail_default.status_code == 200
    assert detail_default.json()["control_groups"] == [
        {
            "control_group_id": g_beta["id"],
            "control_group_name": "Бета",
            "control_group_is_active": True,
            "roles": [
                {"id": r_analyst["id"], "name": "Аналитик", "color": "#3B82F6"},
                {"id": r_dev["id"], "name": "Разработчик", "color": "#10B981"},
            ],
        }
    ]

    detail_archived = await client.get(
        f"/api/v1/employees/{emp['id']}",
        params={"include_archived": True},
    )
    assert detail_archived.status_code == 200
    assert detail_archived.json()["control_groups"] == [
        {
            "control_group_id": g_alpha["id"],
            "control_group_name": "альфа",
            "control_group_is_active": False,
            "roles": [
                {"id": r_dev["id"], "name": "Разработчик", "color": "#10B981"},
            ],
        },
        {
            "control_group_id": g_beta["id"],
            "control_group_name": "Бета",
            "control_group_is_active": True,
            "roles": [
                {"id": r_analyst["id"], "name": "Аналитик", "color": "#3B82F6"},
                {"id": r_dev["id"], "name": "Разработчик", "color": "#10B981"},
            ],
        },
    ]


async def test_list_employees_filtered_by_control_group_and_role(client: AsyncClient) -> None:
    """GET /employees фильтрует по control_group_id, role_id и их совместной паре в одной группе."""
    g1 = await _create_group(client, "Группа 1")
    g2 = await _create_group(client, "Группа 2")
    r_a = await _create_role(client, "Аналитик", "#3B82F6")
    r_b = await _create_role(client, "Разработчик", "#10B981")

    e_match = await _create_employee(client, "Алексеев", "Алексей", "a@company.ru")
    e_split = await _create_employee(client, "Борисов", "Борис", "b@company.ru")
    e_archived = await _create_employee(client, "Васильев", "Василий", "v@company.ru")

    # e_match: в g1 имеет r_a И r_b
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{e_match['id']}/roles",
            json={"role_ids": [r_a["id"], r_b["id"]]},
        )
    ).status_code == 200
    # e_split: в g1 имеет только r_a, а в g2 — только r_b
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{e_split['id']}/roles",
            json={"role_ids": [r_a["id"]]},
        )
    ).status_code == 200
    assert (
        await client.put(
            f"/api/v1/control-groups/{g2['id']}/members/{e_split['id']}/roles",
            json={"role_ids": [r_b["id"]]},
        )
    ).status_code == 200
    # e_archived: в g1 имеет r_b, затем архивируется
    assert (
        await client.put(
            f"/api/v1/control-groups/{g1['id']}/members/{e_archived['id']}/roles",
            json={"role_ids": [r_b["id"]]},
        )
    ).status_code == 200
    assert (await client.delete(f"/api/v1/employees/{e_archived['id']}")).status_code == 204

    # Только control_group_id=g1 (без дублей даже при нескольких ролях)
    by_group = await client.get("/api/v1/employees", params={"control_group_id": g1["id"]})
    assert by_group.status_code == 200
    assert by_group.json()["total"] == 2
    assert [item["id"] for item in by_group.json()["items"]] == [e_match["id"], e_split["id"]]

    # Только role_id=r_b (в любой группе)
    by_role = await client.get("/api/v1/employees", params={"role_id": r_b["id"]})
    assert by_role.status_code == 200
    assert by_role.json()["total"] == 2
    assert [item["id"] for item in by_role.json()["items"]] == [e_match["id"], e_split["id"]]

    # Комбинация control_group_id=g1 и role_id=r_b: e_split НЕ попадает (у него r_b в g2, а не в g1)
    by_pair = await client.get(
        "/api/v1/employees",
        params={"control_group_id": g1["id"], "role_id": r_b["id"]},
    )
    assert by_pair.status_code == 200
    assert by_pair.json()["total"] == 1
    assert [item["id"] for item in by_pair.json()["items"]] == [e_match["id"]]

    # С учётом status=all попадает и архивный e_archived
    by_pair_all = await client.get(
        "/api/v1/employees",
        params={"control_group_id": g1["id"], "role_id": r_b["id"], "status": "all"},
    )
    assert by_pair_all.status_code == 200
    assert by_pair_all.json()["total"] == 2
    assert [item["id"] for item in by_pair_all.json()["items"]] == [e_match["id"], e_archived["id"]]

    # Несуществующие ID фильтра -> пустая выборка 200; невалидные ID -> 422
    empty_filter = await client.get("/api/v1/employees", params={"control_group_id": 999})
    assert empty_filter.status_code == 200
    assert empty_filter.json()["total"] == 0
    assert empty_filter.json()["items"] == []

    assert (await client.get("/api/v1/employees", params={"control_group_id": 0})).status_code == 422
    assert (await client.get("/api/v1/employees", params={"role_id": 0})).status_code == 422

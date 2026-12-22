from httpx import AsyncClient

from src.models.account import ResponsibilityScope, SystemRole
from tests.audit_protocol._helpers import (
    create_department,
    create_employee,
    create_group,
    create_role,
)
from tests.conftest import AuthClientFactory


async def test_control_group_history_records_all_six_event_types_and_respects_idempotency(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    dept_id = await create_department(client, name="Отдел разработки")
    emp_id = await create_employee(
        client,
        last_name="Сидоров",
        first_name="Сидор",
        email="sidorov-group-audit@company.ru",
        department_id=dept_id,
    )
    role_dev = await create_role(client, name="Программист")
    role_qa = await create_role(client, name="Тестировщик")

    # 1. created
    group_id = await create_group(client, name="Платформа", description="Исходное описание")

    # 2. updated
    assert (await client.patch(f"/api/v1/control-groups/{group_id}", json={"name": "Платформа 2.0"})).status_code == 200

    # 3. member_added
    assert (
        await client.put(
            f"/api/v1/control-groups/{group_id}/members/{emp_id}/roles",
            json={"role_ids": [role_dev]},
        )
    ).status_code == 200

    # Повторный PUT с теми же ролями не должен создавать лишнее событие.
    assert (
        await client.put(
            f"/api/v1/control-groups/{group_id}/members/{emp_id}/roles",
            json={"role_ids": [role_dev]},
        )
    ).status_code == 200

    # 4. role_changed
    assert (
        await client.put(
            f"/api/v1/control-groups/{group_id}/members/{emp_id}/roles",
            json={"role_ids": [role_dev, role_qa]},
        )
    ).status_code == 200

    # 5. member_removed
    assert (await client.delete(f"/api/v1/control-groups/{group_id}/members/{emp_id}")).status_code == 204

    # 6. archived через PATCH is_active=False (без лишнего updated, если менялся только is_active)
    assert (await client.patch(f"/api/v1/control-groups/{group_id}", json={"is_active": False})).status_code == 200

    # Повторный DELETE уже архивной группы не должен плодить archived.
    assert (await client.delete(f"/api/v1/control-groups/{group_id}")).status_code == 204

    # Реактивация -> updated, затем DELETE -> archived
    assert (await client.patch(f"/api/v1/control-groups/{group_id}", json={"is_active": True})).status_code == 200
    assert (await client.delete(f"/api/v1/control-groups/{group_id}")).status_code == 204

    hist_resp = await client.get(f"/api/v1/control-groups/{group_id}/history")
    assert hist_resp.status_code == 200, hist_resp.text
    events = hist_resp.json()
    assert [item["event_type"] for item in events] == [
        "archived",
        "updated",
        "archived",
        "member_removed",
        "role_changed",
        "member_added",
        "updated",
        "created",
    ]
    assert events[0]["actor_display_name"] == "test-admin@example.com"

    role_changed_event = next(item for item in events if item["event_type"] == "role_changed")
    assert role_changed_event["payload"]["employee_id"] == emp_id
    assert role_changed_event["payload"]["old_role_ids"] == [role_dev]
    assert role_changed_event["payload"]["new_role_ids"] == sorted([role_dev, role_qa])

    # employee получает 403, manager вне scope получает 403, manager в scope видит скрытое имя тех. admin
    emp_client, _ = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_in_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group_id],
    )
    mgr_out_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[],
    )

    assert (await emp_client.get(f"/api/v1/control-groups/{group_id}/history")).status_code == 403
    assert (await emp_client.get("/api/v1/control-groups/999999/history")).status_code == 403
    assert (await mgr_out_client.get(f"/api/v1/control-groups/{group_id}/history")).status_code == 403
    assert (await client.get("/api/v1/control-groups/999999/history")).status_code == 404

    mgr_hist = await mgr_in_client.get(f"/api/v1/control-groups/{group_id}/history")
    assert mgr_hist.status_code == 200
    assert mgr_hist.json()[0]["actor_display_name"] == "Администратор системы"


async def test_update_control_group_name_and_archive_emits_both_updated_and_archived(
    client: AsyncClient,
) -> None:
    group_id = await create_group(client, name="Архивируемая")
    resp = await client.patch(
        f"/api/v1/control-groups/{group_id}",
        json={"name": "Архивируемая v2", "is_active": False},
    )
    assert resp.status_code == 200
    hist = (await client.get(f"/api/v1/control-groups/{group_id}/history")).json()
    assert [item["event_type"] for item in hist] == ["archived", "updated", "created"]

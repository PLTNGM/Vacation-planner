from datetime import UTC, datetime

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import ResponsibilityScope, SystemRole
from src.models.audit_event import ControlGroupEvent, VacationRequestEvent
from src.models.planning_campaign import PlanningCampaignEvent
from tests.audit_protocol._helpers import (
    create_department,
    create_draft_request,
    create_employee,
    create_group,
    create_role,
    seed_balance,
)
from tests.conftest import AuthClientFactory


async def test_audit_protocol_forbidden_for_employee_and_validates_dates(
    client: AsyncClient,
    employee_client: AsyncClient,
) -> None:
    assert (await employee_client.get("/api/v1/audit/protocol")).status_code == 403
    assert (await client.get("/api/v1/audit/protocol?date_from=2027-06-10&date_to=2027-06-01")).status_code == 422


async def test_audit_protocol_union_all_scoping_draft_hiding_and_deterministic_pagination(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    dept_root = await create_department(client, name="Департамент")
    dept_child = await create_department(client, name="Подотдел", parent_id=dept_root)
    dept_other = await create_department(client, name="Чужой отдел")

    role_id = await create_role(client, name="Аналитик")
    emp_in_id = await create_employee(
        client,
        last_name="Иванов",
        first_name="Иван",
        email="ivanov-dept@company.ru",
        department_id=dept_child,
    )
    emp_out_id = await create_employee(
        client,
        last_name="Чужов",
        first_name="Олег",
        email="chuzhov-dept@company.ru",
        department_id=dept_other,
    )
    await seed_balance(client, employee_id=emp_in_id, vacation_days=28)
    await seed_balance(client, employee_id=emp_out_id, vacation_days=28)

    group_in_id = await create_group(client, name="Группа Внутри")
    group_out_id = await create_group(client, name="Группа Снаружи")
    assert (
        await client.put(f"/api/v1/control-groups/{group_in_id}/members/{emp_in_id}/roles", json={"role_ids": [role_id]})
    ).status_code == 200
    assert (
        await client.put(f"/api/v1/control-groups/{group_out_id}/members/{emp_out_id}/roles", json={"role_ids": [role_id]})
    ).status_code == 200

    # Кампания планирования -> planning_campaign_events
    camp_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-11-30",
            "approval_start_date": "2026-12-01",
            "approval_end_date": "2026-12-20",
            "min_continuous_days": 14,
            "max_periods": 3,
        },
    )
    assert camp_resp.status_code == 201, camp_resp.text
    campaign_id = int(camp_resp.json()["id"])

    # Заявка в scope (draft -> submit) и заявка вне scope (draft -> submit).
    req_in = await create_draft_request(
        client,
        employee_id=emp_in_id,
        periods=[{"start_date": "2027-07-05", "end_date": "2027-07-11"}],
    )
    req_in_id = int(req_in["id"])
    assert (await client.post(f"/api/v1/vacation-requests/{req_in_id}/submit")).status_code == 200

    req_out = await create_draft_request(
        client,
        employee_id=emp_out_id,
        periods=[{"start_date": "2027-08-02", "end_date": "2027-08-08"}],
    )
    req_out_id = int(req_out["id"])
    assert (await client.post(f"/api/v1/vacation-requests/{req_out_id}/submit")).status_code == 200

    # Выравниваем created_at у всех событий для проверки детерминированной сортировки
    # ORDER BY created_at DESC, scope ASC, id DESC ("campaign" < "group" < "request").
    same_ts = datetime(2026, 11, 15, 10, 0, 0, tzinfo=UTC)
    async with db_session_factory() as session:
        await session.execute(update(PlanningCampaignEvent).values(created_at=same_ts))
        await session.execute(update(ControlGroupEvent).values(created_at=same_ts))
        await session.execute(update(VacationRequestEvent).values(created_at=same_ts))
        await session.commit()

    # admin видит ВСЕ события, включая is_draft_event=True, со schema_version="1.0".
    admin_all = await client.get("/api/v1/audit/protocol?limit=200&offset=0")
    assert admin_all.status_code == 200, admin_all.text
    admin_body = admin_all.json()
    assert admin_body["schema_version"] == "1.0"
    all_items = admin_body["items"]
    assert admin_body["total"] == len(all_items)
    assert any(item["is_draft_event"] is True for item in all_items)
    assert {(item["scope"], item["entity_id"]) for item in all_items} >= {
        ("campaign", campaign_id),
        ("group", group_in_id),
        ("group", group_out_id),
        ("request", req_in_id),
        ("request", req_out_id),
    }

    # Проверка детерминированной сортировки (created_at DESC, scope ASC, id DESC) и сквозной пагинации.
    expected_keys = [(item["scope"], item["id"]) for item in all_items]
    assert expected_keys == [
        (item["scope"], item["id"])
        for item in sorted(
            all_items,
            key=lambda item: (-datetime.fromisoformat(item["created_at"]).timestamp(), item["scope"], -item["id"]),
        )
    ]
    paged_keys: list[tuple[str, int]] = []
    for offset in range(0, admin_body["total"], 2):
        page_resp = await client.get(f"/api/v1/audit/protocol?limit=2&offset={offset}")
        assert page_resp.status_code == 200
        page_items = page_resp.json()["items"]
        paged_keys.extend((item["scope"], item["id"]) for item in page_items)
    assert paged_keys == expected_keys

    # manager(all): видит кампании, все группы и не-draft заявки, но НЕ видит is_draft_event=True.
    mgr_all_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.ALL,
    )
    mgr_all_items = (await mgr_all_client.get("/api/v1/audit/protocol?limit=200")).json()["items"]
    assert all(item["is_draft_event"] is False for item in mgr_all_items)
    assert all(item["actor_display_name"] != "test-admin@example.com" for item in mgr_all_items)
    assert {(item["scope"], item["entity_id"]) for item in mgr_all_items} >= {
        ("campaign", campaign_id),
        ("group", group_in_id),
        ("group", group_out_id),
        ("request", req_in_id),
        ("request", req_out_id),
    }

    # manager(department=dept_root): видит кампании, group_in и req_in (не-draft), но НЕ group_out/req_out.
    mgr_dept_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.DEPARTMENT,
        scope_department_id=dept_root,
    )
    mgr_dept_items = (await mgr_dept_client.get("/api/v1/audit/protocol?limit=200")).json()["items"]
    assert all(item["is_draft_event"] is False for item in mgr_dept_items)
    dept_pairs = {(item["scope"], item["entity_id"]) for item in mgr_dept_items}
    assert ("campaign", campaign_id) in dept_pairs
    assert ("group", group_in_id) in dept_pairs
    assert ("request", req_in_id) in dept_pairs
    assert ("group", group_out_id) not in dept_pairs
    assert ("request", req_out_id) not in dept_pairs

    # manager(groups=[group_in_id]): аналогично только свой контур + кампании.
    mgr_grp_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group_in_id],
    )
    mgr_grp_pairs = {
        (item["scope"], item["entity_id"])
        for item in (await mgr_grp_client.get("/api/v1/audit/protocol?limit=200")).json()["items"]
    }
    assert ("campaign", campaign_id) in mgr_grp_pairs
    assert ("group", group_in_id) in mgr_grp_pairs
    assert ("request", req_in_id) in mgr_grp_pairs
    assert ("group", group_out_id) not in mgr_grp_pairs
    assert ("request", req_out_id) not in mgr_grp_pairs

    # manager(groups=[]): видит только события кампаний.
    mgr_empty_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[],
    )
    mgr_empty_items = (await mgr_empty_client.get("/api/v1/audit/protocol?limit=200")).json()["items"]
    assert len(mgr_empty_items) >= 1
    assert all(item["scope"] == "campaign" for item in mgr_empty_items)


async def test_audit_protocol_filters_by_scope_entity_type_author_and_dates(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp_acc.employee_id is not None
    await seed_balance(client, employee_id=emp_acc.employee_id, vacation_days=28)

    req = await create_draft_request(
        emp_client,
        employee_id=emp_acc.employee_id,
        periods=[{"start_date": "2027-07-05", "end_date": "2027-07-09"}],
    )
    req_id = int(req["id"])
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_id}/submit")).status_code == 200
    assert (await client.post(f"/api/v1/vacation-requests/{req_id}/approve")).status_code == 200

    async with db_session_factory() as session:
        await session.execute(
            update(VacationRequestEvent)
            .where(VacationRequestEvent.request_id == req_id, VacationRequestEvent.event_type == "created")
            .values(created_at=datetime(2026, 10, 1, 12, 0, 0, tzinfo=UTC))
        )
        await session.execute(
            update(VacationRequestEvent)
            .where(VacationRequestEvent.request_id == req_id, VacationRequestEvent.event_type == "submitted")
            .values(created_at=datetime(2026, 10, 5, 12, 0, 0, tzinfo=UTC))
        )
        await session.execute(
            update(VacationRequestEvent)
            .where(VacationRequestEvent.request_id == req_id, VacationRequestEvent.event_type == "approved")
            .values(created_at=datetime(2026, 10, 10, 12, 0, 0, tzinfo=UTC))
        )
        await session.commit()

    # Фильтр scope + entity_id + type
    filtered_type = await client.get(f"/api/v1/audit/protocol?scope=request&entity_id={req_id}&type=approved")
    assert filtered_type.status_code == 200
    assert filtered_type.json()["total"] == 1
    assert filtered_type.json()["items"][0]["event_type"] == "approved"

    # Фильтр author_id
    filtered_author = await client.get(f"/api/v1/audit/protocol?scope=request&entity_id={req_id}&author_id={emp_acc.id}")
    assert filtered_author.status_code == 200
    assert [item["event_type"] for item in filtered_author.json()["items"]] == ["submitted", "created"]

    # Фильтр date_from / date_to
    filtered_dates = await client.get(
        f"/api/v1/audit/protocol?scope=request&entity_id={req_id}&date_from=2026-10-04&date_to=2026-10-06"
    )
    assert filtered_dates.status_code == 200
    assert [item["event_type"] for item in filtered_dates.json()["items"]] == ["submitted"]

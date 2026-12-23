from datetime import UTC, date, datetime

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import Account, SystemRole
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.planning_campaign import CampaignEventType, CampaignStatus, PlanningCampaign, PlanningCampaignEvent
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from tests.conftest import AuthClientFactory


def _campaign_payload(
    *,
    year: int = 2027,
    intake_start_date: str = "2026-10-01",
    intake_end_date: str = "2026-10-31",
    approval_start_date: str = "2026-11-01",
    approval_end_date: str = "2026-11-15",
    min_continuous_days: int | bool = 14,
    max_periods: int | bool = 3,
    responsible_account_id: int | bool | None = None,
    include_responsible: bool = False,
) -> dict[str, object]:
    payload: dict[str, object] = {
        "year": year,
        "intake_start_date": intake_start_date,
        "intake_end_date": intake_end_date,
        "approval_start_date": approval_start_date,
        "approval_end_date": approval_end_date,
        "min_continuous_days": min_continuous_days,
        "max_periods": max_periods,
    }
    if include_responsible or responsible_account_id is not None:
        payload["responsible_account_id"] = responsible_account_id
    return payload


async def test_create_campaign_draft_autofills_responsible_admin(
    auth_client_factory: AuthClientFactory,
) -> None:
    """POST /api/v1/campaigns создаёт черновик кампании с автоподстановкой ответственного администратора."""
    admin_client, admin_account = await auth_client_factory(
        system_role=SystemRole.ADMIN,
        create_employee=True,
    )

    response = await admin_client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
        },
    )
    assert response.status_code == 201
    body = response.json()
    assert body["id"] >= 1
    assert body["year"] == 2027
    assert body["status"] == "draft"
    assert body["intake_start_date"] == "2026-10-01"
    assert body["intake_end_date"] == "2026-10-31"
    assert body["approval_start_date"] == "2026-11-01"
    assert body["approval_end_date"] == "2026-11-15"
    assert body["min_continuous_days"] == 14
    assert body["max_periods"] == 3
    assert body["responsible_account_id"] == admin_account.id
    assert body["responsible_display_name"].startswith("Тестов Admin ")
    assert body["active_employees_total"] == 1
    assert body["active_groups_total"] == 0
    assert body["filled_employees_count"] == 0
    assert body["progress_percent"] == 0.0
    assert body["published_at"] is None
    assert body["completed_at"] is None
    assert isinstance(body["created_at"], str)
    assert isinstance(body["updated_at"], str)


async def test_create_campaign_rbac_and_explicit_responsible_admin(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """POST /api/v1/campaigns проверяет RBAC (401/403), explicit null и явный выбор ответственного admin."""
    payload = _campaign_payload()
    assert (await anon_client.post("/api/v1/campaigns", json=payload)).status_code == 401
    assert (await employee_client.post("/api/v1/campaigns", json=payload)).status_code == 403
    assert (await manager_client.post("/api/v1/campaigns", json=payload)).status_code == 403

    # Явно переданный responsible_account_id=None подставляет текущего технического admin
    null_resp = await client.post(
        "/api/v1/campaigns",
        json=_campaign_payload(
            year=2026,
            intake_start_date="2025-10-01",
            intake_end_date="2025-10-31",
            approval_start_date="2025-11-01",
            approval_end_date="2025-11-15",
            include_responsible=True,
            responsible_account_id=None,
        ),
    )
    assert null_resp.status_code == 201
    null_body = null_resp.json()
    assert null_body["responsible_display_name"] == "test-admin@example.com"

    # Явно переданный другой активный администратор со связанным сотрудником
    _, second_admin = await auth_client_factory(
        system_role=SystemRole.ADMIN,
        create_employee=True,
    )
    explicit_resp = await client.post(
        "/api/v1/campaigns",
        json=_campaign_payload(
            year=2027,
            min_continuous_days=10,
            max_periods=5,
            responsible_account_id=second_admin.id,
        ),
    )
    assert explicit_resp.status_code == 201
    explicit_body = explicit_resp.json()
    assert explicit_body["responsible_account_id"] == second_admin.id
    assert explicit_body["responsible_display_name"].startswith("Тестов Admin ")
    assert explicit_body["min_continuous_days"] == 10
    assert explicit_body["max_periods"] == 5


async def test_create_campaign_validation_and_duplicate_year(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """POST /api/v1/campaigns отклоняет невалидных ответственных, неверные даты/лимиты (422) и дубль года (409)."""
    _, employee_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, manager_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    _, inactive_admin = await auth_client_factory(system_role=SystemRole.ADMIN, is_active=False)
    _, archived_emp_admin = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    assert archived_emp_admin.employee_id is not None
    async with db_session_factory() as session:
        emp = await session.get(Employee, archived_emp_admin.employee_id)
        assert emp is not None
        emp.is_active = False
        await session.commit()

    # Недопустимые ответственные -> 422
    for bad_acc_id in (999999, employee_acc.id, manager_acc.id, inactive_admin.id, archived_emp_admin.id):
        res = await client.post("/api/v1/campaigns", json=_campaign_payload(responsible_account_id=bad_acc_id))
        assert res.status_code == 422

    # Невалидные числовые поля и bool (StrictInt) -> 422
    bad_payloads: list[dict[str, object]] = [
        _campaign_payload(year=1899),
        _campaign_payload(year=2101),
        _campaign_payload(year=True),
        _campaign_payload(min_continuous_days=0),
        _campaign_payload(min_continuous_days=367),
        _campaign_payload(min_continuous_days=False),
        _campaign_payload(max_periods=0),
        _campaign_payload(max_periods=51),
        _campaign_payload(max_periods=True),
        _campaign_payload(responsible_account_id=True),
        # Нарушение дат
        _campaign_payload(intake_start_date="2026-10-31", intake_end_date="2026-10-01"),
        _campaign_payload(approval_start_date="2026-11-15", approval_end_date="2026-11-01"),
        _campaign_payload(intake_end_date="2026-11-05", approval_start_date="2026-11-01"),
        _campaign_payload(year=2027, approval_end_date="2028-01-01"),
        _campaign_payload(
            year=2100,
            intake_start_date="2099-10-01",
            intake_end_date="2099-10-31",
            approval_start_date="2099-11-01",
            approval_end_date="2101-01-01",
        ),
    ]
    for bad in bad_payloads:
        assert (await client.post("/api/v1/campaigns", json=bad)).status_code == 422

    # Граничные валидные даты (включая year=1900 со стартом приёма заявок в 1899 году) + дубль года -> 409
    boundary_1900_res = await client.post(
        "/api/v1/campaigns",
        json=_campaign_payload(
            year=1900,
            intake_start_date="1899-12-31",
            intake_end_date="1900-01-01",
            approval_start_date="1900-01-01",
            approval_end_date="1900-01-10",
        ),
    )
    assert boundary_1900_res.status_code == 201
    assert boundary_1900_res.json()["intake_start_date"] == "1899-12-31"
    patch_1900_res = await client.patch(
        f"/api/v1/campaigns/{boundary_1900_res.json()['id']}",
        json={"intake_start_date": "1899-12-30"},
    )
    assert patch_1900_res.status_code == 200
    assert patch_1900_res.json()["intake_start_date"] == "1899-12-30"

    boundary_res = await client.post(
        "/api/v1/campaigns",
        json=_campaign_payload(
            year=2027,
            intake_start_date="2027-01-01",
            intake_end_date="2027-01-01",
            approval_start_date="2027-01-01",
            approval_end_date="2027-12-31",
        ),
    )
    assert boundary_res.status_code == 201

    duplicate_res = await client.post("/api/v1/campaigns", json=_campaign_payload(year=2027))
    assert duplicate_res.status_code == 409


async def test_get_campaign_detail_rbac_privacy_and_events(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """GET /api/v1/campaigns/{id} возвращает карточку с событиями, соблюдает RBAC, 404 и приватность имён."""
    # Создаём кампанию от технического admin (client: test-admin@example.com, employee_id=None)
    created_resp = await client.post(
        "/api/v1/campaigns",
        json=_campaign_payload(year=2027),
    )
    assert created_resp.status_code == 201
    campaign_id = created_resp.json()["id"]

    # 401 без токена, 404 для несуществующей, 422 для id=0
    assert (await anon_client.get(f"/api/v1/campaigns/{campaign_id}")).status_code == 401
    assert (await client.get("/api/v1/campaigns/999999")).status_code == 404
    assert (await client.get("/api/v1/campaigns/0")).status_code == 422

    # Админ видит email технического администратора
    admin_detail = await client.get(f"/api/v1/campaigns/{campaign_id}")
    assert admin_detail.status_code == 200
    admin_body = admin_detail.json()
    assert admin_body["responsible_display_name"] == "test-admin@example.com"
    assert len(admin_body["events"]) == 1
    assert admin_body["events"][0]["event_type"] == "created"
    assert admin_body["events"][0]["actor_display_name"] == "test-admin@example.com"
    assert admin_body["events"][0]["changes"] == {}
    assert admin_body["events"][0]["comment"] is None

    # Сотрудник и руководитель видят "Администратор системы" вместо служебного email
    for role_client in (employee_client, manager_client):
        role_resp = await role_client.get(f"/api/v1/campaigns/{campaign_id}")
        assert role_resp.status_code == 200
        role_body = role_resp.json()
        assert role_body["responsible_display_name"] == "Администратор системы"
        assert role_body["events"][0]["actor_display_name"] == "Администратор системы"

    # Кампания, ответственным за которую является admin со связанным сотрудником, показывает его ФИО всем ролям
    emp_admin_client, emp_admin = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    emp_campaign_resp = await emp_admin_client.post(
        "/api/v1/campaigns",
        json=_campaign_payload(
            year=2028,
            intake_start_date="2027-10-01",
            intake_end_date="2027-10-31",
            approval_start_date="2027-11-01",
            approval_end_date="2027-11-15",
        ),
    )
    assert emp_campaign_resp.status_code == 201
    emp_campaign_id = emp_campaign_resp.json()["id"]

    emp_detail = await employee_client.get(f"/api/v1/campaigns/{emp_campaign_id}")
    assert emp_detail.status_code == 200
    emp_detail_body = emp_detail.json()
    assert emp_detail_body["responsible_account_id"] == emp_admin.id
    assert emp_detail_body["responsible_display_name"].startswith("Тестов Admin ")
    assert emp_detail_body["events"][0]["actor_display_name"].startswith("Тестов Admin ")
    _ = db_session_factory


async def test_get_campaign_detail_events_order_and_deleted_actor_set_null(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """GET /api/v1/campaigns/{id} сортирует события (created_at DESC, id DESC) и допускает actor_account_id=None."""
    actor_client, actor_account = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    created_resp = await client.post("/api/v1/campaigns", json=_campaign_payload(year=2027))
    assert created_resp.status_code == 201
    campaign_id = created_resp.json()["id"]

    same_ts = datetime(2026, 10, 10, 12, 0, 0, tzinfo=UTC)
    async with db_session_factory() as session:
        ev1 = PlanningCampaignEvent(
            campaign_id=campaign_id,
            event_type=CampaignEventType.UPDATED,
            actor_account_id=actor_account.id,
            comment="первое при равном времени",
            changes={"min_continuous_days": {"old": 14, "new": 15}},
            created_at=same_ts,
        )
        ev2 = PlanningCampaignEvent(
            campaign_id=campaign_id,
            event_type=CampaignEventType.UPDATED,
            actor_account_id=actor_account.id,
            comment="второе при равном времени",
            changes={"min_continuous_days": {"old": 15, "new": 16}},
            created_at=same_ts,
        )
        session.add_all([ev1, ev2])
        await session.flush()
        ev1_id, ev2_id = ev1.id, ev2.id
        await session.commit()

    # Удаляем учётную запись актора — в событиях должен сработать ON DELETE SET NULL
    async with db_session_factory() as session:
        await session.execute(delete(Account).where(Account.id == actor_account.id))
        await session.commit()

    detail_resp = await client.get(f"/api/v1/campaigns/{campaign_id}")
    assert detail_resp.status_code == 200
    events = detail_resp.json()["events"]
    assert len(events) == 3
    # Самое свежее по created_at — событие created (now() > 2026-10-10 в текущем контексте?
    # Нет, в 2026-12-20 now() > same_ts, значит created идёт первым, а затем ev2 (id больше) перед ev1!)
    assert [e["id"] for e in events[1:]] == [ev2_id, ev1_id]
    assert events[1]["actor_account_id"] is None
    assert events[1]["actor_display_name"] is None
    assert events[1]["comment"] == "второе при равном времени"
    _ = actor_client


async def test_list_campaigns_filtering_pagination_sorting_and_privacy(
    anon_client: AsyncClient,
    client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """GET /api/v1/campaigns фильтрует по status/q, пагинирует, сортирует по year DESC и скрывает email тех-админа."""
    assert (await anon_client.get("/api/v1/campaigns")).status_code == 401

    empty_resp = await employee_client.get("/api/v1/campaigns")
    assert empty_resp.status_code == 200
    assert empty_resp.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    assert (await client.get("/api/v1/campaigns", params={"status": "unknown"})).status_code == 422
    assert (await client.get("/api/v1/campaigns", params={"limit": 0})).status_code == 422
    assert (await client.get("/api/v1/campaigns", params={"limit": 201})).status_code == 422
    assert (await client.get("/api/v1/campaigns", params={"offset": -1})).status_code == 422

    _, tech_admin = await auth_client_factory(system_role=SystemRole.ADMIN, email="ops-admin@example.com", create_employee=False)
    _, emp_admin = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)

    async with db_session_factory() as session:
        session.add_all(
            [
                PlanningCampaign(
                    year=2025,
                    status=CampaignStatus.DONE,
                    intake_start_date=date(2024, 10, 1),
                    intake_end_date=date(2024, 10, 31),
                    approval_start_date=date(2024, 11, 1),
                    approval_end_date=date(2024, 11, 15),
                    responsible_account_id=tech_admin.id,
                    published_at=datetime(2024, 10, 1, 9, 0, tzinfo=UTC),
                    completed_at=datetime(2024, 11, 16, 18, 0, tzinfo=UTC),
                ),
                PlanningCampaign(
                    year=2026,
                    status=CampaignStatus.ACTIVE,
                    intake_start_date=date(2025, 10, 1),
                    intake_end_date=date(2025, 10, 31),
                    approval_start_date=date(2025, 11, 1),
                    approval_end_date=date(2025, 11, 15),
                    responsible_account_id=emp_admin.id,
                    published_at=datetime(2025, 10, 1, 9, 0, tzinfo=UTC),
                ),
                PlanningCampaign(
                    year=2027,
                    status=CampaignStatus.DRAFT,
                    intake_start_date=date(2026, 10, 1),
                    intake_end_date=date(2026, 10, 31),
                    approval_start_date=date(2026, 11, 1),
                    approval_end_date=date(2026, 11, 15),
                    responsible_account_id=tech_admin.id,
                ),
            ]
        )
        await session.commit()

    # Сортировка year DESC + приватность для manager/employee vs admin
    admin_list = await client.get("/api/v1/campaigns")
    assert admin_list.status_code == 200
    admin_body = admin_list.json()
    assert admin_body["total"] == 3
    assert [item["year"] for item in admin_body["items"]] == [2027, 2026, 2025]
    assert admin_body["items"][0]["responsible_display_name"] == "ops-admin@example.com"
    assert admin_body["items"][1]["responsible_display_name"].startswith("Тестов Admin ")

    mgr_list = await manager_client.get("/api/v1/campaigns")
    assert mgr_list.status_code == 200
    mgr_items = mgr_list.json()["items"]
    assert mgr_items[0]["responsible_display_name"] == "Администратор системы"
    assert mgr_items[1]["responsible_display_name"].startswith("Тестов Admin ")

    # Фильтр по status и q
    active_only = await employee_client.get("/api/v1/campaigns", params={"status": "active"})
    assert active_only.status_code == 200
    assert [item["year"] for item in active_only.json()["items"]] == [2026]

    search_q = await client.get("/api/v1/campaigns", params={"q": "202"})
    assert search_q.status_code == 200
    assert search_q.json()["total"] == 3

    search_26 = await client.get("/api/v1/campaigns", params={"q": "26"})
    assert search_26.status_code == 200
    assert [item["year"] for item in search_26.json()["items"]] == [2026]

    # Пагинация
    paged = await client.get("/api/v1/campaigns", params={"limit": 1, "offset": 1})
    assert paged.status_code == 200
    paged_body = paged.json()
    assert paged_body["total"] == 3
    assert paged_body["limit"] == 1
    assert paged_body["offset"] == 1
    assert [item["year"] for item in paged_body["items"]] == [2026]


async def test_list_campaigns_progress_aggregates_calculation(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Агрегаты прогресса учитывают только активных сотрудников и pending/approved заявки, пересекающие год."""
    assert (
        await client.post(
            "/api/v1/campaigns",
            json=_campaign_payload(
                year=2026,
                intake_start_date="2025-10-01",
                intake_end_date="2025-10-31",
                approval_start_date="2025-11-01",
                approval_end_date="2025-11-15",
            ),
        )
    ).status_code == 201
    assert (await client.post("/api/v1/campaigns", json=_campaign_payload(year=2027))).status_code == 201

    async with db_session_factory() as session:
        g1 = ControlGroup(name="Группа 1", is_active=True)
        g2 = ControlGroup(name="Группа архив", is_active=False)
        e1 = Employee(last_name="Иванов", first_name="Иван", email="e1@test.ru", is_active=True)
        e2 = Employee(last_name="Петров", first_name="Пётр", email="e2@test.ru", is_active=True)
        e3 = Employee(last_name="Сидоров", first_name="Сидор", email="e3@test.ru", is_active=True)
        e_arch = Employee(last_name="Архивов", first_name="Архив", email="arch@test.ru", is_active=False)
        session.add_all([g1, g2, e1, e2, e3, e_arch])
        await session.flush()

        # e1: две заявки на 2027 (считается один раз) + переходящая с 2026 на 2027
        # e2: только rejected и cancelled в 2027 (не считается)
        # e3: approved в 2026 (считается только для 2026)
        # e_arch: approved в 2027, но архивный (не считается)
        session.add_all(
            [
                VacationRequest(
                    employee_id=e1.id,
                    planning_year=2026,
                    status=VacationRequestStatus.PENDING,
                    total_calendar_days=14,
                    total_vacation_days=10,
                    total_excluded_holidays=4,
                    periods=[
                        VacationRequestPeriod(
                            start_date=date(2026, 12, 28),
                            end_date=date(2027, 1, 10),
                            calendar_days=14,
                            vacation_days=10,
                            excluded_holidays=4,
                        )
                    ],
                ),
                VacationRequest(
                    employee_id=e1.id,
                    planning_year=2027,
                    status=VacationRequestStatus.APPROVED,
                    total_calendar_days=14,
                    total_vacation_days=14,
                    total_excluded_holidays=0,
                    periods=[
                        VacationRequestPeriod(
                            start_date=date(2027, 7, 1),
                            end_date=date(2027, 7, 14),
                            calendar_days=14,
                            vacation_days=14,
                            excluded_holidays=0,
                        )
                    ],
                ),
                VacationRequest(
                    employee_id=e2.id,
                    planning_year=2027,
                    status=VacationRequestStatus.REJECTED,
                    total_calendar_days=14,
                    total_vacation_days=12,
                    total_excluded_holidays=2,
                    periods=[
                        VacationRequestPeriod(
                            start_date=date(2027, 5, 1),
                            end_date=date(2027, 5, 14),
                            calendar_days=14,
                            vacation_days=12,
                            excluded_holidays=2,
                        )
                    ],
                ),
                VacationRequest(
                    employee_id=e2.id,
                    planning_year=2027,
                    status=VacationRequestStatus.CANCELLED,
                    total_calendar_days=14,
                    total_vacation_days=13,
                    total_excluded_holidays=1,
                    periods=[
                        VacationRequestPeriod(
                            start_date=date(2027, 6, 1),
                            end_date=date(2027, 6, 14),
                            calendar_days=14,
                            vacation_days=13,
                            excluded_holidays=1,
                        )
                    ],
                ),
                VacationRequest(
                    employee_id=e3.id,
                    planning_year=2026,
                    status=VacationRequestStatus.APPROVED,
                    total_calendar_days=14,
                    total_vacation_days=14,
                    total_excluded_holidays=0,
                    periods=[
                        VacationRequestPeriod(
                            start_date=date(2026, 8, 1),
                            end_date=date(2026, 8, 14),
                            calendar_days=14,
                            vacation_days=14,
                            excluded_holidays=0,
                        )
                    ],
                ),
                VacationRequest(
                    employee_id=e_arch.id,
                    planning_year=2027,
                    status=VacationRequestStatus.APPROVED,
                    total_calendar_days=14,
                    total_vacation_days=14,
                    total_excluded_holidays=0,
                    periods=[
                        VacationRequestPeriod(
                            start_date=date(2027, 9, 1),
                            end_date=date(2027, 9, 14),
                            calendar_days=14,
                            vacation_days=14,
                            excluded_holidays=0,
                        )
                    ],
                ),
            ]
        )
        await session.commit()

    resp = await client.get("/api/v1/campaigns")
    assert resp.status_code == 200
    items = resp.json()["items"]
    by_year = {item["year"]: item for item in items}

    # 2027: e1 (1 из 3 активных = 33.3%)
    assert by_year[2027]["active_employees_total"] == 3
    assert by_year[2027]["active_groups_total"] == 1
    assert by_year[2027]["filled_employees_count"] == 1
    assert by_year[2027]["progress_percent"] == 33.3

    # 2026: e1 + e3 (2 из 3 активных = 66.7%)
    assert by_year[2026]["active_employees_total"] == 3
    assert by_year[2026]["active_groups_total"] == 1
    assert by_year[2026]["filled_employees_count"] == 2
    assert by_year[2026]["progress_percent"] == 66.7


async def test_patch_campaign_draft_updates_and_writes_diff_event(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """PATCH /api/v1/campaigns/{id} редактирует черновик, валидирует после слияния и пишет событие updated при непустом diff."""
    _, second_admin = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    _, non_admin = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)

    c1_resp = await client.post("/api/v1/campaigns", json=_campaign_payload(year=2027))
    assert c1_resp.status_code == 201
    c1_id = c1_resp.json()["id"]

    c2_resp = await client.post(
        "/api/v1/campaigns",
        json=_campaign_payload(
            year=2028,
            intake_start_date="2027-10-01",
            intake_end_date="2027-10-31",
            approval_start_date="2027-11-01",
            approval_end_date="2027-11-15",
        ),
    )
    assert c2_resp.status_code == 201

    # RBAC и 404
    assert (await anon_client.patch(f"/api/v1/campaigns/{c1_id}", json={"min_continuous_days": 10})).status_code == 401
    assert (await employee_client.patch(f"/api/v1/campaigns/{c1_id}", json={"min_continuous_days": 10})).status_code == 403
    assert (await manager_client.patch(f"/api/v1/campaigns/{c1_id}", json={"min_continuous_days": 10})).status_code == 403
    assert (await client.patch("/api/v1/campaigns/999999", json={"min_continuous_days": 10})).status_code == 404
    assert (await client.patch("/api/v1/campaigns/0", json={"min_continuous_days": 10})).status_code == 422

    # null для обязательных полей -> 422
    for field_name in (
        "year",
        "intake_start_date",
        "intake_end_date",
        "approval_start_date",
        "approval_end_date",
        "min_continuous_days",
        "max_periods",
        "responsible_account_id",
        "confirm_active_edit",
    ):
        null_res = await client.patch(f"/api/v1/campaigns/{c1_id}", json={field_name: None})
        assert null_res.status_code == 422

    # Нарушение дат после слияния с сохранёнными датами -> 422
    assert (await client.patch(f"/api/v1/campaigns/{c1_id}", json={"intake_start_date": "2026-11-05"})).status_code == 422
    assert (await client.patch(f"/api/v1/campaigns/{c1_id}", json={"approval_start_date": "2026-10-15"})).status_code == 422
    assert (await client.patch(f"/api/v1/campaigns/{c1_id}", json={"approval_end_date": "2028-01-01"})).status_code == 422
    assert (await client.patch(f"/api/v1/campaigns/{c1_id}", json={"responsible_account_id": non_admin.id})).status_code == 422

    # Дубль года при смене year на уже существующий -> 409
    assert (await client.patch(f"/api/v1/campaigns/{c1_id}", json={"year": 2028})).status_code == 409

    # Повторная отправка тех же значений (пустой diff) не создаёт событие updated
    noop_res = await client.patch(
        f"/api/v1/campaigns/{c1_id}",
        json={"year": 2027, "min_continuous_days": 14, "comment": "   "},
    )
    assert noop_res.status_code == 200
    detail_after_noop = await client.get(f"/api/v1/campaigns/{c1_id}")
    assert len(detail_after_noop.json()["events"]) == 1

    # Редактирование полей в draft + переключение на другой свободный год (2029)
    patch_res = await client.patch(
        f"/api/v1/campaigns/{c1_id}",
        json={
            "year": 2029,
            "intake_end_date": "2026-10-25",
            "min_continuous_days": 10,
            "max_periods": 4,
            "responsible_account_id": second_admin.id,
            "comment": "  Скорректировали окно приёма  ",
        },
    )
    assert patch_res.status_code == 200
    patched = patch_res.json()
    assert patched["year"] == 2029
    assert patched["intake_end_date"] == "2026-10-25"
    assert patched["min_continuous_days"] == 10
    assert patched["max_periods"] == 4
    assert patched["responsible_account_id"] == second_admin.id
    assert patched["responsible_display_name"].startswith("Тестов Admin ")

    detail_res = await client.get(f"/api/v1/campaigns/{c1_id}")
    assert detail_res.status_code == 200
    events = detail_res.json()["events"]
    assert len(events) == 2
    assert events[0]["event_type"] == "updated"
    assert events[0]["comment"] == "Скорректировали окно приёма"
    assert events[0]["changes"] == {
        "year": {"old": 2027, "new": 2029},
        "intake_end_date": {"old": "2026-10-31", "new": "2026-10-25"},
        "min_continuous_days": {"old": 14, "new": 10},
        "max_periods": {"old": 3, "new": 4},
        "responsible_account_id": {"old": c1_resp.json()["responsible_account_id"], "new": second_admin.id},
    }


async def test_patch_campaign_active_and_done_lifecycle_guards(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """PATCH отклоняет done (409), запрещает смену года в active (409) и требует confirm_active_edit=true."""
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    async with db_session_factory() as session:
        done_campaign = PlanningCampaign(
            year=2025,
            status=CampaignStatus.DONE,
            intake_start_date=date(2024, 10, 1),
            intake_end_date=date(2024, 10, 31),
            approval_start_date=date(2024, 11, 1),
            approval_end_date=date(2024, 11, 15),
            responsible_account_id=admin_acc.id,
            published_at=datetime(2024, 10, 1, 9, 0, tzinfo=UTC),
            completed_at=datetime(2024, 11, 16, 18, 0, tzinfo=UTC),
        )
        active_campaign = PlanningCampaign(
            year=2026,
            status=CampaignStatus.ACTIVE,
            intake_start_date=date(2025, 10, 1),
            intake_end_date=date(2025, 10, 31),
            approval_start_date=date(2025, 11, 1),
            approval_end_date=date(2025, 11, 15),
            responsible_account_id=admin_acc.id,
            published_at=datetime(2025, 10, 1, 9, 0, tzinfo=UTC),
        )
        session.add_all([done_campaign, active_campaign])
        await session.flush()
        done_id, active_id = done_campaign.id, active_campaign.id
        await session.commit()

    # Завершённая кампания доступна только для чтения
    assert (await client.patch(f"/api/v1/campaigns/{done_id}", json={"min_continuous_days": 10})).status_code == 409

    # Активная кампания: смена года запрещена (409), даже с confirm_active_edit=true
    assert (
        await client.patch(f"/api/v1/campaigns/{active_id}", json={"year": 2027, "confirm_active_edit": True})
    ).status_code == 409

    # Активная кампания: изменение полей без confirm_active_edit=true -> 409
    assert (await client.patch(f"/api/v1/campaigns/{active_id}", json={"min_continuous_days": 21})).status_code == 409

    # Активная кампания: передача того же year допустима, изменение с confirm_active_edit=true работает
    ok_res = await client.patch(
        f"/api/v1/campaigns/{active_id}",
        json={
            "year": 2026,
            "min_continuous_days": 21,
            "confirm_active_edit": True,
            "comment": "Продлили минимальную часть",
        },
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["min_continuous_days"] == 21


async def test_delete_campaign_draft_cascades_events_and_rejects_non_draft(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """DELETE /api/v1/campaigns/{id} удаляет черновик с событиями (204) и отклоняет active/done (409)."""
    draft_resp = await client.post("/api/v1/campaigns", json=_campaign_payload(year=2027))
    assert draft_resp.status_code == 201
    draft_id = draft_resp.json()["id"]
    # Добавим событие updated к черновику, чтобы проверить каскадное удаление нескольких событий
    assert (await client.patch(f"/api/v1/campaigns/{draft_id}", json={"max_periods": 4})).status_code == 200

    assert (await anon_client.delete(f"/api/v1/campaigns/{draft_id}")).status_code == 401
    assert (await employee_client.delete(f"/api/v1/campaigns/{draft_id}")).status_code == 403
    assert (await manager_client.delete(f"/api/v1/campaigns/{draft_id}")).status_code == 403
    assert (await client.delete("/api/v1/campaigns/999999")).status_code == 404
    assert (await client.delete("/api/v1/campaigns/0")).status_code == 422

    # Успешное удаление черновика
    del_resp = await client.delete(f"/api/v1/campaigns/{draft_id}")
    assert del_resp.status_code == 204
    assert del_resp.content == b""
    assert (await client.get(f"/api/v1/campaigns/{draft_id}")).status_code == 404

    async with db_session_factory() as session:
        remaining_events = (
            (await session.execute(select(PlanningCampaignEvent.id).where(PlanningCampaignEvent.campaign_id == draft_id)))
            .scalars()
            .all()
        )
        assert remaining_events == []

    # Проверка отказа для active и done (409 Conflict)
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    async with db_session_factory() as session:
        active_campaign = PlanningCampaign(
            year=2026,
            status=CampaignStatus.ACTIVE,
            intake_start_date=date(2025, 10, 1),
            intake_end_date=date(2025, 10, 31),
            approval_start_date=date(2025, 11, 1),
            approval_end_date=date(2025, 11, 15),
            responsible_account_id=admin_acc.id,
            published_at=datetime(2025, 10, 1, 9, 0, tzinfo=UTC),
        )
        done_campaign = PlanningCampaign(
            year=2025,
            status=CampaignStatus.DONE,
            intake_start_date=date(2024, 10, 1),
            intake_end_date=date(2024, 10, 31),
            approval_start_date=date(2024, 11, 1),
            approval_end_date=date(2024, 11, 15),
            responsible_account_id=admin_acc.id,
            published_at=datetime(2024, 10, 1, 9, 0, tzinfo=UTC),
            completed_at=datetime(2024, 11, 16, 18, 0, tzinfo=UTC),
        )
        session.add_all([active_campaign, done_campaign])
        await session.flush()
        active_id, done_id = active_campaign.id, done_campaign.id
        await session.commit()

    assert (await client.delete(f"/api/v1/campaigns/{active_id}")).status_code == 409
    assert (await client.delete(f"/api/v1/campaigns/{done_id}")).status_code == 409


async def test_campaign_edge_cases_and_db_constraints(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяет граничные случаи PATCH/GET и DB-ограничения (single active, timestamps, RESTRICT, comment)."""
    # 1. При 0 активных сотрудников progress_percent == 0.0 даже при наличии заявок архивных сотрудников
    async with db_session_factory() as session:
        arch_emp = Employee(last_name="Архив", first_name="Ноль", email="zero@test.ru", is_active=False)
        session.add(arch_emp)
        await session.flush()
        session.add(
            VacationRequest(
                employee_id=arch_emp.id,
                planning_year=2027,
                status=VacationRequestStatus.APPROVED,
                total_calendar_days=14,
                total_vacation_days=14,
                total_excluded_holidays=0,
                periods=[
                    VacationRequestPeriod(
                        start_date=date(2027, 4, 1),
                        end_date=date(2027, 4, 14),
                        calendar_days=14,
                        vacation_days=14,
                        excluded_holidays=0,
                    )
                ],
            )
        )
        await session.commit()

    created_res = await client.post("/api/v1/campaigns", json=_campaign_payload(year=2027))
    assert created_res.status_code == 201
    c_id = created_res.json()["id"]
    assert created_res.json()["active_employees_total"] == 0
    assert created_res.json()["filled_employees_count"] == 0
    assert created_res.json()["progress_percent"] == 0.0

    # Экранирование wildcard-символов в q
    wildcard_search = await client.get("/api/v1/campaigns", params={"q": "20%"})
    assert wildcard_search.status_code == 200
    assert wildcard_search.json()["total"] == 0

    # Снижение year в draft, делающее approval_end_date.year > year -> 422
    assert (await client.patch(f"/api/v1/campaigns/{c_id}", json={"year": 2025})).status_code == 422
    # Слишком длинный комментарий -> 422
    assert (await client.patch(f"/api/v1/campaigns/{c_id}", json={"comment": "а" * 501})).status_code == 422

    # 2. В active статус PATCH только с comment создаёт updated событие с changes={}
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    async with db_session_factory() as session:
        active_campaign = PlanningCampaign(
            year=2026,
            status=CampaignStatus.ACTIVE,
            intake_start_date=date(2025, 10, 1),
            intake_end_date=date(2025, 10, 31),
            approval_start_date=date(2025, 11, 1),
            approval_end_date=date(2025, 11, 15),
            responsible_account_id=admin_acc.id,
            published_at=datetime(2025, 10, 1, 9, 0, tzinfo=UTC),
        )
        session.add(active_campaign)
        await session.flush()
        active_id = active_campaign.id
        await session.commit()

    comment_only_res = await client.patch(
        f"/api/v1/campaigns/{active_id}",
        json={"comment": "  Комментарий без изменения полей  "},
    )
    assert comment_only_res.status_code == 200
    active_detail = await client.get(f"/api/v1/campaigns/{active_id}")
    assert active_detail.status_code == 200
    assert len(active_detail.json()["events"]) == 1
    assert active_detail.json()["events"][0]["changes"] == {}
    assert active_detail.json()["events"][0]["comment"] == "Комментарий без изменения полей"

    # 3. DB-инвариант: не более одной active кампании (uq_planning_campaigns_single_active)
    async with db_session_factory() as session:
        session.add(
            PlanningCampaign(
                year=2028,
                status=CampaignStatus.ACTIVE,
                intake_start_date=date(2027, 10, 1),
                intake_end_date=date(2027, 10, 31),
                approval_start_date=date(2027, 11, 1),
                approval_end_date=date(2027, 11, 15),
                responsible_account_id=admin_acc.id,
                published_at=datetime(2027, 10, 1, 9, 0, tzinfo=UTC),
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()

    # 4. DB-инвариант: ck_planning_campaigns_status_timestamps и ON DELETE RESTRICT на responsible_account_id
    async with db_session_factory() as session:
        session.add(
            PlanningCampaign(
                year=2029,
                status=CampaignStatus.DRAFT,
                intake_start_date=date(2028, 10, 1),
                intake_end_date=date(2028, 10, 31),
                approval_start_date=date(2028, 11, 1),
                approval_end_date=date(2028, 11, 15),
                responsible_account_id=admin_acc.id,
                published_at=datetime(2028, 10, 1, 9, 0, tzinfo=UTC),
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()

    async with db_session_factory() as session:
        with pytest.raises(IntegrityError):
            await session.execute(delete(Account).where(Account.id == admin_acc.id))
            await session.commit()
        await session.rollback()

    # 5. DB-инвариант: ck_planning_campaign_events_comment_non_empty
    async with db_session_factory() as session:
        session.add(
            PlanningCampaignEvent(
                campaign_id=c_id,
                event_type=CampaignEventType.UPDATED,
                actor_account_id=None,
                comment="   ",
                changes={},
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()

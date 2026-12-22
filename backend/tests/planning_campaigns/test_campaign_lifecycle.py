import asyncio
from datetime import UTC, date, datetime

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import SystemRole
from src.models.calendar import CalendarYear
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.planning_campaign import CampaignStatus, PlanningCampaign
from src.models.role import Role
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from tests.conftest import AuthClientFactory


async def test_public_current_and_current_campaigns(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """GET /public-current и /current возвращают null без активной кампании и сводку при наличии active."""
    # Без токена: /public-current доступен (200), /current требует авторизацию (401)
    assert (await anon_client.get("/api/v1/campaigns/public-current")).json() == {"campaign": None}
    assert (await anon_client.get("/api/v1/campaigns/current")).status_code == 401
    assert (await employee_client.get("/api/v1/campaigns/current")).json() == {"campaign": None}

    _, emp_admin = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)

    # Черновик и завершённая кампания не должны отдаваться как текущая активная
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
                    responsible_account_id=emp_admin.id,
                    published_at=datetime(2024, 10, 1, 9, 0, tzinfo=UTC),
                    completed_at=datetime(2024, 11, 16, 18, 0, tzinfo=UTC),
                ),
                PlanningCampaign(
                    year=2028,
                    status=CampaignStatus.DRAFT,
                    intake_start_date=date(2027, 10, 1),
                    intake_end_date=date(2027, 10, 31),
                    approval_start_date=date(2027, 11, 1),
                    approval_end_date=date(2027, 11, 15),
                    responsible_account_id=emp_admin.id,
                ),
            ]
        )
        await session.commit()

    assert (await anon_client.get("/api/v1/campaigns/public-current")).json() == {"campaign": None}
    assert (await manager_client.get("/api/v1/campaigns/current")).json() == {"campaign": None}

    # Создаём активную кампанию на 2027 год, группы, сотрудников и заявки
    async with db_session_factory() as session:
        active_campaign = PlanningCampaign(
            year=2027,
            status=CampaignStatus.ACTIVE,
            intake_start_date=date(2026, 10, 1),
            intake_end_date=date(2026, 10, 31),
            approval_start_date=date(2026, 11, 1),
            approval_end_date=date(2026, 11, 15),
            min_continuous_days=14,
            max_periods=4,
            responsible_account_id=emp_admin.id,
            published_at=datetime(2026, 10, 1, 9, 0, tzinfo=UTC),
        )
        g1 = ControlGroup(name="Группа A", is_active=True)
        g_arch = ControlGroup(name="Группа Архив", is_active=False)
        e1 = Employee(last_name="Иванов", first_name="Иван", email="ivanov@test.ru", is_active=True)
        e_arch = Employee(last_name="Архивов", first_name="Олег", email="arch@test.ru", is_active=False)
        session.add_all([active_campaign, g1, g_arch, e1, e_arch])
        await session.flush()
        active_id = active_campaign.id
        session.add_all(
            [
                VacationRequest(
                    employee_id=e1.id,
                    planning_year=2027,
                    status=VacationRequestStatus.PENDING,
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
                    employee_id=e_arch.id,
                    planning_year=2027,
                    status=VacationRequestStatus.APPROVED,
                    total_calendar_days=14,
                    total_vacation_days=14,
                    total_excluded_holidays=0,
                    periods=[
                        VacationRequestPeriod(
                            start_date=date(2027, 8, 1),
                            end_date=date(2027, 8, 14),
                            calendar_days=14,
                            vacation_days=14,
                            excluded_holidays=0,
                        )
                    ],
                ),
            ]
        )
        await session.commit()

    # Активные сотрудники: emp_admin (employee), employee_client, manager_client, e1 = 4 человека; с заявкой в 2027 = 1 (25.0%)
    public_resp = await anon_client.get("/api/v1/campaigns/public-current")
    assert public_resp.status_code == 200
    assert public_resp.json() == {
        "campaign": {
            "id": active_id,
            "year": 2027,
            "status": "active",
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
        }
    }

    for role_client in (employee_client, manager_client, client):
        current_resp = await role_client.get("/api/v1/campaigns/current")
        assert current_resp.status_code == 200
        assert current_resp.json() == {
            "campaign": {
                "id": active_id,
                "year": 2027,
                "status": "active",
                "intake_start_date": "2026-10-01",
                "intake_end_date": "2026-10-31",
                "approval_start_date": "2026-11-01",
                "approval_end_date": "2026-11-15",
                "min_continuous_days": 14,
                "max_periods": 4,
                "active_employees_total": 4,
                "active_groups_total": 1,
                "filled_employees_count": 1,
                "progress_percent": 25.0,
            }
        }


async def test_campaign_preview_rbac_empty_state_and_org_aggregates(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """GET /preview соблюдает RBAC, 404/422, считает группы/роли/неназначенных, календарь и причины блокировки."""
    # Создаём черновик от технического admin (активных сотрудников с Employee нет)
    draft_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
        },
    )
    assert draft_resp.status_code == 201
    draft_id = draft_resp.json()["id"]

    # RBAC, 404, 422
    assert (await anon_client.get(f"/api/v1/campaigns/{draft_id}/preview")).status_code == 401
    assert (await employee_client.get(f"/api/v1/campaigns/{draft_id}/preview")).status_code == 403
    assert (await manager_client.get(f"/api/v1/campaigns/{draft_id}/preview")).status_code == 403
    assert (await client.get("/api/v1/campaigns/999999/preview")).status_code == 404
    assert (await client.get("/api/v1/campaigns/0/preview")).status_code == 422

    # Фикстуры employee_client и manager_client создают 2 активных сотрудников без привязки к группам
    preview_no_groups = await client.get(f"/api/v1/campaigns/{draft_id}/preview")
    assert preview_no_groups.status_code == 200
    no_groups_body = preview_no_groups.json()
    assert no_groups_body["campaign"]["id"] == draft_id
    assert len(no_groups_body["campaign"]["events"]) == 1
    assert no_groups_body["active_employees_total"] == 2
    assert no_groups_body["active_groups_total"] == 0
    assert no_groups_body["roles_count"] == 0
    assert no_groups_body["unassigned_employees_count"] == 2
    assert no_groups_body["calendar_loaded"] is False
    assert no_groups_body["calendar_edition"] is None
    assert no_groups_body["groups"] == []
    assert no_groups_body["other_active_campaign_year"] is None
    assert no_groups_body["can_publish"] is False
    assert any("контрольной группы" in reason for reason in no_groups_body["blocking_reasons"])
    assert [w["code"] for w in no_groups_body["warnings"]] == ["calendar_not_loaded", "unassigned_employees"]
    assert no_groups_body["warnings"][0]["count"] is None
    assert no_groups_body["warnings"][1]["count"] == 2

    # Наполняем роли, активные/архивные группы, активных/архивных сотрудников и календарь 2027
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    async with db_session_factory() as session:
        r_dev = Role(name="Разработчик", color="#112233")
        r_qa = Role(name="Тестировщик", color="#445566")
        r_arch_only = Role(name="Архивная роль", color="#778899")
        g_beta = ControlGroup(name="Бета", is_active=True)
        g_alpha = ControlGroup(name="альфа", is_active=True)
        g_empty = ControlGroup(name="Пустая группа", is_active=True)
        g_arch = ControlGroup(name="Архив", is_active=False)
        e1 = Employee(last_name="Один", first_name="А", email="e1@test.ru", is_active=True)
        e2 = Employee(last_name="Два", first_name="Б", email="e2@test.ru", is_active=True)
        e_arch_grp_only = Employee(last_name="Вархиве", first_name="В", email="e_ag@test.ru", is_active=True)
        e_inactive = Employee(last_name="Уволен", first_name="Г", email="e_in@test.ru", is_active=False)
        session.add_all([r_dev, r_qa, r_arch_only, g_beta, g_alpha, g_empty, g_arch, e1, e2, e_arch_grp_only, e_inactive])
        await session.flush()

        session.add_all(
            [
                # альфа: e1 (dev + qa), e2 (dev) -> 2 участника, 2 роли
                GroupRoleAssignment(control_group_id=g_alpha.id, employee_id=e1.id, role_id=r_dev.id),
                GroupRoleAssignment(control_group_id=g_alpha.id, employee_id=e1.id, role_id=r_qa.id),
                GroupRoleAssignment(control_group_id=g_alpha.id, employee_id=e2.id, role_id=r_dev.id),
                # Бета: e1 (dev) -> 1 участник, 1 роль
                GroupRoleAssignment(control_group_id=g_beta.id, employee_id=e1.id, role_id=r_dev.id),
                # Пустая группа: только архивный сотрудник с r_arch_only -> 0 активных участников, 0 ролей
                GroupRoleAssignment(control_group_id=g_empty.id, employee_id=e_inactive.id, role_id=r_arch_only.id),
                # Архивная группа: активный сотрудник с r_arch_only (считается непривязанным к активным группам!)
                GroupRoleAssignment(control_group_id=g_arch.id, employee_id=e_arch_grp_only.id, role_id=r_arch_only.id),
            ]
        )
        session.add(
            CalendarYear(
                year=2027,
                xml_date=date(2026, 9, 15),
                lang="ru",
                country="ru",
            )
        )
        await session.commit()

    # Активные сотрудники: employee_client, manager_client, e1, e2, e_arch_grp_only = 5;
    # Непривязанные к активным группам: employee_client, manager_client, e_arch_grp_only = 3.
    ready_resp = await client.get(f"/api/v1/campaigns/{draft_id}/preview")
    assert ready_resp.status_code == 200
    ready = ready_resp.json()
    assert ready["active_employees_total"] == 5
    assert ready["active_groups_total"] == 3
    assert ready["roles_count"] == 2
    assert ready["unassigned_employees_count"] == 3
    assert ready["calendar_loaded"] is True
    assert ready["calendar_edition"] is not None
    assert ready["calendar_edition"]["year"] == 2027
    assert ready["calendar_edition"]["xml_date"] == "2026-09-15"
    assert ready["calendar_edition"]["lang"] == "ru"
    assert ready["calendar_edition"]["country"] == "ru"
    assert ready["other_active_campaign_year"] is None
    assert ready["can_publish"] is True
    assert ready["blocking_reasons"] == []
    assert [w["code"] for w in ready["warnings"]] == ["unassigned_employees"]
    assert ready["warnings"][0]["count"] == 3
    assert ready["groups"] == [
        {"id": g_alpha.id, "name": "альфа", "active_members_count": 2, "roles_count": 2},
        {"id": g_beta.id, "name": "Бета", "active_members_count": 1, "roles_count": 1},
        {"id": g_empty.id, "name": "Пустая группа", "active_members_count": 0, "roles_count": 0},
    ]

    # При наличии другой активной кампании и не-draft статуса появляются блокирующие причины
    async with db_session_factory() as session:
        other_active = PlanningCampaign(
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
        session.add_all([other_active, done_campaign])
        await session.flush()
        active_id, done_id = other_active.id, done_campaign.id
        await session.commit()

    blocked_draft = (await client.get(f"/api/v1/campaigns/{draft_id}/preview")).json()
    assert blocked_draft["other_active_campaign_year"] == 2026
    assert blocked_draft["can_publish"] is False
    assert blocked_draft["blocking_reasons"] == [
        "Уже существует активная кампания за 2026 год. Завершите её перед публикацией новой"
    ]

    preview_active = (await client.get(f"/api/v1/campaigns/{active_id}/preview")).json()
    assert preview_active["other_active_campaign_year"] is None
    assert preview_active["can_publish"] is False
    assert len(preview_active["blocking_reasons"]) == 1

    preview_done = (await client.get(f"/api/v1/campaigns/{done_id}/preview")).json()
    assert preview_done["other_active_campaign_year"] == 2026
    assert preview_done["can_publish"] is False
    assert len(preview_done["blocking_reasons"]) == 2


async def test_campaign_preview_blocks_when_zero_employees_and_zero_groups(
    client: AsyncClient,
) -> None:
    """GET /preview блокирует публикацию при 0 активных сотрудников и 0 активных групп."""
    draft_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
        },
    )
    assert draft_resp.status_code == 201
    draft_id = draft_resp.json()["id"]

    resp = await client.get(f"/api/v1/campaigns/{draft_id}/preview")
    assert resp.status_code == 200
    body = resp.json()
    assert body["active_employees_total"] == 0
    assert body["active_groups_total"] == 0
    assert body["unassigned_employees_count"] == 0
    assert body["can_publish"] is False
    assert len(body["blocking_reasons"]) == 2
    assert [w["code"] for w in body["warnings"]] == ["calendar_not_loaded"]


async def test_publish_campaign_rbac_guards_and_success_without_calendar(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """POST /publish проверяет RBAC, 404/422, блокировки 409 и публикует без календаря/привязки всех сотрудников."""
    # Создаём черновик от технического admin (0 сотрудников, 0 групп)
    c1_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
        },
    )
    assert c1_resp.status_code == 201
    c1_id = c1_resp.json()["id"]

    # RBAC, 404, 422
    assert (await anon_client.post(f"/api/v1/campaigns/{c1_id}/publish")).status_code == 401
    assert (await employee_client.post(f"/api/v1/campaigns/{c1_id}/publish")).status_code == 403
    assert (await manager_client.post(f"/api/v1/campaigns/{c1_id}/publish")).status_code == 403
    assert (await client.post("/api/v1/campaigns/999999/publish")).status_code == 404
    assert (await client.post("/api/v1/campaigns/0/publish")).status_code == 422
    assert (await client.post(f"/api/v1/campaigns/{c1_id}/publish", json={"comment": "а" * 501})).status_code == 422

    # Пока 0 активных групп -> 409 (даже несмотря на наличие employee_client и manager_client)
    no_groups_res = await client.post(f"/api/v1/campaigns/{c1_id}/publish")
    assert no_groups_res.status_code == 409

    # Добавим активную группу, но без привязки к ней сотрудников и без CalendarYear за 2027 год
    async with db_session_factory() as session:
        session.add(ControlGroup(name="Команда А", is_active=True))
        await session.commit()

    # Отсутствие календаря и непривязанные сотрудники НЕ блокируют публикацию; пустой body допустим
    admin_emp_client, admin_emp_account = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    pub_res = await admin_emp_client.post(
        f"/api/v1/campaigns/{c1_id}/publish",
        json={"comment": "  Запуск кампании 2027  "},
    )
    assert pub_res.status_code == 200
    pub_body = pub_res.json()
    assert pub_body["status"] == "active"
    assert pub_body["published_at"] is not None
    assert pub_body["completed_at"] is None

    # Событие published записано с комментарием, а кампания стала текущей в /public-current и /current
    detail_body = (await client.get(f"/api/v1/campaigns/{c1_id}")).json()
    assert detail_body["events"][0]["event_type"] == "published"
    assert detail_body["events"][0]["actor_account_id"] == admin_emp_account.id
    assert detail_body["events"][0]["comment"] == "Запуск кампании 2027"
    assert detail_body["events"][0]["changes"] == {}

    assert (await anon_client.get("/api/v1/campaigns/public-current")).json()["campaign"]["id"] == c1_id
    assert (await employee_client.get("/api/v1/campaigns/current")).json()["campaign"]["id"] == c1_id

    # Повторная публикация уже активной кампании -> 409
    assert (await client.post(f"/api/v1/campaigns/{c1_id}/publish")).status_code == 409

    # Публикация второго черновика при наличии активной кампании за 2027 -> 409 с указанием года
    c2_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2028,
            "intake_start_date": "2027-10-01",
            "intake_end_date": "2027-10-31",
            "approval_start_date": "2027-11-01",
            "approval_end_date": "2027-11-15",
        },
    )
    assert c2_resp.status_code == 201
    c2_id = c2_resp.json()["id"]

    second_pub = await client.post(f"/api/v1/campaigns/{c2_id}/publish")
    assert second_pub.status_code == 409
    assert second_pub.json()["detail"] == "Уже существует активная кампания за 2027 год. Завершите её перед публикацией новой"


async def test_publish_campaign_blocks_zero_active_employees(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """POST /publish отклоняет публикацию (409), если в системе нет ни одного активного сотрудника."""
    c_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
        },
    )
    assert c_resp.status_code == 201
    c_id = c_resp.json()["id"]

    async with db_session_factory() as session:
        session.add(ControlGroup(name="Группа без людей", is_active=True))
        await session.commit()

    res = await client.post(f"/api/v1/campaigns/{c_id}/publish")
    assert res.status_code == 409


async def test_publish_campaign_concurrent_single_active_protection(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Конкурентная публикация защищена частичным индексом uq_planning_campaigns_single_active (409 Conflict)."""
    c1_id = (
        await client.post(
            "/api/v1/campaigns",
            json={
                "year": 2027,
                "intake_start_date": "2026-10-01",
                "intake_end_date": "2026-10-31",
                "approval_start_date": "2026-11-01",
                "approval_end_date": "2026-11-15",
            },
        )
    ).json()["id"]
    c2_id = (
        await client.post(
            "/api/v1/campaigns",
            json={
                "year": 2028,
                "intake_start_date": "2027-10-01",
                "intake_end_date": "2027-10-31",
                "approval_start_date": "2027-11-01",
                "approval_end_date": "2027-11-15",
            },
        )
    ).json()["id"]

    async with db_session_factory() as session:
        session.add(ControlGroup(name="Основная группа", is_active=True))
        session.add(Employee(last_name="Тест", first_name="Сотрудник", email="emp@test.ru", is_active=True))
        await session.commit()

    # Сценарий 1: транзакция 1 активирует c1_id без коммита, запрос POST /publish c2_id проходит pre-check,
    # упирается в индекс uq_planning_campaigns_single_active и после коммита транзакции 1 получает 409 Conflict.
    async with db_session_factory() as tx1:
        await tx1.execute(
            update(PlanningCampaign)
            .where(PlanningCampaign.id == c1_id)
            .values(status=CampaignStatus.ACTIVE, published_at=datetime.now(UTC))
        )
        pub_task = asyncio.create_task(client.post(f"/api/v1/campaigns/{c2_id}/publish"))
        await asyncio.sleep(0.15)
        await tx1.commit()
        conflict_res = await pub_task

    assert conflict_res.status_code == 409
    assert conflict_res.json()["detail"] == "Уже существует активная кампания за 2027 год. Завершите её перед публикацией новой"

    # Сценарий 2: два параллельных HTTP-запроса на публикацию разных черновиков (после завершения 2027)
    c3_id = (
        await client.post(
            "/api/v1/campaigns",
            json={
                "year": 2029,
                "intake_start_date": "2028-10-01",
                "intake_end_date": "2028-10-31",
                "approval_start_date": "2028-11-01",
                "approval_end_date": "2028-11-15",
            },
        )
    ).json()["id"]
    async with db_session_factory() as session:
        await session.execute(
            update(PlanningCampaign)
            .where(PlanningCampaign.id == c1_id)
            .values(status=CampaignStatus.DONE, completed_at=datetime.now(UTC))
        )
        await session.commit()

    r_a, r_b = await asyncio.gather(
        client.post(f"/api/v1/campaigns/{c2_id}/publish"),
        client.post(f"/api/v1/campaigns/{c3_id}/publish"),
    )
    assert sorted([r_a.status_code, r_b.status_code]) == [200, 409]


async def test_complete_campaign_lifecycle_and_subsequent_publish(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """POST /complete переводит active -> done, блокирует правки done и разблокирует публикацию новой кампании."""
    c2027_id = (
        await client.post(
            "/api/v1/campaigns",
            json={
                "year": 2027,
                "intake_start_date": "2026-10-01",
                "intake_end_date": "2026-10-31",
                "approval_start_date": "2026-11-01",
                "approval_end_date": "2026-11-15",
            },
        )
    ).json()["id"]
    c2028_id = (
        await client.post(
            "/api/v1/campaigns",
            json={
                "year": 2028,
                "intake_start_date": "2027-10-01",
                "intake_end_date": "2027-10-31",
                "approval_start_date": "2027-11-01",
                "approval_end_date": "2027-11-15",
            },
        )
    ).json()["id"]

    async with db_session_factory() as session:
        session.add(ControlGroup(name="Группа 1", is_active=True))
        await session.commit()

    # RBAC, 404, 422, отказ для draft (409)
    assert (await anon_client.post(f"/api/v1/campaigns/{c2027_id}/complete")).status_code == 401
    assert (await employee_client.post(f"/api/v1/campaigns/{c2027_id}/complete")).status_code == 403
    assert (await manager_client.post(f"/api/v1/campaigns/{c2027_id}/complete")).status_code == 403
    assert (await client.post("/api/v1/campaigns/999999/complete")).status_code == 404
    assert (await client.post("/api/v1/campaigns/0/complete")).status_code == 422
    assert (await client.post(f"/api/v1/campaigns/{c2027_id}/complete", json={"comment": "x" * 501})).status_code == 422

    draft_complete = await client.post(f"/api/v1/campaigns/{c2027_id}/complete")
    assert draft_complete.status_code == 409
    assert draft_complete.json()["detail"] == "Завершить можно только активную кампанию"

    # Публикуем 2027, затем завершаем её
    assert (await client.post(f"/api/v1/campaigns/{c2027_id}/publish")).status_code == 200
    assert (await client.post(f"/api/v1/campaigns/{c2028_id}/publish")).status_code == 409

    admin_emp_client, admin_emp = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    complete_res = await admin_emp_client.post(
        f"/api/v1/campaigns/{c2027_id}/complete",
        json={"comment": "  График утверждён  "},
    )
    assert complete_res.status_code == 200
    complete_body = complete_res.json()
    assert complete_body["status"] == "done"
    assert complete_body["published_at"] is not None
    assert complete_body["completed_at"] is not None
    assert datetime.fromisoformat(complete_body["completed_at"]) >= datetime.fromisoformat(complete_body["published_at"])

    # В истории есть событие completed
    detail_2027 = (await client.get(f"/api/v1/campaigns/{c2027_id}")).json()
    assert [e["event_type"] for e in detail_2027["events"]] == ["completed", "published", "created"]
    assert detail_2027["events"][0]["actor_account_id"] == admin_emp.id
    assert detail_2027["events"][0]["comment"] == "График утверждён"
    assert detail_2027["events"][0]["changes"] == {}

    # /public-current и /current снова пустые
    assert (await anon_client.get("/api/v1/campaigns/public-current")).json() == {"campaign": None}
    assert (await employee_client.get("/api/v1/campaigns/current")).json() == {"campaign": None}

    # Завершённая кампания полностью недоступна для мутаций и повторного завершения/публикации
    assert (await client.patch(f"/api/v1/campaigns/{c2027_id}", json={"min_continuous_days": 10})).status_code == 409
    assert (await client.delete(f"/api/v1/campaigns/{c2027_id}")).status_code == 409
    assert (await client.post(f"/api/v1/campaigns/{c2027_id}/publish")).status_code == 409
    second_complete = await client.post(f"/api/v1/campaigns/{c2027_id}/complete")
    assert second_complete.status_code == 409
    assert second_complete.json()["detail"] == "Завершить можно только активную кампанию"

    # Теперь можно опубликовать кампанию за 2028 год (и завершить её с пустым телом)
    pub_2028 = await client.post(f"/api/v1/campaigns/{c2028_id}/publish")
    assert pub_2028.status_code == 200
    assert (await client.get("/api/v1/campaigns/current")).json()["campaign"]["year"] == 2028

    comp_2028 = await client.post(f"/api/v1/campaigns/{c2028_id}/complete")
    assert comp_2028.status_code == 200
    assert comp_2028.json()["status"] == "done"


async def test_patch_active_and_done_lifecycle_rules_and_audit_diff(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """PATCH соблюдает правила active (confirm_active_edit, diff, comment, неизменность year) и read-only для done."""
    admin_emp_client, admin_emp = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    _, second_admin = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)
    _, manager_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)

    c_id = (
        await client.post(
            "/api/v1/campaigns",
            json={
                "year": 2027,
                "intake_start_date": "2026-10-01",
                "intake_end_date": "2026-10-31",
                "approval_start_date": "2026-11-01",
                "approval_end_date": "2026-11-15",
            },
        )
    ).json()["id"]

    async with db_session_factory() as session:
        session.add(ControlGroup(name="Группа", is_active=True))
        await session.commit()

    assert (await client.post(f"/api/v1/campaigns/{c_id}/publish")).status_code == 200

    # 1. В active: изменение любого отслеживаемого поля без confirm_active_edit=true -> 409
    for unconfirmed_patch in (
        {"intake_start_date": "2026-09-25"},
        {"intake_end_date": "2026-10-28"},
        {"approval_start_date": "2026-11-02"},
        {"approval_end_date": "2026-11-20"},
        {"min_continuous_days": 10},
        {"max_periods": 4},
        {"responsible_account_id": second_admin.id},
    ):
        res = await client.patch(f"/api/v1/campaigns/{c_id}", json=unconfirmed_patch)
        assert res.status_code == 409
        assert res.json()["detail"] == "Для изменения активной кампании требуется подтверждение"

    # 2. В active: попытка изменить year -> 409 (с подтверждением и без него)
    for confirm_flag in (False, True):
        year_res = await client.patch(
            f"/api/v1/campaigns/{c_id}",
            json={"year": 2028, "confirm_active_edit": confirm_flag},
        )
        assert year_res.status_code == 409
        assert year_res.json()["detail"] == "Нельзя изменить год планирования у опубликованной кампании"

    # 3. В active: передача неизменённых значений и пустого пробельного комментария не требует confirm и не плодит событий
    noop_res = await client.patch(
        f"/api/v1/campaigns/{c_id}",
        json={"year": 2027, "min_continuous_days": 14, "comment": "   "},
    )
    assert noop_res.status_code == 200
    assert [e["event_type"] for e in (await client.get(f"/api/v1/campaigns/{c_id}")).json()["events"]] == [
        "published",
        "created",
    ]

    # 4. В active: с confirm_active_edit=true действуют валидации дат и ответственного -> 422
    assert (
        await client.patch(
            f"/api/v1/campaigns/{c_id}",
            json={"approval_end_date": "2028-01-01", "confirm_active_edit": True},
        )
    ).status_code == 422
    assert (
        await client.patch(
            f"/api/v1/campaigns/{c_id}",
            json={"responsible_account_id": manager_acc.id, "confirm_active_edit": True},
        )
    ).status_code == 422

    # 5. В active: подтверждённое редактирование нескольких полей с комментарием записывает точный diff и актора
    old_responsible_id = noop_res.json()["responsible_account_id"]
    edit_res = await admin_emp_client.patch(
        f"/api/v1/campaigns/{c_id}",
        json={
            "year": 2027,
            "intake_end_date": "2026-10-25",
            "approval_start_date": "2026-10-28",
            "min_continuous_days": 21,
            "max_periods": 5,
            "responsible_account_id": second_admin.id,
            "confirm_active_edit": True,
            "comment": "  Скорректировали сроки и правила в активной кампании  ",
        },
    )
    assert edit_res.status_code == 200
    edit_body = edit_res.json()
    assert edit_body["intake_end_date"] == "2026-10-25"
    assert edit_body["approval_start_date"] == "2026-10-28"
    assert edit_body["min_continuous_days"] == 21
    assert edit_body["max_periods"] == 5
    assert edit_body["responsible_account_id"] == second_admin.id

    events = (await client.get(f"/api/v1/campaigns/{c_id}")).json()["events"]
    assert events[0]["event_type"] == "updated"
    assert events[0]["actor_account_id"] == admin_emp.id
    assert events[0]["actor_display_name"].startswith("Тестов Admin ")
    assert events[0]["comment"] == "Скорректировали сроки и правила в активной кампании"
    assert events[0]["changes"] == {
        "intake_end_date": {"old": "2026-10-31", "new": "2026-10-25"},
        "approval_start_date": {"old": "2026-11-01", "new": "2026-10-28"},
        "min_continuous_days": {"old": 14, "new": 21},
        "max_periods": {"old": 3, "new": 5},
        "responsible_account_id": {"old": old_responsible_id, "new": second_admin.id},
    }

    # 6. После завершения (done) любое редактирование запрещено (409)
    assert (await client.post(f"/api/v1/campaigns/{c_id}/complete")).status_code == 200
    for done_patch in (
        {"comment": "попытка комментария"},
        {"min_continuous_days": 14, "confirm_active_edit": True},
    ):
        done_res = await client.patch(f"/api/v1/campaigns/{c_id}", json=done_patch)
        assert done_res.status_code == 409
        assert done_res.json()["detail"] == "Завершённая кампания доступна только для чтения"

from datetime import UTC, date, datetime
from pathlib import Path

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import SystemRole
from src.models.planning_campaign import CampaignStatus, PlanningCampaign
from tests.conftest import AuthClientFactory
from tests.vacation_collisions_gantt_and_notifications._helpers import (
    assign_member_roles,
    create_control_group,
    create_role,
)
from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    approve_vacation_request,
    cancel_vacation_request,
    create_employee,
    create_vacation_request,
    import_xml,
    reject_vacation_request,
)

CALENDAR_2027_XML = (Path(__file__).resolve().parents[1] / "fixtures" / "calendar.xml").read_bytes()


async def test_compliance_max_vacation_periods_and_backward_compatibility(client: AsyncClient) -> None:
    """Без кампании возвращаются 4 проверки; с кампанией добавляется 5-я проверка max_vacation_periods."""
    await import_xml(client, CALENDAR_2027_XML)

    emp = await create_employee(client, "Иванов", "Иван", "ivanov-c64@example.com", annual_vacation_days=28)
    reviewer = await create_employee(client, "Руков", "Олег", "rukov-c64@example.com")
    await accrue_year(client, emp["id"], 2027)

    # Rejected и cancelled заявки создаём до распределения полной годовой квоты; они не должны учитываться
    rejected_req = await create_vacation_request(client, emp["id"], "2027-10-04", "2027-10-08")
    await reject_vacation_request(client, rejected_req["id"], reviewer_id=reviewer["id"])
    cancelled_req = await create_vacation_request(client, emp["id"], "2027-11-08", "2027-11-12")
    await cancel_vacation_request(client, cancelled_req["id"], actor_employee_id=emp["id"])

    # 3 активные заявки: 14 + 7 + 7 = 28 дней (без праздничных дней из calendar.xml)
    req1 = await create_vacation_request(client, emp["id"], "2027-03-15", "2027-03-28")
    await approve_vacation_request(client, req1["id"], reviewer_id=reviewer["id"])
    req2 = await create_vacation_request(client, emp["id"], "2027-07-05", "2027-07-11")
    req3 = await create_vacation_request(client, emp["id"], "2027-09-06", "2027-09-12")

    # 1. До создания кампании за 2027 год -> строго 4 исходные проверки
    no_campaign_resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert no_campaign_resp.status_code == 200, no_campaign_resp.text
    no_campaign_data = no_campaign_resp.json()
    assert no_campaign_data["has_violations"] is False
    assert [c["code"] for c in no_campaign_data["checks"]] == [
        "tk_125_min_14_days",
        "annual_quota_distribution",
        "non_working_days_only",
        "unverified_calendar_years",
    ]
    assert no_campaign_data["checks"][0]["details"]["required_min_days"] == 14

    # 2. Создаём кампанию за 2027 год с max_periods=3 -> 5 проверок, max_vacation_periods == ok
    campaign_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
            "min_continuous_days": 14,
            "max_periods": 3,
        },
    )
    assert campaign_resp.status_code == 201, campaign_resp.text
    campaign_id = campaign_resp.json()["id"]

    req_ids = sorted([int(str(req1["id"])), int(str(req2["id"])), int(str(req3["id"]))])

    ok_resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert ok_resp.status_code == 200, ok_resp.text
    ok_data = ok_resp.json()
    assert ok_data["has_violations"] is False
    assert [c["code"] for c in ok_data["checks"]] == [
        "tk_125_min_14_days",
        "annual_quota_distribution",
        "non_working_days_only",
        "unverified_calendar_years",
        "max_vacation_periods",
    ]
    max_check_ok = ok_data["checks"][4]
    assert max_check_ok["status"] == "ok"
    assert max_check_ok["severity"] == "warning"
    assert max_check_ok["details"] == {
        "max_periods": 3,
        "actual_periods": 3,
        "request_ids": req_ids,
    }

    # 3. Уменьшаем max_periods до 2 -> нарушение только по max_vacation_periods, has_violations становится True
    patch_resp = await client.patch(f"/api/v1/campaigns/{campaign_id}", json={"max_periods": 2})
    assert patch_resp.status_code == 200, patch_resp.text

    viol_resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert viol_resp.status_code == 200, viol_resp.text
    viol_data = viol_resp.json()
    assert viol_data["has_violations"] is True
    viol_checks = {c["code"]: c for c in viol_data["checks"]}
    assert viol_checks["tk_125_min_14_days"]["status"] == "ok"
    assert viol_checks["annual_quota_distribution"]["status"] == "ok"
    assert viol_checks["non_working_days_only"]["status"] == "ok"
    assert viol_checks["unverified_calendar_years"]["status"] == "ok"
    assert viol_checks["max_vacation_periods"]["status"] == "violation"
    assert viol_checks["max_vacation_periods"]["severity"] == "warning"
    assert viol_checks["max_vacation_periods"]["details"] == {
        "max_periods": 2,
        "actual_periods": 3,
        "request_ids": req_ids,
    }

    # 4. За соседний 2026 год без кампании по-прежнему возвращаются ровно 4 проверки
    other_year_resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2026})
    assert other_year_resp.status_code == 200, other_year_resp.text
    assert [c["code"] for c in other_year_resp.json()["checks"]] == [
        "tk_125_min_14_days",
        "annual_quota_distribution",
        "non_working_days_only",
        "unverified_calendar_years",
    ]


async def test_compliance_custom_min_continuous_days_and_all_campaign_statuses(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяет кастомный порог min_continuous_days (ok, violation, not_applicable) для draft/active/done кампаний."""
    await import_xml(client, CALENDAR_2027_XML)

    # Создаём draft-кампанию за 2027 год с порогом 10 дней через API
    draft_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
            "min_continuous_days": 10,
            "max_periods": 3,
        },
    )
    assert draft_resp.status_code == 201, draft_resp.text

    # Создаём active-кампанию за 2026 и done-кампанию за 2025 с порогом 21 день через БД
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    async with db_session_factory() as session:
        session.add_all(
            [
                PlanningCampaign(
                    year=2026,
                    status=CampaignStatus.ACTIVE,
                    intake_start_date=date(2025, 10, 1),
                    intake_end_date=date(2025, 10, 31),
                    approval_start_date=date(2025, 11, 1),
                    approval_end_date=date(2025, 11, 15),
                    min_continuous_days=21,
                    max_periods=2,
                    responsible_account_id=admin_acc.id,
                    published_at=datetime(2025, 10, 1, 9, 0, tzinfo=UTC),
                ),
                PlanningCampaign(
                    year=2025,
                    status=CampaignStatus.DONE,
                    intake_start_date=date(2024, 10, 1),
                    intake_end_date=date(2024, 10, 31),
                    approval_start_date=date(2024, 11, 1),
                    approval_end_date=date(2024, 11, 15),
                    min_continuous_days=21,
                    max_periods=2,
                    responsible_account_id=admin_acc.id,
                    published_at=datetime(2024, 10, 1, 9, 0, tzinfo=UTC),
                    completed_at=datetime(2024, 11, 16, 18, 0, tzinfo=UTC),
                ),
            ]
        )
        await session.commit()

    # 1. draft (2027, min=10): норма 28, заявки 10 + 10 + 8 -> tk_125 == ok
    emp_28 = await create_employee(client, "Петров", "Пётр", "petrov-c64@example.com", annual_vacation_days=28)
    await accrue_year(client, emp_28["id"], 2027)
    await accrue_year(client, emp_28["id"], 2025)

    req_10_a = await create_vacation_request(client, emp_28["id"], "2027-03-15", "2027-03-24")
    req_10_b = await create_vacation_request(client, emp_28["id"], "2027-04-05", "2027-04-14")
    await create_vacation_request(client, emp_28["id"], "2027-05-17", "2027-05-24")

    resp_2027 = await client.get(f"/api/v1/employees/{emp_28['id']}/compliance", params={"year": 2027})
    assert resp_2027.status_code == 200, resp_2027.text
    data_2027 = resp_2027.json()
    assert data_2027["has_violations"] is False
    checks_2027 = {c["code"]: c for c in data_2027["checks"]}
    assert checks_2027["tk_125_min_14_days"]["status"] == "ok"
    assert checks_2027["tk_125_min_14_days"]["severity"] == "warning"
    assert checks_2027["tk_125_min_14_days"]["details"] == {
        "annual_vacation_days": 28,
        "required_min_days": 10,
        "matching_request_ids": sorted([int(str(req_10_a["id"])), int(str(req_10_b["id"]))]),
    }
    assert "10" in checks_2027["tk_125_min_14_days"]["message"]

    # 2. done (2025, min=21, max_periods=2): заявка на 14 дней < 21 -> violation, и max_vacation_periods присутствует
    await create_vacation_request(client, emp_28["id"], "2025-07-07", "2025-07-20")
    resp_2025 = await client.get(f"/api/v1/employees/{emp_28['id']}/compliance", params={"year": 2025})
    assert resp_2025.status_code == 200, resp_2025.text
    checks_2025 = {c["code"]: c for c in resp_2025.json()["checks"]}
    assert checks_2025["tk_125_min_14_days"]["status"] == "violation"
    assert checks_2025["tk_125_min_14_days"]["severity"] == "warning"
    assert checks_2025["tk_125_min_14_days"]["details"] == {
        "annual_vacation_days": 28,
        "required_min_days": 21,
        "matching_request_ids": [],
    }
    assert "21" in checks_2025["tk_125_min_14_days"]["message"]
    assert checks_2025["max_vacation_periods"]["status"] == "ok"
    assert checks_2025["max_vacation_periods"]["details"]["max_periods"] == 2
    assert checks_2025["max_vacation_periods"]["details"]["actual_periods"] == 1

    # 3. active (2026, min=21): сотрудник с нормой 20 (< 21, но >= 14!) -> not_applicable
    emp_20 = await create_employee(client, "Малова", "Анна", "malova-c64@example.com", annual_vacation_days=20)
    resp_2026 = await client.get(f"/api/v1/employees/{emp_20['id']}/compliance", params={"year": 2026})
    assert resp_2026.status_code == 200, resp_2026.text
    checks_2026 = {c["code"]: c for c in resp_2026.json()["checks"]}
    assert checks_2026["tk_125_min_14_days"]["status"] == "not_applicable"
    assert checks_2026["tk_125_min_14_days"]["severity"] == "info"
    assert checks_2026["tk_125_min_14_days"]["details"] == {
        "annual_vacation_days": 20,
        "required_min_days": 21,
    }
    assert "21" in checks_2026["tk_125_min_14_days"]["message"]
    assert checks_2026["max_vacation_periods"]["status"] == "ok"
    assert checks_2026["max_vacation_periods"]["details"]["max_periods"] == 2
    assert checks_2026["max_vacation_periods"]["details"]["actual_periods"] == 0


async def test_preview_collisions_applies_campaign_rules_and_exclude_request(client: AsyncClient) -> None:
    """preview-collisions применяет min_continuous_days и max_vacation_periods с виртуальной заявкой и exclude_request_id."""
    await import_xml(client, CALENDAR_2027_XML)

    # Кампания только на 2027 год (на 2028 год кампании нет)
    camp_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
            "min_continuous_days": 10,
            "max_periods": 2,
        },
    )
    assert camp_resp.status_code == 201, camp_resp.text

    emp = await create_employee(client, "Соколов", "Сергей", "sokolov-c64@example.com", annual_vacation_days=28)
    reviewer = await create_employee(client, "Орлов", "Пётр", "orlov-c64@example.com")
    await accrue_year(client, emp["id"], 2027)
    await accrue_year(client, emp["id"], 2028)

    # 1. Предпросмотр с нуля (без заявок в БД): виртуальная заявка на 10 дней проходит tk_125 и max_vacation_periods
    zero_preview = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": emp["id"], "periods": [{"start_date": "2027-03-15", "end_date": "2027-03-24"}]},
    )
    assert zero_preview.status_code == 200, zero_preview.text
    zero_2027 = zero_preview.json()["compliance_by_year"][0]
    zero_checks = {c["code"]: c for c in zero_2027["checks"]}
    assert zero_checks["tk_125_min_14_days"]["status"] == "ok"
    assert zero_checks["tk_125_min_14_days"]["details"]["required_min_days"] == 10
    assert zero_checks["max_vacation_periods"]["status"] == "ok"
    assert zero_checks["max_vacation_periods"]["details"] == {
        "max_periods": 2,
        "actual_periods": 1,
        "request_ids": [],
        "includes_virtual_request": True,
    }

    # Создаём 2 активные заявки в 2027 (10 и 5 дней) и 1 rejected (не должна учитываться)
    rejected = await create_vacation_request(client, emp["id"], "2027-10-04", "2027-10-08")
    await reject_vacation_request(client, rejected["id"], reviewer_id=reviewer["id"])

    req1 = await create_vacation_request(client, emp["id"], "2027-03-15", "2027-03-24")
    await approve_vacation_request(client, req1["id"], reviewer_id=reviewer["id"])
    req2 = await create_vacation_request(client, emp["id"], "2027-07-05", "2027-07-09")

    # 2. Предпросмотр 3-й заявки в 2027 без exclude_request_id -> max_vacation_periods == violation (3 > 2)
    third_preview = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": emp["id"], "periods": [{"start_date": "2027-08-02", "end_date": "2027-08-08"}]},
    )
    assert third_preview.status_code == 200, third_preview.text
    third_2027 = third_preview.json()["compliance_by_year"][0]
    assert third_2027["has_violations"] is True
    third_checks = {c["code"]: c for c in third_2027["checks"]}
    assert third_checks["tk_125_min_14_days"]["status"] == "ok"
    assert third_checks["tk_125_min_14_days"]["details"]["required_min_days"] == 10
    assert third_checks["max_vacation_periods"]["status"] == "violation"
    assert third_checks["max_vacation_periods"]["severity"] == "warning"
    assert third_checks["max_vacation_periods"]["details"] == {
        "max_periods": 2,
        "actual_periods": 3,
        "request_ids": sorted([int(str(req1["id"])), int(str(req2["id"]))]),
        "includes_virtual_request": True,
    }

    # 3. Перенос req2 на границу 2027->2028 с exclude_request_id=req2["id"] и target_status="approved":
    #    - 2027: actual_periods=2 <= 2 -> ok, includes_virtual_request=True, request_ids=[req1.id]
    #    - 2028 (кампании нет): ровно 4 проверки, required_min_days=14
    cross_preview = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp["id"],
            "periods": [{"start_date": "2027-12-27", "end_date": "2028-01-09"}],
            "exclude_request_id": req2["id"],
            "target_status": "approved",
        },
    )
    assert cross_preview.status_code == 200, cross_preview.text
    by_year = {entry["year"]: entry for entry in cross_preview.json()["compliance_by_year"]}
    assert list(by_year.keys()) == [2027, 2028]

    checks_2027 = {c["code"]: c for c in by_year[2027]["checks"]}
    assert list(checks_2027.keys()) == [
        "tk_125_min_14_days",
        "annual_quota_distribution",
        "non_working_days_only",
        "unverified_calendar_years",
        "max_vacation_periods",
    ]
    assert checks_2027["max_vacation_periods"]["status"] == "ok"
    assert checks_2027["max_vacation_periods"]["details"] == {
        "max_periods": 2,
        "actual_periods": 2,
        "request_ids": [int(str(req1["id"]))],
        "includes_virtual_request": True,
    }

    checks_2028 = {c["code"]: c for c in by_year[2028]["checks"]}
    assert list(checks_2028.keys()) == [
        "tk_125_min_14_days",
        "annual_quota_distribution",
        "non_working_days_only",
        "unverified_calendar_years",
    ]
    assert checks_2028["tk_125_min_14_days"]["details"]["required_min_days"] == 14
    assert checks_2028["tk_125_min_14_days"]["status"] == "violation"


async def test_gantt_applies_campaign_rules_and_status_filter(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """GET /api/v1/control-groups/{group_id}/gantt и /employees/{id}/compliance применяют правила кампании и фильтр статусов."""
    await import_xml(client, CALENDAR_2027_XML)

    camp_resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
            "min_continuous_days": 10,
            "max_periods": 1,
        },
    )
    assert camp_resp.status_code == 201, camp_resp.text

    role = await create_role(client, "Разработчик", "#1E88E5")
    group = await create_control_group(client, "Команда Ганта")

    emp1_client, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp1_acc.employee_id is not None
    emp2 = await create_employee(client, "Волков", "Борис", "volkov-c64@example.com", annual_vacation_days=28)
    reviewer = await create_employee(client, "Громов", "Илья", "gromov-c64@example.com")

    await assign_member_roles(client, group["id"], emp1_acc.employee_id, [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])

    await accrue_year(client, emp1_acc.employee_id, 2027)
    await accrue_year(client, emp2["id"], 2026)
    await accrue_year(client, emp2["id"], 2027)

    # emp1: 1 approved (10 дней) + 1 pending (5 дней) + 1 cancelled (не учитывается)
    m1_cancelled = await create_vacation_request(client, emp1_acc.employee_id, "2027-08-02", "2027-08-06")
    await cancel_vacation_request(client, m1_cancelled["id"], actor_employee_id=emp1_acc.employee_id)
    m1_app = await create_vacation_request(client, emp1_acc.employee_id, "2027-03-15", "2027-03-24")
    await approve_vacation_request(client, m1_app["id"], reviewer_id=reviewer["id"])
    m1_pend = await create_vacation_request(client, emp1_acc.employee_id, "2027-07-05", "2027-07-09")

    # emp2: 1 approved переходящая 2026->2027 + 1 approved в 2027 (14 дней)
    m2_cross = await create_vacation_request(client, emp2["id"], "2026-12-28", "2027-01-10")
    await approve_vacation_request(client, m2_cross["id"], reviewer_id=reviewer["id"])
    m2_app = await create_vacation_request(client, emp2["id"], "2027-09-06", "2027-09-19")
    await approve_vacation_request(client, m2_app["id"], reviewer_id=reviewer["id"])

    # Проверка через /employees/{id}/compliance от имени самого сотрудника
    own_comp = await emp1_client.get(f"/api/v1/employees/{emp1_acc.employee_id}/compliance", params={"year": 2027})
    assert own_comp.status_code == 200, own_comp.text
    own_checks = {c["code"]: c for c in own_comp.json()["checks"]}
    assert own_checks["tk_125_min_14_days"]["status"] == "ok"
    assert own_checks["tk_125_min_14_days"]["details"]["required_min_days"] == 10
    assert own_checks["max_vacation_periods"]["status"] == "violation"
    assert own_checks["max_vacation_periods"]["details"]["actual_periods"] == 2

    # 1. Гант за 2027 по умолчанию (pending + approved): оба участника имеют нарушение max_vacation_periods
    gantt_all = await client.get(f"/api/v1/control-groups/{group['id']}/gantt", params={"year": 2027})
    assert gantt_all.status_code == 200, gantt_all.text
    members_all = {m["employee_id"]: m["compliance"] for m in gantt_all.json()["members"]}

    m1_all_checks = {c["code"]: c for c in members_all[emp1_acc.employee_id]["checks"]}
    assert m1_all_checks["tk_125_min_14_days"]["status"] == "ok"
    assert m1_all_checks["tk_125_min_14_days"]["details"]["required_min_days"] == 10
    assert m1_all_checks["max_vacation_periods"]["status"] == "violation"
    assert m1_all_checks["max_vacation_periods"]["details"] == {
        "max_periods": 1,
        "actual_periods": 2,
        "request_ids": sorted([int(str(m1_app["id"])), int(str(m1_pend["id"]))]),
    }

    m2_all_checks = {c["code"]: c for c in members_all[emp2["id"]]["checks"]}
    assert m2_all_checks["tk_125_min_14_days"]["status"] == "ok"
    assert m2_all_checks["tk_125_min_14_days"]["details"]["matching_request_ids"] == [int(str(m2_app["id"]))]
    assert m2_all_checks["max_vacation_periods"]["status"] == "violation"
    assert m2_all_checks["max_vacation_periods"]["details"] == {
        "max_periods": 1,
        "actual_periods": 2,
        "request_ids": sorted([int(str(m2_cross["id"])), int(str(m2_app["id"]))]),
    }

    # 2. Гант за 2027 с фильтром status=approved: у emp1 остаётся 1 заявка -> max_vacation_periods == ok
    gantt_approved = await client.get(
        f"/api/v1/control-groups/{group['id']}/gantt",
        params={"year": 2027, "status": "approved"},
    )
    assert gantt_approved.status_code == 200, gantt_approved.text
    members_app = {m["employee_id"]: m["compliance"] for m in gantt_approved.json()["members"]}

    m1_app_checks = {c["code"]: c for c in members_app[emp1_acc.employee_id]["checks"]}
    assert m1_app_checks["max_vacation_periods"]["status"] == "ok"
    assert m1_app_checks["max_vacation_periods"]["details"] == {
        "max_periods": 1,
        "actual_periods": 1,
        "request_ids": [int(str(m1_app["id"]))],
    }

    m2_app_checks = {c["code"]: c for c in members_app[emp2["id"]]["checks"]}
    assert m2_app_checks["max_vacation_periods"]["status"] == "violation"
    assert m2_app_checks["max_vacation_periods"]["details"]["actual_periods"] == 2

    # 3. Гант за 2026 (без кампании): возвращаются 4 проверки и порог 14
    gantt_2026 = await client.get(f"/api/v1/control-groups/{group['id']}/gantt", params={"year": 2026})
    assert gantt_2026.status_code == 200, gantt_2026.text
    for member in gantt_2026.json()["members"]:
        codes = [c["code"] for c in member["compliance"]["checks"]]
        assert codes == [
            "tk_125_min_14_days",
            "annual_quota_distribution",
            "non_working_days_only",
            "unverified_calendar_years",
        ]
        assert member["compliance"]["checks"][0]["details"]["required_min_days"] == 14

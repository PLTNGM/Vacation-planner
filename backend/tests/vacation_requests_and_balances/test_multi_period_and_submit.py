from datetime import UTC, date, datetime, timedelta
from io import BytesIO

from httpx import AsyncClient
from openpyxl import load_workbook
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import SystemRole
from src.models.planning_campaign import CampaignStatus, PlanningCampaign
from src.models.vacation_request import VacationRequest, VacationRequestStatus
from tests.conftest import AuthClientFactory
from tests.vacation_collisions_gantt_and_notifications._helpers import (
    assign_member_roles,
    create_control_group,
    create_role,
)
from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    add_holiday_day,
    approve_vacation_request,
    create_employee,
)


async def _create_active_campaign(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    year: int,
    intake_start: date,
    intake_end: date,
    approval_start: date,
    approval_end: date,
    min_continuous_days: int = 14,
    max_periods: int = 3,
    status: CampaignStatus = CampaignStatus.ACTIVE,
) -> dict[str, object]:
    """Создаёт кампанию планирования и при необходимости переводит её в нужный статус в БД."""
    resp = await client.post(
        "/api/v1/campaigns",
        json={
            "year": year,
            "intake_start_date": intake_start.isoformat(),
            "intake_end_date": intake_end.isoformat(),
            "approval_start_date": approval_start.isoformat(),
            "approval_end_date": approval_end.isoformat(),
            "min_continuous_days": min_continuous_days,
            "max_periods": max_periods,
        },
    )
    assert resp.status_code == 201, resp.text
    camp: dict[str, object] = resp.json()
    if status != CampaignStatus.DRAFT:
        values: dict[str, object] = {"status": status}
        if status == CampaignStatus.ACTIVE:
            values["published_at"] = datetime.now(UTC)
        async with db_session_factory() as session:
            await session.execute(update(PlanningCampaign).where(PlanningCampaign.id == camp["id"]).values(**values))
            await session.commit()
    return camp


async def test_submit_enforces_campaign_status_and_windows_for_employee_only(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """employee блокируется статусом/окном кампании на submit; revision допускается до approval_end_date; admin/manager обходят."""  # noqa: E501
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, _ = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    assert emp_acc.employee_id is not None

    today = date.today()
    year = today.year + 1
    await accrue_year(client, emp_acc.employee_id, year)

    # 1. Кампания в статусе draft -> employee 409, admin 200
    camp = await _create_active_campaign(
        client,
        db_session_factory,
        year=year,
        intake_start=today - timedelta(days=2),
        intake_end=today + timedelta(days=5),
        approval_start=today + timedelta(days=6),
        approval_end=today + timedelta(days=15),
        status=CampaignStatus.DRAFT,
    )
    draft_resp = await emp_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_acc.employee_id, "periods": [{"start_date": f"{year}-06-01", "end_date": f"{year}-06-14"}]},
    )
    assert draft_resp.status_code == 201
    draft_id = draft_resp.json()["id"]
    assert (await emp_client.post(f"/api/v1/vacation-requests/{draft_id}/submit")).status_code == 409

    # 2. Кампания active, но окно приёма ещё не открылось -> employee 409
    async with db_session_factory() as session:
        await session.execute(
            update(PlanningCampaign)
            .where(PlanningCampaign.id == camp["id"])
            .values(
                status=CampaignStatus.ACTIVE,
                published_at=datetime.now(UTC),
                intake_start_date=today + timedelta(days=1),
            )
        )
        await session.commit()
    assert (await emp_client.post(f"/api/v1/vacation-requests/{draft_id}/submit")).status_code == 409

    # admin обходит окно и статус кампании
    admin_submit = await client.post(f"/api/v1/vacation-requests/{draft_id}/submit")
    assert admin_submit.status_code == 200

    # 3. Заявка в revision после закрытия intake_end_date, но <= approval_end_date -> employee 200
    async with db_session_factory() as session:
        await session.execute(
            update(PlanningCampaign)
            .where(PlanningCampaign.id == camp["id"])
            .values(
                intake_start_date=today - timedelta(days=10),
                intake_end_date=today - timedelta(days=2),
                approval_start_date=today - timedelta(days=1),
                approval_end_date=today + timedelta(days=3),
            )
        )
        await session.execute(
            update(VacationRequest).where(VacationRequest.id == draft_id).values(status=VacationRequestStatus.REVISION)
        )
        await session.commit()

    rev_ok = await emp_client.post(f"/api/v1/vacation-requests/{draft_id}/submit")
    assert rev_ok.status_code == 200, rev_ok.text

    # 4. В revision после approval_end_date -> employee 409, manager 200 (обходит окно)
    async with db_session_factory() as session:
        await session.execute(
            update(PlanningCampaign).where(PlanningCampaign.id == camp["id"]).values(approval_end_date=today - timedelta(days=1))
        )
        await session.execute(
            update(VacationRequest).where(VacationRequest.id == draft_id).values(status=VacationRequestStatus.REVISION)
        )
        await session.commit()
    assert (await emp_client.post(f"/api/v1/vacation-requests/{draft_id}/submit")).status_code == 409
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{draft_id}/submit")).status_code == 200


async def test_submit_enforces_max_periods_and_min_continuous_vacation_days_feasibility(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяет max_periods (с исключением себя) и выполнимость min_continuous_days в vacation_days (не календарных)."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp_acc.employee_id is not None

    today = date.today()
    year = today.year + 1
    await accrue_year(client, emp_acc.employee_id, year)
    # Праздник делает 14 календарных дней равными 13 списываемым дням!
    await add_holiday_day(client, f"{year}-06-12", title="День России")

    await _create_active_campaign(
        client,
        db_session_factory,
        year=year,
        intake_start=today - timedelta(days=1),
        intake_end=today + timedelta(days=5),
        approval_start=today + timedelta(days=6),
        approval_end=today + timedelta(days=15),
        min_continuous_days=14,
        max_periods=2,
    )

    # Короткая заявка на 7 дн. (1 слот из 2, остаток 21 >= 14) -> разрешена!
    short_1 = (
        await emp_client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_acc.employee_id, "periods": [{"start_date": f"{year}-03-02", "end_date": f"{year}-03-08"}]},
        )
    ).json()
    assert (await emp_client.post(f"/api/v1/vacation-requests/{short_1['id']}/submit")).status_code == 200

    # Вторая заявка: 14 календарных дней с праздником внутри (= 13 vacation_days), слот 2 из 2 -> 409!
    short_2 = (
        await emp_client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_acc.employee_id, "periods": [{"start_date": f"{year}-06-08", "end_date": f"{year}-06-21"}]},
        )
    ).json()
    assert short_2["total_calendar_days"] == 14
    assert short_2["total_vacation_days"] == 13
    assert (await emp_client.post(f"/api/v1/vacation-requests/{short_2['id']}/submit")).status_code == 409

    # Заявка из 2 периодов (всего станет 3 > max_periods=2) -> 409!
    over_max = (
        await emp_client.post(
            "/api/v1/vacation-requests",
            json={
                "employee_id": emp_acc.employee_id,
                "periods": [
                    {"start_date": f"{year}-07-01", "end_date": f"{year}-07-14"},
                    {"start_date": f"{year}-09-01", "end_date": f"{year}-09-05"},
                ],
            },
        )
    ).json()
    assert (await emp_client.post(f"/api/v1/vacation-requests/{over_max['id']}/submit")).status_code == 409

    # Вторая заявка ровно 14 vacation_days (15 календарных с праздником 12.06) -> 200!
    patch_ok = await emp_client.patch(
        f"/api/v1/vacation-requests/{short_2['id']}",
        json={"periods": [{"id": short_2["periods"][0]["id"], "start_date": f"{year}-06-08", "end_date": f"{year}-06-22"}]},
    )
    assert patch_ok.status_code == 200
    assert patch_ok.json()["total_vacation_days"] == 14
    assert (await emp_client.post(f"/api/v1/vacation-requests/{short_2['id']}/submit")).status_code == 200

    # В статусе revision повторная отправка исключает собственную заявку из max_periods (остаётся 1 + 1 = 2 <= 2) -> 200!
    async with db_session_factory() as session:
        await session.execute(
            update(VacationRequest).where(VacationRequest.id == short_2["id"]).values(status=VacationRequestStatus.REVISION)
        )
        await session.commit()
    assert (await emp_client.post(f"/api/v1/vacation-requests/{short_2['id']}/submit")).status_code == 200


async def test_multi_period_gantt_collisions_and_xlsx_export_one_row_per_period(client: AsyncClient) -> None:
    """Multi-period заявка отображается отдельными полосами в Ганте, в коллизиях и отдельными строками в Excel 1С."""
    role = await create_role(client, "Бэкенд", "#1E88E5")
    group = await create_control_group(client, "Ядро")
    emp1 = await create_employee(client, "Иванов", "Иван", "mp1@company.ru", annual_vacation_days=28)
    emp2 = await create_employee(client, "Петров", "Пётр", "mp2@company.ru", annual_vacation_days=28)
    reviewer = await create_employee(client, "Боссов", "Олег", "mp_boss@company.ru")
    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])
    await accrue_year(client, emp1["id"], 2027)
    await accrue_year(client, emp2["id"], 2027)

    mp_resp = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": emp1["id"],
            "periods": [
                {"start_date": "2027-04-05", "end_date": "2027-04-09"},
                {"start_date": "2027-07-05", "end_date": "2027-07-18"},
            ],
            "comment": "Два периода",
        },
    )
    assert mp_resp.status_code == 201
    mp_req = mp_resp.json()
    p1_id, p2_id = mp_req["periods"][0]["id"], mp_req["periods"][1]["id"]
    assert (await client.post(f"/api/v1/vacation-requests/{mp_req['id']}/submit")).status_code == 200
    await approve_vacation_request(client, mp_req["id"], reviewer_id=reviewer["id"])

    emp2_req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp2["id"], "periods": [{"start_date": "2027-07-07", "end_date": "2027-07-10"}]},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{emp2_req['id']}/submit")).status_code == 200

    # Гант: у emp1 ровно 2 полосы с одинаковым request_id и разными period_id
    gantt = (await client.get(f"/api/v1/control-groups/{group['id']}/gantt", params={"year": 2027})).json()
    emp1_member = next(m for m in gantt["members"] if m["employee_id"] == emp1["id"])
    assert [(bar["request_id"], bar["period_id"]) for bar in emp1_member["vacations"]] == [
        (mp_req["id"], p1_id),
        (mp_req["id"], p2_id),
    ]
    assert len(gantt["collisions"]) == 1
    assert gantt["collisions"][0]["start_date"] == "2027-07-07"
    assert gantt["collisions"][0]["end_date"] == "2027-07-09"
    assert any(p["period_id"] == p2_id for p in gantt["collisions"][0]["participants"])

    # Excel 1С: строго 1 строка = 1 период (шапка + 2 строки для approved emp1)
    xlsx_resp = await client.get(
        "/api/v1/reports/vacation-schedule.xlsx",
        params={"year": 2027, "status": "approved"},
    )
    assert xlsx_resp.status_code == 200
    ws = load_workbook(BytesIO(xlsx_resp.content))["График отпусков"]
    assert ws.max_row == 3
    assert str(ws.cell(row=2, column=7).value)[:10] == "2027-04-05"
    assert str(ws.cell(row=3, column=7).value)[:10] == "2027-07-05"

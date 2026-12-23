import asyncio
from datetime import date, timedelta

from httpx import AsyncClient

from tests.vacation_collisions_gantt_and_notifications._helpers import (
    accrue_year,
    add_calendar_day,
    approve_vacation_request,
    archive_control_group,
    archive_employee,
    assign_member_roles,
    create_control_group,
    create_employee,
    create_role,
    create_vacation_request,
    next_monday,
)


def _previous_monday(before: date) -> date:
    """Возвращает понедельник недели, полностью завершившейся до указанной даты."""
    last_sunday = before - timedelta(days=before.weekday() + 1)
    return last_sunday - timedelta(days=6)


async def test_approve_blocks_future_confirmed_collision_unless_forced(client: AsyncClient) -> None:
    """approve с пустым телом работает, но блокирует confirmed-коллизию (>= today) с 409 и пропускает при force=true."""
    role = await create_role(client, "Разработчик", "#1E88E5")
    group = await create_control_group(client, "Платформа")
    emp1 = await create_employee(client, "Иванов", "Иван", "ivanov@example.com")
    emp2 = await create_employee(client, "Петров", "Пётр", "petrov@example.com")
    reviewer = await create_employee(client, "Смирнов", "Сергей", "smirnov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])

    monday = next_monday(date.today() + timedelta(days=14))
    friday = monday + timedelta(days=4)
    wednesday = monday + timedelta(days=2)

    for emp in (emp1, emp2):
        for year in {monday.year, friday.year}:
            await accrue_year(client, emp["id"], year)

    req1 = await create_vacation_request(client, emp1["id"], monday.isoformat(), friday.isoformat())
    req2 = await create_vacation_request(client, emp2["id"], wednesday.isoformat(), friday.isoformat())

    # Обратная совместимость: пустой POST без тела успешно утверждает первую заявку
    first_approve = await client.post(f"/api/v1/vacation-requests/{req1['id']}/approve")
    assert first_approve.status_code == 200, first_approve.text
    assert first_approve.json()["status"] == "approved"

    # Вторая заявка образует confirmed-коллизию (wednesday..friday >= today) -> 409 Conflict
    blocked_resp = await client.post(
        f"/api/v1/vacation-requests/{req2['id']}/approve",
        json={"reviewer_id": reviewer["id"], "comment": "Пробуем согласовать"},
    )
    assert blocked_resp.status_code == 409, blocked_resp.text
    detail = blocked_resp.json()["detail"]
    assert isinstance(detail, dict)
    assert "collisions" in detail
    assert len(detail["collisions"]) == 1
    collision = detail["collisions"][0]
    assert collision["control_group_id"] == group["id"]
    assert collision["control_group_name"] == "Платформа"
    assert collision["role_id"] == role["id"]
    assert collision["role_name"] == "Разработчик"
    assert collision["kind"] == "collision"
    assert collision["severity"] == "confirmed"
    assert collision["start_date"] == wednesday.isoformat()
    assert collision["end_date"] == friday.isoformat()
    assert collision["working_days_count"] == 3
    assert [p["employee_id"] for p in collision["participants"]] == [emp1["id"], emp2["id"]]

    # Заявка осталась pending, баланс не списан
    req2_after_block = await client.get(f"/api/v1/vacation-requests/{req2['id']}")
    assert req2_after_block.status_code == 200
    assert req2_after_block.json()["status"] == "pending"

    bal2_after_block = await client.get(f"/api/v1/employees/{emp2['id']}/vacation-balance")
    assert bal2_after_block.status_code == 200
    assert bal2_after_block.json()["reserved_days"] == req2["total_vacation_days"]

    # С force=true утверждение проходит штатно и списывает баланс
    forced_resp = await client.post(
        f"/api/v1/vacation-requests/{req2['id']}/approve",
        json={"reviewer_id": reviewer["id"], "comment": "Согласовано под мою ответственность", "force": True},
    )
    assert forced_resp.status_code == 200, forced_resp.text
    forced_data = forced_resp.json()
    assert forced_data["status"] == "approved"
    assert forced_data["reviewer_id"] == reviewer["id"]
    assert forced_data["decision_comment"] == "Согласовано под мою ответственность"

    bal2_after_force = await client.get(f"/api/v1/employees/{emp2['id']}/vacation-balance")
    assert bal2_after_force.status_code == 200
    assert bal2_after_force.json()["reserved_days"] == 0
    assert bal2_after_force.json()["used_days"] == req2["total_vacation_days"]

    # Вспомогательная проверка через _helpers тоже должна работать
    assert approve_vacation_request is not None


async def test_approve_does_not_block_potential_no_backup_past_nonworking_or_unrelated(client: AsyncClient) -> None:
    """approve не блокируется при potential, no_backup, прошлом периоде, нерабочих днях, архивных и чужих коллизиях."""
    role_dev = await create_role(client, "Разработчик", "#1E88E5")
    role_lead = await create_role(client, "Тимлид", "#E53935")
    group_active = await create_control_group(client, "Команда А")
    group_archived = await create_control_group(client, "Архивная команда")

    emp1 = await create_employee(client, "Абрамов", "Антон", "abramov@example.com")
    emp2 = await create_employee(client, "Борисов", "Борис", "borisov@example.com")
    emp_solo = await create_employee(client, "Волков", "Вадим", "volkov@example.com")
    emp_arch = await create_employee(client, "Гришин", "Глеб", "grishin@example.com")
    reviewer = await create_employee(client, "Денисов", "Денис", "denisov@example.com")

    await assign_member_roles(client, group_active["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group_active["id"], emp2["id"], [role_dev["id"]])
    await assign_member_roles(client, group_active["id"], emp_solo["id"], [role_lead["id"]])
    await assign_member_roles(client, group_active["id"], emp_arch["id"], [role_dev["id"]])
    await assign_member_roles(client, group_archived["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group_archived["id"], emp_solo["id"], [role_dev["id"]])
    await archive_control_group(client, group_archived["id"])

    today = date.today()
    past_monday = _previous_monday(today)
    past_friday = past_monday + timedelta(days=4)
    future_monday = next_monday(today + timedelta(days=14))
    future_friday = future_monday + timedelta(days=4)
    next_week_monday = future_monday + timedelta(days=7)
    next_week_friday = next_week_monday + timedelta(days=4)
    weekend_saturday = future_monday + timedelta(days=12)
    weekend_monday_day_off = weekend_saturday + timedelta(days=2)

    years = {past_monday.year, past_friday.year, future_monday.year, weekend_monday_day_off.year}
    for emp in (emp1, emp2, emp_solo, emp_arch):
        for year in years:
            await accrue_year(client, emp["id"], year)

    # 1. Прошедшая confirmed-коллизия (end_date < today) -> не блокирует
    past_r1 = await create_vacation_request(client, emp1["id"], past_monday.isoformat(), past_friday.isoformat())
    past_r2 = await create_vacation_request(client, emp2["id"], past_monday.isoformat(), past_friday.isoformat())
    await approve_vacation_request(client, past_r1["id"], reviewer_id=reviewer["id"])
    past_approved = await approve_vacation_request(client, past_r2["id"], reviewer_id=reviewer["id"])
    assert past_approved["status"] == "approved"

    # 2. Предупреждение no_backup (N=1) и архивная группа -> не блокируют
    solo_req = await create_vacation_request(client, emp_solo["id"], future_monday.isoformat(), future_friday.isoformat())
    solo_approved = await approve_vacation_request(client, solo_req["id"], reviewer_id=reviewer["id"])
    assert solo_approved["status"] == "approved"

    # 3. Пересечение с чужой pending-заявкой (potential) и архивным коллегой -> не блокируют
    arch_req = await create_vacation_request(client, emp_arch["id"], future_monday.isoformat(), future_friday.isoformat())
    await approve_vacation_request(client, arch_req["id"], reviewer_id=reviewer["id"])
    await archive_employee(client, emp_arch["id"])

    await create_vacation_request(client, emp2["id"], future_monday.isoformat(), future_friday.isoformat())  # остаётся pending
    emp1_future = await create_vacation_request(client, emp1["id"], future_monday.isoformat(), future_friday.isoformat())
    emp1_approved = await approve_vacation_request(client, emp1_future["id"], reviewer_id=reviewer["id"])
    assert emp1_approved["status"] == "approved"

    # 4. Пересечение только в нерабочие дни (сб-вс + day_off) -> не блокирует
    await add_calendar_day(client, weekend_monday_day_off.isoformat(), "day_off")
    nw1 = await create_vacation_request(client, emp1["id"], weekend_saturday.isoformat(), weekend_monday_day_off.isoformat())
    nw2 = await create_vacation_request(client, emp2["id"], weekend_saturday.isoformat(), weekend_monday_day_off.isoformat())
    await approve_vacation_request(client, nw1["id"], reviewer_id=reviewer["id"])
    nw2_approved = await approve_vacation_request(client, nw2["id"], reviewer_id=reviewer["id"])
    assert nw2_approved["status"] == "approved"

    # 5. Существующая forced confirmed-коллизия в другой период не мешает approve непересекающейся заявки
    forced_r1 = await create_vacation_request(client, emp1["id"], next_week_monday.isoformat(), next_week_friday.isoformat())
    await approve_vacation_request(client, forced_r1["id"], reviewer_id=reviewer["id"])
    # Принудительно создаём confirmed коллизию на next_week (сначала отменяем pending не надо, они не пересекаются)
    emp2_next = await create_vacation_request(client, emp2["id"], next_week_monday.isoformat(), next_week_friday.isoformat())
    await approve_vacation_request(client, emp2_next["id"], reviewer_id=reviewer["id"], force=True)

    later_monday = next_week_monday + timedelta(days=14)
    later_friday = later_monday + timedelta(days=4)
    for year in {later_monday.year, later_friday.year}:
        if year not in years:
            await accrue_year(client, emp1["id"], year)
    unrelated_req = await create_vacation_request(client, emp1["id"], later_monday.isoformat(), later_friday.isoformat())
    unrelated_approved = await approve_vacation_request(client, unrelated_req["id"], reviewer_id=reviewer["id"])
    assert unrelated_approved["status"] == "approved"


async def test_approve_concurrent_requests_prevent_confirmed_collision_race(client: AsyncClient) -> None:
    """Параллельные approve для двух сотрудников одной роли сериализуются: проходит только один, второй получает 409."""
    role = await create_role(client, "Тестировщик", "#8E24AA")
    group = await create_control_group(client, "QA")
    emp1 = await create_employee(client, "Киселёв", "Кирилл", "kiselev@example.com")
    emp2 = await create_employee(client, "Лебедев", "Лев", "lebedev@example.com")
    reviewer = await create_employee(client, "Морозов", "Максим", "morozov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])

    monday = next_monday(date.today() + timedelta(days=21))
    friday = monday + timedelta(days=4)
    for emp in (emp1, emp2):
        for year in {monday.year, friday.year}:
            await accrue_year(client, emp["id"], year)

    req1 = await create_vacation_request(client, emp1["id"], monday.isoformat(), friday.isoformat())
    req2 = await create_vacation_request(client, emp2["id"], monday.isoformat(), friday.isoformat())

    resp1, resp2 = await asyncio.gather(
        client.post(f"/api/v1/vacation-requests/{req1['id']}/approve", json={"reviewer_id": reviewer["id"]}),
        client.post(f"/api/v1/vacation-requests/{req2['id']}/approve", json={"reviewer_id": reviewer["id"]}),
    )
    statuses = sorted([resp1.status_code, resp2.status_code])
    assert statuses == [200, 409], f"Expected [200, 409], got {[resp1.status_code, resp2.status_code]}"

    # Проверим, что в БД ровно 1 approved и 1 pending
    r1_state = (await client.get(f"/api/v1/vacation-requests/{req1['id']}")).json()["status"]
    r2_state = (await client.get(f"/api/v1/vacation-requests/{req2['id']}")).json()["status"]
    assert sorted([r1_state, r2_state]) == ["approved", "pending"]


async def test_approve_concurrent_with_membership_update_serializes_cleanly(client: AsyncClient) -> None:
    """Параллельные approve и PUT ролей группы сериализуются через блокировки ControlGroup без дедлоков."""
    role = await create_role(client, "Разработчик", "#1E88E5")
    group = await create_control_group(client, "Платформа")
    emp1 = await create_employee(client, "Воронов", "Виктор", "voronov@example.com")
    emp2 = await create_employee(client, "Галкин", "Глеб", "galkin@example.com")
    reviewer = await create_employee(client, "Дроздов", "Денис", "drozdov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])

    monday = next_monday(date.today() + timedelta(days=28))
    friday = monday + timedelta(days=4)
    for emp in (emp1, emp2):
        for year in {monday.year, friday.year}:
            await accrue_year(client, emp["id"], year)

    req1 = await create_vacation_request(client, emp1["id"], monday.isoformat(), friday.isoformat())
    req2 = await create_vacation_request(client, emp2["id"], monday.isoformat(), friday.isoformat())
    await approve_vacation_request(client, req2["id"], reviewer_id=reviewer["id"])

    put_resp, approve_resp = await asyncio.gather(
        client.put(f"/api/v1/control-groups/{group['id']}/members/{emp2['id']}/roles", json={"role_ids": [role["id"]]}),
        client.post(f"/api/v1/vacation-requests/{req1['id']}/approve", json={"reviewer_id": reviewer["id"]}),
    )
    assert put_resp.status_code == 200, put_resp.text
    assert approve_resp.status_code in (200, 409), approve_resp.text

    # Если approve прошёл до PUT, то последующий approve для новой заявки в той же группе увидит confirmed-коллизию;
    # если PUT прошёл первым, то approve сразу получил 409.
    if approve_resp.status_code == 200:
        req1_extra = await create_vacation_request(
            client,
            emp1["id"],
            (monday + timedelta(days=7)).isoformat(),
            (friday + timedelta(days=7)).isoformat(),
        )
        req2_extra = await create_vacation_request(
            client,
            emp2["id"],
            (monday + timedelta(days=7)).isoformat(),
            (friday + timedelta(days=7)).isoformat(),
        )
        for year in {(monday + timedelta(days=7)).year, (friday + timedelta(days=7)).year}:
            if year not in {monday.year, friday.year}:
                await accrue_year(client, emp1["id"], year)
                await accrue_year(client, emp2["id"], year)
        await approve_vacation_request(client, req2_extra["id"], reviewer_id=reviewer["id"])
        blocked = await client.post(
            f"/api/v1/vacation-requests/{req1_extra['id']}/approve",
            json={"reviewer_id": reviewer["id"]},
        )
        assert blocked.status_code == 409


async def test_preview_collisions_validation_and_empty_groups(client: AsyncClient) -> None:
    """preview-collisions валидирует входные данные (422/404/409) и не сохраняет данные в БД."""
    emp = await create_employee(client, "Николаев", "Николай", "nikolaev@example.com")
    other = await create_employee(client, "Орлов", "Олег", "orlov@example.com")
    archived = await create_employee(client, "Павлов", "Павел", "pavlov@example.com")
    await archive_employee(client, archived["id"])

    await accrue_year(client, other["id"], 2027)
    other_req = await create_vacation_request(client, other["id"], "2027-07-05", "2027-07-09")

    # 404 при несуществующем сотруднике
    resp_404_emp = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": 999999, "periods": [{"start_date": "2027-07-05", "end_date": "2027-07-09"}]},
    )
    assert resp_404_emp.status_code == 404

    # 409 при архивном сотруднике
    resp_409_arch = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": archived["id"], "periods": [{"start_date": "2027-07-05", "end_date": "2027-07-09"}]},
    )
    assert resp_409_arch.status_code == 409

    # 422 при невалидных границах периода, самопересечении и target_status
    for bad_payload in (
        {"employee_id": emp["id"], "periods": []},
        {"employee_id": emp["id"], "periods": [{"start_date": "2027-07-10", "end_date": "2027-07-05"}]},
        {"employee_id": emp["id"], "periods": [{"start_date": "1899-12-31", "end_date": "1900-01-05"}]},
        {"employee_id": emp["id"], "periods": [{"start_date": "2100-12-28", "end_date": "2101-01-02"}]},
        {
            "employee_id": emp["id"],
            "periods": [{"start_date": "2027-07-05", "end_date": "2027-07-09"}],
            "target_status": "rejected",
        },
        {
            "employee_id": emp["id"],
            "periods": [
                {"start_date": "2027-07-05", "end_date": "2027-07-10"},
                {"start_date": "2027-07-10", "end_date": "2027-07-14"},
            ],
        },
    ):
        bad_resp = await client.post("/api/v1/vacation-requests/preview-collisions", json=bad_payload)
        assert bad_resp.status_code == 422, f"Expected 422 for {bad_payload!r}, got {bad_resp.status_code}: {bad_resp.text}"

    # 404 при несуществующем exclude_request_id
    resp_404_req = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp["id"],
            "periods": [{"start_date": "2027-07-05", "end_date": "2027-07-09"}],
            "exclude_request_id": 999999,
        },
    )
    assert resp_404_req.status_code == 404

    # 422 при чужом exclude_request_id
    resp_422_owner = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp["id"],
            "periods": [{"start_date": "2027-07-05", "end_date": "2027-07-09"}],
            "exclude_request_id": other_req["id"],
        },
    )
    assert resp_422_owner.status_code == 422

    # Сотрудник без групп: 200 OK, collisions=[], would_block_approve=False, compliance_by_year=[2027], в БД заявка не создана
    ok_resp = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": emp["id"], "periods": [{"start_date": "2027-07-05", "end_date": "2027-07-18"}]},
    )
    assert ok_resp.status_code == 200, ok_resp.text
    data = ok_resp.json()
    assert data["collisions"] == []
    assert data["would_block_approve"] is False
    assert [item["year"] for item in data["compliance_by_year"]] == [2027]
    assert data["compliance_by_year"][0]["planned_vacation_days_in_year"] == 14
    checks = {c["code"]: c for c in data["compliance_by_year"][0]["checks"]}
    assert checks["tk_125_min_14_days"]["status"] == "ok"

    # Dry-run не создаёт заявок в БД
    list_resp = await client.get("/api/v1/vacation-requests", params={"employee_id": emp["id"]})
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 0


async def test_preview_collisions_multi_group_would_block_and_past_horizon(client: AsyncClient) -> None:
    """preview-collisions учитывает все активные группы сотрудника, target_status и горизонт >= today."""
    role_dev = await create_role(client, "Разработчик", "#1E88E5")
    role_lead = await create_role(client, "Тимлид", "#E53935")
    role_qa = await create_role(client, "Тестировщик", "#8E24AA")

    group_a = await create_control_group(client, "Группа А")
    group_b = await create_control_group(client, "Группа Б")
    group_arch = await create_control_group(client, "Архивная")

    emp1 = await create_employee(client, "Романов", "Роман", "romanov@example.com")
    emp2 = await create_employee(client, "Соколов", "Сергей", "sokolov@example.com")
    emp_qa1 = await create_employee(client, "Титов", "Тимур", "titov@example.com")
    emp_qa2 = await create_employee(client, "Ушаков", "Ульян", "ushakov@example.com")
    reviewer = await create_employee(client, "Фёдоров", "Фёдор", "fedorov@example.com")

    await assign_member_roles(client, group_a["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group_a["id"], emp2["id"], [role_dev["id"]])
    await assign_member_roles(client, group_a["id"], emp_qa1["id"], [role_qa["id"]])
    await assign_member_roles(client, group_a["id"], emp_qa2["id"], [role_qa["id"]])
    await assign_member_roles(client, group_b["id"], emp1["id"], [role_lead["id"]])
    await assign_member_roles(client, group_arch["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group_arch["id"], emp_qa1["id"], [role_dev["id"]])
    await archive_control_group(client, group_arch["id"])

    today = date.today()
    past_mon = _previous_monday(today)
    past_fri = past_mon + timedelta(days=4)
    fut_mon = next_monday(today + timedelta(days=14))
    fut_fri = fut_mon + timedelta(days=4)
    fut_next_mon = fut_mon + timedelta(days=7)
    fut_next_fri = fut_next_mon + timedelta(days=4)

    for emp in (emp1, emp2, emp_qa1, emp_qa2):
        for year in {past_mon.year, past_fri.year, fut_mon.year, fut_next_fri.year}:
            await accrue_year(client, emp["id"], year)

    # Чужая confirmed-коллизия в role_qa на fut_mon..fut_fri не должна попадать в preview для emp1
    qa1_req = await create_vacation_request(client, emp_qa1["id"], fut_mon.isoformat(), fut_fri.isoformat())
    qa2_req = await create_vacation_request(client, emp_qa2["id"], fut_mon.isoformat(), fut_fri.isoformat())
    await approve_vacation_request(client, qa1_req["id"], reviewer_id=reviewer["id"])
    await approve_vacation_request(client, qa2_req["id"], reviewer_id=reviewer["id"], force=True)

    # emp2 approved на fut_mon..fut_fri, pending на fut_next_mon..fut_next_fri, approved на past_mon..past_fri
    emp2_fut = await create_vacation_request(client, emp2["id"], fut_mon.isoformat(), fut_fri.isoformat())
    await approve_vacation_request(client, emp2_fut["id"], reviewer_id=reviewer["id"])
    await create_vacation_request(client, emp2["id"], fut_next_mon.isoformat(), fut_next_fri.isoformat())
    emp2_past = await create_vacation_request(client, emp2["id"], past_mon.isoformat(), past_fri.isoformat())
    await approve_vacation_request(client, emp2_past["id"], reviewer_id=reviewer["id"])

    # 1. Предпросмотр с target_status="pending" -> potential в group_a + no_backup в group_b, но would_block_approve=True
    preview_pending = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={"employee_id": emp1["id"], "periods": [{"start_date": fut_mon.isoformat(), "end_date": fut_fri.isoformat()}]},
    )
    assert preview_pending.status_code == 200, preview_pending.text
    p_data = preview_pending.json()
    assert p_data["would_block_approve"] is True
    assert [(i["control_group_id"], i["role_id"], i["kind"], i["severity"]) for i in p_data["collisions"]] == sorted(
        [
            (group_a["id"], role_dev["id"], "collision", "potential"),
            (group_b["id"], role_lead["id"], "no_backup", "warning"),
        ],
        key=lambda x: (x[0], x[1]),
    )

    # 2. Предпросмотр с target_status="approved" на fut_mon..fut_fri -> severity="confirmed"
    preview_approved = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp1["id"],
            "periods": [{"start_date": fut_mon.isoformat(), "end_date": fut_fri.isoformat()}],
            "target_status": "approved",
        },
    )
    assert preview_approved.status_code == 200
    a_data = preview_approved.json()
    assert a_data["would_block_approve"] is True
    a_by_group = {i["control_group_id"]: i for i in a_data["collisions"]}
    assert a_by_group[group_a["id"]]["severity"] == "confirmed"
    assert a_by_group[group_b["id"]]["severity"] == "warning"

    # 3. Пересечение с pending-заявкой коллеги даже при target_status="approved" -> would_block_approve=False
    preview_pot = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp1["id"],
            "periods": [{"start_date": fut_next_mon.isoformat(), "end_date": fut_next_fri.isoformat()}],
            "target_status": "approved",
        },
    )
    assert preview_pot.status_code == 200
    pot_data = preview_pot.json()
    assert pot_data["would_block_approve"] is False
    pot_by_group = {i["control_group_id"]: i for i in pot_data["collisions"]}
    assert pot_by_group[group_a["id"]]["severity"] == "potential"

    # 4. Прошедшая дата (end_date < today): коллизия confirmed возвращается, но would_block_approve=False
    preview_past = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp1["id"],
            "periods": [{"start_date": past_mon.isoformat(), "end_date": past_fri.isoformat()}],
            "target_status": "approved",
        },
    )
    assert preview_past.status_code == 200
    past_data = preview_past.json()
    assert past_data["would_block_approve"] is False
    past_by_group = {i["control_group_id"]: i for i in past_data["collisions"]}
    assert past_by_group[group_a["id"]]["severity"] == "confirmed"


async def test_preview_collisions_exclude_request_id_cross_year_and_non_working(client: AsyncClient) -> None:
    """preview-collisions корректно заменяет exclude_request_id, считает cross-year ТК/ЛНД и выходные дни."""
    role = await create_role(client, "Аналитик", "#43A047")
    group = await create_control_group(client, "Аналитика")
    emp1 = await create_employee(client, "Харитонов", "Харитон", "kharitonov@example.com")
    emp2 = await create_employee(client, "Цветков", "Яков", "tsvetkov@example.com")
    reviewer = await create_employee(client, "Щукин", "Илья", "shchukin@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])

    # Подтвердим календарь только на 2027 год (2028 остаётся неподтверждённым)
    cal_2027 = (
        b'<?xml version="1.0" encoding="UTF-8"?>'
        b'<calendar year="2027" lang="ru" date="2026.10.01" country="ru"><holidays/><days/></calendar>'
    )
    imp_resp = await client.post("/api/v1/calendar/import", files={"file": ("cal2027.xml", cal_2027, "application/xml")})
    assert imp_resp.status_code == 200

    await accrue_year(client, emp1["id"], 2027)
    await accrue_year(client, emp1["id"], 2028)
    await accrue_year(client, emp2["id"], 2027)

    # emp2 approved в мае 2027; у emp1 есть часть 14 дней в марте 2027 и конфликтующая pending-заявка в мае 2027
    emp2_may = await create_vacation_request(client, emp2["id"], "2027-05-10", "2027-05-14")
    await approve_vacation_request(client, emp2_may["id"], reviewer_id=reviewer["id"])

    await create_vacation_request(client, emp1["id"], "2027-03-01", "2027-03-14")  # 14 дней (ст. 125 ок)
    req_to_move = await create_vacation_request(client, emp1["id"], "2027-05-10", "2027-05-14")

    # Перенос req_to_move на 2027-12-27 .. 2028-01-09:
    # - майская коллизия исчезает
    # - в 2027: 14 (март) + 5 (27..31 дек) = 19 дней, remaining_to_plan = 9, unverified = [2028]
    # - в 2028: 9 (1..9 янв) дней, remaining_to_plan = 19, tk_125 = violation, unverified = [2028]
    reschedule_resp = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp1["id"],
            "periods": [{"start_date": "2027-12-27", "end_date": "2028-01-09"}],
            "exclude_request_id": req_to_move["id"],
            "target_status": "approved",
        },
    )
    assert reschedule_resp.status_code == 200, reschedule_resp.text
    r_data = reschedule_resp.json()
    assert r_data["collisions"] == []
    assert r_data["would_block_approve"] is False
    assert [entry["year"] for entry in r_data["compliance_by_year"]] == [2027, 2028]

    by_year = {entry["year"]: entry for entry in r_data["compliance_by_year"]}
    assert by_year[2027]["planned_vacation_days_in_year"] == 19
    checks_2027 = {c["code"]: c for c in by_year[2027]["checks"]}
    assert checks_2027["tk_125_min_14_days"]["status"] == "ok"
    assert checks_2027["annual_quota_distribution"]["details"]["remaining_to_plan"] == 9
    assert checks_2027["unverified_calendar_years"]["status"] == "violation"
    assert checks_2027["unverified_calendar_years"]["details"]["unverified_years"] == [2028]
    assert checks_2027["unverified_calendar_years"]["details"]["includes_virtual_request"] is True

    assert by_year[2028]["planned_vacation_days_in_year"] == 9
    checks_2028 = {c["code"]: c for c in by_year[2028]["checks"]}
    assert checks_2028["tk_125_min_14_days"]["status"] == "violation"
    assert checks_2028["annual_quota_distribution"]["details"]["remaining_to_plan"] == 19
    assert checks_2028["unverified_calendar_years"]["status"] == "violation"

    # Предпросмотр заявки только на выходные (2027-06-05..2027-06-06) -> 200 OK, коллизий нет, non_working_days_only = violation
    weekend_resp = await client.post(
        "/api/v1/vacation-requests/preview-collisions",
        json={
            "employee_id": emp1["id"],
            "periods": [{"start_date": "2027-06-05", "end_date": "2027-06-06"}],
        },
    )
    assert weekend_resp.status_code == 200, weekend_resp.text
    w_data = weekend_resp.json()
    assert w_data["collisions"] == []
    assert w_data["would_block_approve"] is False
    w_checks = {c["code"]: c for c in w_data["compliance_by_year"][0]["checks"]}
    assert w_checks["non_working_days_only"]["status"] == "violation"
    assert w_checks["non_working_days_only"]["details"]["includes_virtual_request"] is True

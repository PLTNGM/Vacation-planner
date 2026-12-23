from pathlib import Path

from httpx import AsyncClient

from tests.vacation_collisions_gantt_and_notifications._helpers import (
    accrue_year,
    approve_vacation_request,
    archive_control_group,
    archive_employee,
    assign_member_roles,
    create_control_group,
    create_employee,
    create_role,
    create_vacation_request,
)
from tests.vacation_requests_and_balances._helpers import cancel_vacation_request, import_xml, reject_vacation_request

CALENDAR_2027_XML = (Path(__file__).resolve().parents[1] / "fixtures" / "calendar.xml").read_bytes()


async def test_gantt_validation_404_and_empty_group(client: AsyncClient) -> None:
    """Проверяет 404 для несуществующей группы, 422 для невалидных query-параметров и 200 для пустой группы."""
    not_found_resp = await client.get("/api/v1/control-groups/999999/gantt", params={"year": 2027})
    assert not_found_resp.status_code == 404

    group = await create_control_group(client, "Пустая группа")
    group_id = group["id"]

    bad_queries: list[dict[str, str | int]] = [
        {},
        {"year": 1899},
        {"year": 2101},
        {"year": 2027, "status": "rejected"},
    ]
    for bad_params in bad_queries:
        bad_resp = await client.get(f"/api/v1/control-groups/{group_id}/gantt", params=bad_params)
        assert bad_resp.status_code == 422, f"Expected 422 for {bad_params!r}, got {bad_resp.status_code}: {bad_resp.text}"

    empty_resp = await client.get(f"/api/v1/control-groups/{group_id}/gantt", params={"year": 2027})
    assert empty_resp.status_code == 200, empty_resp.text
    assert empty_resp.json() == {
        "control_group_id": group_id,
        "control_group_name": "Пустая группа",
        "is_active": True,
        "year": 2027,
        "statuses": ["pending", "revision", "approved"],
        "members": [],
        "collisions": [],
    }


async def test_gantt_members_sorting_primary_color_bars_compliance_and_collisions(client: AsyncClient) -> None:
    """Проверяет сортировку участников, primary_color по min(role_id), полосы с обрезкой, compliance и коллизии."""
    await import_xml(client, CALENDAR_2027_XML)

    # role_z создана первой (меньший id, но лексикографически больше), role_a — второй
    role_z = await create_role(client, "Я-роль", "#112233")
    role_a = await create_role(client, "А-роль", "#445566")
    assert role_z["id"] < role_a["id"]

    group = await create_control_group(client, "Основная группа")

    # Создаём сотрудников в произвольном порядке для проверки сортировки по ФИО + id
    emp_petrov = await create_employee(client, "Петров", "Пётр", "petrov@example.com")
    emp_ivanov_b = await create_employee(client, "Иванов", "Иван", "ivanov_b@example.com", middle_name="Борисович")
    emp_ivanov_none = await create_employee(client, "Иванов", "Иван", "ivanov@example.com")
    emp_ivanov_a = await create_employee(client, "Иванов", "Иван", "ivanov_a@example.com", middle_name="Алексеевич")
    reviewer = await create_employee(client, "Сидоров", "Сергей", "reviewer@example.com")

    await assign_member_roles(client, group["id"], emp_ivanov_none["id"], [role_a["id"], role_z["id"]])
    await assign_member_roles(client, group["id"], emp_ivanov_a["id"], [role_a["id"]])
    await assign_member_roles(client, group["id"], emp_ivanov_b["id"], [role_z["id"]])
    await assign_member_roles(client, group["id"], emp_petrov["id"], [role_a["id"]])

    for emp in (emp_ivanov_none, emp_ivanov_a, emp_ivanov_b, emp_petrov):
        await accrue_year(client, emp["id"], 2026)
        await accrue_year(client, emp["id"], 2027)

    # Майский отпуск создаём раньше переходящего (проверка сортировки по start_date ASC)
    req_may = await create_vacation_request(client, emp_ivanov_none["id"], "2027-05-11", "2027-05-24")
    await approve_vacation_request(client, req_may["id"], reviewer_id=reviewer["id"])

    # Переходящий отпуск 2026-12-28 .. 2027-01-10:
    # 2026-12-28..31 (4 раб. дня) + 2027-01-01..08 (8 праздников) + 2027-01-09..10 (выходные)
    req_cross = await create_vacation_request(client, emp_ivanov_none["id"], "2026-12-28", "2027-01-10")
    await approve_vacation_request(client, req_cross["id"], reviewer_id=reviewer["id"])

    # Отклонённая и отменённая заявки не должны попадать на Гант
    req_rejected = await create_vacation_request(client, emp_ivanov_none["id"], "2027-07-05", "2027-07-09")
    await reject_vacation_request(client, req_rejected["id"], reviewer_id=reviewer["id"])
    req_cancelled = await create_vacation_request(client, emp_ivanov_none["id"], "2027-08-02", "2027-08-06")
    await cancel_vacation_request(client, req_cancelled["id"], actor_employee_id=emp_ivanov_none["id"])

    # Заявка вне 2027 года (полностью в 2026) не должна попадать в полосы за 2027 год
    await create_vacation_request(client, emp_ivanov_a["id"], "2026-11-02", "2026-11-06")

    # Коллизия по role_z на 2027-05-17..2027-05-19 (emp_ivanov_none approved + emp_ivanov_b pending -> potential)
    req_b = await create_vacation_request(client, emp_ivanov_b["id"], "2027-05-17", "2027-05-19")

    resp = await client.get(f"/api/v1/control-groups/{group['id']}/gantt", params={"year": 2027})
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["control_group_id"] == group["id"]
    assert data["control_group_name"] == "Основная группа"
    assert data["is_active"] is True
    assert data["year"] == 2027
    assert data["statuses"] == ["pending", "revision", "approved"]

    members = data["members"]
    assert [m["employee_id"] for m in members] == [
        emp_ivanov_none["id"],
        emp_ivanov_a["id"],
        emp_ivanov_b["id"],
        emp_petrov["id"],
    ]

    first_member = members[0]
    assert first_member["full_name"] == "Иванов Иван"
    assert first_member["is_active"] is True
    # Роли отсортированы строго по role_id ASC, primary_color = roles[0].color
    assert [r["id"] for r in first_member["roles"]] == [role_z["id"], role_a["id"]]
    assert first_member["primary_color"] == "#112233"

    assert first_member["vacations"] == [
        {
            "request_id": req_cross["id"],
            "period_id": req_cross["periods"][0]["id"],
            "start_date": "2026-12-28",
            "end_date": "2027-01-10",
            "display_start_date": "2027-01-01",
            "display_end_date": "2027-01-10",
            "status": "approved",
            "calendar_days": 14,
            "vacation_days": 6,
            "excluded_holidays": 8,
            "working_days": 4,
            "unverified_years": [2026],
        },
        {
            "request_id": req_may["id"],
            "period_id": req_may["periods"][0]["id"],
            "start_date": "2027-05-11",
            "end_date": "2027-05-24",
            "display_start_date": "2027-05-11",
            "display_end_date": "2027-05-24",
            "status": "approved",
            "calendar_days": 14,
            "vacation_days": 14,
            "excluded_holidays": 0,
            "working_days": 10,
            "unverified_years": [],
        },
    ]

    # Проверяем compliance первого участника:
    # В 2027 году из req_cross (2027-01-01..10: 10 дн - 8 праздников = 2 дн) + req_may (14 дн) = 16 дн
    first_compliance = first_member["compliance"]
    assert first_compliance["employee_id"] == emp_ivanov_none["id"]
    assert first_compliance["planned_vacation_days_in_year"] == 16
    assert first_compliance["has_violations"] is True
    checks = {c["code"]: c for c in first_compliance["checks"]}
    assert checks["tk_125_min_14_days"]["status"] == "ok"
    assert checks["annual_quota_distribution"]["status"] == "violation"
    assert checks["annual_quota_distribution"]["details"]["remaining_to_plan"] == 12
    assert checks["unverified_calendar_years"]["status"] == "violation"
    assert checks["unverified_calendar_years"]["details"]["unverified_years"] == [2026]

    # У emp_ivanov_a заявка только в 2026 году -> в 2027 vacations пуст
    assert members[1]["vacations"] == []
    assert members[1]["primary_color"] == "#445566"

    # Коллизии: только role_z 2027-05-17..2027-05-19 potential
    assert data["collisions"] == [
        {
            "control_group_id": group["id"],
            "control_group_name": "Основная группа",
            "role_id": role_z["id"],
            "role_name": "Я-роль",
            "role_color": "#112233",
            "kind": "collision",
            "severity": "potential",
            "start_date": "2027-05-17",
            "end_date": "2027-05-19",
            "working_days_count": 3,
            "active_role_members_count": 2,
            "participants": [
                {
                    "employee_id": emp_ivanov_none["id"],
                    "full_name": "Иванов Иван",
                    "request_id": req_may["id"],
                    "period_id": req_may["periods"][0]["id"],
                    "request_status": "approved",
                    "is_read_only": False,
                },
                {
                    "employee_id": emp_ivanov_b["id"],
                    "full_name": "Иванов Иван Борисович",
                    "request_id": req_b["id"],
                    "period_id": req_b["periods"][0]["id"],
                    "request_status": "pending",
                    "is_read_only": False,
                },
            ],
        }
    ]


async def test_gantt_archived_members_visibility_and_collision_exclusion(client: AsyncClient) -> None:
    """Архивный сотрудник попадает в Гант только при approved-заявке за год и не участвует в покрытии коллизий."""
    await import_xml(client, CALENDAR_2027_XML)

    role = await create_role(client, "Тестировщик", "#2E7D32")
    group = await create_control_group(client, "QA")

    emp_active = await create_employee(client, "Алексеев", "Алексей", "alekseev@example.com")
    emp_arch_with_2027 = await create_employee(client, "Борисов", "Борис", "borisov@example.com")
    emp_arch_only_2026 = await create_employee(client, "Васильев", "Василий", "vasiliev@example.com")
    emp_arch_no_req = await create_employee(client, "Григорьев", "Григорий", "grigoriev@example.com")
    reviewer = await create_employee(client, "Дмитриев", "Дмитрий", "dmitriev@example.com")

    for emp in (emp_active, emp_arch_with_2027, emp_arch_only_2026, emp_arch_no_req):
        await assign_member_roles(client, group["id"], emp["id"], [role["id"]])
        await accrue_year(client, emp["id"], 2026)
        await accrue_year(client, emp["id"], 2027)

    req_active = await create_vacation_request(client, emp_active["id"], "2027-06-07", "2027-06-11")
    await approve_vacation_request(client, req_active["id"], reviewer_id=reviewer["id"])

    req_arch_2027 = await create_vacation_request(client, emp_arch_with_2027["id"], "2027-06-07", "2027-06-11")
    await approve_vacation_request(client, req_arch_2027["id"], reviewer_id=reviewer["id"])

    req_arch_2026 = await create_vacation_request(client, emp_arch_only_2026["id"], "2026-06-08", "2026-06-12")
    await approve_vacation_request(client, req_arch_2026["id"], reviewer_id=reviewer["id"])
    # Pending-заявка в 2027 будет автоматически отменена при архивации сотрудника
    await create_vacation_request(client, emp_arch_only_2026["id"], "2027-09-06", "2027-09-10")

    await archive_employee(client, emp_arch_with_2027["id"])
    await archive_employee(client, emp_arch_only_2026["id"])
    await archive_employee(client, emp_arch_no_req["id"])

    resp = await client.get(f"/api/v1/control-groups/{group['id']}/gantt", params={"year": 2027})
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert [m["employee_id"] for m in data["members"]] == [emp_active["id"], emp_arch_with_2027["id"]]
    arch_member = data["members"][1]
    assert arch_member["is_active"] is False
    assert [v["request_id"] for v in arch_member["vacations"]] == [req_arch_2027["id"]]
    assert arch_member["compliance"]["is_active"] is False
    assert arch_member["compliance"]["planned_vacation_days_in_year"] == 5

    # Архивный сотрудник не учитывается в активном покрытии: остаётся 1 активный носитель роли -> no_backup
    assert data["collisions"] == [
        {
            "control_group_id": group["id"],
            "control_group_name": "QA",
            "role_id": role["id"],
            "role_name": "Тестировщик",
            "role_color": "#2E7D32",
            "kind": "no_backup",
            "severity": "warning",
            "start_date": "2027-06-07",
            "end_date": "2027-06-11",
            "working_days_count": 5,
            "active_role_members_count": 1,
            "participants": [
                {
                    "employee_id": emp_active["id"],
                    "full_name": "Алексеев Алексей",
                    "request_id": req_active["id"],
                    "period_id": req_active["periods"][0]["id"],
                    "request_status": "approved",
                    "is_read_only": False,
                }
            ],
        }
    ]


async def test_gantt_unified_status_filter_and_dedup(client: AsyncClient) -> None:
    """Проверяет единое применение фильтра status (с дедупликацией) к полосам, коллизиям и compliance."""
    await import_xml(client, CALENDAR_2027_XML)

    role_pair = await create_role(client, "Разработчик", "#1565C0")
    role_solo = await create_role(client, "Архитектор", "#6A1B9A")
    group = await create_control_group(client, "Платформа")

    emp1 = await create_employee(client, "Егоров", "Егор", "egorov@example.com")
    emp2 = await create_employee(client, "Жуков", "Жан", "zhukov@example.com")
    emp3 = await create_employee(client, "Зайцев", "Захар", "zaitsev@example.com")
    reviewer = await create_employee(client, "Ильин", "Илья", "ilin@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role_pair["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role_pair["id"]])
    await assign_member_roles(client, group["id"], emp3["id"], [role_solo["id"]])

    for emp in (emp1, emp2, emp3):
        await accrue_year(client, emp["id"], 2027)

    req1_app = await create_vacation_request(client, emp1["id"], "2027-05-11", "2027-05-24")
    await approve_vacation_request(client, req1_app["id"], reviewer_id=reviewer["id"])
    req1_pend = await create_vacation_request(client, emp1["id"], "2027-09-06", "2027-09-19")
    req2_pend = await create_vacation_request(client, emp2["id"], "2027-05-12", "2027-05-14")
    req3_pend = await create_vacation_request(client, emp3["id"], "2027-07-05", "2027-07-09")

    # Фильтр только approved (с дублирующимся параметром)
    app_resp = await client.get(
        f"/api/v1/control-groups/{group['id']}/gantt",
        params=[("year", "2027"), ("status", "approved"), ("status", "approved")],
    )
    assert app_resp.status_code == 200, app_resp.text
    app_data = app_resp.json()
    assert app_data["statuses"] == ["approved"]
    assert app_data["collisions"] == []

    by_emp_app = {m["employee_id"]: m for m in app_data["members"]}
    assert [v["request_id"] for v in by_emp_app[emp1["id"]]["vacations"]] == [req1_app["id"]]
    assert by_emp_app[emp1["id"]]["compliance"]["planned_vacation_days_in_year"] == 14
    assert by_emp_app[emp2["id"]]["vacations"] == []
    assert by_emp_app[emp2["id"]]["compliance"]["planned_vacation_days_in_year"] == 0
    assert by_emp_app[emp3["id"]]["vacations"] == []
    assert by_emp_app[emp3["id"]]["compliance"]["planned_vacation_days_in_year"] == 0

    # Фильтр только pending
    pend_resp = await client.get(
        f"/api/v1/control-groups/{group['id']}/gantt",
        params={"year": 2027, "status": "pending"},
    )
    assert pend_resp.status_code == 200, pend_resp.text
    pend_data = pend_resp.json()
    assert pend_data["statuses"] == ["pending"]

    by_emp_pend = {m["employee_id"]: m for m in pend_data["members"]}
    assert [v["request_id"] for v in by_emp_pend[emp1["id"]]["vacations"]] == [req1_pend["id"]]
    assert by_emp_pend[emp1["id"]]["compliance"]["planned_vacation_days_in_year"] == 14
    assert [v["request_id"] for v in by_emp_pend[emp2["id"]]["vacations"]] == [req2_pend["id"]]
    assert [v["request_id"] for v in by_emp_pend[emp3["id"]]["vacations"]] == [req3_pend["id"]]

    # При status=pending остаётся только no_backup у emp3 (emp1+emp2 в мае не пересекаются по pending)
    assert len(pend_data["collisions"]) == 1
    assert pend_data["collisions"][0]["kind"] == "no_backup"
    assert pend_data["collisions"][0]["participants"][0]["employee_id"] == emp3["id"]


async def test_gantt_archived_group_returns_historical_approved_only(client: AsyncClient) -> None:
    """Архивная контрольная группа возвращает 200, collisions=[] и только участников с approved-отпусками за год."""
    await import_xml(client, CALENDAR_2027_XML)

    role = await create_role(client, "Аналитик", "#EF6C00")
    group = await create_control_group(client, "Архивный проект")

    emp_active_app = await create_employee(client, "Абрамов", "Артём", "abramov@example.com")
    emp_active_pend = await create_employee(client, "Белов", "Богдан", "belov@example.com")
    emp_arch_app = await create_employee(client, "Волков", "Виктор", "volkov@example.com")
    emp_no_vac = await create_employee(client, "Гусев", "Глеб", "gusev@example.com")
    reviewer = await create_employee(client, "Орлов", "Олег", "orlov@example.com")

    for emp in (emp_active_app, emp_active_pend, emp_arch_app, emp_no_vac):
        await assign_member_roles(client, group["id"], emp["id"], [role["id"]])
        await accrue_year(client, emp["id"], 2027)
        await accrue_year(client, emp["id"], 2028)

    # Переходящая через 31 декабря заявка для проверки правой обрезки display_end_date
    req_active_app = await create_vacation_request(client, emp_active_app["id"], "2027-12-27", "2028-01-05")
    await approve_vacation_request(client, req_active_app["id"], reviewer_id=reviewer["id"])
    # Pending-заявка того же сотрудника не должна попадать в исторический срез архивной группы
    await create_vacation_request(client, emp_active_app["id"], "2027-08-02", "2027-08-06")

    await create_vacation_request(client, emp_active_pend["id"], "2027-12-27", "2027-12-30")

    req_arch_app = await create_vacation_request(client, emp_arch_app["id"], "2027-04-05", "2027-04-09")
    await approve_vacation_request(client, req_arch_app["id"], reviewer_id=reviewer["id"])
    await archive_employee(client, emp_arch_app["id"])

    await archive_control_group(client, group["id"])

    resp = await client.get(f"/api/v1/control-groups/{group['id']}/gantt", params={"year": 2027})
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["control_group_id"] == group["id"]
    assert data["is_active"] is False
    assert data["statuses"] == ["approved"]
    assert data["collisions"] == []

    # Включены только emp_active_app и emp_arch_app (у которых есть approved в 2027)
    assert [m["employee_id"] for m in data["members"]] == [emp_active_app["id"], emp_arch_app["id"]]

    m_active = data["members"][0]
    assert len(m_active["vacations"]) == 1
    assert m_active["vacations"][0]["request_id"] == req_active_app["id"]
    assert m_active["vacations"][0]["start_date"] == "2027-12-27"
    assert m_active["vacations"][0]["end_date"] == "2028-01-05"
    assert m_active["vacations"][0]["display_start_date"] == "2027-12-27"
    assert m_active["vacations"][0]["display_end_date"] == "2027-12-31"
    # В 2027 году 27, 28, 29, 30, 31 дек -> 5 дней (31 дек в calendar.xml — перенесённый выходной day_off, не holiday!)
    assert m_active["compliance"]["planned_vacation_days_in_year"] == 5

    m_arch = data["members"][1]
    assert m_arch["is_active"] is False
    assert [v["request_id"] for v in m_arch["vacations"]] == [req_arch_app["id"]]

    # Для архивной группы фильтр ?status=pending возвращает statuses=[], collisions=[] и без полос отпусков
    pend_resp = await client.get(
        f"/api/v1/control-groups/{group['id']}/gantt",
        params={"year": 2027, "status": "pending"},
    )
    assert pend_resp.status_code == 200, pend_resp.text
    pend_data = pend_resp.json()
    assert pend_data["is_active"] is False
    assert pend_data["statuses"] == []
    assert pend_data["collisions"] == []
    assert [m["employee_id"] for m in pend_data["members"]] == [emp_active_app["id"], emp_arch_app["id"]]
    assert all(m["vacations"] == [] for m in pend_data["members"])

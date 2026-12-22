from datetime import date

import pytest
from httpx import AsyncClient

from src.models.calendar import DayType
from src.models.vacation_request import VacationRequestStatus
from src.services.collisions import (
    CollisionRequestInput,
    GroupRoleMemberInfo,
    compute_collisions_from_data,
)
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
)


async def test_group_collisions_validation_404_and_empty_archived(client: AsyncClient) -> None:
    """Проверяет 404 для отсутствующей группы, [] для пустой/архивной группы и 422 для невалидных параметров периода."""
    not_found_resp = await client.get("/api/v1/control-groups/999999/collisions", params={"year": 2027})
    assert not_found_resp.status_code == 404

    group = await create_control_group(client, "Платформа")
    group_id = group["id"]

    empty_resp = await client.get(f"/api/v1/control-groups/{group_id}/collisions", params={"year": 2027})
    assert empty_resp.status_code == 200
    assert empty_resp.json() == []

    range_resp = await client.get(
        f"/api/v1/control-groups/{group_id}/collisions",
        params={"date_from": "2027-05-01", "date_to": "2027-05-31"},
    )
    assert range_resp.status_code == 200
    assert range_resp.json() == []

    invalid_queries: list[dict[str, str | int]] = [
        {},
        {"year": 2027, "date_from": "2027-01-01", "date_to": "2027-12-31"},
        {"date_from": "2027-05-01"},
        {"date_to": "2027-05-31"},
        {"date_from": "2027-05-10", "date_to": "2027-05-01"},
        {"year": 1899},
        {"year": 2101},
        {"date_from": "1899-12-31", "date_to": "2027-01-10"},
        {"date_from": "2027-01-01", "date_to": "2101-01-01"},
    ]
    for params in invalid_queries:
        bad_resp = await client.get(f"/api/v1/control-groups/{group_id}/collisions", params=params)
        assert bad_resp.status_code == 422, f"Expected 422 for params={params!r}, got {bad_resp.status_code}: {bad_resp.text}"

    await archive_control_group(client, group_id)
    archived_resp = await client.get(f"/api/v1/control-groups/{group_id}/collisions", params={"year": 2027})
    assert archived_resp.status_code == 200
    assert archived_resp.json() == []


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"year": 2027, "date_from": "2027-01-01"},
        {"date_from": "2027-05-10", "date_to": "2027-05-01"},
    ],
)
async def test_summary_collisions_query_validation(client: AsyncClient, params: dict[str, str | int]) -> None:
    """Проверяет валидацию параметров периода в сводном эндпоинте GET /api/v1/collisions."""
    resp = await client.get("/api/v1/collisions", params=params)
    assert resp.status_code == 422


async def test_basic_collision_potential_and_confirmed(client: AsyncClient) -> None:
    """Проверяет выявление potential- и confirmed-коллизий при пересечении отпусков двух носителей роли."""
    role = await create_role(client, "Разработчик", "#1E88E5")
    group = await create_control_group(client, "Ядро")
    emp1 = await create_employee(client, "Иванов", "Иван", "ivanov@example.com")
    emp2 = await create_employee(client, "Петров", "Пётр", "petrov@example.com")
    reviewer = await create_employee(client, "Смирнов", "Сергей", "smirnov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])

    await accrue_year(client, emp1["id"], 2027)
    await accrue_year(client, emp2["id"], 2027)

    req1 = await create_vacation_request(client, emp1["id"], "2027-05-10", "2027-05-21")
    await approve_vacation_request(client, req1["id"], reviewer_id=reviewer["id"])
    req2 = await create_vacation_request(client, emp2["id"], "2027-05-12", "2027-05-14")

    # Заявка вне пересечения (отклонённая) не должна влиять на коллизии
    req_rejected = await create_vacation_request(client, emp2["id"], "2027-05-17", "2027-05-19")
    reject_resp = await client.post(
        f"/api/v1/vacation-requests/{req_rejected['id']}/reject",
        json={"reviewer_id": reviewer["id"]},
    )
    assert reject_resp.status_code == 200

    potential_resp = await client.get(f"/api/v1/control-groups/{group['id']}/collisions", params={"year": 2027})
    assert potential_resp.status_code == 200
    assert potential_resp.json() == [
        {
            "control_group_id": group["id"],
            "control_group_name": "Ядро",
            "role_id": role["id"],
            "role_name": "Разработчик",
            "role_color": "#1E88E5",
            "kind": "collision",
            "severity": "potential",
            "start_date": "2027-05-12",
            "end_date": "2027-05-14",
            "working_days_count": 3,
            "active_role_members_count": 2,
            "participants": [
                {
                    "employee_id": emp1["id"],
                    "full_name": "Иванов Иван",
                    "request_id": req1["id"],
                    "period_id": req1["periods"][0]["id"],
                    "request_status": "approved",
                    "is_read_only": False,
                },
                {
                    "employee_id": emp2["id"],
                    "full_name": "Петров Пётр",
                    "request_id": req2["id"],
                    "period_id": req2["periods"][0]["id"],
                    "request_status": "pending",
                    "is_read_only": False,
                },
            ],
        }
    ]

    await approve_vacation_request(client, req2["id"], reviewer_id=reviewer["id"], force=True)

    confirmed_resp = await client.get(f"/api/v1/control-groups/{group['id']}/collisions", params={"year": 2027})
    assert confirmed_resp.status_code == 200
    confirmed_items = confirmed_resp.json()
    assert len(confirmed_items) == 1
    assert confirmed_items[0]["severity"] == "confirmed"
    assert [p["request_status"] for p in confirmed_items[0]["participants"]] == ["approved", "approved"]


async def test_calendar_working_days_and_interval_merging_or_splitting(client: AsyncClient) -> None:
    """Проверяет учёт производственного календаря, склейку через нерабочие дни и разрыв при смене severity/состава."""
    role = await create_role(client, "Аналитик", "#43A047")
    group = await create_control_group(client, "Аналитика")
    emp1 = await create_employee(client, "Абрамов", "Антон", "abramov@example.com")
    emp2 = await create_employee(client, "Борисов", "Борис", "borisov@example.com")
    reviewer = await create_employee(client, "Волков", "Виктор", "volkov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])
    await accrue_year(client, emp1["id"], 2027)
    await accrue_year(client, emp2["id"], 2027)

    # Исключения календаря:
    # 2027-05-03 (пн) -> day_off, 2027-05-04 (вт) -> holiday (вместе с сб-вс 01-02 нерабочие)
    # 2027-05-07 (пт) -> shortened (рабочий)
    # 2027-05-09 (вс) -> holiday, 2027-05-10 (пн) -> day_off (нерабочие между 07 и 11 мая)
    # 2027-05-22 (сб) -> working_day (рабочая суббота)
    await add_calendar_day(client, "2027-05-03", "day_off")
    await add_calendar_day(client, "2027-05-04", "holiday", holiday_title="Майский праздник")
    await add_calendar_day(client, "2027-05-07", "shortened")
    await add_calendar_day(client, "2027-05-09", "holiday", holiday_title="День Победы")
    await add_calendar_day(client, "2027-05-10", "day_off")
    await add_calendar_day(client, "2027-05-22", "working_day")

    # 1. Пересечение только в нерабочие дни (сб-вс + day_off + holiday) -> коллизии нет
    r1_nonwork = await create_vacation_request(client, emp1["id"], "2027-05-01", "2027-05-04")
    r2_nonwork = await create_vacation_request(client, emp2["id"], "2027-05-01", "2027-05-04")
    await approve_vacation_request(client, r1_nonwork["id"], reviewer_id=reviewer["id"])
    await approve_vacation_request(client, r2_nonwork["id"], reviewer_id=reviewer["id"])

    # 2. Непрерывная склейка через сб-вс + праздник + day_off: 06..12 мая -> рабочие 6, 7 (shortened), 11, 12 (4 дня)
    r1_merge = await create_vacation_request(client, emp1["id"], "2027-05-06", "2027-05-12")
    r2_merge = await create_vacation_request(client, emp2["id"], "2027-05-06", "2027-05-12")
    await approve_vacation_request(client, r1_merge["id"], reviewer_id=reviewer["id"])
    await approve_vacation_request(client, r2_merge["id"], reviewer_id=reviewer["id"], force=True)

    # 3. Рабочая суббота 2027-05-22 + обычное воскресенье 2027-05-23 -> коллизия только 2027-05-22 (1 рабочий день)
    await create_vacation_request(client, emp1["id"], "2027-05-22", "2027-05-23")
    await create_vacation_request(client, emp2["id"], "2027-05-22", "2027-05-23")

    # 4. Разрыв при смене severity (pending -> approved) и при смене request_id (через выходные)
    r1_june = await create_vacation_request(client, emp1["id"], "2027-06-07", "2027-06-18")
    await approve_vacation_request(client, r1_june["id"], reviewer_id=reviewer["id"])
    r2_june_a = await create_vacation_request(client, emp2["id"], "2027-06-07", "2027-06-09")
    r2_june_b = await create_vacation_request(client, emp2["id"], "2027-06-10", "2027-06-11")
    r2_june_c = await create_vacation_request(client, emp2["id"], "2027-06-14", "2027-06-15")
    await approve_vacation_request(client, r2_june_b["id"], reviewer_id=reviewer["id"], force=True)
    await approve_vacation_request(client, r2_june_c["id"], reviewer_id=reviewer["id"], force=True)

    resp = await client.get(f"/api/v1/control-groups/{group['id']}/collisions", params={"year": 2027})
    assert resp.status_code == 200
    items = resp.json()
    assert [(item["start_date"], item["end_date"], item["working_days_count"], item["severity"]) for item in items] == [
        ("2027-05-06", "2027-05-12", 4, "confirmed"),
        ("2027-05-22", "2027-05-22", 1, "potential"),
        ("2027-06-07", "2027-06-09", 3, "potential"),
        ("2027-06-10", "2027-06-11", 2, "confirmed"),
        ("2027-06-14", "2027-06-15", 2, "confirmed"),
    ]
    assert [p["request_id"] for p in items[2]["participants"]] == [r1_june["id"], r2_june_a["id"]]
    assert [p["request_id"] for p in items[3]["participants"]] == [r1_june["id"], r2_june_b["id"]]
    assert [p["request_id"] for p in items[4]["participants"]] == [r1_june["id"], r2_june_c["id"]]


async def test_multi_role_no_backup_and_archived_employees_excluded(client: AsyncClient) -> None:
    """Проверяет мульти-роли, предупреждения no_backup (N=1) и исключение архивных сотрудников."""
    role_dev = await create_role(client, "Разработчик", "#1E88E5")
    role_lead = await create_role(client, "Тимлид", "#E53935")
    group = await create_control_group(client, "Продукт А")

    emp_multi = await create_employee(client, "Громов", "Глеб", "gromov@example.com")
    emp_dev = await create_employee(client, "Денисов", "Денис", "denisov@example.com")
    emp_archived = await create_employee(client, "Егоров", "Егор", "egorov@example.com")
    reviewer = await create_employee(client, "Жуков", "Женя", "zhukov@example.com")

    # emp_multi занимает обе роли, emp_dev и emp_archived — Разработчик
    await assign_member_roles(client, group["id"], emp_multi["id"], [role_dev["id"], role_lead["id"]])
    await assign_member_roles(client, group["id"], emp_dev["id"], [role_dev["id"]])
    await assign_member_roles(client, group["id"], emp_archived["id"], [role_dev["id"]])

    for emp in (emp_multi, emp_dev, emp_archived):
        await accrue_year(client, emp["id"], 2027)

    # emp_archived уходит в утверждённый отпуск на 12-14 мая, затем архивируется -> не должен влиять на N и коллизии
    r_arch = await create_vacation_request(client, emp_archived["id"], "2027-05-10", "2027-05-14")
    await approve_vacation_request(client, r_arch["id"], reviewer_id=reviewer["id"])
    await archive_employee(client, emp_archived["id"])

    # emp_multi (pending) 12-14 мая и emp_dev (approved) 10-14 мая
    r_multi = await create_vacation_request(client, emp_multi["id"], "2027-05-12", "2027-05-14")
    r_dev = await create_vacation_request(client, emp_dev["id"], "2027-05-10", "2027-05-14")
    await approve_vacation_request(client, r_dev["id"], reviewer_id=reviewer["id"])

    resp = await client.get(f"/api/v1/control-groups/{group['id']}/collisions", params={"year": 2027})
    assert resp.status_code == 200
    items = resp.json()
    # На 12-14 мая:
    # 1) role_dev (N=2 активных: Громов и Денисов) -> collision/potential
    # 2) role_lead (N=1 активный: Громов) -> no_backup/warning
    assert len(items) == 2
    by_role = {item["role_id"]: item for item in items}

    dev_collision = by_role[role_dev["id"]]
    assert dev_collision["kind"] == "collision"
    assert dev_collision["severity"] == "potential"
    assert dev_collision["active_role_members_count"] == 2
    assert dev_collision["start_date"] == "2027-05-12"
    assert dev_collision["end_date"] == "2027-05-14"
    assert dev_collision["working_days_count"] == 3
    assert [p["employee_id"] for p in dev_collision["participants"]] == [emp_multi["id"], emp_dev["id"]]

    lead_warning = by_role[role_lead["id"]]
    assert lead_warning["kind"] == "no_backup"
    assert lead_warning["severity"] == "warning"
    assert lead_warning["active_role_members_count"] == 1
    assert lead_warning["start_date"] == "2027-05-12"
    assert lead_warning["end_date"] == "2027-05-14"
    assert lead_warning["working_days_count"] == 3
    assert lead_warning["participants"] == [
        {
            "employee_id": emp_multi["id"],
            "full_name": "Громов Глеб",
            "request_id": r_multi["id"],
            "period_id": r_multi["periods"][0]["id"],
            "request_status": "pending",
            "is_read_only": False,
        }
    ]


async def test_group_collisions_filters_status_kind_severity_and_date_range(client: AsyncClient) -> None:
    """Проверяет фильтры status, kind, severity и срез date_from/date_to для коллизий группы."""
    role_dev = await create_role(client, "Разработчик", "#1E88E5")
    role_qa = await create_role(client, "Тестировщик", "#8E24AA")
    group = await create_control_group(client, "Релиз")

    emp1 = await create_employee(client, "Алимов", "Артём", "alimov@example.com")
    emp2 = await create_employee(client, "Белов", "Богдан", "belov@example.com")
    emp3 = await create_employee(client, "Васин", "Вадим", "vasin@example.com")
    reviewer = await create_employee(client, "Зуев", "Захар", "zuev@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role_dev["id"]])
    await assign_member_roles(client, group["id"], emp3["id"], [role_qa["id"]])

    for emp in (emp1, emp2, emp3):
        await accrue_year(client, emp["id"], 2027)

    # confirmed collision: 10-14 мая (emp1 approved, emp2 approved)
    r1_may = await create_vacation_request(client, emp1["id"], "2027-05-10", "2027-05-14")
    r2_may = await create_vacation_request(client, emp2["id"], "2027-05-10", "2027-05-14")
    await approve_vacation_request(client, r1_may["id"], reviewer_id=reviewer["id"])
    await approve_vacation_request(client, r2_may["id"], reviewer_id=reviewer["id"], force=True)

    # potential collision: 07-11 июня (emp1 approved, emp2 pending)
    r1_june = await create_vacation_request(client, emp1["id"], "2027-06-07", "2027-06-11")
    await approve_vacation_request(client, r1_june["id"], reviewer_id=reviewer["id"])
    await create_vacation_request(client, emp2["id"], "2027-06-07", "2027-06-11")

    # no_backup warning: 14-16 июня (emp3 pending)
    await create_vacation_request(client, emp3["id"], "2027-06-14", "2027-06-16")

    # Фильтр status=approved исключает potential (т.к. вторая заявка pending) и pending no_backup
    approved_only = await client.get(
        f"/api/v1/control-groups/{group['id']}/collisions",
        params={"year": 2027, "status": "approved"},
    )
    assert approved_only.status_code == 200
    assert [(i["start_date"], i["end_date"], i["severity"]) for i in approved_only.json()] == [
        ("2027-05-10", "2027-05-14", "confirmed"),
    ]

    # Невалидный status -> 422
    bad_status = await client.get(
        f"/api/v1/control-groups/{group['id']}/collisions",
        params={"year": 2027, "status": "rejected"},
    )
    assert bad_status.status_code == 422

    # Фильтр kind=no_backup
    no_backup_only = await client.get(
        f"/api/v1/control-groups/{group['id']}/collisions",
        params={"year": 2027, "kind": "no_backup"},
    )
    assert no_backup_only.status_code == 200
    assert [(i["role_id"], i["severity"]) for i in no_backup_only.json()] == [(role_qa["id"], "warning")]

    # Фильтр severity=potential
    potential_only = await client.get(
        f"/api/v1/control-groups/{group['id']}/collisions",
        params={"year": 2027, "severity": "potential"},
    )
    assert potential_only.status_code == 200
    assert [(i["start_date"], i["end_date"]) for i in potential_only.json()] == [("2027-06-07", "2027-06-11")]

    # Фильтр date_from + date_to срезает период 12-14 мая
    ranged = await client.get(
        f"/api/v1/control-groups/{group['id']}/collisions",
        params={"date_from": "2027-05-12", "date_to": "2027-05-14"},
    )
    assert ranged.status_code == 200
    assert [(i["start_date"], i["end_date"], i["working_days_count"]) for i in ranged.json()] == [
        ("2027-05-12", "2027-05-14", 3),
    ]


async def test_summary_collisions_across_active_groups_and_filters(client: AsyncClient) -> None:
    """Проверяет сводный эндпоинт GET /api/v1/collisions по активным группам и фильтрам."""
    role_dev = await create_role(client, "Бэкенд", "#1E88E5")
    role_ops = await create_role(client, "Девопс", "#FB8C00")

    group_a = await create_control_group(client, "Группа А")
    group_b = await create_control_group(client, "Группа Б")
    group_archived = await create_control_group(client, "Архивная группа")

    emp1 = await create_employee(client, "Киселёв", "Кирилл", "kiselev@example.com")
    emp2 = await create_employee(client, "Лебедев", "Лев", "lebedev@example.com")
    emp3 = await create_employee(client, "Морозов", "Максим", "morozov@example.com")
    reviewer = await create_employee(client, "Новиков", "Никита", "novikov@example.com")

    # emp1 входит сразу в две активные группы (M:N) и в архивную
    await assign_member_roles(client, group_a["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group_a["id"], emp2["id"], [role_dev["id"]])
    await assign_member_roles(client, group_b["id"], emp1["id"], [role_ops["id"]])
    await assign_member_roles(client, group_archived["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group_archived["id"], emp3["id"], [role_dev["id"]])

    await archive_control_group(client, group_archived["id"])

    for emp in (emp1, emp2, emp3):
        await accrue_year(client, emp["id"], 2027)

    # emp1 (approved) 10-14 мая, emp2 (approved) 12-14 мая, emp3 (approved) 10-14 мая
    r1 = await create_vacation_request(client, emp1["id"], "2027-05-10", "2027-05-14")
    r2 = await create_vacation_request(client, emp2["id"], "2027-05-12", "2027-05-14")
    r3 = await create_vacation_request(client, emp3["id"], "2027-05-10", "2027-05-14")
    await approve_vacation_request(client, r1["id"], reviewer_id=reviewer["id"])
    await approve_vacation_request(client, r2["id"], reviewer_id=reviewer["id"], force=True)
    await approve_vacation_request(client, r3["id"], reviewer_id=reviewer["id"])

    # В сводном списке:
    # - group_b: no_backup (emp1, 10-14 мая)
    # - group_a: collision/confirmed (emp1+emp2, 12-14 мая)
    # - group_archived отсутствует полностью!
    all_resp = await client.get("/api/v1/collisions", params={"year": 2027})
    assert all_resp.status_code == 200
    all_items = all_resp.json()
    assert [(i["control_group_id"], i["kind"], i["severity"], i["start_date"], i["end_date"]) for i in all_items] == [
        (group_b["id"], "no_backup", "warning", "2027-05-10", "2027-05-14"),
        (group_a["id"], "collision", "confirmed", "2027-05-12", "2027-05-14"),
    ]

    # Фильтр control_group_id (активная)
    only_a = await client.get("/api/v1/collisions", params={"year": 2027, "control_group_id": group_a["id"]})
    assert only_a.status_code == 200
    assert [i["control_group_id"] for i in only_a.json()] == [group_a["id"]]

    # Фильтр control_group_id (архивная) -> []
    only_arch = await client.get("/api/v1/collisions", params={"year": 2027, "control_group_id": group_archived["id"]})
    assert only_arch.status_code == 200
    assert only_arch.json() == []

    # Фильтр employee_id=emp2 -> только коллизия в group_a
    by_emp2 = await client.get("/api/v1/collisions", params={"year": 2027, "employee_id": emp2["id"]})
    assert by_emp2.status_code == 200
    assert [(i["control_group_id"], i["kind"]) for i in by_emp2.json()] == [(group_a["id"], "collision")]

    # Фильтр employee_id=emp1 + kind=no_backup -> только group_b
    by_emp1_warn = await client.get(
        "/api/v1/collisions",
        params={"year": 2027, "employee_id": emp1["id"], "kind": "no_backup", "severity": "warning"},
    )
    assert by_emp1_warn.status_code == 200
    assert [i["control_group_id"] for i in by_emp1_warn.json()] == [group_b["id"]]


def test_post_merge_combines_identical_participants_across_non_working_event_only() -> None:
    """Пост-склейка объединяет сегменты с теми же (employee_id, request_id) через нерабочие дни, но не разные request_id."""
    members = [
        GroupRoleMemberInfo(
            control_group_id=1,
            control_group_name="Ядро",
            role_id=10,
            role_name="Разработчик",
            role_color="#1E88E5",
            employee_id=101,
            employee_full_name="Абрамов Антон",
            employee_sort_key=("Абрамов", "Антон", "", 101),
        ),
        GroupRoleMemberInfo(
            control_group_id=1,
            control_group_name="Ядро",
            role_id=10,
            role_name="Разработчик",
            role_color="#1E88E5",
            employee_id=102,
            employee_full_name="Борисов Борис",
            employee_sort_key=("Борисов", "Борис", "", 102),
        ),
    ]
    # 2027-05-07 (пт), 08-09 (сб-вс), 10 (пн holiday) — нерабочие 08..10 мая, 11 (вт) — рабочий.
    # Событие weekend_req (08..10 мая) делит sweep-line на сегменты 07 мая и 11..12 мая с тем же составом (101:1, 102:2).
    # Вторая пара заявок 21 мая (пт) и 24..25 мая (пн-вт) имеет разные request_id у emp2 -> не должна склеиваться.
    requests = [
        CollisionRequestInput(
            request_id=1,
            employee_id=101,
            start_date=date(2027, 5, 7),
            end_date=date(2027, 5, 12),
            status=VacationRequestStatus.APPROVED,
        ),
        CollisionRequestInput(
            request_id=2,
            employee_id=102,
            start_date=date(2027, 5, 7),
            end_date=date(2027, 5, 12),
            status=VacationRequestStatus.APPROVED,
        ),
        CollisionRequestInput(
            request_id=3,
            employee_id=101,
            start_date=date(2027, 5, 8),
            end_date=date(2027, 5, 10),
            status=VacationRequestStatus.PENDING,
        ),
        CollisionRequestInput(
            request_id=4,
            employee_id=101,
            start_date=date(2027, 5, 21),
            end_date=date(2027, 5, 25),
            status=VacationRequestStatus.APPROVED,
        ),
        CollisionRequestInput(
            request_id=5,
            employee_id=102,
            start_date=date(2027, 5, 21),
            end_date=date(2027, 5, 21),
            status=VacationRequestStatus.APPROVED,
        ),
        CollisionRequestInput(
            request_id=6,
            employee_id=102,
            start_date=date(2027, 5, 24),
            end_date=date(2027, 5, 25),
            status=VacationRequestStatus.APPROVED,
        ),
    ]
    day_types_by_date = {date(2027, 5, 10): DayType.HOLIDAY}

    intervals = compute_collisions_from_data(
        members=members,
        requests=requests,
        day_types_by_date=day_types_by_date,
    )
    assert [(i.start_date, i.end_date, i.working_days_count, i.severity) for i in intervals] == [
        (date(2027, 5, 7), date(2027, 5, 12), 3, "confirmed"),
        (date(2027, 5, 21), date(2027, 5, 21), 1, "confirmed"),
        (date(2027, 5, 24), date(2027, 5, 25), 2, "confirmed"),
    ]
    assert [(p.employee_id, p.request_id) for p in intervals[0].participants] == [(101, 1), (102, 2)]

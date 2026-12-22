from datetime import date, timedelta

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.vacation_request import VacationRequest, VacationRequestStatus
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


async def test_dispatch_notifications_creates_auto_message_and_deduplicates(client: AsyncClient) -> None:
    """Проверяет создание уведомлений с автотекстом, игнор no_backup/прошлых дат и дедупликацию."""
    today = date.today()
    future_mon = next_monday(today + timedelta(days=14))
    future_fri = future_mon + timedelta(days=4)
    past_mon = date(2025, 5, 12)
    past_fri = date(2025, 5, 16)

    role = await create_role(client, "Бэкенд", "#1E88E5")
    solo_role = await create_role(client, "Архитектор", "#8E24AA")
    group = await create_control_group(client, "Платформа")
    emp1 = await create_employee(client, "Иванов", "Иван", "ivanov@example.com")
    emp2 = await create_employee(client, "Петров", "Пётр", "petrov@example.com")
    emp3 = await create_employee(client, "Сидоров", "Сидор", "sidorov@example.com")
    sender = await create_employee(client, "Смирнов", "Сергей", "smirnov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp3["id"], [solo_role["id"]])

    for emp in (emp1, emp2, emp3):
        await accrue_year(client, emp["id"], future_mon.year)
    await accrue_year(client, emp1["id"], 2025)
    await accrue_year(client, emp2["id"], 2025)

    # Прошлая коллизия (должна игнорироваться)
    past_r1 = await create_vacation_request(client, emp1["id"], past_mon.isoformat(), past_fri.isoformat())
    await approve_vacation_request(client, past_r1["id"], reviewer_id=sender["id"])
    past_r2 = await create_vacation_request(client, emp2["id"], past_mon.isoformat(), past_fri.isoformat())
    await approve_vacation_request(client, past_r2["id"], reviewer_id=sender["id"])

    # Актуальная potential-коллизия и предупреждение no_backup
    future_r1 = await create_vacation_request(client, emp1["id"], future_mon.isoformat(), future_fri.isoformat())
    await approve_vacation_request(client, future_r1["id"], reviewer_id=sender["id"])
    await create_vacation_request(client, emp2["id"], future_mon.isoformat(), future_fri.isoformat())
    await create_vacation_request(client, emp3["id"], future_mon.isoformat(), future_fri.isoformat())

    dispatch_resp = await client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group["id"], "sender_employee_id": sender["id"]},
    )
    assert dispatch_resp.status_code == 200, dispatch_resp.text
    body = dispatch_resp.json()
    assert body["created"] == 2
    assert body["updated"] == 0
    assert body["skipped"] == 0
    assert len(body["items"]) == 2

    expected_msg = (
        f"Коллизия в группе «{group['name']}» по роли «{role['name']}» "
        f"с {future_mon.isoformat()} по {future_fri.isoformat()}: необходимо согласовать перенос дат отпуска."
    )
    recipient_ids = {item["recipient_employee_id"] for item in body["items"]}
    assert recipient_ids == {emp1["id"], emp2["id"]}
    for item in body["items"]:
        assert item["control_group_id"] == group["id"]
        assert item["control_group_name"] == group["name"]
        assert item["role_id"] == role["id"]
        assert item["role_name"] == role["name"]
        assert item["role_color"] == role["color"]
        assert item["collision_start_date"] == future_mon.isoformat()
        assert item["collision_end_date"] == future_fri.isoformat()
        assert item["severity"] == "potential"
        assert item["status"] == "active"
        assert item["message"] == expected_msg
        assert item["sender_employee_id"] == sender["id"]
        assert item["sender_full_name"] == sender["full_name"]
        assert item["is_read"] is False
        assert item["read_at"] is None
        assert item["resolved_at"] is None

    # Повторная отправка с явным текстом обновляет существующие active-уведомления без дублей
    redispatch_resp = await client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group["id"], "message": "  Просьба перенести даты  "},
    )
    assert redispatch_resp.status_code == 200, redispatch_resp.text
    rebody = redispatch_resp.json()
    assert rebody["created"] == 0
    assert rebody["updated"] == 2
    assert rebody["skipped"] == 0
    assert {item["id"] for item in rebody["items"]} == {item["id"] for item in body["items"]}
    for item in rebody["items"]:
        assert item["message"] == "Просьба перенести даты"
        assert item["sender_employee_id"] == sender["id"]


async def test_dispatch_notifications_validation_404_409_422(client: AsyncClient) -> None:
    """Проверяет коды 404, 409 и 422 при валидации параметров POST /api/v1/notifications/collisions."""
    today = date.today()
    yesterday = today - timedelta(days=1)

    group = await create_control_group(client, "Поддержка")
    role = await create_role(client, "Инженер", "#43A047")
    active_emp = await create_employee(client, "Орлов", "Олег", "orlov@example.com")
    archived_emp = await create_employee(client, "Волков", "Виктор", "volkov@example.com")
    await archive_employee(client, archived_emp["id"])

    # 404 для несуществующих сущностей
    assert (await client.post("/api/v1/notifications/collisions", json={"control_group_id": 999999})).status_code == 404
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "role_id": 999999},
        )
    ).status_code == 404
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "sender_employee_id": 999999},
        )
    ).status_code == 404
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "recipient_employee_ids": [active_emp["id"], 999999]},
        )
    ).status_code == 404

    # 409 для архивных сущностей и прошедшего диапазона date_to < today
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "sender_employee_id": archived_emp["id"]},
        )
    ).status_code == 409
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "recipient_employee_ids": [archived_emp["id"]]},
        )
    ).status_code == 409
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "date_to": yesterday.isoformat()},
        )
    ).status_code == 409

    # 422 для некорректного порядка дат, пустых списков и слишком длинного текста
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={
                "control_group_id": group["id"],
                "date_from": (today + timedelta(days=10)).isoformat(),
                "date_to": (today + timedelta(days=5)).isoformat(),
            },
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "recipient_employee_ids": []},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "message": "x" * 501},
        )
    ).status_code == 422

    await archive_control_group(client, group["id"])
    assert (
        await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "role_id": role["id"]},
        )
    ).status_code == 409


async def test_dispatch_notifications_filters_and_confirmed_collision(client: AsyncClient) -> None:
    """Проверяет фильтрацию по role_id, датам, получателям, confirmed severity и пустой результат."""
    today = date.today()
    mon = next_monday(today + timedelta(days=14))
    fri = mon + timedelta(days=4)
    wed = mon + timedelta(days=2)

    role_dev = await create_role(client, "Разработчик", "#1E88E5")
    role_qa = await create_role(client, "Тестировщик", "#FB8C00")
    group = await create_control_group(client, "Релиз")
    emp1 = await create_employee(client, "Белов", "Борис", "belov@example.com")
    emp2 = await create_employee(client, "Серов", "Семён", "serov@example.com")
    emp3 = await create_employee(client, "Чернов", "Денис", "chernov@example.com")
    emp4 = await create_employee(client, "Рыжов", "Роман", "ryzhov@example.com")
    reviewer = await create_employee(client, "Громов", "Глеб", "gromov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role_dev["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role_dev["id"]])
    await assign_member_roles(client, group["id"], emp3["id"], [role_qa["id"]])
    await assign_member_roles(client, group["id"], emp4["id"], [role_qa["id"]])

    for emp in (emp1, emp2, emp3, emp4):
        await accrue_year(client, emp["id"], mon.year)
    await accrue_year(client, emp1["id"], 2025)
    await accrue_year(client, emp2["id"], 2025)

    # Прошлая коллизия (если не передан date_to < today, возвращается нулевая сводка при отсутствии актуальных)
    pr1 = await create_vacation_request(client, emp1["id"], "2025-05-12", "2025-05-16")
    await approve_vacation_request(client, pr1["id"], reviewer_id=reviewer["id"])
    pr2 = await create_vacation_request(client, emp2["id"], "2025-05-12", "2025-05-16")
    resp_approve_past = await client.post(
        f"/api/v1/vacation-requests/{pr2['id']}/approve",
        json={"reviewer_id": reviewer["id"], "force": True},
    )
    assert resp_approve_past.status_code == 200

    empty_resp = await client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group["id"], "date_from": "2025-05-01"},
    )
    assert empty_resp.status_code == 200
    assert empty_resp.json() == {"created": 0, "updated": 0, "skipped": 0, "items": []}

    # Создаём confirmed-коллизию по role_dev и potential по role_qa
    r1 = await create_vacation_request(client, emp1["id"], mon.isoformat(), fri.isoformat())
    await approve_vacation_request(client, r1["id"], reviewer_id=reviewer["id"])
    r2 = await create_vacation_request(client, emp2["id"], mon.isoformat(), fri.isoformat())
    r2_approve = await client.post(
        f"/api/v1/vacation-requests/{r2['id']}/approve",
        json={"reviewer_id": reviewer["id"], "force": True},
    )
    assert r2_approve.status_code == 200

    await create_vacation_request(client, emp3["id"], mon.isoformat(), fri.isoformat())
    await create_vacation_request(client, emp4["id"], mon.isoformat(), fri.isoformat())

    # Фильтр по role_id, узкому пересечению [wed..wed] и одному получателю emp1
    filtered_resp = await client.post(
        "/api/v1/notifications/collisions",
        json={
            "control_group_id": group["id"],
            "role_id": role_dev["id"],
            "date_from": wed.isoformat(),
            "date_to": wed.isoformat(),
            "recipient_employee_ids": [emp1["id"]],
        },
    )
    assert filtered_resp.status_code == 200, filtered_resp.text
    fbody = filtered_resp.json()
    assert fbody["created"] == 1
    assert fbody["updated"] == 0
    assert fbody["skipped"] == 0
    assert len(fbody["items"]) == 1
    item = fbody["items"][0]
    assert item["recipient_employee_id"] == emp1["id"]
    assert item["role_id"] == role_dev["id"]
    assert item["severity"] == "confirmed"
    # Полный интервал коллизии не обрезается фильтром date_from/date_to
    assert item["collision_start_date"] == mon.isoformat()
    assert item["collision_end_date"] == fri.isoformat()


async def test_list_and_read_notifications(client: AsyncClient) -> None:
    """Проверяет GET /api/v1/notifications, идемпотентный read и массовый read-all."""
    today = date.today()
    mon1 = next_monday(today + timedelta(days=14))
    fri1 = mon1 + timedelta(days=4)
    mon2 = mon1 + timedelta(days=14)
    fri2 = mon2 + timedelta(days=4)

    role = await create_role(client, "Аналитик", "#00897B")
    g1 = await create_control_group(client, "Группа А")
    g2 = await create_control_group(client, "Группа Б")
    emp1 = await create_employee(client, "Иванов", "Иван", "ivanov@example.com")
    emp2 = await create_employee(client, "Петров", "Пётр", "petrov@example.com")

    for group in (g1, g2):
        await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
        await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])

    await accrue_year(client, emp1["id"], mon1.year)
    await accrue_year(client, emp2["id"], mon1.year)
    if mon2.year != mon1.year:
        await accrue_year(client, emp1["id"], mon2.year)
        await accrue_year(client, emp2["id"], mon2.year)

    # Два интервала отпусков, создающих уведомления в обеих группах
    await create_vacation_request(client, emp1["id"], mon1.isoformat(), fri1.isoformat())
    await create_vacation_request(client, emp2["id"], mon1.isoformat(), fri1.isoformat())
    await create_vacation_request(client, emp1["id"], mon2.isoformat(), fri2.isoformat())
    await create_vacation_request(client, emp2["id"], mon2.isoformat(), fri2.isoformat())

    d1 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": g1["id"]})
    assert d1.status_code == 200 and d1.json()["created"] == 4
    d2 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": g2["id"]})
    assert d2.status_code == 200 and d2.json()["created"] == 4

    # Фильтр по получателю + пагинация + сортировка (created_at DESC, id DESC)
    list_resp = await client.get(
        "/api/v1/notifications",
        params={"recipient_employee_id": emp1["id"], "limit": 2, "offset": 1},
    )
    assert list_resp.status_code == 200, list_resp.text
    lbody = list_resp.json()
    assert lbody["total"] == 4
    assert lbody["unread_count"] == 4
    assert lbody["limit"] == 2
    assert lbody["offset"] == 1
    assert len(lbody["items"]) == 2
    assert lbody["items"][0]["id"] > lbody["items"][1]["id"]

    # Отметка одного уведомления прочитанным (идемпотентно, status остаётся active)
    target_id = lbody["items"][0]["id"]
    assert (await client.post("/api/v1/notifications/999999/read")).status_code == 404

    read1 = await client.post(f"/api/v1/notifications/{target_id}/read")
    assert read1.status_code == 200, read1.text
    r1_body = read1.json()
    assert r1_body["is_read"] is True
    assert r1_body["read_at"] is not None
    assert r1_body["status"] == "active"

    read2 = await client.post(f"/api/v1/notifications/{target_id}/read")
    assert read2.status_code == 200
    assert read2.json()["read_at"] == r1_body["read_at"]

    # Фильтр is_read=true и is_read=false
    unread_only = await client.get(
        "/api/v1/notifications",
        params={"recipient_employee_id": emp1["id"], "is_read": "false", "status": "active"},
    )
    assert unread_only.status_code == 200
    assert unread_only.json()["total"] == 3
    assert unread_only.json()["unread_count"] == 3

    read_only = await client.get(
        "/api/v1/notifications",
        params={"recipient_employee_id": emp1["id"], "is_read": "true"},
    )
    assert read_only.status_code == 200
    assert read_only.json()["total"] == 1
    assert read_only.json()["unread_count"] == 0

    # read-all: 404 для несуществующего сотрудника или группы
    assert (await client.post("/api/v1/notifications/read-all", json={"recipient_employee_id": 999999})).status_code == 404
    assert (
        await client.post(
            "/api/v1/notifications/read-all",
            json={"recipient_employee_id": emp1["id"], "control_group_id": 999999},
        )
    ).status_code == 404

    # read-all по g1 для emp1 (2 уведомления в g1, 2 в g2 -> 1 из них в g2 уже прочитано или в g1 непрочитаны)
    g1_unread_before = (
        await client.get(
            "/api/v1/notifications",
            params={"recipient_employee_id": emp1["id"], "control_group_id": g1["id"], "is_read": "false"},
        )
    ).json()["total"]
    read_all_g1 = await client.post(
        "/api/v1/notifications/read-all",
        json={"recipient_employee_id": emp1["id"], "control_group_id": g1["id"]},
    )
    assert read_all_g1.status_code == 200, read_all_g1.text
    assert read_all_g1.json()["updated_count"] == g1_unread_before

    # read-all по всем группам для emp1
    read_all_rest = await client.post(
        "/api/v1/notifications/read-all",
        json={"recipient_employee_id": emp1["id"]},
    )
    assert read_all_rest.status_code == 200
    assert read_all_rest.json()["updated_count"] == 3 - g1_unread_before

    # Повторный read-all ничего не меняет, а у emp2 всё ещё 4 непрочитанных
    read_all_noop = await client.post(
        "/api/v1/notifications/read-all",
        json={"recipient_employee_id": emp1["id"]},
    )
    assert read_all_noop.status_code == 200
    assert read_all_noop.json()["updated_count"] == 0

    emp2_list = await client.get("/api/v1/notifications", params={"recipient_employee_id": emp2["id"]})
    assert emp2_list.status_code == 200
    assert emp2_list.json()["unread_count"] == 4


async def test_reconcile_on_vacation_request_mutations(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяет обновление дат/severity и автозакрытие при update, approve, cancel и reject заявок."""
    today = date.today()
    mon = next_monday(today + timedelta(days=14))
    tue = mon + timedelta(days=1)
    wed = mon + timedelta(days=2)
    fri = mon + timedelta(days=4)
    next_mon = mon + timedelta(days=7)
    next_fri = next_mon + timedelta(days=4)

    role = await create_role(client, "Разработчик", "#1E88E5")
    group = await create_control_group(client, "Платформа")
    emp1 = await create_employee(client, "Иванов", "Иван", "ivanov@example.com")
    emp2 = await create_employee(client, "Петров", "Пётр", "petrov@example.com")
    reviewer = await create_employee(client, "Смирнов", "Сергей", "smirnov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])
    await accrue_year(client, emp1["id"], mon.year)
    await accrue_year(client, emp2["id"], mon.year)
    if next_fri.year != mon.year:
        await accrue_year(client, emp1["id"], next_fri.year)
        await accrue_year(client, emp2["id"], next_fri.year)

    r1 = await create_vacation_request(client, emp1["id"], mon.isoformat(), fri.isoformat())
    await approve_vacation_request(client, r1["id"], reviewer_id=reviewer["id"])
    r2 = await create_vacation_request(client, emp2["id"], tue.isoformat(), fri.isoformat())

    d1 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d1.status_code == 200 and d1.json()["created"] == 2

    # 1. Частичный сдвиг дат в PATCH (в статусе revision) обновляет интервал активного уведомления
    async with db_session_factory() as session:
        await session.execute(
            update(VacationRequest).where(VacationRequest.id == r2["id"]).values(status=VacationRequestStatus.REVISION)
        )
        await session.commit()
    patch_resp = await client.patch(
        f"/api/v1/vacation-requests/{r2['id']}",
        json={"periods": [{"id": r2["periods"][0]["id"], "start_date": wed.isoformat(), "end_date": next_fri.isoformat()}]},
    )
    assert patch_resp.status_code == 200, patch_resp.text
    after_patch = (await client.get("/api/v1/notifications", params={"control_group_id": group["id"]})).json()
    assert after_patch["total"] == 2
    for item in after_patch["items"]:
        assert item["status"] == "active"
        assert item["resolved_at"] is None
        assert item["severity"] == "potential"
        assert item["collision_start_date"] == wed.isoformat()
        assert item["collision_end_date"] == fri.isoformat()

    # 2. Повторный submit и утверждение заявки меняют severity на confirmed
    assert (await client.post(f"/api/v1/vacation-requests/{r2['id']}/submit")).status_code == 200
    approve_resp = await client.post(
        f"/api/v1/vacation-requests/{r2['id']}/approve",
        json={"reviewer_id": reviewer["id"], "force": True},
    )
    assert approve_resp.status_code == 200, approve_resp.text
    after_approve = (await client.get("/api/v1/notifications", params={"control_group_id": group["id"]})).json()
    for item in after_approve["items"]:
        assert item["status"] == "active"
        assert item["severity"] == "confirmed"

    # 3. Отмена заявки переводит уведомления в resolved
    cancel_resp = await client.post(
        f"/api/v1/vacation-requests/{r2['id']}/cancel",
        json={"actor_employee_id": reviewer["id"], "comment": "Перенос"},
    )
    assert cancel_resp.status_code == 200, cancel_resp.text
    after_cancel = (await client.get("/api/v1/notifications", params={"control_group_id": group["id"]})).json()
    for item in after_cancel["items"]:
        assert item["status"] == "resolved"
        assert item["resolved_at"] is not None

    # 4. Перенос без пересечения через PATCH переводит уведомления в resolved
    r3 = await create_vacation_request(client, emp2["id"], mon.isoformat(), wed.isoformat())
    d2 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d2.status_code == 200 and d2.json()["created"] == 2
    r3_ids = {item["id"] for item in d2.json()["items"]}

    # Проверка сортировки: active выше resolved
    mixed_list = (await client.get("/api/v1/notifications", params={"recipient_employee_id": emp1["id"]})).json()
    assert [item["status"] for item in mixed_list["items"]] == ["active", "resolved"]

    async with db_session_factory() as session:
        await session.execute(
            update(VacationRequest).where(VacationRequest.id == r3["id"]).values(status=VacationRequestStatus.REVISION)
        )
        await session.commit()
    shift_away = await client.patch(
        f"/api/v1/vacation-requests/{r3['id']}",
        json={"periods": [{"id": r3["periods"][0]["id"], "start_date": next_mon.isoformat(), "end_date": next_fri.isoformat()}]},
    )
    assert shift_away.status_code == 200
    after_shift = (await client.get("/api/v1/notifications", params={"status": "resolved"})).json()
    assert r3_ids.issubset({item["id"] for item in after_shift["items"]})

    # 5. Отклонение заявки (reject) переводит уведомления в resolved
    r4 = await create_vacation_request(client, emp2["id"], mon.isoformat(), wed.isoformat())
    d3 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d3.status_code == 200 and d3.json()["created"] == 2
    r4_ids = {item["id"] for item in d3.json()["items"]}

    reject_resp = await client.post(
        f"/api/v1/vacation-requests/{r4['id']}/reject",
        json={"reviewer_id": reviewer["id"], "comment": "Конфликт"},
    )
    assert reject_resp.status_code == 200
    after_reject = (await client.get("/api/v1/notifications", params={"status": "active"})).json()
    assert after_reject["total"] == 0
    resolved_all = (await client.get("/api/v1/notifications", params={"status": "resolved"})).json()
    assert r4_ids.issubset({item["id"] for item in resolved_all["items"]})


async def test_reconcile_on_role_matrix_and_archival(client: AsyncClient) -> None:
    """Проверяет автозакрытие и обновление дат при изменении ролевой матрицы и архивации."""
    today = date.today()
    mon = next_monday(today + timedelta(days=14))
    tue = mon + timedelta(days=1)
    fri = mon + timedelta(days=4)

    role_a = await create_role(client, "Бэкенд", "#1E88E5")
    role_b = await create_role(client, "Фронтенд", "#8E24AA")
    group = await create_control_group(client, "Команда-1")
    emp1 = await create_employee(client, "Абрамов", "Алексей", "abramov@example.com")
    emp2 = await create_employee(client, "Борисов", "Борис", "borisov@example.com")
    emp3 = await create_employee(client, "Воронов", "Вадим", "voronov@example.com")
    reviewer = await create_employee(client, "Галкин", "Глеб", "galkin@example.com")

    for emp in (emp1, emp2, emp3):
        await accrue_year(client, emp["id"], mon.year)

    await assign_member_roles(client, group["id"], emp1["id"], [role_a["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role_a["id"]])
    await create_vacation_request(client, emp1["id"], mon.isoformat(), fri.isoformat())
    await create_vacation_request(client, emp2["id"], mon.isoformat(), fri.isoformat())

    # 1. PUT .../roles: смена роли emp2 убирает коллизию по role_a -> resolved
    d1 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d1.status_code == 200 and d1.json()["created"] == 2
    await assign_member_roles(client, group["id"], emp2["id"], [role_b["id"]])
    active_after_role_swap = (
        await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})
    ).json()
    assert active_after_role_swap["total"] == 0

    # Возвращаем role_a для emp2, добавляем emp3 с отпуском [mon..tue] -> сужение коллизии
    await assign_member_roles(client, group["id"], emp2["id"], [role_a["id"]])
    d2 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d2.status_code == 200 and d2.json()["created"] == 2

    await create_vacation_request(client, emp3["id"], mon.isoformat(), tue.isoformat())
    await assign_member_roles(client, group["id"], emp3["id"], [role_a["id"]])
    after_add_emp3 = (
        await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})
    ).json()
    assert after_add_emp3["total"] == 2
    for item in after_add_emp3["items"]:
        assert item["collision_start_date"] == mon.isoformat()
        assert item["collision_end_date"] == tue.isoformat()

    # Досылаем уведомление и для emp3 -> 3 активных (emp1, emp2, emp3)
    d3 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d3.status_code == 200 and d3.json()["created"] == 1 and d3.json()["updated"] == 2

    # 2. DELETE .../members/{emp3}: исключённый emp3 -> resolved, а emp1/emp2 остаются active
    del_emp3 = await client.delete(f"/api/v1/control-groups/{group['id']}/members/{emp3['id']}")
    assert del_emp3.status_code == 204
    emp3_notifs = (await client.get("/api/v1/notifications", params={"recipient_employee_id": emp3["id"]})).json()
    assert emp3_notifs["items"][0]["status"] == "resolved"
    active_12 = (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()
    assert {item["recipient_employee_id"] for item in active_12["items"]} == {emp1["id"], emp2["id"]}

    # DELETE .../members/{emp2}: остаётся один emp1 (no_backup) -> resolved для обоих
    del_emp2 = await client.delete(f"/api/v1/control-groups/{group['id']}/members/{emp2['id']}")
    assert del_emp2.status_code == 204
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0

    # 3. Архивация сотрудника (DELETE и PATCH is_active=false) с approved-заявками -> resolved
    await assign_member_roles(client, group["id"], emp2["id"], [role_a["id"]])
    next_mon = mon + timedelta(days=7)
    next_fri = fri + timedelta(days=7)
    r1 = await create_vacation_request(client, emp1["id"], next_mon.isoformat(), next_fri.isoformat())
    await approve_vacation_request(client, r1["id"], reviewer_id=reviewer["id"])
    r2 = await create_vacation_request(client, emp2["id"], next_mon.isoformat(), next_fri.isoformat())
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{r2['id']}/approve",
            json={"reviewer_id": reviewer["id"], "force": True},
        )
    ).status_code == 200
    d4 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d4.status_code == 200 and d4.json()["created"] == 4

    await archive_employee(client, emp2["id"])
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0

    # Реактивация не поднимает старые resolved, а повторная архивация через PATCH тоже работает
    reactivate_emp2 = await client.patch(f"/api/v1/employees/{emp2['id']}", json={"is_active": True})
    assert reactivate_emp2.status_code == 200
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0

    d5 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d5.status_code == 200 and d5.json()["created"] == 2
    assert (await client.patch(f"/api/v1/employees/{emp2['id']}", json={"is_active": False})).status_code == 200
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0

    # 4. Архивация контрольной группы (PATCH is_active=false и DELETE) -> resolved
    assert (await client.patch(f"/api/v1/employees/{emp2['id']}", json={"is_active": True})).status_code == 200
    d6 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d6.status_code == 200 and d6.json()["created"] == 2
    assert (await client.patch(f"/api/v1/control-groups/{group['id']}", json={"is_active": False})).status_code == 200
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0

    assert (await client.patch(f"/api/v1/control-groups/{group['id']}", json={"is_active": True})).status_code == 200
    d7 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d7.status_code == 200 and d7.json()["created"] == 2
    await archive_control_group(client, group["id"])
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0


async def test_reconcile_on_production_calendar_mutations(client: AsyncClient) -> None:
    """Проверяет актуализацию и автозакрытие уведомлений при правках calendar_days, импорте и удалении года."""
    today = date.today()
    mon = next_monday(today + timedelta(days=14))
    tue = mon + timedelta(days=1)
    wed = mon + timedelta(days=2)
    thu = mon + timedelta(days=3)
    fri = mon + timedelta(days=4)
    sat = mon + timedelta(days=5)
    sun = mon + timedelta(days=6)

    role = await create_role(client, "Дежурный", "#E53935")
    group = await create_control_group(client, "Дежурство")
    emp1 = await create_employee(client, "Данилов", "Данил", "danilov@example.com")
    emp2 = await create_employee(client, "Егоров", "Егор", "egorov@example.com")

    await assign_member_roles(client, group["id"], emp1["id"], [role["id"]])
    await assign_member_roles(client, group["id"], emp2["id"], [role["id"]])
    for emp in (emp1, emp2):
        await accrue_year(client, emp["id"], mon.year)
        if today.year != mon.year:
            await accrue_year(client, emp["id"], today.year)

    await create_vacation_request(client, emp1["id"], mon.isoformat(), fri.isoformat())
    await create_vacation_request(client, emp2["id"], mon.isoformat(), fri.isoformat())

    d1 = await client.post("/api/v1/notifications/collisions", json={"control_group_id": group["id"]})
    assert d1.status_code == 200 and d1.json()["created"] == 2

    # 1. POST calendar/days (holiday на понедельник) сужает интервал до [tue..fri]
    await add_calendar_day(client, mon.isoformat(), "holiday", holiday_title="Праздник Пн")
    after_hol_mon = (
        await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})
    ).json()
    assert after_hol_mon["total"] == 2
    for item in after_hol_mon["items"]:
        assert item["collision_start_date"] == tue.isoformat()
        assert item["collision_end_date"] == fri.isoformat()

    # 2. PATCH calendar/days (смена holiday -> shortened) снова делает понедельник рабочим [mon..fri]
    patch_day = await client.patch(
        f"/api/v1/calendar/days/{mon.isoformat()}",
        json={"day_type": "shortened", "holiday_id": None},
    )
    assert patch_day.status_code == 200, patch_day.text
    after_patch_day = (
        await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})
    ).json()
    for item in after_patch_day["items"]:
        assert item["collision_start_date"] == mon.isoformat()

    # 3. Добавление holiday на все дни tue..fri и удаление/перевод mon в day_off закрывает коллизию
    for day_item in (tue, wed, thu, fri):
        await add_calendar_day(client, day_item.isoformat(), "holiday", holiday_title=f"Праздник {day_item.isoformat()}")
    assert (
        await client.patch(
            f"/api/v1/calendar/days/{mon.isoformat()}",
            json={"day_type": "day_off"},
        )
    ).status_code == 200
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0

    # 4. DELETE calendar/days возвращает дни в рабочие; проверим на субботе working_day + DELETE calendar/years/{year}
    # Очистим год и сделаем пересечение только на выходные [sat..sun] с working_day на sat
    assert (await client.delete(f"/api/v1/calendar/days/{mon.isoformat()}")).status_code == 204
    for day_item in (tue, wed, thu, fri):
        assert (await client.delete(f"/api/v1/calendar/days/{day_item.isoformat()}")).status_code == 204

    sat2 = sat + timedelta(days=7)
    sun2 = sun + timedelta(days=7)
    if sat2.year == sun2.year:
        await add_calendar_day(client, sat2.isoformat(), "working_day")
        await create_vacation_request(client, emp1["id"], sat2.isoformat(), sun2.isoformat())
        await create_vacation_request(client, emp2["id"], sat2.isoformat(), sun2.isoformat())
        d_sat = await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "date_from": sat2.isoformat(), "date_to": sun2.isoformat()},
        )
        assert d_sat.status_code == 200 and d_sat.json()["created"] == 2

        # DELETE /api/v1/calendar/years/{year} удаляет working_day -> коллизия на выходные исчезает -> resolved
        del_year = await client.delete(f"/api/v1/calendar/years/{sat2.year}")
        assert del_year.status_code == 204
        sat_active = (
            await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})
        ).json()
        assert sat_active["total"] == 0

    # 5. Импорт XML календаря, превращающий конфликтную неделю в праздники, закрывает уведомления
    d_week = await client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group["id"], "date_from": mon.isoformat(), "date_to": fri.isoformat()},
    )
    assert d_week.status_code == 200 and d_week.json()["created"] == 2

    holiday_items = "".join(f'<holiday id="{idx}" title="Праздник {idx}" />' for idx in range(1, 6))
    day_items = "".join(f'<day d="{(mon + timedelta(days=idx - 1)).strftime("%m.%d")}" t="1" h="{idx}" />' for idx in range(1, 6))
    xml_bytes = (
        f'<?xml version="1.0" encoding="UTF-8"?>'
        f'<calendar year="{mon.year}" lang="ru" date="{mon.year}.01.01" country="ru">'
        f"<holidays>{holiday_items}</holidays>"
        f"<days>{day_items}</days>"
        f"</calendar>"
    ).encode()
    import_resp = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("calendar.xml", xml_bytes, "application/xml")},
    )
    assert import_resp.status_code == 200, import_resp.text
    assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
        "total"
    ] == 0

    # 6. Уход коллизии в прошлое (< today) при закрытии будущих дней праздниками также переводит в resolved
    yesterday = today - timedelta(days=1)
    tomorrow = today + timedelta(days=1)
    if yesterday.year == tomorrow.year:
        for d in (yesterday, today, tomorrow):
            if d.weekday() >= 5:
                await add_calendar_day(client, d.isoformat(), "working_day")
        await create_vacation_request(client, emp1["id"], yesterday.isoformat(), tomorrow.isoformat())
        await create_vacation_request(client, emp2["id"], yesterday.isoformat(), tomorrow.isoformat())
        d_cur = await client.post(
            "/api/v1/notifications/collisions",
            json={"control_group_id": group["id"], "date_from": yesterday.isoformat(), "date_to": tomorrow.isoformat()},
        )
        assert d_cur.status_code == 200 and d_cur.json()["created"] == 2

        for idx, d in enumerate((today, tomorrow), start=10):
            if d.weekday() >= 5:
                hol_resp = await client.post("/api/v1/calendar/holidays", json={"title": f"Праздник {d.isoformat()}"})
                assert hol_resp.status_code == 201
                assert (
                    await client.patch(
                        f"/api/v1/calendar/days/{d.isoformat()}",
                        json={"day_type": "holiday", "holiday_id": hol_resp.json()["id"]},
                    )
                ).status_code == 200
            else:
                await add_calendar_day(client, d.isoformat(), "holiday", holiday_title=f"Праздник {idx}")

        assert (await client.get("/api/v1/notifications", params={"control_group_id": group["id"], "status": "active"})).json()[
            "total"
        ] == 0

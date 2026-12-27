from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import ResponsibilityScope, SystemRole
from src.models.collision_notification import CollisionNotification, NotificationSeverity, NotificationStatus
from src.models.control_group import ControlGroup
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.planning_campaign import CampaignStatus, PlanningCampaign
from src.models.role import Role
from src.models.vacation_balance import BalanceEntryType, VacationBalanceEntry
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.models.workflow_notification import (
    WORKFLOW_NOTIFICATION_TYPE_VALUES,
    WorkflowNotification,
    WorkflowNotificationType,
)
from tests.conftest import AuthClientFactory


async def _seed_group_and_role(
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    group_name: str = "Платформа",
    role_name: str = "Разработчик",
) -> tuple[int, int]:
    """Создаёт активную контрольную группу и роль для тестов уведомлений."""
    async with db_session_factory() as session:
        group = ControlGroup(name=group_name, is_active=True)
        role = Role(name=role_name, color="#2563EB")
        session.add_all([group, role])
        await session.commit()
        return group.id, role.id


async def _add_member(
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    group_id: int,
    employee_id: int,
    role_id: int,
) -> None:
    """Добавляет сотрудника в контрольную группу с указанной ролью."""
    async with db_session_factory() as session:
        session.add(
            GroupRoleAssignment(
                control_group_id=group_id,
                employee_id=employee_id,
                role_id=role_id,
            )
        )
        await session.commit()


async def test_workflow_notification_db_constraints_and_dedup(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """Проверяет CHECK на 16 типов и частичный уникальный индекс dedup_key."""
    assert len(WORKFLOW_NOTIFICATION_TYPE_VALUES) == 16
    assert "campaign_published" in WORKFLOW_NOTIFICATION_TYPE_VALUES
    assert "campaign_reminder" in WORKFLOW_NOTIFICATION_TYPE_VALUES

    _, emp_account = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)

    async with db_session_factory() as session:
        session.add(
            WorkflowNotification(
                recipient_account_id=emp_account.id,
                type=WorkflowNotificationType.DEADLINE_APPROACHING,
                title="Дедлайн",
                text="Осталось 2 дня",
                dedup_key="deadline:1:intake_end",
            )
        )
        await session.commit()

    async with db_session_factory() as session:
        session.add(
            WorkflowNotification(
                recipient_account_id=emp_account.id,
                type=WorkflowNotificationType.DEADLINE_APPROACHING,
                title="Дубль",
                text="Повтор",
                dedup_key="deadline:1:intake_end",
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()

    # Несколько записей с dedup_key = NULL допустимы.
    async with db_session_factory() as session:
        session.add_all(
            [
                WorkflowNotification(
                    recipient_account_id=emp_account.id,
                    type=WorkflowNotificationType.REQUEST_APPROVED,
                    title="Согласовано 1",
                    text="Заявка 1 согласована",
                    dedup_key=None,
                ),
                WorkflowNotification(
                    recipient_account_id=emp_account.id,
                    type=WorkflowNotificationType.REQUEST_APPROVED,
                    title="Согласовано 2",
                    text="Заявка 2 согласована",
                    dedup_key=None,
                ),
            ]
        )
        await session.commit()


async def test_feed_composite_ids_deterministic_order_jwt_isolation_and_read(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """Объединяет col:1 и wf:1 без коллизий, изолирует получателя по JWT и обрабатывает 422/404."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    other_client, other_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    admin_client, admin_acc = await auth_client_factory(
        system_role=SystemRole.ADMIN,
        email="secret-tech-admin@example.com",
        create_employee=False,
    )
    assert emp_acc.employee_id is not None
    assert other_acc.employee_id is not None

    group_id, role_id = await _seed_group_and_role(db_session_factory)
    same_ts = datetime(2026, 6, 15, 10, 0, 0, tzinfo=UTC)
    older_ts = same_ts - timedelta(hours=1)

    async with db_session_factory() as session:
        # Создаём записи с id=1 в обеих таблицах и одинаковым created_at.
        col_1 = CollisionNotification(
            recipient_employee_id=emp_acc.employee_id,
            sender_employee_id=other_acc.employee_id,
            control_group_id=group_id,
            role_id=role_id,
            collision_start_date=date(2026, 7, 1),
            collision_end_date=date(2026, 7, 10),
            severity=NotificationSeverity.CONFIRMED,
            status=NotificationStatus.ACTIVE,
            message="Коллизия 1",
            created_at=same_ts,
            updated_at=same_ts,
        )
        wf_1 = WorkflowNotification(
            recipient_account_id=emp_acc.id,
            actor_account_id=admin_acc.id,
            type=WorkflowNotificationType.REQUEST_APPROVED,
            title="Заявка согласована",
            text="Согласована админом",
            link="/my-vacations?request_id=10",
            created_at=same_ts,
        )
        wf_2_older = WorkflowNotification(
            recipient_account_id=emp_acc.id,
            actor_account_id=admin_acc.id,
            type=WorkflowNotificationType.REQUEST_COMMENT,
            title="Комментарий",
            text="Более старое событие",
            link="/my-vacations?request_id=10",
            created_at=older_ts,
        )
        wf_other = WorkflowNotification(
            recipient_account_id=other_acc.id,
            actor_account_id=admin_acc.id,
            type=WorkflowNotificationType.REQUEST_REJECTED,
            title="Чужое уведомление",
            text="Не должно быть видно",
            link="/my-vacations?request_id=11",
            created_at=same_ts + timedelta(minutes=5),
        )
        wf_admin = WorkflowNotification(
            recipient_account_id=admin_acc.id,
            actor_account_id=emp_acc.id,
            type=WorkflowNotificationType.CAMPAIGN_COMPLETED,
            title="Кампания завершена",
            text="Итоги доступны",
            link="/admin/campaigns",
            created_at=same_ts,
        )
        session.add_all([col_1, wf_1, wf_2_older, wf_other, wf_admin])
        await session.commit()
        col_1_id = col_1.id
        wf_1_id = wf_1.id
        wf_2_id = wf_2_older.id
        wf_other_id = wf_other.id
        wf_admin_id = wf_admin.id

    assert col_1_id == 1
    assert wf_1_id == 1

    # Попытка передать чужой recipient_account_id игнорируется — возвращается строго лента JWT-пользователя.
    feed_res = await emp_client.get(
        "/api/v1/notifications/feed",
        params={"recipient_account_id": other_acc.id, "limit": 2, "offset": 0},
    )
    assert feed_res.status_code == 200
    body = feed_res.json()
    assert body["total"] == 3
    assert body["unread_count"] == 3
    assert body["limit"] == 2
    assert body["offset"] == 0
    # Детерминированный порядок: created_at DESC, source ASC ('collision' < 'workflow'), entity_id DESC.
    assert [item["id"] for item in body["items"]] == [f"col:{col_1_id}", f"wf:{wf_1_id}"]
    assert body["items"][0]["source"] == "collision"
    assert body["items"][0]["entity_id"] == col_1_id
    assert body["items"][1]["source"] == "workflow"
    assert body["items"][1]["entity_id"] == wf_1_id
    # Email технического администратора скрыт от employee.
    assert body["items"][1]["actor"] == "Администратор системы"
    assert "secret-tech-admin@example.com" not in (body["items"][1]["actor"] or "")

    # Вторая страница.
    page2 = await emp_client.get("/api/v1/notifications/feed", params={"limit": 2, "offset": 2})
    assert page2.status_code == 200
    assert [item["id"] for item in page2.json()["items"]] == [f"wf:{wf_2_id}"]

    # Невалидный формат feed_id -> 422.
    for bad_id in ("1", "foo:1", "wf:0", "col:-5", "wf:abc", "col:01"):
        bad_res = await emp_client.post(f"/api/v1/notifications/feed/{bad_id}/read")
        assert bad_res.status_code == 422, f"Expected 422 for {bad_id}, got {bad_res.status_code}"

    # Чужая и несуществующая записи -> 404.
    assert (await emp_client.post(f"/api/v1/notifications/feed/wf:{wf_other_id}/read")).status_code == 404
    assert (await emp_client.post("/api/v1/notifications/feed/wf:99999/read")).status_code == 404
    assert (await emp_client.post("/api/v1/notifications/feed/col:99999/read")).status_code == 404

    # Отметка wf:1 прочитанным не затрагивает col:1.
    mark_wf = await emp_client.post(f"/api/v1/notifications/feed/wf:{wf_1_id}/read")
    assert mark_wf.status_code == 200
    assert mark_wf.json()["id"] == f"wf:{wf_1_id}"
    assert mark_wf.json()["is_read"] is True

    # Повторный read идемпотентен.
    assert (await emp_client.post(f"/api/v1/notifications/feed/wf:{wf_1_id}/read")).status_code == 200

    after_wf = (await emp_client.get("/api/v1/notifications/feed")).json()
    assert after_wf["unread_count"] == 2
    by_id = {item["id"]: item for item in after_wf["items"]}
    assert by_id[f"wf:{wf_1_id}"]["is_read"] is True
    assert by_id[f"col:{col_1_id}"]["is_read"] is False

    # Фильтр is_read=true сохраняет общий unread_count.
    only_read = (await emp_client.get("/api/v1/notifications/feed", params={"is_read": True})).json()
    assert [item["id"] for item in only_read["items"]] == [f"wf:{wf_1_id}"]
    assert only_read["total"] == 1
    assert only_read["unread_count"] == 2

    # read-all отмечает оставшиеся col:1 и wf:2, не трогая чужую запись.
    read_all = await emp_client.post("/api/v1/notifications/feed/read-all")
    assert read_all.status_code == 200
    assert read_all.json() == {
        "updated_count": 2,
        "collision_updated_count": 1,
        "workflow_updated_count": 1,
    }
    assert (await emp_client.get("/api/v1/notifications/feed")).json()["unread_count"] == 0
    assert (await other_client.get("/api/v1/notifications/feed")).json()["unread_count"] == 1

    # Технический администратор (employee_id=None) видит свою ленту и может выполнить read-all.
    admin_feed = (await admin_client.get("/api/v1/notifications/feed")).json()
    assert [item["id"] for item in admin_feed["items"]] == [f"wf:{wf_admin_id}"]
    assert admin_feed["unread_count"] == 1
    admin_read_all = await admin_client.post("/api/v1/notifications/feed/read-all")
    assert admin_read_all.status_code == 200
    assert admin_read_all.json()["workflow_updated_count"] == 1
    assert (await admin_client.get("/api/v1/notifications/feed")).json()["unread_count"] == 0


async def _grant_balance(
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    employee_id: int,
    days: int = 28,
) -> None:
    """Начисляет сотруднику отпускные дни для создания и согласования заявок."""
    async with db_session_factory() as session:
        session.add(
            VacationBalanceEntry(
                employee_id=employee_id,
                entry_type=BalanceEntryType.MANUAL_ADJUSTMENT,
                days_delta=days,
                comment="Начисление для теста уведомлений",
            )
        )
        await session.commit()


async def test_synchronous_request_and_message_notifications_with_scoped_manager_and_admin_fallback(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """Проверяет синхронную генерацию событий заявок, переписки, фоллбэк на admin и фильтр по type."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    lone_emp_client, lone_emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    admin_client, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    assert emp_acc.employee_id is not None
    assert lone_emp_acc.employee_id is not None

    group_id, role_id = await _seed_group_and_role(db_session_factory)
    await _add_member(db_session_factory, group_id=group_id, employee_id=emp_acc.employee_id, role_id=role_id)
    mgr_client, mgr_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=(group_id,),
    )
    assert mgr_acc.employee_id is not None

    await _grant_balance(db_session_factory, employee_id=emp_acc.employee_id)
    await _grant_balance(db_session_factory, employee_id=lone_emp_acc.employee_id)

    # 1. Сотрудник в группе: submit -> request_submitted руководителю группы (не admin).
    create_res = await emp_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": emp_acc.employee_id, "periods": [{"start_date": "2026-07-06", "end_date": "2026-07-12"}]},
    )
    assert create_res.status_code == 201
    req_id = create_res.json()["id"]
    period_id = create_res.json()["periods"][0]["id"]

    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_id}/submit")).status_code == 200
    mgr_types = [item["type"] for item in (await mgr_client.get("/api/v1/notifications/feed")).json()["items"]]
    assert mgr_types == ["request_submitted"]
    assert (await admin_client.get("/api/v1/notifications/feed")).json()["items"] == []

    # 2. Сообщения: руководитель (message & comment) и сотрудник (reply).
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{req_id}/messages",
            json={"text": "Уточните детали", "kind": "message"},
        )
    ).status_code == 201
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{req_id}/messages",
            json={"text": "Служебный комментарий", "kind": "comment"},
        )
    ).status_code == 201
    assert (
        await emp_client.post(
            f"/api/v1/vacation-requests/{req_id}/messages",
            json={"text": "Готов перенести на неделю позже"},
        )
    ).status_code == 201

    # 3. Return -> request_returned; повторный submit -> employee_reply.
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{req_id}/return",
            json={"reason": "collision", "period_ids": [period_id], "comment": "Сдвиньте даты"},
        )
    ).status_code == 200
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_id}/submit")).status_code == 200

    # 4. Approve -> request_approved; cancel approved (admin) -> request_comment.
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{req_id}/approve",
            json={"reviewer_id": mgr_acc.employee_id, "comment": "Одобрено"},
        )
    ).status_code == 200
    assert (
        await admin_client.post(
            f"/api/v1/vacation-requests/{req_id}/cancel",
            json={"comment": "Производственная необходимость"},
        )
    ).status_code == 200

    emp_feed = (await emp_client.get("/api/v1/notifications/feed")).json()
    assert {item["type"] for item in emp_feed["items"]} == {
        "manager_message",
        "request_comment",
        "request_returned",
        "request_approved",
    }
    approved_only = (await emp_client.get("/api/v1/notifications/feed", params={"type": "request_approved"})).json()
    assert approved_only["total"] == 1
    assert approved_only["items"][0]["link"] == f"/my-vacations?request_id={req_id}"

    # Отмена согласования создаёт request_comment с заголовком "Согласование отменено".
    cancel_notif = next(item for item in emp_feed["items"] if item["title"] == "Согласование отменено")
    assert cancel_notif["type"] == "request_comment"
    assert cancel_notif["link"] == f"/my-vacations?request_id={req_id}"

    mgr_feed = (await mgr_client.get("/api/v1/notifications/feed")).json()
    assert {item["type"] for item in mgr_feed["items"]} == {"request_submitted", "employee_reply"}
    assert sum(1 for item in mgr_feed["items"] if item["type"] == "employee_reply") == 2

    # 5. Сотрудник без покрывающего manager: фоллбэк на active admin + reject -> request_rejected.
    lone_create = await lone_emp_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": lone_emp_acc.employee_id, "periods": [{"start_date": "2026-08-03", "end_date": "2026-08-09"}]},
    )
    lone_req_id = lone_create.json()["id"]
    assert (await lone_emp_client.post(f"/api/v1/vacation-requests/{lone_req_id}/submit")).status_code == 200

    admin_feed = (await admin_client.get("/api/v1/notifications/feed")).json()
    assert [item["type"] for item in admin_feed["items"]] == ["request_submitted"]
    assert admin_feed["items"][0]["link"] == f"/admin/approvals?request_id={lone_req_id}"

    assert (
        await admin_client.post(
            f"/api/v1/vacation-requests/{lone_req_id}/reject",
            json={"comment": "Нет возможности отпустить"},
        )
    ).status_code == 200
    lone_types = [item["type"] for item in (await lone_emp_client.get("/api/v1/notifications/feed")).json()["items"]]
    assert lone_types == ["request_rejected"]
    assert admin_acc.id > 0


async def test_campaign_and_collision_dispatch_notifications_and_legacy_api_intact(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """Публикация/завершение кампании и dispatch коллизий шлют workflow-события; старый API не сломан."""
    admin_client, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    emp1_client, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, emp2_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp1_acc.employee_id is not None
    assert emp2_acc.employee_id is not None

    group_id, role_id = await _seed_group_and_role(db_session_factory)
    await _add_member(db_session_factory, group_id=group_id, employee_id=emp1_acc.employee_id, role_id=role_id)
    await _add_member(db_session_factory, group_id=group_id, employee_id=emp2_acc.employee_id, role_id=role_id)
    mgr_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=(group_id,),
    )

    # 1. Кампания: publish -> campaign_started (1 на каждого employee/admin), complete -> campaign_completed (admin).
    camp_res = await admin_client.post(
        "/api/v1/campaigns",
        json={
            "year": 2027,
            "intake_start_date": "2026-10-01",
            "intake_end_date": "2026-10-31",
            "approval_start_date": "2026-11-01",
            "approval_end_date": "2026-11-15",
            "min_continuous_days": 14,
            "max_periods": 3,
            "responsible_account_id": admin_acc.id,
        },
    )
    assert camp_res.status_code == 201
    camp_id = camp_res.json()["id"]
    assert (await admin_client.post(f"/api/v1/campaigns/{camp_id}/publish")).status_code == 200
    assert (await admin_client.post(f"/api/v1/campaigns/{camp_id}/complete")).status_code == 200

    emp1_items = (await emp1_client.get("/api/v1/notifications/feed")).json()["items"]
    assert [item["type"] for item in emp1_items] == ["campaign_started"]
    assert emp1_items[0]["link"] == "/dashboard"

    admin_items = (await admin_client.get("/api/v1/notifications/feed")).json()["items"]
    assert sorted(item["type"] for item in admin_items) == ["campaign_completed", "campaign_started"]

    # 2. Коллизия двух сотрудников одной роли в будущем -> dispatch шлёт collision_in_group менеджеру группы.
    await _grant_balance(db_session_factory, employee_id=emp1_acc.employee_id)
    await _grant_balance(db_session_factory, employee_id=emp2_acc.employee_id)
    future_start = date.today() + timedelta(days=30)
    future_end = future_start + timedelta(days=6)
    for emp_id in (emp1_acc.employee_id, emp2_acc.employee_id):
        req_res = await admin_client.post(
            "/api/v1/vacation-requests",
            json={
                "employee_id": emp_id,
                "periods": [{"start_date": future_start.isoformat(), "end_date": future_end.isoformat()}],
            },
        )
        assert req_res.status_code == 201
        assert (await admin_client.post(f"/api/v1/vacation-requests/{req_res.json()['id']}/submit")).status_code == 200

    dispatch_res = await mgr_client.post(
        "/api/v1/notifications/collisions",
        json={"control_group_id": group_id, "message": "Разнесите даты отпуска"},
    )
    assert dispatch_res.status_code == 200
    assert dispatch_res.json()["created"] == 2

    # Старый API /api/v1/notifications возвращает только collision_notifications.
    legacy_res = await emp1_client.get("/api/v1/notifications")
    assert legacy_res.status_code == 200
    assert legacy_res.json()["total"] == 1
    legacy_id = legacy_res.json()["items"][0]["id"]
    assert (await emp1_client.post(f"/api/v1/notifications/{legacy_id}/read")).status_code == 200
    assert (await emp1_client.get("/api/v1/notifications")).json()["unread_count"] == 0

    mgr_col_feed = (await mgr_client.get("/api/v1/notifications/feed", params={"type": "collision_in_group"})).json()
    assert mgr_col_feed["total"] == 1
    assert mgr_col_feed["items"][0]["link"] == f"/admin/graphics?group_id={group_id}"
    assert admin_acc.id > 0


async def test_lazy_deadline_approaching_targeting_and_dedup(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """Ленивый deadline_approaching создаётся 1 раз и только для аккаунтов с открытыми действиями."""
    today = date.today()
    emp_open_client, emp_open_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    emp_done_client, emp_done_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    emp_outside_client, emp_outside_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp_open_acc.employee_id is not None
    assert emp_done_acc.employee_id is not None
    assert emp_outside_acc.employee_id is not None

    group_in, role_id = await _seed_group_and_role(db_session_factory, group_name="Группа А")
    group_out, _ = await _seed_group_and_role(db_session_factory, group_name="Группа Б", role_name="Аналитик")
    await _add_member(db_session_factory, group_id=group_in, employee_id=emp_open_acc.employee_id, role_id=role_id)
    await _add_member(db_session_factory, group_id=group_out, employee_id=emp_outside_acc.employee_id, role_id=role_id)

    mgr_with_pending_client, mgr_with_pending_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=(group_in,),
    )
    mgr_without_pending_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=(group_out,),
    )

    async with db_session_factory() as session:
        campaign = PlanningCampaign(
            year=today.year + 1,
            status=CampaignStatus.ACTIVE,
            intake_start_date=today - timedelta(days=10),
            intake_end_date=today + timedelta(days=2),
            approval_start_date=today + timedelta(days=2),
            approval_end_date=today + timedelta(days=3),
            min_continuous_days=14,
            max_periods=3,
            responsible_account_id=mgr_with_pending_acc.id,
            published_at=datetime.now(UTC),
        )
        session.add(campaign)
        # У emp_done уже есть pending-заявка за campaign.year.
        req_done = VacationRequest(
            employee_id=emp_done_acc.employee_id,
            planning_year=campaign.year,
            status=VacationRequestStatus.PENDING,
            total_calendar_days=7,
            total_vacation_days=7,
            total_excluded_holidays=0,
            unverified_years=[],
            periods=[
                VacationRequestPeriod(
                    start_date=date(campaign.year, 7, 1),
                    end_date=date(campaign.year, 7, 7),
                    calendar_days=7,
                    vacation_days=7,
                    excluded_holidays=0,
                    unverified_years=[],
                    sort_order=0,
                )
            ],
        )
        # У emp_open есть pending-заявка, чтобы проверить manager с pending в group_in.
        # Для теста employee без pending используем emp_outside (нет заявки, intake_end через 2 дня).
        req_open_in_group = VacationRequest(
            employee_id=emp_open_acc.employee_id,
            planning_year=campaign.year,
            status=VacationRequestStatus.PENDING,
            total_calendar_days=7,
            total_vacation_days=7,
            total_excluded_holidays=0,
            unverified_years=[],
            periods=[
                VacationRequestPeriod(
                    start_date=date(campaign.year, 8, 1),
                    end_date=date(campaign.year, 8, 7),
                    calendar_days=7,
                    vacation_days=7,
                    excluded_holidays=0,
                    unverified_years=[],
                    sort_order=0,
                )
            ],
        )
        session.add_all([req_done, req_open_in_group])
        await session.commit()
        camp_id = campaign.id

    # emp_outside без заявки получает ровно 1 deadline_approaching при повторных GET.
    first = (await emp_outside_client.get("/api/v1/notifications/feed")).json()
    second = (await emp_outside_client.get("/api/v1/notifications/feed")).json()
    assert [item["type"] for item in first["items"]] == ["deadline_approaching"]
    assert [item["type"] for item in second["items"]] == ["deadline_approaching"]
    assert first["total"] == 1
    assert second["total"] == 1

    # emp_done и emp_open с pending-заявками напоминание не получают.
    assert (await emp_done_client.get("/api/v1/notifications/feed")).json()["total"] == 0
    assert (await emp_open_client.get("/api/v1/notifications/feed")).json()["total"] == 0

    # Менеджер group_in (есть pending в scope) получает 1 дедуплицированное напоминание; group_out — 0.
    mgr_first = (await mgr_with_pending_client.get("/api/v1/notifications/feed")).json()
    mgr_second = (await mgr_with_pending_client.get("/api/v1/notifications/feed")).json()
    assert [item["type"] for item in mgr_first["items"]] == ["deadline_approaching"]
    assert mgr_second["total"] == 1
    assert (await mgr_without_pending_client.get("/api/v1/notifications/feed")).json()["total"] == 0

    async with db_session_factory() as session:
        dedup_keys = (
            (
                await session.execute(
                    select(WorkflowNotification.dedup_key).where(
                        WorkflowNotification.recipient_account_id.in_([emp_outside_acc.id, mgr_with_pending_acc.id])
                    )
                )
            )
            .scalars()
            .all()
        )
    assert set(dedup_keys) == {f"deadline:{camp_id}:intake_end", f"deadline:{camp_id}:approval_end"}


async def test_submit_does_not_self_notify_manager_or_admin(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """Руководитель/админ при отправке (submit/resubmit) собственной заявки не получает уведомление сам себе."""
    group_id, role_id = await _seed_group_and_role(db_session_factory, group_name="Руководство")
    mgr_self_client, mgr_self_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=(group_id,),
    )
    peer_mgr_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=(group_id,),
    )
    assert mgr_self_acc.employee_id is not None
    await _add_member(db_session_factory, group_id=group_id, employee_id=mgr_self_acc.employee_id, role_id=role_id)
    await _grant_balance(db_session_factory, employee_id=mgr_self_acc.employee_id)

    create_res = await mgr_self_client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": mgr_self_acc.employee_id, "periods": [{"start_date": "2027-07-05", "end_date": "2027-07-11"}]},
    )
    assert create_res.status_code == 201, create_res.text
    req_id = create_res.json()["id"]
    period_id = create_res.json()["periods"][0]["id"]

    # Первичная отправка (draft -> pending)
    assert (await mgr_self_client.post(f"/api/v1/vacation-requests/{req_id}/submit")).status_code == 200
    assert (await mgr_self_client.get("/api/v1/notifications/feed")).json()["items"] == []
    peer_items = (await peer_mgr_client.get("/api/v1/notifications/feed")).json()["items"]
    assert [item["type"] for item in peer_items] == ["request_submitted"]

    # Возврат и повторная отправка (revision -> pending): только peer получает employee_reply
    assert (
        await peer_mgr_client.post(
            f"/api/v1/vacation-requests/{req_id}/return",
            json={"reason": "collision", "period_ids": [period_id], "comment": "Проверьте даты"},
        )
    ).status_code == 200
    assert (await mgr_self_client.post(f"/api/v1/vacation-requests/{req_id}/submit")).status_code == 200
    self_types = [item["type"] for item in (await mgr_self_client.get("/api/v1/notifications/feed")).json()["items"]]
    assert self_types == ["request_returned"]
    peer_types = [item["type"] for item in (await peer_mgr_client.get("/api/v1/notifications/feed")).json()["items"]]
    assert sorted(peer_types) == ["employee_reply", "request_submitted"]


async def test_dispatch_confirmed_collision_emits_deduplicated_problem_group_to_admins(
    db_session_factory: async_sessionmaker[AsyncSession],
    auth_client_factory: AuthClientFactory,
) -> None:
    """Подтверждённая коллизия при dispatch отправляет problem_group активным admin с дедупликацией по группе и году."""
    admin_client, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    _, inactive_admin_acc = await auth_client_factory(
        system_role=SystemRole.ADMIN,
        create_employee=False,
        is_active=False,
    )
    _, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, emp2_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp1_acc.employee_id is not None
    assert emp2_acc.employee_id is not None

    group_id, role_id = await _seed_group_and_role(db_session_factory, group_name="Критичная группа")
    await _add_member(db_session_factory, group_id=group_id, employee_id=emp1_acc.employee_id, role_id=role_id)
    await _add_member(db_session_factory, group_id=group_id, employee_id=emp2_acc.employee_id, role_id=role_id)
    mgr_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=(group_id,),
    )

    await _grant_balance(db_session_factory, employee_id=emp1_acc.employee_id)
    await _grant_balance(db_session_factory, employee_id=emp2_acc.employee_id)

    future_start = date.today() + timedelta(days=45)
    future_end = future_start + timedelta(days=6)
    req_ids: list[int] = []
    for emp_id in (emp1_acc.employee_id, emp2_acc.employee_id):
        req_res = await admin_client.post(
            "/api/v1/vacation-requests",
            json={
                "employee_id": emp_id,
                "periods": [{"start_date": future_start.isoformat(), "end_date": future_end.isoformat()}],
            },
        )
        assert req_res.status_code == 201
        req_id = int(req_res.json()["id"])
        req_ids.append(req_id)
        assert (await admin_client.post(f"/api/v1/vacation-requests/{req_id}/submit")).status_code == 200

    # 1. Только потенциальная коллизия (pending + pending) -> problem_group не создаётся.
    assert (await mgr_client.post("/api/v1/notifications/collisions", json={"control_group_id": group_id})).status_code == 200
    admin_pg_before = (await admin_client.get("/api/v1/notifications/feed", params={"type": "problem_group"})).json()
    assert admin_pg_before["total"] == 0

    # 2. Обе заявки утверждены (вторая с force=True) -> confirmed коллизия, dispatch шлёт problem_group только активным admin.
    assert (await admin_client.post(f"/api/v1/vacation-requests/{req_ids[0]}/approve")).status_code == 200
    assert (await admin_client.post(f"/api/v1/vacation-requests/{req_ids[1]}/approve", json={"force": True})).status_code == 200

    assert (await mgr_client.post("/api/v1/notifications/collisions", json={"control_group_id": group_id})).status_code == 200
    # Повторный dispatch не создаёт дубликат problem_group.
    assert (await mgr_client.post("/api/v1/notifications/collisions", json={"control_group_id": group_id})).status_code == 200

    admin_pg = (await admin_client.get("/api/v1/notifications/feed", params={"type": "problem_group"})).json()
    assert admin_pg["total"] == 1
    assert admin_pg["items"][0]["link"] == f"/admin/graphics?group_id={group_id}"
    assert (await mgr_client.get("/api/v1/notifications/feed", params={"type": "problem_group"})).json()["total"] == 0

    async with db_session_factory() as session:
        rows = (
            await session.execute(
                select(WorkflowNotification.recipient_account_id, WorkflowNotification.dedup_key).where(
                    WorkflowNotification.type == WorkflowNotificationType.PROBLEM_GROUP
                )
            )
        ).all()
    assert rows == [(admin_acc.id, f"problem_group:{group_id}:{future_start.year}")]
    assert all(recipient_id != inactive_admin_acc.id for recipient_id, _ in rows)

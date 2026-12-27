import asyncio
from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import SystemRole
from src.models.employee import Employee
from src.models.planning_campaign import CampaignEventType, CampaignStatus, PlanningCampaign, PlanningCampaignEvent
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.models.workflow_notification import WorkflowNotification, WorkflowNotificationType
from tests.conftest import AuthClientFactory


async def _create_campaign(
    db_session_factory: async_sessionmaker[AsyncSession],
    *,
    responsible_account_id: int,
    year: int = 2027,
    status: CampaignStatus = CampaignStatus.ACTIVE,
    last_reminder_at: datetime | None = None,
) -> int:
    """Создаёт тестовую кампанию планирования напрямую в БД."""
    published_at = datetime(year - 1, 10, 1, 9, 0, tzinfo=UTC) if status in (CampaignStatus.ACTIVE, CampaignStatus.DONE) else None
    completed_at = datetime(year - 1, 11, 16, 18, 0, tzinfo=UTC) if status == CampaignStatus.DONE else None
    async with db_session_factory() as session:
        campaign = PlanningCampaign(
            year=year,
            status=status,
            intake_start_date=date(year - 1, 10, 1),
            intake_end_date=date(year - 1, 10, 31),
            approval_start_date=date(year - 1, 11, 1),
            approval_end_date=date(year - 1, 11, 15),
            responsible_account_id=responsible_account_id,
            published_at=published_at,
            completed_at=completed_at,
            last_reminder_at=last_reminder_at,
        )
        session.add(campaign)
        await session.commit()
        return campaign.id


async def test_reminders_happy_path_and_campaign_fields(
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """POST .../reminders рассылает campaign_reminder всем активным employee/manager/admin с Employee и пишет событие."""
    admin_client, sender_admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, mgr_acc = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    emp_admin_client, emp_admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=True)

    # Архивированный сотрудник не должен попадать ни в получатели, ни в skipped_count
    async with db_session_factory() as session:
        session.add(
            Employee(
                last_name="Архивов",
                first_name="Олег",
                email="archived@company.ru",
                is_active=False,
            )
        )
        await session.commit()

    campaign_id = await _create_campaign(db_session_factory, responsible_account_id=emp_admin_acc.id)

    # До отправки поля напоминаний в CampaignResponse равны null, а CampaignCurrentResponse их не содержит
    list_before = (await admin_client.get("/api/v1/campaigns")).json()["items"][0]
    detail_before = (await admin_client.get(f"/api/v1/campaigns/{campaign_id}")).json()
    current_before = (await emp_client.get("/api/v1/campaigns/current")).json()["campaign"]
    assert list_before["last_reminder_at"] is None
    assert list_before["next_reminder_at"] is None
    assert detail_before["last_reminder_at"] is None
    assert detail_before["next_reminder_at"] is None
    assert "last_reminder_at" not in current_before
    assert "next_reminder_at" not in current_before

    resp = await admin_client.post(f"/api/v1/campaigns/{campaign_id}/reminders")
    assert resp.status_code == 200
    body = resp.json()
    last_at = datetime.fromisoformat(body["last_reminder_at"])
    next_at = datetime.fromisoformat(body["next_reminder_at"])
    assert body["campaign_id"] == campaign_id
    assert body["reminded_count"] == 3
    assert body["skipped_count"] == 0
    assert next_at == last_at + timedelta(hours=24)

    # Проверяем событие reminded и уведомления в БД
    async with db_session_factory() as session:
        events = (
            (await session.execute(select(PlanningCampaignEvent).where(PlanningCampaignEvent.campaign_id == campaign_id)))
            .scalars()
            .all()
        )
        assert len(events) == 1
        event = events[0]
        assert event.event_type == CampaignEventType.REMINDED
        assert event.actor_account_id == sender_admin_acc.id
        assert event.changes == {"reminded_count": 3, "skipped_count": 0}

        notifs = (
            (
                await session.execute(
                    select(WorkflowNotification).where(WorkflowNotification.type == WorkflowNotificationType.CAMPAIGN_REMINDER)
                )
            )
            .scalars()
            .all()
        )
        assert {n.recipient_account_id for n in notifs} == {emp_acc.id, mgr_acc.id, emp_admin_acc.id}
        assert {n.actor_account_id for n in notifs} == {sender_admin_acc.id}
        expected_dedup = f"campaign_reminder:{campaign_id}:{event.id}"
        assert {n.dedup_key for n in notifs} == {expected_dedup}
        assert {n.link for n in notifs} == {"/dashboard"}

    # После отправки CampaignResponse возвращает last_reminder_at/next_reminder_at, CampaignCurrentResponse не изменён
    detail_after = (await admin_client.get(f"/api/v1/campaigns/{campaign_id}")).json()
    list_after = (await admin_client.get("/api/v1/campaigns")).json()["items"][0]
    current_after = (await emp_client.get("/api/v1/campaigns/current")).json()["campaign"]
    assert list_after["last_reminder_at"] == body["last_reminder_at"]
    assert list_after["next_reminder_at"] == body["next_reminder_at"]
    assert detail_after["last_reminder_at"] == body["last_reminder_at"]
    assert detail_after["next_reminder_at"] == body["next_reminder_at"]
    assert detail_after["events"][0]["event_type"] == "reminded"
    assert detail_after["events"][0]["changes"] == {"reminded_count": 3, "skipped_count": 0}
    assert "last_reminder_at" not in current_after
    assert "next_reminder_at" not in current_after

    # Событие попадает в единый протокол аудита
    audit_resp = await admin_client.get("/api/v1/audit/protocol", params={"scope": "campaign", "type": "reminded"})
    assert audit_resp.status_code == 200
    audit_items = audit_resp.json()["items"]
    assert len(audit_items) == 1
    assert audit_items[0]["event_type"] == "reminded"
    assert audit_items[0]["entity_id"] == campaign_id
    assert audit_items[0]["payload"] == {"reminded_count": 3, "skipped_count": 0}

    # Все три роли видят уведомление в единой ленте со ссылкой /dashboard
    for role_client in (emp_client, mgr_client, emp_admin_client):
        feed_items = (await role_client.get("/api/v1/notifications/feed")).json()["items"]
        assert len(feed_items) == 1
        assert feed_items[0]["type"] == "campaign_reminder"
        assert feed_items[0]["link"] == "/dashboard"


async def _add_request(
    session: AsyncSession,
    *,
    employee_id: int,
    planning_year: int,
    req_status: VacationRequestStatus,
    start_date: date,
    end_date: date,
) -> None:
    """Создаёт заявку на отпуск с одним периодом для проверки фильтрации получателей."""
    days = (end_date - start_date).days + 1
    session.add(
        VacationRequest(
            employee_id=employee_id,
            planning_year=planning_year,
            status=req_status,
            total_calendar_days=days,
            total_vacation_days=days,
            total_excluded_holidays=0,
            periods=[
                VacationRequestPeriod(
                    start_date=start_date,
                    end_date=end_date,
                    calendar_days=days,
                    vacation_days=days,
                    excluded_holidays=0,
                    sort_order=0,
                )
            ],
        )
    )


async def test_reminders_recalculates_recipients_and_skipped_counts(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Пересчёт учитывает пересечение периодов, статусы заявок, неактивные УЗ, повторные напоминания и deadline_approaching."""
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)

    # Получатели по статусам заявок (draft, revision, rejected, withdrawn, cancelled, заявка на другой год)
    expected_recipient_ids: set[int] = set()
    for req_status in (
        VacationRequestStatus.DRAFT,
        VacationRequestStatus.REVISION,
        VacationRequestStatus.REJECTED,
        VacationRequestStatus.WITHDRAWN,
        VacationRequestStatus.CANCELLED,
    ):
        _, acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
        assert acc.employee_id is not None
        expected_recipient_ids.add(acc.id)
        async with db_session_factory() as session:
            await _add_request(
                session,
                employee_id=acc.employee_id,
                planning_year=2027,
                req_status=req_status,
                start_date=date(2027, 7, 1),
                end_date=date(2027, 7, 14),
            )
            await session.commit()

    # Заявка на 2028 год не освобождает от напоминания за 2027 год
    _, other_year_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert other_year_acc.employee_id is not None
    expected_recipient_ids.add(other_year_acc.id)
    async with db_session_factory() as session:
        await _add_request(
            session,
            employee_id=other_year_acc.employee_id,
            planning_year=2028,
            req_status=VacationRequestStatus.APPROVED,
            start_date=date(2028, 7, 1),
            end_date=date(2028, 7, 14),
        )
        await session.commit()

    # Исключаемые из-за pending/approved с пересечением периода за 2027 (включая переходящий с 2026 года)
    _, pending_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, approved_cross_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert pending_acc.employee_id is not None and approved_cross_acc.employee_id is not None
    async with db_session_factory() as session:
        await _add_request(
            session,
            employee_id=pending_acc.employee_id,
            planning_year=2027,
            req_status=VacationRequestStatus.PENDING,
            start_date=date(2027, 5, 10),
            end_date=date(2027, 5, 20),
        )
        await _add_request(
            session,
            employee_id=approved_cross_acc.employee_id,
            planning_year=2026,
            req_status=VacationRequestStatus.APPROVED,
            start_date=date(2026, 12, 28),
            end_date=date(2027, 1, 5),
        )
        await session.commit()

    # Пропускаемые (skipped_count): без УЗ, с неактивной УЗ, с недавним campaign_reminder по ЭТОЙ кампании
    _, inactive_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True, is_active=False)
    _ = inactive_acc
    _, recent_same_campaign_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)

    # НЕ пропускаются: deadline_approaching, старый (>24ч) reminder по этой кампании, недавний reminder по другой кампании
    _, deadline_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, old_reminder_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, other_campaign_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    expected_recipient_ids.update({deadline_acc.id, old_reminder_acc.id, other_campaign_acc.id})

    old_campaign_id = await _create_campaign(
        db_session_factory,
        responsible_account_id=admin_acc.id,
        year=2026,
        status=CampaignStatus.DONE,
    )
    campaign_id = await _create_campaign(db_session_factory, responsible_account_id=admin_acc.id, year=2027)

    now = datetime.now(UTC)
    async with db_session_factory() as session:
        session.add(
            Employee(
                last_name="Безакаунтный",
                first_name="Пётр",
                email="no-account@company.ru",
                is_active=True,
            )
        )
        session.add_all(
            [
                WorkflowNotification(
                    recipient_account_id=recent_same_campaign_acc.id,
                    type=WorkflowNotificationType.CAMPAIGN_REMINDER,
                    title="Напоминание",
                    text="Уже отправлено",
                    link="/dashboard",
                    dedup_key=f"campaign_reminder:{campaign_id}:999",
                    created_at=now - timedelta(hours=23),
                ),
                WorkflowNotification(
                    recipient_account_id=deadline_acc.id,
                    type=WorkflowNotificationType.DEADLINE_APPROACHING,
                    title="Дедлайн",
                    text="Скоро дедлайн",
                    link="/dashboard",
                    dedup_key=f"deadline:{campaign_id}:intake_end",
                    created_at=now - timedelta(hours=1),
                ),
                WorkflowNotification(
                    recipient_account_id=old_reminder_acc.id,
                    type=WorkflowNotificationType.CAMPAIGN_REMINDER,
                    title="Старое напоминание",
                    text="Больше суток назад",
                    link="/dashboard",
                    dedup_key=f"campaign_reminder:{campaign_id}:1",
                    created_at=now - timedelta(hours=25),
                ),
                WorkflowNotification(
                    recipient_account_id=other_campaign_acc.id,
                    type=WorkflowNotificationType.CAMPAIGN_REMINDER,
                    title="Другая кампания",
                    text="Не должно мешать",
                    link="/dashboard",
                    dedup_key=f"campaign_reminder:{old_campaign_id}:1",
                    created_at=now - timedelta(hours=1),
                ),
            ]
        )
        await session.commit()

    resp = await client.post(f"/api/v1/campaigns/{campaign_id}/reminders", json={})
    assert resp.status_code == 200
    body = resp.json()
    assert body["reminded_count"] == len(expected_recipient_ids)
    assert body["skipped_count"] == 3

    async with db_session_factory() as session:
        event_id = (
            await session.execute(
                select(PlanningCampaignEvent.id).where(
                    PlanningCampaignEvent.campaign_id == campaign_id,
                    PlanningCampaignEvent.event_type == CampaignEventType.REMINDED,
                )
            )
        ).scalar_one()
        sent_recipient_ids = set(
            (
                await session.execute(
                    select(WorkflowNotification.recipient_account_id).where(
                        WorkflowNotification.dedup_key == f"campaign_reminder:{campaign_id}:{event_id}"
                    )
                )
            )
            .scalars()
            .all()
        )
    assert sent_recipient_ids == expected_recipient_ids


async def test_reminders_zero_recipients_returns_409_without_cooldown_or_event(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Если reminded_count == 0, возвращается 409 без обновления last_reminder_at, без события и без уведомлений."""
    _, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    assert emp_acc.employee_id is not None

    campaign_id = await _create_campaign(db_session_factory, responsible_account_id=admin_acc.id)

    async with db_session_factory() as session:
        await _add_request(
            session,
            employee_id=emp_acc.employee_id,
            planning_year=2027,
            req_status=VacationRequestStatus.PENDING,
            start_date=date(2027, 6, 1),
            end_date=date(2027, 6, 14),
        )
        session.add(
            Employee(
                last_name="Безакаунтный",
                first_name="Игорь",
                email="skip-only@company.ru",
                is_active=True,
            )
        )
        await session.commit()

    resp = await client.post(f"/api/v1/campaigns/{campaign_id}/reminders")
    assert resp.status_code == 409

    detail = (await client.get(f"/api/v1/campaigns/{campaign_id}")).json()
    assert detail["last_reminder_at"] is None
    assert detail["next_reminder_at"] is None
    assert detail["events"] == []

    async with db_session_factory() as session:
        notifs_count = len((await session.execute(select(WorkflowNotification.id))).scalars().all())
    assert notifs_count == 0


async def test_reminders_cooldown_429_and_resend_after_24h(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Повторный запрос до 24 ч возвращает 429 с next_reminder_at и Retry-After; после 24 ч создаётся новое событие."""
    _, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    campaign_id = await _create_campaign(db_session_factory, responsible_account_id=admin_acc.id)

    first_resp = await client.post(f"/api/v1/campaigns/{campaign_id}/reminders")
    assert first_resp.status_code == 200
    first_body = first_resp.json()

    second_resp = await client.post(f"/api/v1/campaigns/{campaign_id}/reminders")
    assert second_resp.status_code == 429
    second_body = second_resp.json()
    assert "detail" in second_body and second_body["detail"]
    assert second_body["next_reminder_at"] == first_body["next_reminder_at"]
    retry_after = int(second_resp.headers["retry-after"])
    assert 1 <= retry_after <= 86400

    # Сдвигаем last_reminder_at и created_at уведомления на 25 ч назад
    past_at = datetime.now(UTC) - timedelta(hours=25)
    async with db_session_factory() as session:
        await session.execute(update(PlanningCampaign).where(PlanningCampaign.id == campaign_id).values(last_reminder_at=past_at))
        await session.execute(update(WorkflowNotification).values(created_at=past_at))
        await session.commit()

    # next_reminder_at не обнуляется после истечения кулдауна
    expired_campaign = (await client.get(f"/api/v1/campaigns/{campaign_id}")).json()
    assert expired_campaign["last_reminder_at"] is not None
    assert datetime.fromisoformat(expired_campaign["next_reminder_at"]) == past_at + timedelta(hours=24)

    third_resp = await client.post(f"/api/v1/campaigns/{campaign_id}/reminders")
    assert third_resp.status_code == 200
    third_body = third_resp.json()
    assert third_body["reminded_count"] == 1
    assert third_body["skipped_count"] == 0

    async with db_session_factory() as session:
        events = (
            (
                await session.execute(
                    select(PlanningCampaignEvent)
                    .where(PlanningCampaignEvent.campaign_id == campaign_id)
                    .order_by(PlanningCampaignEvent.id.asc())
                )
            )
            .scalars()
            .all()
        )
        notifs = (
            (
                await session.execute(
                    select(WorkflowNotification)
                    .where(WorkflowNotification.recipient_account_id == emp_acc.id)
                    .order_by(WorkflowNotification.id.asc())
                )
            )
            .scalars()
            .all()
        )
    assert len(events) == 2
    assert events[0].id != events[1].id
    assert [n.dedup_key for n in notifs] == [
        f"campaign_reminder:{campaign_id}:{events[0].id}",
        f"campaign_reminder:{campaign_id}:{events[1].id}",
    ]


async def test_reminders_rbac_404_and_inactive_409(
    anon_client: AsyncClient,
    employee_client: AsyncClient,
    manager_client: AsyncClient,
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """RBAC (401/403), 404 для отсутствующей кампании и 409 для draft/done."""
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    draft_id = await _create_campaign(
        db_session_factory,
        responsible_account_id=admin_acc.id,
        year=2028,
        status=CampaignStatus.DRAFT,
    )
    done_id = await _create_campaign(
        db_session_factory,
        responsible_account_id=admin_acc.id,
        year=2026,
        status=CampaignStatus.DONE,
    )

    assert (await anon_client.post(f"/api/v1/campaigns/{draft_id}/reminders")).status_code == 401
    assert (await employee_client.post(f"/api/v1/campaigns/{draft_id}/reminders")).status_code == 403
    assert (await manager_client.post(f"/api/v1/campaigns/{draft_id}/reminders")).status_code == 403
    assert (await client.post("/api/v1/campaigns/999999/reminders")).status_code == 404
    assert (await client.post(f"/api/v1/campaigns/{draft_id}/reminders")).status_code == 409
    assert (await client.post(f"/api/v1/campaigns/{done_id}/reminders")).status_code == 409
    assert (await client.post(f"/api/v1/campaigns/{draft_id}/reminders", json={"unexpected": True})).status_code == 422


async def test_reminders_concurrent_double_request(
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Два параллельных запроса дают ровно один 200 и один 429 без дублирования события и уведомлений."""
    admin_1, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    admin_2, _ = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    _, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    campaign_id = await _create_campaign(db_session_factory, responsible_account_id=admin_acc.id)

    resp_1, resp_2 = await asyncio.gather(
        admin_1.post(f"/api/v1/campaigns/{campaign_id}/reminders"),
        admin_2.post(f"/api/v1/campaigns/{campaign_id}/reminders"),
    )
    assert sorted((resp_1.status_code, resp_2.status_code)) == [200, 429]

    async with db_session_factory() as session:
        events = (
            (await session.execute(select(PlanningCampaignEvent).where(PlanningCampaignEvent.campaign_id == campaign_id)))
            .scalars()
            .all()
        )
        notifs = (
            (await session.execute(select(WorkflowNotification).where(WorkflowNotification.recipient_account_id == emp_acc.id)))
            .scalars()
            .all()
        )
    assert len(events) == 1
    assert len(notifs) == 1


async def test_campaign_event_type_check_constraint(
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Ограничение ck_planning_campaign_events_event_type_valid отклоняет неизвестный event_type."""
    _, admin_acc = await auth_client_factory(system_role=SystemRole.ADMIN, create_employee=False)
    campaign_id = await _create_campaign(db_session_factory, responsible_account_id=admin_acc.id)

    async with db_session_factory() as session:
        with pytest.raises(IntegrityError):
            await session.execute(
                text(
                    "INSERT INTO planning_campaign_events (campaign_id, event_type, changes) "
                    "VALUES (:cid, 'invalid_event', '{}'::jsonb)"
                ),
                {"cid": campaign_id},
            )
            await session.commit()

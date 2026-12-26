from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import ResponsibilityScope, SystemRole
from src.models.planning_campaign import CampaignStatus, PlanningCampaign
from src.services import vacation_requests as vacation_requests_service
from tests.conftest import AuthClientFactory
from tests.vacation_requests_and_balances._helpers import accrue_year, create_employee, get_vacation_balance


async def _create_multi_period_pending(
    client: AsyncClient,
    employee_id: int,
    periods: list[dict[str, str]],
    *,
    submit: bool = True,
) -> dict[str, object]:
    created = await client.post(
        "/api/v1/vacation-requests",
        json={"employee_id": employee_id, "periods": periods},
    )
    assert created.status_code == 201, created.text
    data: dict[str, object] = created.json()
    if submit:
        submitted = await client.post(f"/api/v1/vacation-requests/{data['id']}/submit")
        assert submitted.status_code == 200, submitted.text
        data = submitted.json()
    return data


async def test_return_single_and_multi_period_creates_one_revision_message_and_keeps_reserve(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """POST /return переводит pending -> revision с сохранением резерва и создаёт ровно 1 сообщение (NULL при >1 периодах)."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, mgr_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        responsibility_scope=ResponsibilityScope.ALL,
        create_employee=True,
    )
    assert emp_acc.employee_id is not None
    assert mgr_acc.employee_id is not None
    await accrue_year(client, emp_acc.employee_id, 2026)

    req_single = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [
            {"start_date": "2026-06-01", "end_date": "2026-06-05"},
            {"start_date": "2026-07-01", "end_date": "2026-07-05"},
        ],
    )
    single_periods = req_single["periods"]
    assert isinstance(single_periods, list)
    p1_id = single_periods[0]["id"]
    p2_id = single_periods[1]["id"]

    assert (await get_vacation_balance(client, emp_acc.employee_id))["reserved_days"] == 10

    note_800 = "x" * 800
    ret_single = await mgr_client.post(
        f"/api/v1/vacation-requests/{req_single['id']}/return",
        json={"reason": "collision", "period_ids": [p1_id], "comment": note_800},
    )
    assert ret_single.status_code == 200, ret_single.text
    ret_data = ret_single.json()
    assert ret_data["status"] == "revision"
    assert ret_data["reviewer_id"] == mgr_acc.employee_id
    assert ret_data["periods"][0]["needs_revision"] is True
    assert ret_data["periods"][0]["revision_note"] == note_800
    assert ret_data["periods"][1]["needs_revision"] is False
    assert ret_data["periods"][1]["revision_note"] is None

    # Резерв сохранён в статусе revision
    balance_after_single = await get_vacation_balance(client, emp_acc.employee_id)
    assert balance_after_single["reserved_days"] == 10
    assert balance_after_single["available_balance"] == 18

    msgs_single = await emp_client.get(f"/api/v1/vacation-requests/{req_single['id']}/messages")
    assert msgs_single.status_code == 200, msgs_single.text
    single_list = msgs_single.json()
    assert len(single_list) == 1
    assert single_list[0]["kind"] == "revision"
    assert single_list[0]["reason"] == "collision"
    assert single_list[0]["period_id"] == p1_id
    assert single_list[0]["author_account_id"] == mgr_acc.id
    assert single_list[0]["author_role"] == "manager"
    assert single_list[0]["text"] == note_800

    # Повторный return невозможен для заявки не в pending
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{req_single['id']}/return",
            json={"reason": "collision", "period_ids": [p2_id]},
        )
    ).status_code == 409

    # Multi-period return: ровно 1 сообщение с period_id = NULL
    req_multi = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [
            {"start_date": "2026-08-01", "end_date": "2026-08-04"},
            {"start_date": "2026-09-01", "end_date": "2026-09-04"},
        ],
    )
    multi_periods = req_multi["periods"]
    assert isinstance(multi_periods, list)
    mp1_id = multi_periods[0]["id"]
    mp2_id = multi_periods[1]["id"]

    # Валидация period_ids и other
    other_employee = await create_employee(client, "Другой", "Сотрудник", "foreign_ret@company.ru")
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req_multi['id']}/return",
            json={"reason": "other", "period_ids": [mp1_id], "comment": "   "},
        )
    ).status_code == 422
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req_multi['id']}/return",
            json={"reason": "collision", "period_ids": [mp1_id, mp1_id]},
        )
    ).status_code == 422
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req_multi['id']}/return",
            json={"reason": "collision", "period_ids": [p1_id]},
        )
    ).status_code == 422
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req_multi['id']}/return",
            json={"reason": "collision", "period_ids": []},
        )
    ).status_code == 422
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req_multi['id']}/return",
            json={"reason": "collision", "period_ids": [mp1_id], "comment": "x" * 801},
        )
    ).status_code == 422
    assert (
        await emp_client.post(
            f"/api/v1/vacation-requests/{req_multi['id']}/return",
            json={"reason": "collision", "period_ids": [mp1_id]},
        )
    ).status_code == 403

    # Возврат сразу двух периодов от технического администратора — email скрыт от сотрудника
    ret_multi = await client.post(
        f"/api/v1/vacation-requests/{req_multi['id']}/return",
        json={"reason": "forbidden_dates", "period_ids": [mp1_id, mp2_id]},
    )
    assert ret_multi.status_code == 200, ret_multi.text
    ret_multi_data = ret_multi.json()
    assert ret_multi_data["status"] == "revision"
    assert all(period["needs_revision"] is True for period in ret_multi_data["periods"])

    msgs_multi_emp = await emp_client.get(f"/api/v1/vacation-requests/{req_multi['id']}/messages")
    assert msgs_multi_emp.status_code == 200
    multi_list = msgs_multi_emp.json()
    assert len(multi_list) == 1
    assert multi_list[0]["period_id"] is None
    assert multi_list[0]["kind"] == "revision"
    assert multi_list[0]["reason"] == "forbidden_dates"
    assert multi_list[0]["author_role"] == "admin"
    assert multi_list[0]["author_name"] == "Администратор системы"
    assert "test-admin@example.com" not in multi_list[0]["author_name"]

    # Чужой сотрудник не видит сообщения
    other_emp_id = other_employee["id"]
    assert isinstance(other_emp_id, int)
    other_client, _ = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        employee_id=other_emp_id,
    )
    assert (await other_client.get(f"/api/v1/vacation-requests/{req_multi['id']}/messages")).status_code == 403


async def test_revision_patch_and_resubmit_rules_and_flag_reset(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """В revision PATCH не задваивает резерв и ловит самопересечения; submit сбрасывает флаги и учитывает окна кампании."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        responsibility_scope=ResponsibilityScope.ALL,
        create_employee=True,
    )
    assert emp_acc.employee_id is not None
    # Баланс = 20, чтобы проверить отсутствие задвоения при изменении 12 -> 14 (20 - 12 = 8 < 14 при ошибке).
    assert (await client.patch(f"/api/v1/employees/{emp_acc.employee_id}", json={"annual_vacation_days": 20})).status_code == 200
    await accrue_year(client, emp_acc.employee_id, 2026)

    req = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [
            {"start_date": "2026-06-01", "end_date": "2026-06-10"},  # 10 days
            {"start_date": "2026-07-01", "end_date": "2026-07-02"},  # 2 days
        ],
    )
    req_periods = req["periods"]
    assert isinstance(req_periods, list)
    p1_id = req_periods[0]["id"]
    p2_id = req_periods[1]["id"]

    # Возвращаем оба периода на доработку
    returned = await mgr_client.post(
        f"/api/v1/vacation-requests/{req['id']}/return",
        json={"reason": "min_continuous", "period_ids": [p1_id, p2_id], "comment": "Нужно 14 дней"},
    )
    assert returned.status_code == 200

    # Самопересечение в PATCH отклоняется сразу (422)
    self_overlap = await emp_client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={
            "periods": [
                {"id": p1_id, "start_date": "2026-06-01", "end_date": "2026-06-10"},
                {"id": p2_id, "start_date": "2026-06-10", "end_date": "2026-06-15"},
            ]
        },
    )
    assert self_overlap.status_code == 422

    # Превышение баланса в PATCH отклоняется сразу (409)
    over_balance = await emp_client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={
            "periods": [
                {"id": p1_id, "start_date": "2026-06-01", "end_date": "2026-06-15"},
                {"id": p2_id, "start_date": "2026-07-01", "end_date": "2026-07-06"},
            ]
        },
    )
    assert over_balance.status_code == 409

    # Без задвоения собственного резерва: 20 total, self=12 -> расширение до 14 + 2 = 16 проходит!
    patched = await emp_client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={
            "periods": [
                {"id": p1_id, "start_date": "2026-06-01", "end_date": "2026-06-14"},  # 14 days (12 июня — праздник!)
                {"id": p2_id, "start_date": "2026-07-01", "end_date": "2026-07-02"},  # 2 days
            ]
        },
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["total_vacation_days"] == 16

    # Активная кампания с закрытым окном приёма, но открытым окном согласования, и max_periods=2.
    # Фиксируем today внутри 2026 года, чтобы тест не зависел от системной даты на стыке лет.
    today = date(2026, 6, 15)

    class _FrozenDate(date):
        @classmethod
        def today(cls) -> "_FrozenDate":
            return cls(today.year, today.month, today.day)

    monkeypatch.setattr(vacation_requests_service, "date", _FrozenDate)
    async with db_session_factory() as session:
        session.add(
            PlanningCampaign(
                year=2026,
                status=CampaignStatus.ACTIVE,
                intake_start_date=today - timedelta(days=20),
                intake_end_date=today - timedelta(days=5),
                approval_start_date=today - timedelta(days=4),
                approval_end_date=today + timedelta(days=5),
                min_continuous_days=14,
                max_periods=2,
                published_at=datetime.now(UTC),
                responsible_account_id=(await auth_client_factory(system_role=SystemRole.ADMIN, email="camp-resp@company.ru"))[
                    1
                ].id,
            )
        )
        await session.commit()

    # Новый черновик нельзя отправить после intake_end_date
    late_draft = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [{"start_date": "2026-10-01", "end_date": "2026-10-02"}],
        submit=False,
    )
    assert (await emp_client.post(f"/api/v1/vacation-requests/{late_draft['id']}/submit")).status_code == 409

    # А доработанную заявку из revision можно отправить до approval_end_date, и сама себя в max_periods она не задваивает!
    resubmitted = await emp_client.post(f"/api/v1/vacation-requests/{req['id']}/submit")
    assert resubmitted.status_code == 200, resubmitted.text
    resub_data = resubmitted.json()
    assert resub_data["status"] == "pending"
    assert all(period["needs_revision"] is False and period["revision_note"] is None for period in resub_data["periods"])

    # Если окно согласования тоже закрыто — повторная отправка из revision блокируется (409)
    returned_again = await mgr_client.post(
        f"/api/v1/vacation-requests/{req['id']}/return",
        json={"reason": "collision", "period_ids": [p1_id]},
    )
    assert returned_again.status_code == 200
    async with db_session_factory() as session:
        await session.execute(
            update(PlanningCampaign).where(PlanningCampaign.year == 2026).values(approval_end_date=today - timedelta(days=1))
        )
        await session.commit()
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req['id']}/submit")).status_code == 409

    # Отклонение из revision переводит в rejected и освобождает резерв без записи в журнал баланса
    rejected = await mgr_client.post(
        f"/api/v1/vacation-requests/{req['id']}/reject",
        json={"comment": "Отказ после доработки"},
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "rejected"
    assert (await get_vacation_balance(client, emp_acc.employee_id))["reserved_days"] == 0
    assert (await get_vacation_balance(client, emp_acc.employee_id))["available_balance"] == 20


async def test_withdraw_owner_only_and_cancel_rbac_with_admin_only_approved_refund(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """/withdraw доступен только владельцу (draft|pending|revision); /cancel: employee=403, approved -> строго admin с comment."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, _ = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        responsibility_scope=ResponsibilityScope.ALL,
        create_employee=True,
    )
    assert emp_acc.employee_id is not None
    await accrue_year(client, emp_acc.employee_id, 2026)

    # 1. withdraw из draft / pending / revision
    req_draft = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [{"start_date": "2026-04-01", "end_date": "2026-04-03"}],
        submit=False,
    )
    # Не-владельцы (manager и admin) не могут отозвать чужую заявку
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{req_draft['id']}/withdraw")).status_code == 403
    assert (await client.post(f"/api/v1/vacation-requests/{req_draft['id']}/withdraw")).status_code == 403
    w_draft = await emp_client.post(f"/api/v1/vacation-requests/{req_draft['id']}/withdraw")
    assert w_draft.status_code == 200
    assert w_draft.json()["status"] == "withdrawn"

    req_pending = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [{"start_date": "2026-05-04", "end_date": "2026-05-08"}],
    )
    assert (await get_vacation_balance(client, emp_acc.employee_id))["reserved_days"] == 5
    # Сотрудник не может вызвать /cancel
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_pending['id']}/cancel")).status_code == 403
    w_pending = await emp_client.post(
        f"/api/v1/vacation-requests/{req_pending['id']}/withdraw",
        json={"comment": "Передумал"},
    )
    assert w_pending.status_code == 200
    assert w_pending.json()["status"] == "withdrawn"
    assert (await get_vacation_balance(client, emp_acc.employee_id))["reserved_days"] == 0

    req_rev = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [{"start_date": "2026-06-01", "end_date": "2026-06-04"}],
    )
    rev_p_id = req_rev["periods"][0]["id"]  # type: ignore[index]
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{req_rev['id']}/return",
            json={"reason": "collision", "period_ids": [rev_p_id]},
        )
    ).status_code == 200
    assert (await get_vacation_balance(client, emp_acc.employee_id))["reserved_days"] == 4
    w_rev = await emp_client.post(f"/api/v1/vacation-requests/{req_rev['id']}/withdraw")
    assert w_rev.status_code == 200
    assert w_rev.json()["status"] == "withdrawn"
    assert (await get_vacation_balance(client, emp_acc.employee_id))["reserved_days"] == 0
    # Повторный отзыв из терминального статуса -> 409
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_rev['id']}/withdraw")).status_code == 409

    # 2. cancel для pending/revision разрешён manager
    req_mgr_cancel = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [{"start_date": "2026-07-01", "end_date": "2026-07-03"}],
    )
    mc = await mgr_client.post(f"/api/v1/vacation-requests/{req_mgr_cancel['id']}/cancel")
    assert mc.status_code == 200
    assert mc.json()["status"] == "cancelled"

    # 3. approved -> cancelled: строго admin и с обязательным обоснованием
    req_app = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [{"start_date": "2026-08-03", "end_date": "2026-08-07"}],
    )
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{req_app['id']}/approve")).status_code == 200
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_app['id']}/withdraw")).status_code == 409
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_app['id']}/cancel")).status_code == 403
    assert (
        await mgr_client.post(
            f"/api/v1/vacation-requests/{req_app['id']}/cancel",
            json={"comment": "Попытка руководителя"},
        )
    ).status_code == 403
    # admin без обоснования / пробелы -> 422
    assert (await client.post(f"/api/v1/vacation-requests/{req_app['id']}/cancel")).status_code == 422
    assert (await client.post(f"/api/v1/vacation-requests/{req_app['id']}/cancel", json={"comment": "   "})).status_code == 422

    admin_cancelled = await client.post(
        f"/api/v1/vacation-requests/{req_app['id']}/cancel",
        json={"comment": "Отмена по приказу"},
    )
    assert admin_cancelled.status_code == 200, admin_cancelled.text
    assert admin_cancelled.json()["status"] == "cancelled"

    refunds = (
        await client.get(
            f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/entries",
            params={"entry_type": "vacation_refund"},
        )
    ).json()["items"]
    assert len(refunds) == 1
    assert refunds[0]["vacation_request_id"] == req_app["id"]
    assert refunds[0]["days_delta"] == 5
    assert refunds[0]["comment"] == "Отмена по приказу"


async def test_messages_on_delete_set_null_limits_and_manager_own_draft(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """ON DELETE SET NULL при удалении периода через PATCH, лимит 800, manager видит/редактирует только свой draft."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, mgr_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        responsibility_scope=ResponsibilityScope.ALL,
        create_employee=True,
    )
    assert emp_acc.employee_id is not None
    assert mgr_acc.employee_id is not None
    await accrue_year(client, emp_acc.employee_id, 2026)
    await accrue_year(client, mgr_acc.employee_id, 2026)

    # Чужой draft скрыт от manager (в списке, карточке, сообщениях, cancel)
    emp_draft = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [
            {"start_date": "2026-06-01", "end_date": "2026-06-05"},
            {"start_date": "2026-07-01", "end_date": "2026-07-05"},
        ],
        submit=False,
    )
    emp_p1_id = emp_draft["periods"][0]["id"]  # type: ignore[index]
    emp_p2_id = emp_draft["periods"][1]["id"]  # type: ignore[index]

    assert (await mgr_client.get(f"/api/v1/vacation-requests/{emp_draft['id']}")).status_code == 403
    assert (await mgr_client.get(f"/api/v1/vacation-requests/{emp_draft['id']}/messages")).status_code == 403
    assert (
        await mgr_client.post(f"/api/v1/vacation-requests/{emp_draft['id']}/messages", json={"text": "Нет доступа"})
    ).status_code == 403
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{emp_draft['id']}/cancel")).status_code == 403

    # Сообщения владельца с проверкой 800 символов, чужого period_id и kind='revision'
    assert (
        await emp_client.post(f"/api/v1/vacation-requests/{emp_draft['id']}/messages", json={"text": "   "})
    ).status_code == 422
    assert (
        await emp_client.post(f"/api/v1/vacation-requests/{emp_draft['id']}/messages", json={"text": "a" * 801})
    ).status_code == 422
    assert (
        await emp_client.post(
            f"/api/v1/vacation-requests/{emp_draft['id']}/messages",
            json={"text": "Нет", "kind": "revision"},
        )
    ).status_code == 422

    ok_msg = await emp_client.post(
        f"/api/v1/vacation-requests/{emp_draft['id']}/messages",
        json={"text": "b" * 800, "period_id": emp_p2_id, "kind": "comment"},
    )
    assert ok_msg.status_code == 201, ok_msg.text
    assert ok_msg.json()["period_id"] == emp_p2_id
    assert ok_msg.json()["kind"] == "comment"

    # Удаление периода p2 через PATCH сохраняет сообщение с period_id = NULL (ON DELETE SET NULL)
    trimmed = await emp_client.patch(
        f"/api/v1/vacation-requests/{emp_draft['id']}",
        json={"periods": [{"id": emp_p1_id, "start_date": "2026-06-01", "end_date": "2026-06-05"}]},
    )
    assert trimmed.status_code == 200
    after_msgs = (await emp_client.get(f"/api/v1/vacation-requests/{emp_draft['id']}/messages")).json()
    assert len(after_msgs) == 1
    assert after_msgs[0]["period_id"] is None
    assert after_msgs[0]["text"] == "b" * 800

    # Собственный draft руководителя: доступен ему на list/get/patch/messages/submit/withdraw/delete
    mgr_draft = await _create_multi_period_pending(
        mgr_client,
        mgr_acc.employee_id,
        [{"start_date": "2026-08-03", "end_date": "2026-08-07"}],
        submit=False,
    )
    mgr_list = (await mgr_client.get("/api/v1/vacation-requests")).json()["items"]
    mgr_list_ids = {item["id"] for item in mgr_list}
    assert mgr_draft["id"] in mgr_list_ids
    assert emp_draft["id"] not in mgr_list_ids

    assert (await mgr_client.get(f"/api/v1/vacation-requests/{mgr_draft['id']}")).status_code == 200
    assert (
        await mgr_client.patch(f"/api/v1/vacation-requests/{mgr_draft['id']}", json={"comment": "Мой черновик"})
    ).status_code == 200
    assert (
        await mgr_client.post(f"/api/v1/vacation-requests/{mgr_draft['id']}/messages", json={"text": "Заметка"})
    ).status_code == 201
    assert (await mgr_client.get(f"/api/v1/vacation-requests/{mgr_draft['id']}/messages")).status_code == 200

    # Проверка чужого period_id в POST /messages
    mgr_p_id = mgr_draft["periods"][0]["id"]  # type: ignore[index]
    assert (
        await emp_client.post(
            f"/api/v1/vacation-requests/{emp_draft['id']}/messages",
            json={"text": "Чужой период", "period_id": mgr_p_id},
        )
    ).status_code == 422

    # Удаление собственного черновика руководителем работает, как и submit -> withdraw
    mgr_draft_2 = await _create_multi_period_pending(
        mgr_client,
        mgr_acc.employee_id,
        [{"start_date": "2026-09-01", "end_date": "2026-09-03"}],
        submit=False,
    )
    assert (await mgr_client.delete(f"/api/v1/vacation-requests/{mgr_draft_2['id']}")).status_code == 204
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{mgr_draft['id']}/submit")).status_code == 200
    assert (await mgr_client.post(f"/api/v1/vacation-requests/{mgr_draft['id']}/withdraw")).status_code == 200


async def test_return_approved_request_refunds_days_moves_to_revision_and_allows_reapprove(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Запрос изменения по approved-заявке возвращает её в revision с vacation_refund и позволяет согласовать повторно."""
    emp_client, emp_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, mgr_acc = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        responsibility_scope=ResponsibilityScope.ALL,
        create_employee=True,
    )
    assert emp_acc.employee_id is not None
    assert mgr_acc.employee_id is not None
    await accrue_year(client, emp_acc.employee_id, 2026)

    req = await _create_multi_period_pending(
        emp_client,
        emp_acc.employee_id,
        [{"start_date": "2026-06-01", "end_date": "2026-06-05"}],
    )
    req_id_raw = req["id"]
    assert isinstance(req_id_raw, int)
    req_id = req_id_raw
    periods_raw = req["periods"]
    assert isinstance(periods_raw, list)
    first_period = periods_raw[0]
    assert isinstance(first_period, dict)
    period_id_raw = first_period["id"]
    assert isinstance(period_id_raw, int)
    period_id = period_id_raw

    approved = await mgr_client.post(f"/api/v1/vacation-requests/{req_id}/approve")
    assert approved.status_code == 200, approved.text
    balance_approved = await get_vacation_balance(client, emp_acc.employee_id)
    assert balance_approved["reserved_days"] == 0
    assert balance_approved["used_days"] == 5
    assert balance_approved["total_balance"] == 23

    comment = "Просим изменить период отпуска из-за коллизии"
    returned = await mgr_client.post(
        f"/api/v1/vacation-requests/{req_id}/return",
        json={"reason": "collision", "period_ids": [period_id], "comment": comment},
    )
    assert returned.status_code == 200, returned.text
    returned_data = returned.json()
    assert returned_data["status"] == "revision"
    assert returned_data["reviewer_id"] == mgr_acc.employee_id
    assert returned_data["decision_comment"] == comment
    assert returned_data["periods"][0]["needs_revision"] is True
    assert returned_data["periods"][0]["revision_note"] == comment

    balance_revision = await get_vacation_balance(client, emp_acc.employee_id)
    assert balance_revision["total_balance"] == 28
    assert balance_revision["reserved_days"] == 5
    assert balance_revision["available_balance"] == 23
    assert balance_revision["used_days"] == 0

    refunds = (
        await client.get(
            f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/entries",
            params={"entry_type": "vacation_refund"},
        )
    ).json()["items"]
    assert len(refunds) == 1
    assert refunds[0]["vacation_request_id"] == req_id
    assert refunds[0]["days_delta"] == 5
    assert refunds[0]["created_by_employee_id"] == mgr_acc.employee_id

    messages = (await emp_client.get(f"/api/v1/vacation-requests/{req_id}/messages")).json()
    assert len(messages) == 1
    assert messages[0]["kind"] == "revision"
    assert messages[0]["reason"] == "collision"
    assert messages[0]["period_id"] == period_id
    assert messages[0]["text"] == comment

    history = (await emp_client.get(f"/api/v1/vacation-requests/{req_id}/history")).json()
    returned_event = next(item for item in history if item["event_type"] == "returned")
    assert returned_event["payload"]["from_status"] == "approved"
    assert returned_event["payload"]["to_status"] == "revision"
    assert returned_event["payload"]["approval_cancelled"] is True
    assert returned_event["payload"]["refunded_vacation_days"] == 5

    feed = (await emp_client.get("/api/v1/notifications/feed")).json()["items"]
    assert any(item["type"] == "request_returned" and item["text"] == comment for item in feed)

    resubmitted = await emp_client.post(f"/api/v1/vacation-requests/{req_id}/submit")
    assert resubmitted.status_code == 200, resubmitted.text
    reapproved = await mgr_client.post(f"/api/v1/vacation-requests/{req_id}/approve")
    assert reapproved.status_code == 200, reapproved.text
    assert reapproved.json()["status"] == "approved"

    entries = (await client.get(f"/api/v1/employees/{emp_acc.employee_id}/vacation-balance/entries")).json()["items"]
    deduction_entries = [item for item in entries if item["entry_type"] == "vacation_deduction"]
    refund_entries = [item for item in entries if item["entry_type"] == "vacation_refund"]
    assert len(deduction_entries) == 2
    assert len(refund_entries) == 1
    balance_final = await get_vacation_balance(client, emp_acc.employee_id)
    assert balance_final["reserved_days"] == 0
    assert balance_final["used_days"] == 5
    assert balance_final["available_balance"] == 23

from typing import Any

from httpx import AsyncClient

from src.models.account import ResponsibilityScope, SystemRole
from tests.audit_protocol._helpers import (
    create_draft_request,
    create_employee,
    create_group,
    create_role,
    seed_balance,
)
from tests.conftest import AuthClientFactory


async def test_request_history_records_full_return_resubmit_force_approve_and_cancel_flow(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    emp_client, emp_account = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        create_employee=True,
    )
    assert emp_account.employee_id is not None
    emp_id = emp_account.employee_id
    await seed_balance(client, employee_id=emp_id, vacation_days=40)

    colleague_id = await create_employee(client, last_name="Петров", first_name="Пётр", email="petrov-audit@company.ru")
    await seed_balance(client, employee_id=colleague_id, vacation_days=28)
    role_id = await create_role(client, name="Разработчик")
    group_id = await create_group(client, name="Команда Аудит")
    assert (
        await client.put(f"/api/v1/control-groups/{group_id}/members/{emp_id}/roles", json={"role_ids": [role_id]})
    ).status_code == 200
    assert (
        await client.put(f"/api/v1/control-groups/{group_id}/members/{colleague_id}/roles", json={"role_ids": [role_id]})
    ).status_code == 200

    mgr_client, mgr_account = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[group_id],
    )

    # Утверждённый отпуск коллеги для воспроизведения подтверждённой коллизии при force-approve.
    colleague_req = await create_draft_request(
        client,
        employee_id=colleague_id,
        periods=[{"start_date": "2027-07-05", "end_date": "2027-07-11"}],
    )
    assert (await client.post(f"/api/v1/vacation-requests/{colleague_req['id']}/submit")).status_code == 200
    assert (await client.post(f"/api/v1/vacation-requests/{colleague_req['id']}/approve")).status_code == 200

    # 1. created (draft)
    created = await create_draft_request(
        emp_client,
        employee_id=emp_id,
        periods=[
            {"start_date": "2027-07-05", "end_date": "2027-07-11"},
            {"start_date": "2027-08-02", "end_date": "2027-08-08"},
        ],
        comment="Исходный черновик",
    )
    request_id = int(created["id"])
    periods_data: list[dict[str, Any]] = list(created["periods"])
    p1_id = int(periods_data[0]["id"])
    p2_id = int(periods_data[1]["id"])

    # 2. period_changed (draft -> is_draft_event=True)
    patch_draft = await emp_client.patch(
        f"/api/v1/vacation-requests/{request_id}",
        json={
            "periods": [
                {"id": p1_id, "start_date": "2027-07-05", "end_date": "2027-07-12"},
                {"id": p2_id, "start_date": "2027-08-02", "end_date": "2027-08-08"},
            ]
        },
    )
    assert patch_draft.status_code == 200, patch_draft.text

    # manager не видит чужой draft-запрос.
    assert (await mgr_client.get(f"/api/v1/vacation-requests/{request_id}/history")).status_code == 403

    # 3. submitted (draft -> pending)
    assert (await emp_client.post(f"/api/v1/vacation-requests/{request_id}/submit")).status_code == 200

    # 4. message & 5. comment
    msg_resp = await emp_client.post(
        f"/api/v1/vacation-requests/{request_id}/messages",
        json={"text": "Прошу рассмотреть пораньше", "kind": "message"},
    )
    assert msg_resp.status_code == 201, msg_resp.text
    comment_resp = await mgr_client.post(
        f"/api/v1/vacation-requests/{request_id}/messages",
        json={"text": "Проверил пересечение с коллегой", "kind": "comment", "period_id": p1_id},
    )
    assert comment_resp.status_code == 201, comment_resp.text

    # 6. returned с несколькими period_ids
    return_resp = await mgr_client.post(
        f"/api/v1/vacation-requests/{request_id}/return",
        json={"reason": "collision", "period_ids": [p1_id, p2_id], "comment": "Сдвиньте даты"},
    )
    assert return_resp.status_code == 200, return_resp.text

    # 7. period_changed (revision -> is_draft_event=False)
    patch_rev = await emp_client.patch(
        f"/api/v1/vacation-requests/{request_id}",
        json={
            "periods": [
                {"id": p1_id, "start_date": "2027-07-05", "end_date": "2027-07-11"},
                {"id": p2_id, "start_date": "2027-08-03", "end_date": "2027-08-09"},
            ]
        },
    )
    assert patch_rev.status_code == 200, patch_rev.text

    # 8. resubmitted (revision -> pending)
    assert (await emp_client.post(f"/api/v1/vacation-requests/{request_id}/submit")).status_code == 200

    # 9. approved_with_reason (force=True)
    approve_resp = await mgr_client.post(
        f"/api/v1/vacation-requests/{request_id}/approve",
        json={"force": True, "comment": "Согласовано под ответственность руководителя"},
    )
    assert approve_resp.status_code == 200, approve_resp.text

    # 10. approval_cancelled (admin only)
    cancel_resp = await client.post(
        f"/api/v1/vacation-requests/{request_id}/cancel",
        json={"comment": "Отмена по производственной необходимости"},
    )
    assert cancel_resp.status_code == 200, cancel_resp.text

    # Владелец и admin видят все события включая is_draft_event=True.
    owner_hist = await emp_client.get(f"/api/v1/vacation-requests/{request_id}/history")
    assert owner_hist.status_code == 200, owner_hist.text
    owner_events = owner_hist.json()
    owner_types = [item["event_type"] for item in owner_events]
    assert owner_types == [
        "approval_cancelled",
        "approved_with_reason",
        "resubmitted",
        "period_changed",
        "returned",
        "comment",
        "message",
        "submitted",
        "period_changed",
        "created",
    ]
    assert owner_events[-1]["is_draft_event"] is True
    assert owner_events[-2]["is_draft_event"] is True
    # Проверка приватности email технического администратора для не-админа.
    assert owner_events[0]["actor_display_name"] == "Администратор системы"

    returned_event = next(item for item in owner_events if item["event_type"] == "returned")
    assert returned_event["payload"]["period_ids"] == [p1_id, p2_id]
    assert returned_event["actor_account_id"] == mgr_account.id

    admin_hist = await client.get(f"/api/v1/vacation-requests/{request_id}/history")
    assert admin_hist.status_code == 200
    assert admin_hist.json()[0]["actor_display_name"] == "test-admin@example.com"
    assert len(admin_hist.json()) == len(owner_events)

    # Руководитель НЕ видит события с is_draft_event=True.
    mgr_hist = await mgr_client.get(f"/api/v1/vacation-requests/{request_id}/history")
    assert mgr_hist.status_code == 200, mgr_hist.text
    mgr_events = mgr_hist.json()
    assert all(item["is_draft_event"] is False for item in mgr_events)
    assert [item["event_type"] for item in mgr_events] == [
        "approval_cancelled",
        "approved_with_reason",
        "resubmitted",
        "period_changed",
        "returned",
        "comment",
        "message",
        "submitted",
    ]


async def test_request_history_records_approved_rejected_withdrawn_cancelled_and_auto_cancel(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    emp_client, emp_account = await auth_client_factory(
        system_role=SystemRole.EMPLOYEE,
        create_employee=True,
    )
    assert emp_account.employee_id is not None
    emp_id = emp_account.employee_id
    await seed_balance(client, employee_id=emp_id, vacation_days=40)

    # approved (force=False)
    r_approve = await create_draft_request(
        emp_client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-03-01", "end_date": "2027-03-05"}],
    )
    assert (await emp_client.post(f"/api/v1/vacation-requests/{r_approve['id']}/submit")).status_code == 200
    assert (await client.post(f"/api/v1/vacation-requests/{r_approve['id']}/approve")).status_code == 200
    hist_approve = (await client.get(f"/api/v1/vacation-requests/{r_approve['id']}/history")).json()
    assert [item["event_type"] for item in hist_approve] == ["approved", "submitted", "created"]

    # rejected
    r_reject = await create_draft_request(
        emp_client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-04-01", "end_date": "2027-04-05"}],
    )
    assert (await emp_client.post(f"/api/v1/vacation-requests/{r_reject['id']}/submit")).status_code == 200
    assert (
        await client.post(f"/api/v1/vacation-requests/{r_reject['id']}/reject", json={"comment": "Нет ресурса"})
    ).status_code == 200
    hist_reject = (await client.get(f"/api/v1/vacation-requests/{r_reject['id']}/history")).json()
    assert [item["event_type"] for item in hist_reject] == ["rejected", "submitted", "created"]
    assert hist_reject[0]["comment"] == "Нет ресурса"

    # withdrawn from draft (is_draft_event=True) and from pending (is_draft_event=False)
    r_withdraw_draft = await create_draft_request(
        emp_client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-05-03", "end_date": "2027-05-07"}],
    )
    assert (await emp_client.post(f"/api/v1/vacation-requests/{r_withdraw_draft['id']}/withdraw")).status_code == 200
    hist_wd = (await emp_client.get(f"/api/v1/vacation-requests/{r_withdraw_draft['id']}/history")).json()
    assert hist_wd[0]["event_type"] == "withdrawn"
    assert hist_wd[0]["is_draft_event"] is True

    r_withdraw_pending = await create_draft_request(
        emp_client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-06-01", "end_date": "2027-06-05"}],
    )
    assert (await emp_client.post(f"/api/v1/vacation-requests/{r_withdraw_pending['id']}/submit")).status_code == 200
    assert (await emp_client.post(f"/api/v1/vacation-requests/{r_withdraw_pending['id']}/withdraw")).status_code == 200
    hist_wp = (await emp_client.get(f"/api/v1/vacation-requests/{r_withdraw_pending['id']}/history")).json()
    assert hist_wp[0]["event_type"] == "withdrawn"
    assert hist_wp[0]["is_draft_event"] is False

    # cancelled from draft (is_draft_event=True) and auto-cancelled on employee archive
    r_cancel_draft = await create_draft_request(
        client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-09-01", "end_date": "2027-09-05"}],
    )
    assert (await client.post(f"/api/v1/vacation-requests/{r_cancel_draft['id']}/cancel")).status_code == 200
    hist_cd = (await client.get(f"/api/v1/vacation-requests/{r_cancel_draft['id']}/history")).json()
    assert hist_cd[0]["event_type"] == "cancelled"
    assert hist_cd[0]["is_draft_event"] is True

    r_auto_draft = await create_draft_request(
        client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-10-04", "end_date": "2027-10-08"}],
    )
    r_auto_pending = await create_draft_request(
        client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-11-01", "end_date": "2027-11-05"}],
    )
    assert (await client.post(f"/api/v1/vacation-requests/{r_auto_pending['id']}/submit")).status_code == 200
    assert (await client.delete(f"/api/v1/employees/{emp_id}")).status_code == 204

    hist_ad = (await client.get(f"/api/v1/vacation-requests/{r_auto_draft['id']}/history")).json()
    assert hist_ad[0]["event_type"] == "cancelled"
    assert hist_ad[0]["is_draft_event"] is True
    assert hist_ad[0]["payload"]["auto_cancelled"] is True

    hist_ap = (await client.get(f"/api/v1/vacation-requests/{r_auto_pending['id']}/history")).json()
    assert hist_ap[0]["event_type"] == "cancelled"
    assert hist_ap[0]["is_draft_event"] is False
    assert hist_ap[0]["payload"]["auto_cancelled"] is True


async def test_request_history_access_control(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    emp1_client, emp1 = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    emp2_client, _ = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_empty_client, mgr_empty = await auth_client_factory(
        system_role=SystemRole.MANAGER,
        create_employee=True,
        responsibility_scope=ResponsibilityScope.GROUPS,
        scope_group_ids=[],
    )
    assert emp1.employee_id is not None
    assert mgr_empty.employee_id is not None
    await seed_balance(client, employee_id=emp1.employee_id, vacation_days=28)

    r1 = await create_draft_request(
        emp1_client,
        employee_id=emp1.employee_id,
        periods=[{"start_date": "2027-07-05", "end_date": "2027-07-09"}],
    )
    assert (await emp1_client.post(f"/api/v1/vacation-requests/{r1['id']}/submit")).status_code == 200
    assert (await emp2_client.get(f"/api/v1/vacation-requests/{r1['id']}/history")).status_code == 403
    assert (await mgr_empty_client.get(f"/api/v1/vacation-requests/{r1['id']}/history")).status_code == 403
    assert (await client.get("/api/v1/vacation-requests/999999/history")).status_code == 404

    # Руководитель видит собственные draft-события (заявку создаёт admin, т.к. manager вне групп).
    own_mgr_req = await create_draft_request(
        client,
        employee_id=mgr_empty.employee_id,
        periods=[{"start_date": "2027-07-12", "end_date": "2027-07-16"}],
    )
    own_mgr_hist = await mgr_empty_client.get(f"/api/v1/vacation-requests/{own_mgr_req['id']}/history")
    assert own_mgr_hist.status_code == 200
    assert [item["event_type"] for item in own_mgr_hist.json()] == ["created"]
    assert own_mgr_hist.json()[0]["is_draft_event"] is True


async def test_request_history_records_clearing_comment_to_none(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """Очистка comment (значение -> None) записывает событие 'comment' в draft и revision."""
    emp_client, emp_account = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    assert emp_account.employee_id is not None
    emp_id = emp_account.employee_id
    await seed_balance(client, employee_id=emp_id, vacation_days=28)

    created = await create_draft_request(
        emp_client,
        employee_id=emp_id,
        periods=[{"start_date": "2027-07-05", "end_date": "2027-07-11"}],
        comment="Исходный комментарий",
    )
    req_id = int(created["id"])
    period_id = int(created["periods"][0]["id"])

    # Очистка комментария в черновике -> comment-событие с is_draft_event=True
    clear_draft = await emp_client.patch(f"/api/v1/vacation-requests/{req_id}", json={"comment": None})
    assert clear_draft.status_code == 200, clear_draft.text
    assert clear_draft.json()["comment"] is None

    # Добавляем комментарий, отправляем, возвращаем на доработку, очищаем комментарий -> is_draft_event=False
    set_comment = await emp_client.patch(f"/api/v1/vacation-requests/{req_id}", json={"comment": "Комментарий к заявке"})
    assert set_comment.status_code == 200
    assert (await emp_client.post(f"/api/v1/vacation-requests/{req_id}/submit")).status_code == 200
    assert (
        await client.post(
            f"/api/v1/vacation-requests/{req_id}/return",
            json={"reason": "other", "period_ids": [period_id], "comment": "Поправьте"},
        )
    ).status_code == 200

    clear_rev = await emp_client.patch(f"/api/v1/vacation-requests/{req_id}", json={"comment": None})
    assert clear_rev.status_code == 200, clear_rev.text
    assert clear_rev.json()["comment"] is None

    hist = (await emp_client.get(f"/api/v1/vacation-requests/{req_id}/history")).json()
    comment_events = [item for item in hist if item["event_type"] == "comment"]
    assert len(comment_events) == 3

    rev_clear_event = comment_events[0]
    assert rev_clear_event["is_draft_event"] is False
    assert rev_clear_event["comment"] is None
    assert rev_clear_event["payload"] == {"field": "comment", "old": "Комментарий к заявке", "new": None}

    draft_clear_event = comment_events[2]
    assert draft_clear_event["is_draft_event"] is True
    assert draft_clear_event["comment"] is None
    assert draft_clear_event["payload"] == {"field": "comment", "old": "Исходный комментарий", "new": None}

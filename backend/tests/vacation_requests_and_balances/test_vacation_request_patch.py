import asyncio

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import SystemRole
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from tests.conftest import AuthClientFactory
from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    add_holiday_day,
    approve_vacation_request,
    cancel_vacation_request,
    create_employee,
    create_vacation_request,
    get_vacation_balance,
    get_vacation_request,
    reject_vacation_request,
)


async def test_patch_draft_upsert_diff_preserves_existing_period_id(client: AsyncClient) -> None:
    """PATCH черновика выполняет upsert/diff по period.id, сохраняя id изменённого периода и удаляя опущенные."""
    employee = await create_employee(client, "Петров", "Иван", "petrov_upsert@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    created_resp = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": employee["id"],
            "periods": [
                {"start_date": "2026-06-01", "end_date": "2026-06-07"},
                {"start_date": "2026-08-03", "end_date": "2026-08-09"},
            ],
            "comment": "Исходный",
        },
    )
    assert created_resp.status_code == 201, created_resp.text
    created = created_resp.json()
    p1_id = created["periods"][0]["id"]
    p2_id = created["periods"][1]["id"]

    # Обновляем p1 на месте, удаляем p2 (не передаём), добавляем новый период без id
    patch_resp = await client.patch(
        f"/api/v1/vacation-requests/{created['id']}",
        json={
            "periods": [
                {"id": p1_id, "start_date": "2026-06-02", "end_date": "2026-06-08"},
                {"start_date": "2026-10-05", "end_date": "2026-10-18"},
            ],
            "comment": "  Обновлённый  ",
        },
    )
    assert patch_resp.status_code == 200, patch_resp.text
    patched = patch_resp.json()
    assert patched["comment"] == "Обновлённый"
    assert patched["total_vacation_days"] == 21
    assert len(patched["periods"]) == 2
    assert patched["periods"][0]["id"] == p1_id
    assert patched["periods"][0]["start_date"] == "2026-06-02"
    assert patched["periods"][1]["id"] != p2_id
    assert patched["periods"][1]["start_date"] == "2026-10-05"


async def test_patch_validation_rejects_duplicate_ids_foreign_ids_empty_and_overlaps(client: AsyncClient) -> None:
    """PATCH отклоняет дублирующиеся/чужие id, пустой/null periods[], самопересечения и длинный comment (422)."""
    employee = await create_employee(client, "Петров", "Иван", "petrov_val@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    req_a = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-07", submit=False)
    req_b = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-07", submit=False)
    pa_id = req_a["periods"][0]["id"]  # type: ignore[index]
    pb_id = req_b["periods"][0]["id"]  # type: ignore[index]

    bad_payloads: tuple[dict[str, object], ...] = (
        {"periods": None},
        {"periods": []},
        {
            "periods": [
                {"id": pa_id, "start_date": "2026-06-01", "end_date": "2026-06-07"},
                {"id": pa_id, "start_date": "2026-08-01", "end_date": "2026-08-07"},
            ]
        },
        {"periods": [{"id": pb_id, "start_date": "2026-06-01", "end_date": "2026-06-07"}]},
        {
            "periods": [
                {"start_date": "2026-06-01", "end_date": "2026-06-07"},
                {"start_date": "2026-06-07", "end_date": "2026-06-10"},
            ]
        },
        {
            "periods": [
                {"start_date": "2026-06-01", "end_date": "2026-06-07"},
                {"start_date": "2027-01-01", "end_date": "2027-01-07"},
            ]
        },
        {"comment": "x" * 801},
    )
    for bad_payload in bad_payloads:
        resp = await client.patch(f"/api/v1/vacation-requests/{req_a['id']}", json=bad_payload)
        assert resp.status_code == 422, f"Expected 422 for {bad_payload!r}, got {resp.status_code}: {resp.text}"


async def test_patch_rejects_pending_and_terminal_statuses(client: AsyncClient) -> None:
    """PATCH запрещён для pending, approved, rejected и cancelled (409 Conflict)."""
    employee = await create_employee(client, "Петров", "Иван", "petrov_stat@company.ru", annual_vacation_days=28)
    await accrue_year(client, employee["id"], 2026)

    pending_req = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-05")
    assert (await client.patch(f"/api/v1/vacation-requests/{pending_req['id']}", json={"comment": "Нет"})).status_code == 409

    approved_req = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-05")
    await approve_vacation_request(client, approved_req["id"])
    assert (await client.patch(f"/api/v1/vacation-requests/{approved_req['id']}", json={"comment": "Нет"})).status_code == 409

    rejected_req = await create_vacation_request(client, employee["id"], "2026-08-01", "2026-08-05")
    await reject_vacation_request(client, rejected_req["id"])
    assert (await client.patch(f"/api/v1/vacation-requests/{rejected_req['id']}", json={"comment": "Нет"})).status_code == 409

    cancelled_req = await create_vacation_request(client, employee["id"], "2026-09-01", "2026-09-05")
    await cancel_vacation_request(client, cancelled_req["id"])
    assert (await client.patch(f"/api/v1/vacation-requests/{cancelled_req['id']}", json={"comment": "Нет"})).status_code == 409


async def test_delete_draft_permissions_and_non_draft_rejection(
    client: AsyncClient,
    auth_client_factory: AuthClientFactory,
) -> None:
    """DELETE удаляет только draft (владелец и admin -> 204, manager -> 403, чужой employee -> 403, non-draft -> 409)."""
    emp1_client, emp1_acc = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    emp2_client, _ = await auth_client_factory(system_role=SystemRole.EMPLOYEE, create_employee=True)
    mgr_client, _ = await auth_client_factory(system_role=SystemRole.MANAGER, create_employee=True)
    assert emp1_acc.employee_id is not None
    await accrue_year(client, emp1_acc.employee_id, 2026)

    draft = await create_vacation_request(emp1_client, emp1_acc.employee_id, "2026-07-01", "2026-07-05", submit=False)
    assert (await emp2_client.delete(f"/api/v1/vacation-requests/{draft['id']}")).status_code == 403
    assert (await mgr_client.delete(f"/api/v1/vacation-requests/{draft['id']}")).status_code == 403
    assert (await emp1_client.delete(f"/api/v1/vacation-requests/{draft['id']}")).status_code == 204
    assert (await emp1_client.get(f"/api/v1/vacation-requests/{draft['id']}")).status_code == 404

    admin_draft = await create_vacation_request(client, emp1_acc.employee_id, "2026-08-01", "2026-08-05", submit=False)
    assert (await client.delete(f"/api/v1/vacation-requests/{admin_draft['id']}")).status_code == 204

    pending = await create_vacation_request(emp1_client, emp1_acc.employee_id, "2026-09-01", "2026-09-05")
    assert (await emp1_client.delete(f"/api/v1/vacation-requests/{pending['id']}")).status_code == 409
    assert (await client.delete(f"/api/v1/vacation-requests/{pending['id']}")).status_code == 409


async def test_revision_reserve_balance_overlap_and_submit_resets_flags(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """В статусе revision удерживается резерв, PATCH проверяет баланс/пересечения без задвоения, submit сбрасывает замечания."""
    employee = await create_employee(client, "Федоров", "Илья", "fedorov_rev@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)

    req_rev = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-10")  # 10 дн.
    req_other = await create_vacation_request(client, employee["id"], "2026-08-03", "2026-08-05")  # 3 дн.
    period_id = req_rev["periods"][0]["id"]  # type: ignore[index]

    # Переводим заявку в revision с замечанием на периоде
    async with db_session_factory() as session:
        await session.execute(
            update(VacationRequest).where(VacationRequest.id == req_rev["id"]).values(status=VacationRequestStatus.REVISION)
        )
        await session.execute(
            update(VacationRequestPeriod)
            .where(VacationRequestPeriod.id == period_id)
            .values(needs_revision=True, revision_note="Сдвиньте даты")
        )
        await session.commit()

    # Резерв продолжает удерживаться (10 + 3 = 13, доступно 1)
    assert (await get_vacation_balance(client, employee["id"]))["reserved_days"] == 13
    assert (await get_vacation_balance(client, employee["id"]))["available_balance"] == 1

    # Расширение до 11 дн. (11 + 3 = 14) проходит без задвоения собственного резерва!
    ok_extend = await client.patch(
        f"/api/v1/vacation-requests/{req_rev['id']}",
        json={"periods": [{"id": period_id, "start_date": "2026-07-01", "end_date": "2026-07-11"}]},
    )
    assert ok_extend.status_code == 200, ok_extend.text
    assert ok_extend.json()["total_vacation_days"] == 11
    assert ok_extend.json()["periods"][0]["needs_revision"] is True
    assert (await get_vacation_balance(client, employee["id"]))["available_balance"] == 0

    # Расширение до 12 дн. (12 + 3 = 15 > 14) -> 409 immediately in PATCH
    over_extend = await client.patch(
        f"/api/v1/vacation-requests/{req_rev['id']}",
        json={"periods": [{"id": period_id, "start_date": "2026-07-01", "end_date": "2026-07-12"}]},
    )
    assert over_extend.status_code == 409

    # Пересечение с другой активной заявкой -> 409 immediately in PATCH
    overlap_patch = await client.patch(
        f"/api/v1/vacation-requests/{req_rev['id']}",
        json={"periods": [{"id": period_id, "start_date": req_other["periods"][0]["start_date"], "end_date": "2026-08-06"}]},  # type: ignore[index]
    )
    assert overlap_patch.status_code == 409

    # Повторный submit переводит в pending и сбрасывает needs_revision/revision_note
    resubmit = await client.post(f"/api/v1/vacation-requests/{req_rev['id']}/submit")
    assert resubmit.status_code == 200, resubmit.text
    resub_body = resubmit.json()
    assert resub_body["status"] == "pending"
    assert resub_body["periods"][0]["needs_revision"] is False
    assert resub_body["periods"][0]["revision_note"] is None


async def test_patch_draft_allows_holiday_change_and_rejects_holiday_only(client: AsyncClient) -> None:
    """PATCH черновика пересчитывает праздники и отклоняет период с vacation_days = 0 (422)."""
    await add_holiday_day(client, "2026-05-01", title="Праздник Весны и Труда")
    employee = await create_employee(client, "Сидорова", "Елена", "sidorova_patch@company.ru", annual_vacation_days=14)
    await accrue_year(client, employee["id"], 2026)

    draft = await create_vacation_request(client, employee["id"], "2026-05-04", "2026-05-07", submit=False)
    zero_days_response = await client.patch(
        f"/api/v1/vacation-requests/{draft['id']}",
        json={"periods": [{"start_date": "2026-05-01", "end_date": "2026-05-01"}]},
    )
    assert zero_days_response.status_code == 422

    persisted = await get_vacation_request(client, draft["id"])
    assert persisted["total_vacation_days"] == 4


async def test_concurrent_revision_patch_serializes_reserve(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Параллельные PATCH двух revision-заявок, претендующих на общий остаток, сохраняют неотрицательный баланс."""
    employee = await create_employee(client, "Конкур", "РевБал", "conc_rbal@company.ru", annual_vacation_days=10)
    await accrue_year(client, employee["id"], 2026)

    r1 = await create_vacation_request(client, employee["id"], "2026-06-01", "2026-06-04")
    r2 = await create_vacation_request(client, employee["id"], "2026-07-01", "2026-07-04")
    async with db_session_factory() as session:
        await session.execute(
            update(VacationRequest)
            .where(VacationRequest.id.in_((r1["id"], r2["id"])))
            .values(status=VacationRequestStatus.REVISION)
        )
        await session.commit()

    results = await asyncio.gather(
        client.patch(
            f"/api/v1/vacation-requests/{r1['id']}",
            json={"periods": [{"id": r1["periods"][0]["id"], "start_date": "2026-06-01", "end_date": "2026-06-06"}]},  # type: ignore[index]
        ),
        client.patch(
            f"/api/v1/vacation-requests/{r2['id']}",
            json={"periods": [{"id": r2["periods"][0]["id"], "start_date": "2026-07-01", "end_date": "2026-07-06"}]},  # type: ignore[index]
        ),
    )
    assert sorted(resp.status_code for resp in results) == [200, 409]
    summary = await get_vacation_balance(client, employee["id"])
    assert summary["reserved_days"] == 10
    assert summary["available_balance"] == 0

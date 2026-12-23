from typing import Any

from httpx import AsyncClient


async def create_employee(
    client: AsyncClient,
    *,
    last_name: str,
    first_name: str,
    email: str,
    department_id: int | None = None,
    annual_vacation_days: int = 28,
) -> int:
    payload: dict[str, object] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
        "annual_vacation_days": annual_vacation_days,
    }
    if department_id is not None:
        payload["department_id"] = department_id
    resp = await client.post("/api/v1/employees", json=payload)
    assert resp.status_code == 201, resp.text
    return int(resp.json()["id"])


async def seed_balance(
    client: AsyncClient,
    *,
    employee_id: int,
    vacation_days: int = 28,
) -> None:
    accrual = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/accruals",
        json={"year": 2027},
    )
    assert accrual.status_code == 201, accrual.text
    if vacation_days > 28:
        adj = await client.post(
            f"/api/v1/employees/{employee_id}/vacation-balance/adjustments",
            json={"days_delta": vacation_days - 28, "comment": "Доп. дни для теста аудита"},
        )
        assert adj.status_code == 201, adj.text


async def create_role(client: AsyncClient, *, name: str, color: str = "#2563EB") -> int:
    resp = await client.post("/api/v1/roles", json={"name": name, "color": color})
    assert resp.status_code == 201, resp.text
    return int(resp.json()["id"])


async def create_department(client: AsyncClient, *, name: str, parent_id: int | None = None) -> int:
    payload: dict[str, object] = {"name": name}
    if parent_id is not None:
        payload["parent_id"] = parent_id
    resp = await client.post("/api/v1/departments", json=payload)
    assert resp.status_code == 201, resp.text
    return int(resp.json()["id"])


async def create_group(client: AsyncClient, *, name: str, description: str | None = None) -> int:
    payload: dict[str, object] = {"name": name}
    if description is not None:
        payload["description"] = description
    resp = await client.post("/api/v1/control-groups", json=payload)
    assert resp.status_code == 201, resp.text
    return int(resp.json()["id"])


async def create_draft_request(
    client: AsyncClient,
    *,
    employee_id: int,
    periods: list[dict[str, str]],
    comment: str | None = None,
) -> dict[str, Any]:
    payload: dict[str, object] = {"employee_id": employee_id, "periods": periods}
    if comment is not None:
        payload["comment"] = comment
    resp = await client.post("/api/v1/vacation-requests", json=payload)
    assert resp.status_code == 201, resp.text
    return dict(resp.json())

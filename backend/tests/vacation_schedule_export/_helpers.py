from pathlib import Path
from typing import Any

from httpx import AsyncClient

CALENDAR_2027_XML = (Path(__file__).resolve().parents[1] / "fixtures" / "calendar.xml").read_bytes()


async def import_calendar_2027(client: AsyncClient) -> None:
    """Импортирует тестовый производственный календарь за 2027 год."""
    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("calendar.xml", CALENDAR_2027_XML, "application/xml")},
    )
    assert response.status_code == 200, response.text


async def create_role(client: AsyncClient, name: str, color: str = "#1E88E5") -> dict[str, Any]:
    """Создаёт функциональную роль через HTTP API."""
    response = await client.post("/api/v1/roles", json={"name": name, "color": color})
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def create_control_group(client: AsyncClient, name: str) -> dict[str, Any]:
    """Создаёт контрольную группу через HTTP API."""
    response = await client.post("/api/v1/control-groups", json={"name": name})
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def archive_control_group(client: AsyncClient, group_id: object) -> None:
    """Архивирует контрольную группу через HTTP API."""
    response = await client.delete(f"/api/v1/control-groups/{group_id}")
    assert response.status_code == 204, response.text


async def assign_member_roles(
    client: AsyncClient,
    group_id: object,
    employee_id: object,
    role_ids: list[object],
) -> None:
    """Назначает сотруднику роли в контрольной группе через HTTP API."""
    response = await client.put(
        f"/api/v1/control-groups/{group_id}/members/{employee_id}/roles",
        json={"role_ids": role_ids},
    )
    assert response.status_code == 200, response.text


async def create_employee(
    client: AsyncClient,
    last_name: str,
    first_name: str,
    email: str,
    *,
    middle_name: str | None = None,
    tab_number: str | None = None,
    department: str | None = None,
    position: str | None = None,
    annual_vacation_days: int = 28,
) -> dict[str, Any]:
    """Создаёт сотрудника с опциональными кадровыми реквизитами через HTTP API."""
    payload: dict[str, object] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
        "annual_vacation_days": annual_vacation_days,
    }
    if middle_name is not None:
        payload["middle_name"] = middle_name
    if tab_number is not None:
        payload["tab_number"] = tab_number
    if department is not None:
        payload["department"] = department
    if position is not None:
        payload["position"] = position
    response = await client.post("/api/v1/employees", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def archive_employee(client: AsyncClient, employee_id: object) -> None:
    """Архивирует сотрудника через HTTP API."""
    response = await client.delete(f"/api/v1/employees/{employee_id}")
    assert response.status_code == 204, response.text


async def accrue_year(client: AsyncClient, employee_id: object, year: int) -> None:
    """Начисляет годовую норму отпуска сотруднику за год через HTTP API."""
    response = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/accruals",
        json={"year": year},
    )
    assert response.status_code == 201, response.text


async def adjust_balance(client: AsyncClient, employee_id: object, days_delta: int, comment: str) -> None:
    """Создаёт ручную корректировку баланса сотрудника через HTTP API."""
    response = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/adjustments",
        json={"days_delta": days_delta, "comment": comment},
    )
    assert response.status_code == 201, response.text


async def create_vacation_request(
    client: AsyncClient,
    employee_id: object,
    start_date: str,
    end_date: str,
    *,
    comment: str | None = None,
    submit: bool = True,
) -> dict[str, Any]:
    """Создаёт заявку на отпуск и при submit=True отправляет её в статус pending через HTTP API."""
    payload: dict[str, object] = {
        "employee_id": employee_id,
        "periods": [{"start_date": start_date, "end_date": end_date}],
    }
    if comment is not None:
        payload["comment"] = comment
    response = await client.post("/api/v1/vacation-requests", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    if submit:
        submit_response = await client.post(f"/api/v1/vacation-requests/{result['id']}/submit")
        assert submit_response.status_code == 200, submit_response.text
        result = submit_response.json()
    return result


async def approve_vacation_request(
    client: AsyncClient,
    request_id: object,
    *,
    force: bool = True,
) -> dict[str, Any]:
    """Утверждает заявку на отпуск через HTTP API."""
    response = await client.post(
        f"/api/v1/vacation-requests/{request_id}/approve",
        json={"force": force},
    )
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def reject_vacation_request(client: AsyncClient, request_id: object) -> dict[str, Any]:
    """Отклоняет заявку на отпуск через HTTP API."""
    response = await client.post(
        f"/api/v1/vacation-requests/{request_id}/reject",
        json={"comment": "Не согласовано"},
    )
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def cancel_vacation_request(client: AsyncClient, request_id: object) -> dict[str, Any]:
    """Отменяет заявку на отпуск через HTTP API."""
    response = await client.post(
        f"/api/v1/vacation-requests/{request_id}/cancel",
        json={},
    )
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result

from datetime import date, timedelta
from typing import Any

from httpx import AsyncClient


def next_monday(after: date) -> date:
    """Возвращает ближайший понедельник строго после указанной даты."""
    days_ahead = (7 - after.weekday()) % 7
    if days_ahead == 0:
        days_ahead = 7
    return after + timedelta(days=days_ahead)


async def create_role(
    client: AsyncClient,
    name: str,
    color: str = "#1E88E5",
    *,
    description: str | None = None,
) -> dict[str, Any]:
    """Создаёт функциональную роль через публичный HTTP API."""
    payload: dict[str, object] = {"name": name, "color": color}
    if description is not None:
        payload["description"] = description
    response = await client.post("/api/v1/roles", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def create_control_group(
    client: AsyncClient,
    name: str,
    *,
    description: str | None = None,
) -> dict[str, Any]:
    """Создаёт контрольную группу через публичный HTTP API."""
    payload: dict[str, object] = {"name": name}
    if description is not None:
        payload["description"] = description
    response = await client.post("/api/v1/control-groups", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def archive_control_group(client: AsyncClient, group_id: object) -> None:
    """Архивирует контрольную группу через публичный HTTP API."""
    response = await client.delete(f"/api/v1/control-groups/{group_id}")
    assert response.status_code == 204, response.text


async def assign_member_roles(
    client: AsyncClient,
    group_id: object,
    employee_id: object,
    role_ids: list[object],
) -> dict[str, Any]:
    """Назначает сотруднику набор ролей в контрольной группе через публичный HTTP API."""
    response = await client.put(
        f"/api/v1/control-groups/{group_id}/members/{employee_id}/roles",
        json={"role_ids": role_ids},
    )
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def create_employee(
    client: AsyncClient,
    last_name: str,
    first_name: str,
    email: str,
    *,
    middle_name: str | None = None,
    annual_vacation_days: int = 28,
) -> dict[str, Any]:
    """Создаёт сотрудника через публичный HTTP API."""
    payload: dict[str, object] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
        "annual_vacation_days": annual_vacation_days,
    }
    if middle_name is not None:
        payload["middle_name"] = middle_name
    response = await client.post("/api/v1/employees", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, Any] = response.json()
    return result


async def archive_employee(client: AsyncClient, employee_id: object) -> None:
    """Архивирует сотрудника через публичный HTTP API."""
    response = await client.delete(f"/api/v1/employees/{employee_id}")
    assert response.status_code == 204, response.text


async def accrue_year(client: AsyncClient, employee_id: object, year: int) -> None:
    """Начисляет годовую норму отпуска сотруднику за год через публичный HTTP API."""
    response = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/accruals",
        json={"year": year},
    )
    assert response.status_code == 201, response.text


async def create_vacation_request(
    client: AsyncClient,
    employee_id: object,
    start_date: str,
    end_date: str,
    *,
    submit: bool = True,
) -> dict[str, Any]:
    """Создаёт заявку на отпуск и при submit=True отправляет её в статус pending через HTTP API."""
    response = await client.post(
        "/api/v1/vacation-requests",
        json={
            "employee_id": employee_id,
            "periods": [{"start_date": start_date, "end_date": end_date}],
        },
    )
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
    reviewer_id: object | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """Утверждает заявку на отпуск через публичный HTTP API."""
    payload: dict[str, object] = {}
    if reviewer_id is not None:
        payload["reviewer_id"] = reviewer_id
    if force:
        payload["force"] = True
    response = await client.post(f"/api/v1/vacation-requests/{request_id}/approve", json=payload)
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


async def add_calendar_day(
    client: AsyncClient,
    day_date: str,
    day_type: str,
    *,
    holiday_title: str | None = None,
) -> None:
    """Добавляет исключение производственного календаря через публичный HTTP API."""
    payload: dict[str, object] = {"day_date": day_date, "day_type": day_type}
    if day_type == "holiday":
        holiday_resp = await client.post(
            "/api/v1/calendar/holidays",
            json={"title": holiday_title or f"Праздник {day_date}"},
        )
        assert holiday_resp.status_code == 201, holiday_resp.text
        payload["holiday_id"] = holiday_resp.json()["id"]
    day_resp = await client.post("/api/v1/calendar/days", json=payload)
    assert day_resp.status_code == 201, day_resp.text

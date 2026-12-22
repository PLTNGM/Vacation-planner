from httpx import AsyncClient


async def create_employee(
    client: AsyncClient,
    last_name: str,
    first_name: str,
    email: str,
    *,
    middle_name: str | None = None,
    annual_vacation_days: int | None = None,
) -> dict[str, object]:
    """Создаёт сотрудника через публичный HTTP API и возвращает JSON-карточку."""
    payload: dict[str, object] = {
        "last_name": last_name,
        "first_name": first_name,
        "email": email,
    }
    if middle_name is not None:
        payload["middle_name"] = middle_name
    if annual_vacation_days is not None:
        payload["annual_vacation_days"] = annual_vacation_days
    response = await client.post("/api/v1/employees", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, object] = response.json()
    return result


async def accrue_year(
    client: AsyncClient,
    employee_id: object,
    year: int,
    *,
    comment: str | None = None,
    created_by_employee_id: object | None = None,
) -> dict[str, object]:
    """Начисляет годовую норму отпуска сотруднику за год через публичный HTTP API."""
    payload: dict[str, object] = {"year": year}
    if comment is not None:
        payload["comment"] = comment
    if created_by_employee_id is not None:
        payload["created_by_employee_id"] = created_by_employee_id
    response = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/accruals",
        json=payload,
    )
    assert response.status_code == 201, response.text
    result: dict[str, object] = response.json()
    return result


async def adjust_balance(
    client: AsyncClient,
    employee_id: object,
    days_delta: int,
    comment: str,
    *,
    created_by_employee_id: object | None = None,
) -> dict[str, object]:
    """Выполняет ручную корректировку баланса сотрудника через публичный HTTP API."""
    payload: dict[str, object] = {"days_delta": days_delta, "comment": comment}
    if created_by_employee_id is not None:
        payload["created_by_employee_id"] = created_by_employee_id
    response = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/adjustments",
        json=payload,
    )
    assert response.status_code == 201, response.text
    result: dict[str, object] = response.json()
    return result


async def import_xml(client: AsyncClient, xml_bytes: bytes, *, filename: str = "calendar.xml") -> None:
    """Импортирует производственный календарь из XML через публичный HTTP API."""
    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": (filename, xml_bytes, "application/xml")},
    )
    assert response.status_code == 200, response.text


async def add_holiday_day(client: AsyncClient, day_date: str, *, title: str = "Праздничный день") -> None:
    """Создаёт праздник и привязывает его к указанной дате через публичный HTTP API."""
    holiday_response = await client.post("/api/v1/calendar/holidays", json={"title": title})
    assert holiday_response.status_code == 201, holiday_response.text
    holiday_id = holiday_response.json()["id"]
    day_response = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": day_date, "day_type": "holiday", "holiday_id": holiday_id},
    )
    assert day_response.status_code == 201, day_response.text


async def create_vacation_request(
    client: AsyncClient,
    employee_id: object,
    start_date: str,
    end_date: str,
    *,
    comment: str | None = None,
    submit: bool = True,
) -> dict[str, object]:
    """Создаёт заявку на отпуск (draft) и при submit=True отправляет её в pending через HTTP API."""
    payload: dict[str, object] = {
        "employee_id": employee_id,
        "periods": [{"start_date": start_date, "end_date": end_date}],
    }
    if comment is not None:
        payload["comment"] = comment
    response = await client.post("/api/v1/vacation-requests", json=payload)
    assert response.status_code == 201, response.text
    result: dict[str, object] = response.json()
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
    comment: str | None = None,
) -> dict[str, object]:
    """Утверждает заявку на отпуск через публичный HTTP API."""
    payload: dict[str, object] = {}
    if reviewer_id is not None:
        payload["reviewer_id"] = reviewer_id
    if comment is not None:
        payload["comment"] = comment
    response = await client.post(f"/api/v1/vacation-requests/{request_id}/approve", json=payload)
    assert response.status_code == 200, response.text
    result: dict[str, object] = response.json()
    return result


async def reject_vacation_request(
    client: AsyncClient,
    request_id: object,
    *,
    reviewer_id: object | None = None,
    comment: str | None = None,
) -> dict[str, object]:
    """Отклоняет заявку на отпуск через публичный HTTP API."""
    payload: dict[str, object] = {}
    if reviewer_id is not None:
        payload["reviewer_id"] = reviewer_id
    if comment is not None:
        payload["comment"] = comment
    response = await client.post(f"/api/v1/vacation-requests/{request_id}/reject", json=payload)
    assert response.status_code == 200, response.text
    result: dict[str, object] = response.json()
    return result


async def cancel_vacation_request(
    client: AsyncClient,
    request_id: object,
    *,
    actor_employee_id: object | None = None,
    comment: str | None = None,
) -> dict[str, object]:
    """Отменяет заявку на отпуск через публичный HTTP API."""
    payload: dict[str, object] = {}
    if actor_employee_id is not None:
        payload["actor_employee_id"] = actor_employee_id
    if comment is not None:
        payload["comment"] = comment
    response = await client.post(f"/api/v1/vacation-requests/{request_id}/cancel", json=payload)
    assert response.status_code == 200, response.text
    result: dict[str, object] = response.json()
    return result


async def get_vacation_request(client: AsyncClient, request_id: object) -> dict[str, object]:
    """Возвращает карточку заявки на отпуск по ID через публичный HTTP API."""
    response = await client.get(f"/api/v1/vacation-requests/{request_id}")
    assert response.status_code == 200, response.text
    result: dict[str, object] = response.json()
    return result


async def get_vacation_balance(client: AsyncClient, employee_id: object) -> dict[str, object]:
    """Возвращает сводку баланса сотрудника через публичный HTTP API."""
    response = await client.get(f"/api/v1/employees/{employee_id}/vacation-balance")
    assert response.status_code == 200, response.text
    result: dict[str, object] = response.json()
    return result

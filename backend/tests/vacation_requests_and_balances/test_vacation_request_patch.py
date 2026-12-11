import asyncio

from httpx import AsyncClient


async def _create_employee(
    client: AsyncClient,
    last_name: str,
    first_name: str,
    email: str,
    *,
    middle_name: str | None = None,
    annual_vacation_days: int = 28,
) -> dict[str, object]:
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
    result: dict[str, object] = response.json()
    return result


async def _accrue_year(client: AsyncClient, employee_id: object, year: int) -> None:
    """Начисляет годовую норму отпуска сотруднику через публичный HTTP API."""
    response = await client.post(
        f"/api/v1/employees/{employee_id}/vacation-balance/accruals",
        json={"year": year},
    )
    assert response.status_code == 201, response.text


async def _import_xml(client: AsyncClient, xml_bytes: bytes, *, filename: str = "calendar.xml") -> None:
    """Импортирует тестовый XML-календарь через публичный HTTP API."""
    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": (filename, xml_bytes, "application/xml")},
    )
    assert response.status_code == 200, response.text


async def test_patch_vacation_request_comment_null_guards_and_status_locks(client: AsyncClient) -> None:
    """PATCH обновляет только comment без пересчёта снэпшота, очищает null/пробелы и блокирует не-pending/архив."""
    openapi_res = await client.get("/openapi.json")
    assert openapi_res.status_code == 200
    patch_spec = openapi_res.json()["paths"]["/api/v1/vacation-requests/{request_id}"]["patch"]
    assert patch_spec["tags"] == ["vacation-requests"]

    assert (await client.patch("/api/v1/vacation-requests/999", json={"comment": "Нет"})).status_code == 404
    assert (await client.patch("/api/v1/vacation-requests/0", json={"comment": "Нет"})).status_code == 422

    emp = await _create_employee(client, "Петров", "Иван", "petrov_patch@company.ru", annual_vacation_days=14)
    await _accrue_year(client, emp["id"], 2026)

    req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={
                "employee_id": emp["id"],
                "start_date": "2026-07-06",
                "end_date": "2026-07-10",
                "comment": "Исходный комментарий",
            },
        )
    ).json()
    assert req["vacation_days"] == 5
    assert req["unverified_years"] == [2026]

    # Меняем календарь (добавляем праздник внутрь периода), но в PATCH передаём только comment:
    # снэпшот и резерв не должны пересчитываться.
    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "Корпоративный день"})).json()
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2026-07-08", "day_type": "holiday", "holiday_id": holiday["id"]},
        )
    ).status_code == 201

    comment_res = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"comment": "  Обновлённый комментарий  "},
    )
    assert comment_res.status_code == 200, comment_res.text
    updated = comment_res.json()
    assert updated["comment"] == "Обновлённый комментарий"
    assert updated["start_date"] == "2026-07-06"
    assert updated["end_date"] == "2026-07-10"
    assert updated["calendar_days"] == 5
    assert updated["vacation_days"] == 5
    assert updated["excluded_holidays"] == 0
    assert updated["unverified_years"] == [2026]
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["reserved_days"] == 5

    # Пустое тело PATCH сохраняет текущее состояние
    noop_res = await client.patch(f"/api/v1/vacation-requests/{req['id']}", json={})
    assert noop_res.status_code == 200
    assert noop_res.json()["comment"] == "Обновлённый комментарий"

    # Явный null и пробельная строка очищают comment
    clear_null_res = await client.patch(f"/api/v1/vacation-requests/{req['id']}", json={"comment": None})
    assert clear_null_res.status_code == 200
    assert clear_null_res.json()["comment"] is None
    assert (await client.get(f"/api/v1/vacation-requests/{req['id']}")).json()["comment"] is None

    assert (await client.patch(f"/api/v1/vacation-requests/{req['id']}", json={"comment": "Временный"})).status_code == 200
    clear_blank_res = await client.patch(f"/api/v1/vacation-requests/{req['id']}", json={"comment": "   "})
    assert clear_blank_res.status_code == 200
    assert clear_blank_res.json()["comment"] is None

    # Явный null для start_date или end_date и слишком длинный comment -> 422
    for bad_payload in (
        {"start_date": None},
        {"end_date": None},
        {"start_date": None, "end_date": None},
        {"comment": "x" * 501},
    ):
        bad_res = await client.patch(f"/api/v1/vacation-requests/{req['id']}", json=bad_payload)
        assert bad_res.status_code == 422, f"Expected 422 for {bad_payload}, got {bad_res.status_code}: {bad_res.text}"

    # Не-pending статусы (approved, rejected, cancelled) -> 409 Conflict
    assert (await client.post(f"/api/v1/vacation-requests/{req['id']}/approve")).status_code == 200
    assert (await client.patch(f"/api/v1/vacation-requests/{req['id']}", json={"comment": "Нельзя"})).status_code == 409

    req_rej = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-08-03", "end_date": "2026-08-05"},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{req_rej['id']}/reject")).status_code == 200
    assert (await client.patch(f"/api/v1/vacation-requests/{req_rej['id']}", json={"comment": "Нельзя"})).status_code == 409

    req_can = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-09-01", "end_date": "2026-09-03"},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{req_can['id']}/cancel")).status_code == 200
    assert (await client.patch(f"/api/v1/vacation-requests/{req_can['id']}", json={"comment": "Нельзя"})).status_code == 409

    # Архивный сотрудник (в том числе при деактивации без автоотмены или через DELETE) -> 409 Conflict
    req_arch = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-10-01", "end_date": "2026-10-03"},
        )
    ).json()
    assert (await client.patch(f"/api/v1/employees/{emp['id']}", json={"is_active": False})).status_code == 200
    assert (await client.patch(f"/api/v1/vacation-requests/{req_arch['id']}", json={"comment": "Архив"})).status_code == 409

    assert (await client.patch(f"/api/v1/employees/{emp['id']}", json={"is_active": True})).status_code == 200
    assert (await client.delete(f"/api/v1/employees/{emp['id']}")).status_code == 204
    assert (await client.patch(f"/api/v1/vacation-requests/{req_arch['id']}", json={"comment": "Удалён"})).status_code == 409


async def test_patch_vacation_request_date_recalculation_partial_and_zero_days(client: AsyncClient) -> None:
    """PATCH с датами (включая частичные и те же самые даты) пересчитывает снэпшот, резерв и отклоняет 0 дней."""
    emp = await _create_employee(client, "Сидорова", "Елена", "sidorova_patch@company.ru", annual_vacation_days=14)
    await _accrue_year(client, emp["id"], 2026)

    req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={
                "employee_id": emp["id"],
                "start_date": "2026-05-04",
                "end_date": "2026-05-08",
                "comment": "Майский отпуск",
            },
        )
    ).json()
    assert req["calendar_days"] == 5
    assert req["vacation_days"] == 5
    assert req["excluded_holidays"] == 0
    assert req["unverified_years"] == [2026]

    # Обновляем производственный календарь: импорт 2026 (05-01 и 05-09 праздники) + ручной праздник 05-06
    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.09.30" country="ru">
    <holidays>
        <holiday id="1" title="Праздник Весны и Труда"/>
        <holiday id="2" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.01" t="1" h="1"/>
        <day d="05.09" t="1" h="2"/>
    </days>
</calendar>""".encode()
    await _import_xml(client, xml_2026, filename="2026.xml")
    extra_holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "Локальный праздник"})).json()
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2026-05-06", "day_type": "holiday", "holiday_id": extra_holiday["id"]},
        )
    ).status_code == 201

    # Повторная передача тех же самых дат без comment -> пересчёт снэпшота и резерва, comment сохранён
    recalc_same = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"start_date": "2026-05-04", "end_date": "2026-05-08"},
    )
    assert recalc_same.status_code == 200, recalc_same.text
    same_body = recalc_same.json()
    assert same_body["start_date"] == "2026-05-04"
    assert same_body["end_date"] == "2026-05-08"
    assert same_body["calendar_days"] == 5
    assert same_body["excluded_holidays"] == 1
    assert same_body["vacation_days"] == 4
    assert same_body["unverified_years"] == []
    assert same_body["comment"] == "Майский отпуск"
    bal1 = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal1["reserved_days"] == 4
    assert bal1["available_balance"] == 10

    # Частичное обновление только start_date + обновление comment
    only_start = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"start_date": "2026-05-01", "comment": "Расширенный май"},
    )
    assert only_start.status_code == 200, only_start.text
    assert only_start.json()["start_date"] == "2026-05-01"
    assert only_start.json()["end_date"] == "2026-05-08"
    assert only_start.json()["calendar_days"] == 8
    assert only_start.json()["excluded_holidays"] == 2
    assert only_start.json()["vacation_days"] == 6
    assert only_start.json()["comment"] == "Расширенный май"
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["reserved_days"] == 6

    # Частичное обновление только end_date
    only_end = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"end_date": "2026-05-10"},
    )
    assert only_end.status_code == 200, only_end.text
    assert only_end.json()["start_date"] == "2026-05-01"
    assert only_end.json()["end_date"] == "2026-05-10"
    assert only_end.json()["calendar_days"] == 10
    assert only_end.json()["excluded_holidays"] == 3
    assert only_end.json()["vacation_days"] == 7
    assert only_end.json()["comment"] == "Расширенный май"

    # Удаляем праздник 2026-05-06 и передаём только текущий end_date -> тоже пересчёт
    assert (await client.delete("/api/v1/calendar/days/2026-05-06")).status_code == 204
    recalc_single_same = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"end_date": "2026-05-10"},
    )
    assert recalc_single_same.status_code == 200
    assert recalc_single_same.json()["excluded_holidays"] == 2
    assert recalc_single_same.json()["vacation_days"] == 8
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["reserved_days"] == 8

    # Переход через границу года (2026 подтверждён, 2027 нет) и обнуление comment в одном запросе
    cross_year = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"start_date": "2026-12-30", "end_date": "2027-01-02", "comment": None},
    )
    assert cross_year.status_code == 200, cross_year.text
    assert cross_year.json()["calendar_days"] == 4
    assert cross_year.json()["vacation_days"] == 4
    assert cross_year.json()["unverified_years"] == [2027]
    assert cross_year.json()["comment"] is None

    # Попытка обновить на период целиком из праздничного дня (vacation_days = 0) -> 422, снэпшот сохранён
    zero_days_res = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"start_date": "2026-05-01", "end_date": "2026-05-01"},
    )
    assert zero_days_res.status_code == 422
    persisted = (await client.get(f"/api/v1/vacation-requests/{req['id']}")).json()
    assert persisted["start_date"] == "2026-12-30"
    assert persisted["end_date"] == "2027-01-02"
    assert persisted["vacation_days"] == 4


async def test_patch_vacation_request_date_range_order_and_max_days_validation(client: AsyncClient) -> None:
    """PATCH валидирует диапазон лет (1900..2100), порядок дат и лимит 3660 дней для полных и частичных правок."""
    emp = await _create_employee(client, "Воронов", "Сергей", "voronov_patch@company.ru", annual_vacation_days=366)
    assert (
        await client.post(
            f"/api/v1/employees/{emp['id']}/vacation-balance/adjustments",
            json={"days_delta": 5000, "comment": "Запас на 3660 дней"},
        )
    ).status_code == 201

    req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2020-01-01", "end_date": "2020-01-10"},
        )
    ).json()

    invalid_payloads = [
        {"start_date": "1899-12-31"},
        {"end_date": "2101-01-01"},
        {"start_date": "1899-12-31", "end_date": "1900-01-05"},
        {"start_date": "2100-12-28", "end_date": "2101-01-01"},
        {"start_date": "2020-01-20", "end_date": "2020-01-15"},  # оба поля, start > end
        {"start_date": "2020-01-11"},  # только start_date > сохранённого end_date (2020-01-10)
        {"end_date": "2019-12-31"},  # только end_date < сохранённого start_date (2020-01-01)
        {"start_date": "2020-01-01", "end_date": "2030-01-08"},  # 3661 день двумя полями
        {"end_date": "2030-01-08"},  # 3661 день одним полем end_date
        {"start_date": "2010-01-01"},  # > 3660 дней одним полем start_date
    ]

    for bad in invalid_payloads:
        res = await client.patch(f"/api/v1/vacation-requests/{req['id']}", json=bad)
        assert res.status_code == 422, f"Expected 422 for {bad}, got {res.status_code}: {res.text}"

    # Граница ровно 3660 дней через частичный PATCH -> 200 OK
    exact_max = await client.patch(
        f"/api/v1/vacation-requests/{req['id']}",
        json={"end_date": "2030-01-07"},
    )
    assert exact_max.status_code == 200, exact_max.text
    assert exact_max.json()["calendar_days"] == 3660

    # Граничные годы 1900 и 2100 разрешены
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req['id']}",
            json={"start_date": "1900-01-01", "end_date": "1900-01-02"},
        )
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req['id']}",
            json={"start_date": "2100-12-30", "end_date": "2100-12-31"},
        )
    ).status_code == 200


async def test_patch_vacation_request_overlap_excludes_self_and_blocks_other_active_requests(
    client: AsyncClient,
) -> None:
    """PATCH исключает саму заявку из проверки пересечений, но блокирует наложение на чужие/другие active заявки (409)."""
    emp = await _create_employee(client, "Кузнецов", "Дмитрий", "kuznetsov_patch@company.ru", annual_vacation_days=28)
    colleague = await _create_employee(client, "Никитин", "Павел", "nikitin_patch@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp["id"], 2026)
    await _accrue_year(client, colleague["id"], 2026)

    req_target = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-07-10", "end_date": "2026-07-14"},
        )
    ).json()
    req_other_pending = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-07-20", "end_date": "2026-07-24"},
        )
    ).json()
    req_approved = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-08-10", "end_date": "2026-08-14"},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{req_approved['id']}/approve")).status_code == 200

    req_rejected = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-09-01", "end_date": "2026-09-03"},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{req_rejected['id']}/reject")).status_code == 200

    req_cancelled = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-09-10", "end_date": "2026-09-12"},
        )
    ).json()
    assert (await client.post(f"/api/v1/vacation-requests/{req_cancelled['id']}/cancel")).status_code == 200

    # Заявка коллеги не мешает переносу
    assert (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": colleague["id"], "start_date": "2026-06-01", "end_date": "2026-06-05"},
        )
    ).status_code == 201

    # Сдвиг с пересечением собственного старого периода (и стык вплотную к req_other_pending) разрешён -> 200
    shift_self = await client.patch(
        f"/api/v1/vacation-requests/{req_target['id']}",
        json={"start_date": "2026-07-12", "end_date": "2026-07-19"},
    )
    assert shift_self.status_code == 200, shift_self.text
    assert shift_self.json()["start_date"] == "2026-07-12"
    assert shift_self.json()["end_date"] == "2026-07-19"

    # Пересечение с другим pending (стык 07-20) -> 409 Conflict, даты не изменились
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req_target['id']}",
            json={"end_date": req_other_pending["start_date"]},
        )
    ).status_code == 409
    assert (await client.get(f"/api/v1/vacation-requests/{req_target['id']}")).json()["end_date"] == "2026-07-19"

    # Пересечение с approved-заявкой -> 409 Conflict
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req_target['id']}",
            json={"start_date": "2026-08-14", "end_date": "2026-08-18"},
        )
    ).status_code == 409

    # Перенос поверх rejected, cancelled и периода коллеги разрешён
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req_target['id']}",
            json={"start_date": "2026-09-01", "end_date": "2026-09-03"},
        )
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req_target['id']}",
            json={"start_date": "2026-09-10", "end_date": "2026-09-12"},
        )
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req_target['id']}",
            json={"start_date": "2026-06-01", "end_date": "2026-06-05"},
        )
    ).status_code == 200


async def test_patch_vacation_request_balance_check_accounts_for_old_reserve(client: AsyncClient) -> None:
    """PATCH учитывает освобождение прежнего резерва заявки при проверке достаточности баланса (409 при нехватке)."""
    emp = await _create_employee(client, "Федоров", "Илья", "fedorov_patch@company.ru", annual_vacation_days=10)
    await _accrue_year(client, emp["id"], 2026)

    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "Майский тест"})).json()
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2026-05-05", "day_type": "holiday", "holiday_id": holiday["id"]},
        )
    ).status_code == 201

    # Заявка 1: 6 дней, Заявка 2: 2 дня -> reserved=8, available=2
    req1 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-07-01", "end_date": "2026-07-06"},
        )
    ).json()
    req2 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp["id"], "start_date": "2026-05-04", "end_date": "2026-05-06"},
        )
    ).json()
    assert req2["vacation_days"] == 2
    assert (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()["available_balance"] == 2

    # Расширение req1 до 8 дней допустимо (2 доступно + 6 старый резерв = 8 >= 8)
    extend_exact = await client.patch(
        f"/api/v1/vacation-requests/{req1['id']}",
        json={"end_date": "2026-07-08"},
    )
    assert extend_exact.status_code == 200, extend_exact.text
    assert extend_exact.json()["vacation_days"] == 8
    bal_zero = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert bal_zero["reserved_days"] == 10
    assert bal_zero["available_balance"] == 0

    # Расширение req1 до 9 дней при 8 доступных после освобождения резерва -> 409 Conflict
    over_extend = await client.patch(
        f"/api/v1/vacation-requests/{req1['id']}",
        json={"end_date": "2026-07-09"},
    )
    assert over_extend.status_code == 409
    assert (await client.get(f"/api/v1/vacation-requests/{req1['id']}")).json()["vacation_days"] == 8

    # Удаляем праздник 2026-05-05 (теперь период req2 стоит 3 дня вместо 2 при available=0):
    # PATCH только comment разрешён (200), а повторная передача дат req2 требует 3 > 2 -> 409 Conflict
    assert (await client.delete("/api/v1/calendar/days/2026-05-05")).status_code == 204
    assert (await client.patch(f"/api/v1/vacation-requests/{req2['id']}", json={"comment": "Без пересчёта"})).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/vacation-requests/{req2['id']}",
            json={"start_date": "2026-05-04", "end_date": "2026-05-06"},
        )
    ).status_code == 409
    assert (await client.get(f"/api/v1/vacation-requests/{req2['id']}")).json()["vacation_days"] == 2

    # Уменьшение req1 с 8 до 5 дней освобождает 3 дня -> теперь пересчёт req2 проходит (200)
    shrink_res = await client.patch(
        f"/api/v1/vacation-requests/{req1['id']}",
        json={"end_date": "2026-07-05"},
    )
    assert shrink_res.status_code == 200
    assert shrink_res.json()["vacation_days"] == 5

    recalc_req2 = await client.patch(
        f"/api/v1/vacation-requests/{req2['id']}",
        json={"start_date": "2026-05-04"},
    )
    assert recalc_req2.status_code == 200, recalc_req2.text
    assert recalc_req2.json()["vacation_days"] == 3
    assert recalc_req2.json()["excluded_holidays"] == 0
    final_bal = (await client.get(f"/api/v1/employees/{emp['id']}/vacation-balance")).json()
    assert final_bal["reserved_days"] == 8
    assert final_bal["available_balance"] == 2


async def test_concurrent_http_requests_preserve_balance_and_no_overlaps(client: AsyncClient) -> None:
    """Параллельные HTTP POST/PATCH сериализуются row-lock: ровно один успех и 409 без минуса и пересечений."""
    # 1. Одновременная подача двух заявок на остаток баланса -> [201, 409], без отрицательного баланса
    emp_bal = await _create_employee(client, "Конкур", "Балансов", "conc_bal@company.ru", annual_vacation_days=10)
    await _accrue_year(client, emp_bal["id"], 2026)

    post_bal_race = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_bal["id"], "start_date": "2026-06-01", "end_date": "2026-06-06"},
        ),
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_bal["id"], "start_date": "2026-07-01", "end_date": "2026-07-06"},
        ),
    )
    assert sorted(res.status_code for res in post_bal_race) == [201, 409]

    bal_summary = (await client.get(f"/api/v1/employees/{emp_bal['id']}/vacation-balance")).json()
    assert bal_summary["reserved_days"] == 6
    assert bal_summary["available_balance"] == 4
    emp_bal_id = emp_bal["id"]
    assert isinstance(emp_bal_id, int)
    bal_requests = (await client.get("/api/v1/vacation-requests", params={"employee_id": emp_bal_id})).json()
    assert bal_requests["total"] == 1

    # 2. Одновременная подача двух заявок с пересекающимися датами -> [201, 409], без пересечений в БД
    emp_ov = await _create_employee(client, "Конкур", "Пересеченов", "conc_ov@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp_ov["id"], 2026)

    post_ov_race = await asyncio.gather(
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_ov["id"], "start_date": "2026-07-01", "end_date": "2026-07-05"},
        ),
        client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_ov["id"], "start_date": "2026-07-04", "end_date": "2026-07-08"},
        ),
    )
    assert sorted(res.status_code for res in post_ov_race) == [201, 409]

    emp_ov_id = emp_ov["id"]
    assert isinstance(emp_ov_id, int)
    ov_requests = (await client.get("/api/v1/vacation-requests", params={"employee_id": emp_ov_id})).json()
    assert ov_requests["total"] == 1
    ov_summary = (await client.get(f"/api/v1/employees/{emp_ov['id']}/vacation-balance")).json()
    assert ov_summary["reserved_days"] == 5
    assert ov_summary["available_balance"] == 23

    # 3. Параллельные PATCH двух заявок, расширяющих срок за счёт одного остатка -> [200, 409], available == 0
    emp_patch_bal = await _create_employee(client, "Конкур", "ПатчБал", "conc_pbal@company.ru", annual_vacation_days=10)
    await _accrue_year(client, emp_patch_bal["id"], 2026)
    pb1 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_patch_bal["id"], "start_date": "2026-06-01", "end_date": "2026-06-04"},
        )
    ).json()
    pb2 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_patch_bal["id"], "start_date": "2026-07-01", "end_date": "2026-07-04"},
        )
    ).json()

    patch_bal_race = await asyncio.gather(
        client.patch(f"/api/v1/vacation-requests/{pb1['id']}", json={"end_date": "2026-06-06"}),
        client.patch(f"/api/v1/vacation-requests/{pb2['id']}", json={"end_date": "2026-07-06"}),
    )
    assert sorted(res.status_code for res in patch_bal_race) == [200, 409]
    pb_summary = (await client.get(f"/api/v1/employees/{emp_patch_bal['id']}/vacation-balance")).json()
    assert pb_summary["reserved_days"] == 10
    assert pb_summary["available_balance"] == 0

    # 4. Параллельные PATCH двух заявок на пересекающиеся даты -> [200, 409], без пересечений в БД
    emp_patch_ov = await _create_employee(client, "Конкур", "ПатчОв", "conc_pov@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp_patch_ov["id"], 2026)
    po1 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_patch_ov["id"], "start_date": "2026-06-01", "end_date": "2026-06-03"},
        )
    ).json()
    po2 = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_patch_ov["id"], "start_date": "2026-06-10", "end_date": "2026-06-12"},
        )
    ).json()

    patch_ov_race = await asyncio.gather(
        client.patch(
            f"/api/v1/vacation-requests/{po1['id']}",
            json={"start_date": "2026-08-01", "end_date": "2026-08-05"},
        ),
        client.patch(
            f"/api/v1/vacation-requests/{po2['id']}",
            json={"start_date": "2026-08-04", "end_date": "2026-08-08"},
        ),
    )
    assert sorted(res.status_code for res in patch_ov_race) == [200, 409]
    emp_patch_ov_id = emp_patch_ov["id"]
    assert isinstance(emp_patch_ov_id, int)
    pov_items = (await client.get("/api/v1/vacation-requests", params={"employee_id": emp_patch_ov_id})).json()["items"]
    assert len(pov_items) == 2
    first_item, second_item = sorted(pov_items, key=lambda item: item["start_date"])
    assert first_item["end_date"] < second_item["start_date"]

    # 5. Параллельные PATCH и approve одной заявки -> консистентный баланс (reserved_days == 0)
    emp_pa = await _create_employee(client, "Конкур", "ПатчАппрув", "conc_pa@company.ru", annual_vacation_days=28)
    await _accrue_year(client, emp_pa["id"], 2026)
    pa_req = (
        await client.post(
            "/api/v1/vacation-requests",
            json={"employee_id": emp_pa["id"], "start_date": "2026-09-01", "end_date": "2026-09-05"},
        )
    ).json()
    res_patch, res_approve = await asyncio.gather(
        client.patch(f"/api/v1/vacation-requests/{pa_req['id']}", json={"end_date": "2026-09-07"}),
        client.post(f"/api/v1/vacation-requests/{pa_req['id']}/approve"),
    )
    assert res_approve.status_code == 200
    assert res_patch.status_code in (200, 409)
    pa_detail = (await client.get(f"/api/v1/vacation-requests/{pa_req['id']}")).json()
    assert pa_detail["status"] == "approved"
    pa_summary = (await client.get(f"/api/v1/employees/{emp_pa['id']}/vacation-balance")).json()
    assert pa_summary["reserved_days"] == 0
    assert pa_summary["used_days"] == pa_detail["vacation_days"]
    assert pa_summary["total_balance"] + pa_summary["used_days"] == 28

from httpx import AsyncClient


async def test_get_calendar_day_not_found(client: AsyncClient) -> None:
    """GET возвращает 404 Not Found для отсутствующей даты-исключения."""
    response = await client.get("/api/v1/calendar/days/2027-01-15")

    assert response.status_code == 404


async def test_get_calendar_day_returns_day_with_holiday(client: AsyncClient) -> None:
    """GET возвращает 200 OK с данными дня-исключения и вложенным объектом праздника."""
    xml_bytes = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="1"/>
        <day d="05.10" t="1" f="05.09"/>
    </days>
</calendar>""".encode()
    imported = await client.post("/api/v1/calendar/import", files={"file": ("2027.xml", xml_bytes, "application/xml")})
    assert imported.status_code == 200

    holiday_res = await client.get("/api/v1/calendar/days/2027-05-09")
    assert holiday_res.status_code == 200
    holiday_body = holiday_res.json()
    assert holiday_body["day_date"] == "2027-05-09"
    assert holiday_body["day_type"] == "holiday"
    assert holiday_body["holiday"] == {"id": 1, "title": "День Победы"}
    assert holiday_body["transferred_from"] is None
    assert holiday_body["source"] == "xml_import"
    assert holiday_body["note"] is None
    assert holiday_body["created_at"] is not None
    assert holiday_body["updated_at"] is not None

    day_off_res = await client.get("/api/v1/calendar/days/2027-05-10")
    assert day_off_res.status_code == 200
    day_off_body = day_off_res.json()
    assert day_off_body["day_date"] == "2027-05-10"
    assert day_off_body["day_type"] == "day_off"
    assert day_off_body["holiday"] is None
    assert day_off_body["transferred_from"] == "2027-05-09"
    assert day_off_body["source"] == "xml_import"


async def test_create_calendar_day_without_year_meta_and_conflict(client: AsyncClient) -> None:
    """POST создаёт исключение со статусом source='manual' без ревизии года и возвращает 409 при дубле даты."""
    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "День Победы"})).json()

    # 2028-05-06 — суббота (праздничный или рабочий выходной допустим), ревизии 2028 года нет
    holiday_res = await client.post(
        "/api/v1/calendar/days",
        json={
            "day_date": "2028-05-06",
            "day_type": "holiday",
            "holiday_id": holiday["id"],
            "note": "Корпоративный перенос",
        },
    )
    assert holiday_res.status_code == 201
    created_holiday = holiday_res.json()
    assert created_holiday["day_date"] == "2028-05-06"
    assert created_holiday["day_type"] == "holiday"
    assert created_holiday["holiday"] == holiday
    assert created_holiday["transferred_from"] is None
    assert created_holiday["source"] == "manual"
    assert created_holiday["note"] == "Корпоративный перенос"
    assert created_holiday["created_at"] is not None
    assert created_holiday["updated_at"] is not None

    # 2028-05-08 — понедельник: day_off допустим
    day_off_res = await client.post(
        "/api/v1/calendar/days",
        json={
            "day_date": "2028-05-08",
            "day_type": "day_off",
            "transferred_from": "2028-05-13",
        },
    )
    assert day_off_res.status_code == 201
    assert day_off_res.json()["source"] == "manual"
    assert day_off_res.json()["transferred_from"] == "2028-05-13"

    # 2028-05-07 — воскресенье: working_day допустим
    working_res = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-07", "day_type": "working_day"},
    )
    assert working_res.status_code == 201
    assert working_res.json()["day_type"] == "working_day"

    # 2028-05-05 — пятница: shortened допустим
    shortened_res = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-05", "day_type": "shortened"},
    )
    assert shortened_res.status_code == 201
    assert shortened_res.json()["day_type"] == "shortened"

    # Дубликат даты -> 409 Conflict
    duplicate_res = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-08", "day_type": "shortened"},
    )
    assert duplicate_res.status_code == 409

    # Созданный день доступен через GET /days/{day_date} и GET /api/v1/calendar
    get_res = await client.get("/api/v1/calendar/days/2028-05-06")
    assert get_res.status_code == 200
    assert get_res.json()["holiday"] == holiday

    cal_res = await client.get("/api/v1/calendar", params={"year": 2028})
    assert cal_res.status_code == 200
    assert cal_res.json()["years"] == []
    assert len(cal_res.json()["days"]) == 4


async def test_create_calendar_day_domain_invariants(client: AsyncClient) -> None:
    """POST отклоняет нарушения пятидневки, согласованности holiday_id, переноса и длины note с 422."""
    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "Новый год"})).json()

    # day_off в субботу (2028-05-06) и воскресенье (2028-05-07) -> 422
    sat_day_off = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-06", "day_type": "day_off"},
    )
    assert sat_day_off.status_code == 422

    sun_day_off = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-07", "day_type": "day_off"},
    )
    assert sun_day_off.status_code == 422

    # working_day в будни (2028-05-08, понедельник; 2028-05-12, пятница) -> 422
    mon_working = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-08", "day_type": "working_day"},
    )
    assert mon_working.status_code == 422

    fri_working = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-12", "day_type": "working_day"},
    )
    assert fri_working.status_code == 422

    # holiday без holiday_id -> 422
    holiday_missing_id = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-09", "day_type": "holiday"},
    )
    assert holiday_missing_id.status_code == 422

    # holiday с несуществующим holiday_id -> 422
    holiday_unknown_id = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-09", "day_type": "holiday", "holiday_id": 999},
    )
    assert holiday_unknown_id.status_code == 422

    # не-holiday с непустым holiday_id -> 422
    for non_holiday_date, non_holiday_type in [
        ("2028-05-08", "day_off"),
        ("2028-05-08", "shortened"),
        ("2028-05-06", "working_day"),
    ]:
        res = await client.post(
            "/api/v1/calendar/days",
            json={"day_date": non_holiday_date, "day_type": non_holiday_type, "holiday_id": holiday["id"]},
        )
        assert res.status_code == 422

    # transferred_from == day_date -> 422
    self_transfer = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-08", "day_type": "day_off", "transferred_from": "2028-05-08"},
    )
    assert self_transfer.status_code == 422

    # note длиннее 255 символов -> 422, ровно 255 -> 201
    long_note = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-08", "day_type": "shortened", "note": "x" * 256},
    )
    assert long_note.status_code == 422

    ok_note = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-08", "day_type": "shortened", "note": "x" * 255},
    )
    assert ok_note.status_code == 201
    assert len(ok_note.json()["note"]) == 255


async def test_patch_calendar_day_partial_update_and_forces_manual(client: AsyncClient) -> None:
    """PATCH частично обновляет поля, поддерживает сброс в null и переводит source в manual."""
    missing = await client.patch("/api/v1/calendar/days/2027-01-15", json={"note": "тест"})
    assert missing.status_code == 404

    xml_bytes = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="1"/>
        <day d="05.10" t="1" f="05.09"/>
    </days>
</calendar>""".encode()
    imported = await client.post("/api/v1/calendar/import", files={"file": ("2027.xml", xml_bytes, "application/xml")})
    assert imported.status_code == 200

    # Обновляем только note у xml_import дня -> source становится manual, остальные поля сохраняются
    patched_note = await client.patch(
        "/api/v1/calendar/days/2027-05-10",
        json={"note": "Уточнённый перенос"},
    )
    assert patched_note.status_code == 200
    body = patched_note.json()
    assert body["day_type"] == "day_off"
    assert body["transferred_from"] == "2027-05-09"
    assert body["note"] == "Уточнённый перенос"
    assert body["source"] == "manual"

    # Сброс note и transferred_from через явный null
    cleared = await client.patch(
        "/api/v1/calendar/days/2027-05-10",
        json={"note": None, "transferred_from": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["note"] is None
    assert cleared.json()["transferred_from"] is None


async def test_patch_calendar_day_holiday_transitions_and_invariants(client: AsyncClient) -> None:
    """PATCH корректно обрабатывает смену day_type, автосброс holiday_id и отклоняет нарушения с 422."""
    h1 = (await client.post("/api/v1/calendar/holidays", json={"title": "Праздник 1"})).json()
    h2 = (await client.post("/api/v1/calendar/holidays", json={"title": "Праздник 2"})).json()

    # 2028-05-08 — понедельник
    created = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-08", "day_type": "holiday", "holiday_id": h1["id"]},
    )
    assert created.status_code == 201

    # Смена holiday_id при сохранении day_type='holiday'
    rebind = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"holiday_id": h2["id"]},
    )
    assert rebind.status_code == 200
    assert rebind.json()["holiday"] == h2

    # Сброс holiday_id в null без смены типа holiday -> 422
    null_holiday = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"holiday_id": None},
    )
    assert null_holiday.status_code == 422

    # Смена holiday -> shortened с явным ненулевым holiday_id -> 422
    conflict_holiday = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": "shortened", "holiday_id": h2["id"]},
    )
    assert conflict_holiday.status_code == 422

    # Смена holiday -> shortened без holiday_id -> автосброс holiday_id=None
    to_shortened = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": "shortened"},
    )
    assert to_shortened.status_code == 200
    assert to_shortened.json()["day_type"] == "shortened"
    assert to_shortened.json()["holiday"] is None

    # Обратная смена shortened -> holiday без holiday_id -> 422
    back_missing = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": "holiday"},
    )
    assert back_missing.status_code == 422

    # Обратная смена shortened -> holiday с несуществующим holiday_id -> 422
    back_unknown = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": "holiday", "holiday_id": 999},
    )
    assert back_unknown.status_code == 422

    # Обратная смена shortened -> holiday с валидным holiday_id -> 200
    back_ok = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": "holiday", "holiday_id": h1["id"]},
    )
    assert back_ok.status_code == 200
    assert back_ok.json()["holiday"] == h1

    # Смена holiday -> day_off с явным holiday_id=null -> 200
    to_day_off = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": "day_off", "holiday_id": None},
    )
    assert to_day_off.status_code == 200
    assert to_day_off.json()["day_type"] == "day_off"
    assert to_day_off.json()["holiday"] is None

    # Явный day_type=null -> 422
    null_type = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": None},
    )
    assert null_type.status_code == 422

    # Нарушение пятидневки на PATCH (working_day в понедельник, transferred_from == day_date, note > 255) -> 422
    bad_weekday = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"day_type": "working_day"},
    )
    assert bad_weekday.status_code == 422

    bad_transfer = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"transferred_from": "2028-05-08"},
    )
    assert bad_transfer.status_code == 422

    bad_note = await client.patch(
        "/api/v1/calendar/days/2028-05-08",
        json={"note": "y" * 256},
    )
    assert bad_note.status_code == 422

    # Нарушение пятидневки на PATCH для выходного дня (2028-05-06, суббота -> day_off запрещён)
    sat = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-06", "day_type": "holiday", "holiday_id": h1["id"]},
    )
    assert sat.status_code == 201
    sat_bad = await client.patch(
        "/api/v1/calendar/days/2028-05-06",
        json={"day_type": "day_off"},
    )
    assert sat_bad.status_code == 422


async def test_delete_calendar_day_hard_delete_and_not_found(client: AsyncClient) -> None:
    """DELETE физически удаляет день-исключение (204) и возвращает 404 для отсутствующей даты."""
    missing = await client.delete("/api/v1/calendar/days/2028-05-09")
    assert missing.status_code == 404

    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "День Победы"})).json()
    created = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-09", "day_type": "holiday", "holiday_id": holiday["id"]},
    )
    assert created.status_code == 201

    deleted = await client.delete("/api/v1/calendar/days/2028-05-09")
    assert deleted.status_code == 204
    assert deleted.content == b""

    # Повторный GET и DELETE возвращают 404, а праздник больше не заблокирован от удаления
    assert (await client.get("/api/v1/calendar/days/2028-05-09")).status_code == 404
    assert (await client.delete("/api/v1/calendar/days/2028-05-09")).status_code == 404
    assert (await client.get("/api/v1/calendar", params={"year": 2028})).json()["days"] == []
    assert (await client.delete(f"/api/v1/calendar/holidays/{holiday['id']}")).status_code == 204

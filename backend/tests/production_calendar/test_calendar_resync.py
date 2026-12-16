from datetime import datetime

from httpx import AsyncClient


async def test_reimport_default_preserves_manual_edits_and_reports_skipped_dates(client: AsyncClient) -> None:
    """Повторный импорт с overwrite_manual=false обновляет xml_import и сохраняет ручные правки."""
    xml_v1 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="02.20" t="2"/>
        <day d="02.22" t="1" f="02.20"/>
        <day d="05.08" t="2"/>
        <day d="05.09" t="1" h="1"/>
        <day d="05.10" t="1" f="05.09"/>
    </days>
</calendar>""".encode()

    first = await client.post("/api/v1/calendar/import", files={"file": ("v1.xml", xml_v1, "application/xml")})
    assert first.status_code == 200
    first_body = first.json()
    assert first_body["created"] == 5
    first_imported_at = datetime.fromisoformat(first_body["imported_at"])

    # 1. Редактируем существующий xml_import-день (2027-05-08 — суббота, становится manual working_day)
    patch_res = await client.patch(
        "/api/v1/calendar/days/2027-05-08",
        json={"day_type": "working_day", "note": "Ручной рабочий выходной"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["source"] == "manual"

    # 2. Создаём ручной день, которого не будет в новом XML
    manual_only_res = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2027-03-01", "day_type": "day_off", "note": "Корпоративный выходной"},
    )
    assert manual_only_res.status_code == 201

    # 3. Создаём ручной праздник на дату, которая появится в новом XML (конфликт)
    holiday_res = await client.post("/api/v1/calendar/holidays", json={"title": "Корпоративный праздник"})
    assert holiday_res.status_code == 201
    corp_holiday_id = holiday_res.json()["id"]

    manual_conflict_res = await client.post(
        "/api/v1/calendar/days",
        json={
            "day_date": "2027-04-30",
            "day_type": "holiday",
            "holiday_id": corp_holiday_id,
            "note": "Ручной праздник",
        },
    )
    assert manual_conflict_res.status_code == 201

    # 4. Удаляем ранее импортированный xml_import-день вручную
    delete_res = await client.delete("/api/v1/calendar/days/2027-02-22")
    assert delete_res.status_code == 204

    # Повторный импорт v2 (overwrite_manual=false по умолчанию):
    # - 02.20 отсутствует в v2 -> deleted (+1)
    # - 02.22 отсутствовал в БД (удалён вручную) и есть в v2 -> created (+1)
    # - 04.30 в БД manual и есть в v2 -> skipped_manual
    # - 05.08 в БД manual и есть в v2 -> skipped_manual
    # - 05.09, 05.10 в БД xml_import и есть в v2 -> updated (+2)
    # - 06.11 новый в v2 -> created (+1)
    # - 03.01 в БД manual и отсутствует в v2 -> сохранён, не удаляется и не в skipped_manual
    xml_v2 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.11.15" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="02.22" t="1" f="02.20"/>
        <day d="04.30" t="2"/>
        <day d="05.08" t="2"/>
        <day d="05.09" t="1" h="1"/>
        <day d="05.10" t="1" f="05.08"/>
        <day d="06.11" t="2"/>
    </days>
</calendar>""".encode()

    second = await client.post("/api/v1/calendar/import", files={"file": ("v2.xml", xml_v2, "application/xml")})
    assert second.status_code == 200
    second_body = second.json()
    assert second_body["year"] == 2027
    assert second_body["xml_date"] == "2026-11-15"
    assert datetime.fromisoformat(second_body["imported_at"]) >= first_imported_at
    assert second_body["overwrite_manual"] is False
    assert second_body["created"] == 2
    assert second_body["updated"] == 2
    assert second_body["deleted"] == 1
    assert second_body["skipped_manual"] == 2
    assert second_body["skipped_manual_dates"] == ["2027-04-30", "2027-05-08"]

    # Проверяем итоговое состояние через GET
    cal_res = await client.get("/api/v1/calendar", params={"year": 2027})
    assert cal_res.status_code == 200
    cal_body = cal_res.json()
    assert cal_body["years"][0]["xml_date"] == "2026-11-15"

    days_by_date = {day["day_date"]: day for day in cal_body["days"]}
    assert "2027-02-20" not in days_by_date

    # Ручные дни сохранены без изменений
    assert days_by_date["2027-03-01"]["source"] == "manual"
    assert days_by_date["2027-03-01"]["day_type"] == "day_off"
    assert days_by_date["2027-03-01"]["note"] == "Корпоративный выходной"

    assert days_by_date["2027-04-30"]["source"] == "manual"
    assert days_by_date["2027-04-30"]["day_type"] == "holiday"
    assert days_by_date["2027-04-30"]["holiday"]["title"] == "Корпоративный праздник"
    assert days_by_date["2027-04-30"]["note"] == "Ручной праздник"

    assert days_by_date["2027-05-08"]["source"] == "manual"
    assert days_by_date["2027-05-08"]["day_type"] == "working_day"
    assert days_by_date["2027-05-08"]["note"] == "Ручной рабочий выходной"

    # Обновлённые и добавленные XML-дни
    assert days_by_date["2027-05-10"]["source"] == "xml_import"
    assert days_by_date["2027-05-10"]["transferred_from"] == "2027-05-08"
    assert days_by_date["2027-02-22"]["source"] == "xml_import"
    assert days_by_date["2027-06-11"]["source"] == "xml_import"
    assert days_by_date["2027-06-11"]["day_type"] == "shortened"


async def test_reimport_with_overwrite_manual_true_resets_and_deletes_manual_days(client: AsyncClient) -> None:
    """Повторный импорт с overwrite_manual=true перезаписывает и удаляет ручные правки года."""
    xml_v1 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="02.20" t="2"/>
        <day d="05.08" t="2"/>
        <day d="05.09" t="1" h="1"/>
    </days>
</calendar>""".encode()

    first = await client.post("/api/v1/calendar/import", files={"file": ("v1.xml", xml_v1, "application/xml")})
    assert first.status_code == 200

    # Ручное редактирование дня из XML (05.08: shortened -> working_day + note)
    patch_res = await client.patch(
        "/api/v1/calendar/days/2027-05-08",
        json={"day_type": "working_day", "note": "Будет перезаписано"},
    )
    assert patch_res.status_code == 200

    # Ручной праздник на дату, которая в v2 станет обычным сокращённым днём (04.30)
    holiday_res = await client.post("/api/v1/calendar/holidays", json={"title": "Временный праздник"})
    assert holiday_res.status_code == 201
    holiday_id = holiday_res.json()["id"]

    manual_conflict = await client.post(
        "/api/v1/calendar/days",
        json={
            "day_date": "2027-04-30",
            "day_type": "holiday",
            "holiday_id": holiday_id,
            "note": "Удалится при overwrite_manual=true",
        },
    )
    assert manual_conflict.status_code == 201

    # Ручной день на дату, отсутствующую в v2 (03.01) -> должен быть удалён
    manual_absent = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2027-03-01", "day_type": "day_off", "note": "Исчезнет при сбросе"},
    )
    assert manual_absent.status_code == 201

    # Переимпорт v2 с overwrite_manual=true:
    # - 02.20 (xml_import) отсутствует в v2 -> deleted (+1)
    # - 03.01 (manual) отсутствует в v2 -> deleted (+1)
    # - 04.30 (manual holiday) в v2 как t="2" -> updated (+1), holiday_id и note сброшены
    # - 05.08 (manual working_day) в v2 как t="2" -> updated (+1), note сброшен
    # - 05.09 (xml_import) -> updated (+1)
    # - 06.11 новый в v2 -> created (+1)
    xml_v2 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.12.01" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="04.30" t="2"/>
        <day d="05.08" t="2"/>
        <day d="05.09" t="1" h="1"/>
        <day d="06.11" t="2"/>
    </days>
</calendar>""".encode()

    resync = await client.post(
        "/api/v1/calendar/import",
        params={"overwrite_manual": True},
        files={"file": ("v2.xml", xml_v2, "application/xml")},
    )
    assert resync.status_code == 200
    body = resync.json()
    assert body["overwrite_manual"] is True
    assert body["xml_date"] == "2026-12-01"
    assert body["created"] == 1
    assert body["updated"] == 3
    assert body["deleted"] == 2
    assert body["skipped_manual"] == 0
    assert body["skipped_manual_dates"] == []

    # Проверяем, что ручной день 2027-03-01 физически удалён
    deleted_day = await client.get("/api/v1/calendar/days/2027-03-01")
    assert deleted_day.status_code == 404

    cal_body = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    days_by_date = {day["day_date"]: day for day in cal_body["days"]}
    assert set(days_by_date.keys()) == {"2027-04-30", "2027-05-08", "2027-05-09", "2027-06-11"}

    assert days_by_date["2027-04-30"]["day_type"] == "shortened"
    assert days_by_date["2027-04-30"]["holiday"] is None
    assert days_by_date["2027-04-30"]["source"] == "xml_import"
    assert days_by_date["2027-04-30"]["note"] is None

    assert days_by_date["2027-05-08"]["day_type"] == "shortened"
    assert days_by_date["2027-05-08"]["source"] == "xml_import"
    assert days_by_date["2027-05-08"]["note"] is None


async def test_first_xml_import_respects_preexisting_manual_days_by_overwrite_flag(client: AsyncClient) -> None:
    """Первый импорт XML на год с предсозданными ручными правками уважает overwrite_manual."""
    # Создаём ручные дни за 2028 год до любого XML-импорта
    manual_conflict = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-05-08", "day_type": "day_off", "note": "Ручной перенос до XML"},
    )
    assert manual_conflict.status_code == 201

    manual_extra = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2028-03-06", "day_type": "day_off", "note": "Дополнительный выходной"},
    )
    assert manual_extra.status_code == 201

    xml_2028 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2028" lang="ru" date="2027.10.10" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.08" t="2"/>
        <day d="05.09" t="1" h="1"/>
    </days>
</calendar>""".encode()

    # Первый импорт по умолчанию (overwrite_manual=false): конфликтующий ручной день пропущен, внефайловый сохранён
    first_import = await client.post("/api/v1/calendar/import", files={"file": ("2028.xml", xml_2028, "application/xml")})
    assert first_import.status_code == 200
    first_body = first_import.json()
    assert first_body["created"] == 1
    assert first_body["updated"] == 0
    assert first_body["deleted"] == 0
    assert first_body["skipped_manual"] == 1
    assert first_body["skipped_manual_dates"] == ["2028-05-08"]

    day_0508 = (await client.get("/api/v1/calendar/days/2028-05-08")).json()
    assert day_0508["source"] == "manual"
    assert day_0508["day_type"] == "day_off"

    day_0306 = (await client.get("/api/v1/calendar/days/2028-03-06")).json()
    assert day_0306["source"] == "manual"

    # Повторный импорт с overwrite_manual=true перезаписывает 2028-05-08 и удаляет 2028-03-06
    overwrite_import = await client.post(
        "/api/v1/calendar/import",
        params={"overwrite_manual": True},
        files={"file": ("2028.xml", xml_2028, "application/xml")},
    )
    assert overwrite_import.status_code == 200
    overwrite_body = overwrite_import.json()
    assert overwrite_body["created"] == 0
    assert overwrite_body["updated"] == 2
    assert overwrite_body["deleted"] == 1
    assert overwrite_body["skipped_manual"] == 0
    assert overwrite_body["skipped_manual_dates"] == []

    assert (await client.get("/api/v1/calendar/days/2028-03-06")).status_code == 404
    reset_0508 = (await client.get("/api/v1/calendar/days/2028-05-08")).json()
    assert reset_0508["source"] == "xml_import"
    assert reset_0508["day_type"] == "shortened"
    assert reset_0508["note"] is None


async def test_reimport_empty_days_and_isolation_between_years(client: AsyncClient) -> None:
    """Синхронизация затрагивает только целевой год, не повреждая соседние годы."""
    xml_2027 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <days>
        <day d="02.20" t="2"/>
        <day d="04.30" t="2"/>
    </days>
</calendar>"""
    xml_2028 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2028" lang="ru" date="2027.09.30" country="ru">
    <days>
        <day d="02.22" t="2"/>
    </days>
</calendar>"""

    r_2027 = await client.post("/api/v1/calendar/import", files={"file": ("2027.xml", xml_2027, "application/xml")})
    assert r_2027.status_code == 200
    r_2028 = await client.post("/api/v1/calendar/import", files={"file": ("2028.xml", xml_2028, "application/xml")})
    assert r_2028.status_code == 200

    assert (await client.post("/api/v1/calendar/days", json={"day_date": "2027-03-01", "day_type": "day_off"})).status_code == 201
    assert (await client.post("/api/v1/calendar/days", json={"day_date": "2028-03-06", "day_type": "day_off"})).status_code == 201

    empty_2027 = (
        b'<?xml version="1.0" encoding="UTF-8"?><calendar year="2027" lang="ru" date="2026.12.20" country="ru"><days/></calendar>'
    )

    # overwrite_manual=false удаляет оба xml_import-дня 2027 года, сохраняет ручной 2027-03-01 и весь 2028 год
    res_false = await client.post("/api/v1/calendar/import", files={"file": ("empty.xml", empty_2027, "application/xml")})
    assert res_false.status_code == 200
    assert res_false.json()["deleted"] == 2
    assert res_false.json()["skipped_manual"] == 0

    cal_2027 = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    assert [day["day_date"] for day in cal_2027["days"]] == ["2027-03-01"]

    cal_2028 = (await client.get("/api/v1/calendar", params={"year": 2028})).json()
    assert [day["day_date"] for day in cal_2028["days"]] == ["2028-02-22", "2028-03-06"]

    # overwrite_manual=true удаляет оставшийся ручной день 2027-03-01, но не трогает 2028 год
    res_true = await client.post(
        "/api/v1/calendar/import",
        params={"overwrite_manual": True},
        files={"file": ("empty.xml", empty_2027, "application/xml")},
    )
    assert res_true.status_code == 200
    assert res_true.json()["deleted"] == 1

    cal_2027_after = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    assert cal_2027_after["days"] == []
    assert len(cal_2027_after["years"]) == 1
    assert cal_2027_after["years"][0]["xml_date"] == "2026-12-20"

    cal_2028_after = (await client.get("/api/v1/calendar", params={"year": 2028})).json()
    assert [day["day_date"] for day in cal_2028_after["days"]] == ["2028-02-22", "2028-03-06"]


async def test_reimport_updates_year_metadata_and_sorts_skipped_manual_dates(client: AsyncClient) -> None:
    """Повторный импорт обновляет метаданные года и возвращает skipped_manual_dates отсортированными."""
    xml_v1 = b'<calendar year="2027" lang="ru" date="2026.09.30" country="ru"/>'
    r1 = await client.post("/api/v1/calendar/import", files={"file": ("v1.xml", xml_v1, "application/xml")})
    assert r1.status_code == 200
    first_imported_at = datetime.fromisoformat(r1.json()["imported_at"])

    # Создаём три ручных дня вразнобой
    for day_date in ("2027-11-05", "2027-01-11", "2027-06-11"):
        res = await client.post("/api/v1/calendar/days", json={"day_date": day_date, "day_type": "day_off"})
        assert res.status_code == 201

    # В XML даты идут в обратном порядке и обновлены атрибуты корня (lang, date, country)
    xml_v2 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="en" date="2026.12.31" country="RU">
    <days>
        <day d="11.05" t="2"/>
        <day d="06.11" t="2"/>
        <day d="01.11" t="2"/>
    </days>
</calendar>"""
    r2 = await client.post("/api/v1/calendar/import", files={"file": ("v2.xml", xml_v2, "application/xml")})
    assert r2.status_code == 200
    r2_body = r2.json()
    assert r2_body["skipped_manual"] == 3
    assert r2_body["skipped_manual_dates"] == ["2027-01-11", "2027-06-11", "2027-11-05"]

    cal = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    year_meta = cal["years"][0]
    assert year_meta["xml_date"] == "2026-12-31"
    assert year_meta["lang"] == "en"
    assert year_meta["country"] == "ru"
    assert datetime.fromisoformat(year_meta["imported_at"]) > first_imported_at


async def test_reimport_validation_error_with_overwrite_manual_true_rolls_back(client: AsyncClient) -> None:
    """Ошибка валидации XML при overwrite_manual=true не удаляет и не перезаписывает данные года."""
    xml_v1 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <days>
        <day d="02.20" t="2"/>
    </days>
</calendar>"""
    r1 = await client.post("/api/v1/calendar/import", files={"file": ("v1.xml", xml_v1, "application/xml")})
    assert r1.status_code == 200
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2027-03-01", "day_type": "day_off", "note": "Не должна исчезнуть"},
        )
    ).status_code == 201

    invalid_v2 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.12.01" country="ru">
    <days>
        <day d="02.30" t="2"/>
    </days>
</calendar>"""
    failed = await client.post(
        "/api/v1/calendar/import",
        params={"overwrite_manual": True},
        files={"file": ("invalid.xml", invalid_v2, "application/xml")},
    )
    assert failed.status_code == 422

    cal = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    assert cal["years"][0]["xml_date"] == "2026-09-30"
    assert [day["day_date"] for day in cal["days"]] == ["2027-02-20", "2027-03-01"]
    assert cal["days"][1]["source"] == "manual"
    assert cal["days"][1]["note"] == "Не должна исчезнуть"

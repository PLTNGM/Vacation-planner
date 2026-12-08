import pytest
from httpx import AsyncClient


async def _import_xml(client: AsyncClient, filename: str, xml_bytes: bytes) -> None:
    """Импортирует XML производственного календаря и проверяет статус 200 OK."""
    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": (filename, xml_bytes, "application/xml")},
    )
    assert response.status_code == 200


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"year": 2027, "date_from": "2027-01-01"},
        {"year": 2027, "date_to": "2027-12-31"},
        {"year": 2027, "date_from": "2027-01-01", "date_to": "2027-12-31"},
        {"date_from": "2027-01-01"},
        {"date_to": "2027-12-31"},
        {"date_from": "2027-05-10", "date_to": "2027-05-01"},
        {"year": 1899},
        {"year": 2101},
    ],
)
async def test_get_calendar_invalid_query_params_return_422(
    client: AsyncClient,
    params: dict[str, str | int],
) -> None:
    """GET /api/v1/calendar отклоняет неполные, смешанные или некорректные параметры с 422."""
    response = await client.get("/api/v1/calendar", params=params)

    assert response.status_code == 422


async def test_get_calendar_date_range_cross_year_and_single_day(client: AsyncClient) -> None:
    """GET за диапазон дат возвращает ревизии всех пересечённых лет (по порядку) и дни в границах."""
    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.10.01" country="ru">
    <holidays>
        <holiday id="1" title="Новый год"/>
    </holidays>
    <days>
        <day d="12.20" t="2"/>
        <day d="12.31" t="1" f="12.26"/>
    </days>
</calendar>""".encode()
    xml_2028 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2028" lang="ru" date="2027.10.01" country="ru">
    <holidays>
        <holiday id="1" title="Новый год"/>
    </holidays>
    <days>
        <day d="01.01" t="1" h="1"/>
        <day d="01.10" t="2"/>
    </days>
</calendar>""".encode()

    # Импортируем 2028 раньше 2026, чтобы проверить сортировку years по возрастанию year
    await _import_xml(client, "2028.xml", xml_2028)
    await _import_xml(client, "2026.xml", xml_2026)

    # Для 2027 года добавляем только ручное исключение (без ревизии в calendar_years)
    # 2027-01-04 — понедельник
    manual_res = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2027-01-04", "day_type": "day_off"},
    )
    assert manual_res.status_code == 201

    # Диапазон на стыке лет 2026-12-31 .. 2028-01-01 пересекает 2026, 2027 (без метаданных) и 2028
    range_res = await client.get(
        "/api/v1/calendar",
        params={"date_from": "2026-12-31", "date_to": "2028-01-01"},
    )
    assert range_res.status_code == 200
    body = range_res.json()
    assert [item["year"] for item in body["years"]] == [2026, 2028]
    assert [day["day_date"] for day in body["days"]] == [
        "2026-12-31",
        "2027-01-04",
        "2028-01-01",
    ]

    # Граничный случай: диапазон из одного дня (date_from == date_to)
    single_res = await client.get(
        "/api/v1/calendar",
        params={"date_from": "2027-01-04", "date_to": "2027-01-04"},
    )
    assert single_res.status_code == 200
    assert single_res.json()["years"] == []
    assert [day["day_date"] for day in single_res.json()["days"]] == ["2027-01-04"]

    # Диапазон без данных возвращает 200 и пустые списки
    empty_res = await client.get(
        "/api/v1/calendar",
        params={"date_from": "2030-01-01", "date_to": "2030-01-31"},
    )
    assert empty_res.status_code == 200
    assert empty_res.json() == {"years": [], "days": []}


async def test_get_calendar_filters_by_day_type_and_source(client: AsyncClient) -> None:
    """GET фильтрует days по опциональным day_type и source, а невалидные значения отклоняет с 422."""
    xml_2027 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="1"/>
        <day d="05.10" t="1" f="05.09"/>
        <day d="05.15" t="3"/>
    </days>
</calendar>""".encode()
    await _import_xml(client, "2027.xml", xml_2027)

    # Добавляем ручные дни: один shortened (2027-05-08 суббота), один day_off (2027-05-11 вторник)
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2027-05-08", "day_type": "shortened"},
        )
    ).status_code == 201
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2027-05-11", "day_type": "day_off"},
        )
    ).status_code == 201

    # Фильтр только по day_type
    by_type = await client.get(
        "/api/v1/calendar",
        params={"year": 2027, "day_type": "day_off"},
    )
    assert by_type.status_code == 200
    assert len(by_type.json()["years"]) == 1
    assert [day["day_date"] for day in by_type.json()["days"]] == ["2027-05-10", "2027-05-11"]

    # Фильтр только по source в режиме диапазона
    by_source = await client.get(
        "/api/v1/calendar",
        params={"date_from": "2027-05-01", "date_to": "2027-05-31", "source": "manual"},
    )
    assert by_source.status_code == 200
    assert [day["day_date"] for day in by_source.json()["days"]] == ["2027-05-08", "2027-05-11"]

    # Комбинированный фильтр day_type + source
    combined = await client.get(
        "/api/v1/calendar",
        params={"year": 2027, "day_type": "day_off", "source": "xml_import"},
    )
    assert combined.status_code == 200
    assert [day["day_date"] for day in combined.json()["days"]] == ["2027-05-10"]

    # Фильтр, не дающий совпадений в days, всё равно сохраняет years
    no_match = await client.get(
        "/api/v1/calendar",
        params={"year": 2027, "day_type": "holiday", "source": "manual"},
    )
    assert no_match.status_code == 200
    assert len(no_match.json()["years"]) == 1
    assert no_match.json()["days"] == []

    # Невалидные значения фильтров -> 422
    bad_type = await client.get("/api/v1/calendar", params={"year": 2027, "day_type": "weekend"})
    assert bad_type.status_code == 422
    bad_source = await client.get("/api/v1/calendar", params={"year": 2027, "source": "csv"})
    assert bad_source.status_code == 422


async def test_delete_calendar_year_removes_meta_and_days_preserving_other_years_and_holidays(
    client: AsyncClient,
) -> None:
    """DELETE /years/{year} удаляет ревизию и все дни (xml + manual) года, не затрагивая другие годы и праздники."""
    xml_2026 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.10.01" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="1"/>
    </days>
</calendar>""".encode()
    xml_2027 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="1"/>
        <day d="05.10" t="1" f="05.09"/>
    </days>
</calendar>""".encode()

    await _import_xml(client, "2026.xml", xml_2026)
    await _import_xml(client, "2027.xml", xml_2027)
    # Добавляем ручной день в 2027 (2027-06-14 — понедельник)
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2027-06-14", "day_type": "day_off"},
        )
    ).status_code == 201

    delete_res = await client.delete("/api/v1/calendar/years/2027")
    assert delete_res.status_code == 204
    assert delete_res.content == b""

    # 2027 полностью очищен
    cal_2027 = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    assert cal_2027 == {"years": [], "days": []}

    # 2026 и справочник праздников не затронуты
    cal_2026 = (await client.get("/api/v1/calendar", params={"year": 2026})).json()
    assert len(cal_2026["years"]) == 1
    assert [day["day_date"] for day in cal_2026["days"]] == ["2026-05-09"]

    holidays = (await client.get("/api/v1/calendar/holidays")).json()
    assert [h["title"] for h in holidays] == ["День Победы"]

    # Повторное удаление уже пустого года -> 404
    second_delete = await client.delete("/api/v1/calendar/years/2027")
    assert second_delete.status_code == 404


async def test_delete_calendar_year_manual_only_meta_only_boundaries_and_422(client: AsyncClient) -> None:
    """DELETE /years/{year} работает при наличии только дней или только метаданных, соблюдает границы года и 422."""
    # 1. Только ручные дни (без calendar_years), включая граничные даты 2027-01-01 и 2027-12-31
    # Плюс граничные даты соседних лет: 2026-12-31 (четверг) и 2028-01-01 (суббота -> shortened)
    for day_date, day_type in [
        ("2026-12-31", "shortened"),
        ("2027-01-01", "day_off"),  # пятница
        ("2027-12-31", "shortened"),  # пятница
        ("2028-01-01", "shortened"),  # суббота
    ]:
        res = await client.post("/api/v1/calendar/days", json={"day_date": day_date, "day_type": day_type})
        assert res.status_code == 201

    res_manual_only = await client.delete("/api/v1/calendar/years/2027")
    assert res_manual_only.status_code == 204

    assert (await client.get("/api/v1/calendar", params={"year": 2027})).json() == {"years": [], "days": []}
    assert [d["day_date"] for d in (await client.get("/api/v1/calendar", params={"year": 2026})).json()["days"]] == ["2026-12-31"]
    assert [d["day_date"] for d in (await client.get("/api/v1/calendar", params={"year": 2028})).json()["days"]] == ["2028-01-01"]

    # 2. Только метаданные года (импорт XML без дней) -> 204, затем 404
    xml_meta_only = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2029" lang="ru" date="2028.10.01" country="ru">
    <days/>
</calendar>"""
    await _import_xml(client, "2029.xml", xml_meta_only)
    assert (await client.delete("/api/v1/calendar/years/2029")).status_code == 204
    assert (await client.get("/api/v1/calendar", params={"year": 2029})).json() == {"years": [], "days": []}
    assert (await client.delete("/api/v1/calendar/years/2029")).status_code == 404

    # 3. Некорректный год в path -> 422
    assert (await client.delete("/api/v1/calendar/years/1899")).status_code == 422
    assert (await client.delete("/api/v1/calendar/years/2101")).status_code == 422

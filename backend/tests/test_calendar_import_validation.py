import pytest
from httpx import AsyncClient


async def test_import_rejects_file_over_1mb_with_413(client: AsyncClient) -> None:
    """Файл размером более 1 МБ отклоняется со статусом 413 до парсинга XML."""
    oversized_payload = b"<broken-xml>" + b"x" * (1_048_576 - len(b"<broken-xml>") + 1)
    assert len(oversized_payload) == 1_048_577

    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("too_large.xml", oversized_payload, "application/xml")},
    )

    assert response.status_code == 413


async def test_import_accepts_file_of_exact_1mb(client: AsyncClient) -> None:
    """Файл размером ровно 1 МБ (1_048_576 байт) не отклоняется по лимиту размера."""
    prefix = b'<?xml version="1.0" encoding="UTF-8"?>\n<calendar year="2027" country="ru">\n'
    suffix = b"\n</calendar>"
    padding = b" " * (1_048_576 - len(prefix) - len(suffix))
    exact_1mb_payload = prefix + padding + suffix
    assert len(exact_1mb_payload) == 1_048_576

    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("exact_1mb.xml", exact_1mb_payload, "application/xml")},
    )

    assert response.status_code == 200
    assert response.json()["year"] == 2027


@pytest.mark.parametrize(
    "payload",
    [
        b"",
        b"<calendar year='2027'><unclosed>",
        b"\xff\xfe<calendar year='2027'/>",
        b"<not_calendar year='2027'/>",
        b'<?xml version="1.0"?><!DOCTYPE calendar><calendar year="2027"/>',
        b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><calendar year="2027">&xxe;</calendar>',
        (
            b'<?xml version="1.0"?>'
            b"<!DOCTYPE lolz ["
            b'<!ENTITY lol "lol">'
            b'<!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">'
            b'<!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">'
            b"]>"
            b'<calendar year="2027">&lol3;</calendar>'
        ),
    ],
)
async def test_import_rejects_malformed_xxe_dtd_and_xml_bomb_with_422(
    client: AsyncClient,
    payload: bytes,
) -> None:
    """Синтаксически битый XML, DTD, XXE и XML-бомбы отклоняются с кодом 422."""
    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("unsafe.xml", payload, "application/xml")},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, list)
    assert len(detail) >= 1
    assert {"loc", "msg", "type"}.issubset(detail[0].keys())


@pytest.mark.parametrize(
    "calendar_attrs",
    [
        'country="ru"',
        'year="" country="ru"',
        'year="abc" country="ru"',
        'year="20_27" country="ru"',
        'year="1899" country="ru"',
        'year="2101" country="ru"',
        'year="2027" country="by"',
        'year="2027" country=""',
        'year="2027" date="30.09.2026"',
        'year="2027" date="2026.02.30"',
        'year="2027" date=""',
    ],
)
async def test_import_rejects_invalid_root_attributes_with_422(
    client: AsyncClient,
    calendar_attrs: str,
) -> None:
    """Некорректные атрибуты корневого <calendar> отклоняются с кодом 422."""
    payload = f'<?xml version="1.0" encoding="UTF-8"?><calendar {calendar_attrs}/>'.encode()

    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("bad_root.xml", payload, "application/xml")},
    )

    assert response.status_code == 422


async def test_import_validates_expected_year_and_accepts_date_formats(client: AsyncClient) -> None:
    """Параметр expected_year сверяется с year, а date поддерживает YYYY.MM.DD и YYYY-MM-DD."""
    xml_dash_date = b'<calendar year="2027" date="2026-09-30" country="RU"/>'

    mismatch = await client.post(
        "/api/v1/calendar/import",
        params={"expected_year": 2026},
        files={"file": ("calendar.xml", xml_dash_date, "application/xml")},
    )
    assert mismatch.status_code == 422

    matched = await client.post(
        "/api/v1/calendar/import",
        params={"expected_year": 2027},
        files={"file": ("calendar.xml", xml_dash_date, "application/xml")},
    )
    assert matched.status_code == 200
    body = matched.json()
    assert body["year"] == 2027
    assert body["xml_date"] == "2026-09-30"


async def test_import_accepts_expected_year_and_overwrite_manual_in_multipart_form(client: AsyncClient) -> None:
    """Параметры expected_year и overwrite_manual принимаются в multipart form-data и конфликты query+form дают 422."""
    xml_v1 = b'<calendar year="2027" country="ru"/>'
    first = await client.post(
        "/api/v1/calendar/import",
        data={"expected_year": "2027"},
        files={"file": ("v1.xml", xml_v1, "application/xml")},
    )
    assert first.status_code == 200
    assert first.json()["year"] == 2027

    # Несовпадающий expected_year в form-data -> 422
    form_mismatch = await client.post(
        "/api/v1/calendar/import",
        data={"expected_year": "2026"},
        files={"file": ("v1.xml", xml_v1, "application/xml")},
    )
    assert form_mismatch.status_code == 422

    # Создаём ручной день, который должен быть перезаписан при overwrite_manual=true в form-data
    manual_res = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2027-03-01", "day_type": "day_off"},
    )
    assert manual_res.status_code == 201

    xml_v2 = b'<calendar year="2027" country="ru"><days><day d="03.01" t="2"/></days></calendar>'
    form_overwrite = await client.post(
        "/api/v1/calendar/import",
        data={"overwrite_manual": "true", "expected_year": "2027"},
        files={"file": ("v2.xml", xml_v2, "application/xml")},
    )
    assert form_overwrite.status_code == 200
    overwrite_body = form_overwrite.json()
    assert overwrite_body["overwrite_manual"] is True
    assert overwrite_body["updated"] == 1
    assert overwrite_body["skipped_manual"] == 0

    # Конфликт query и form для expected_year -> 422
    year_conflict = await client.post(
        "/api/v1/calendar/import",
        params={"expected_year": 2027},
        data={"expected_year": "2028"},
        files={"file": ("v2.xml", xml_v2, "application/xml")},
    )
    assert year_conflict.status_code == 422

    # Конфликт query и form для overwrite_manual -> 422
    overwrite_conflict = await client.post(
        "/api/v1/calendar/import",
        params={"overwrite_manual": False},
        data={"overwrite_manual": "true"},
        files={"file": ("v2.xml", xml_v2, "application/xml")},
    )
    assert overwrite_conflict.status_code == 422

    # Совпадающие значения в query и form разрешены -> 200
    matching_both = await client.post(
        "/api/v1/calendar/import",
        params={"overwrite_manual": True, "expected_year": 2027},
        data={"overwrite_manual": "true", "expected_year": "2027"},
        files={"file": ("v2.xml", xml_v2, "application/xml")},
    )
    assert matching_both.status_code == 200
    assert matching_both.json()["overwrite_manual"] is True


async def test_import_collects_multiple_root_attribute_errors_in_single_pass(client: AsyncClient) -> None:
    """Несколько ошибок в атрибутах корневого <calendar> возвращаются за один вызов."""
    payload = b'<calendar year="1899" country="by" date="invalid-date"/>'

    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("multi_root_errors.xml", payload, "application/xml")},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    locs = {tuple(item["loc"]) for item in detail}
    assert ("body", "file", "calendar", "@year") in locs
    assert ("body", "file", "calendar", "@country") in locs
    assert ("body", "file", "calendar", "@date") in locs


async def test_import_collects_all_holiday_validation_errors_in_single_pass(client: AsyncClient) -> None:
    """Валидатор за один проход собирает все ошибки в <holidays>: пустые id/title, дубли id и title."""
    payload = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" country="ru">
    <holidays>
        <holiday id="" title="Праздник без id"/>
        <holiday id="1" title="   "/>
        <holiday id="2" title="День Победы"/>
        <holiday id="2" title="День России"/>
        <holiday id="3" title="Новый год"/>
        <holiday id="4" title="  новый год  "/>
    </holidays>
</calendar>""".encode()

    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("bad_holidays.xml", payload, "application/xml")},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    locs = {tuple(item["loc"]) for item in detail}
    assert ("body", "file", "holidays", 0, "@id") in locs
    assert ("body", "file", "holidays", 1, "@title") in locs
    assert ("body", "file", "holidays", 3, "@id") in locs
    assert ("body", "file", "holidays", 5, "@title") in locs
    assert len(detail) == 4


async def test_import_accepts_feb_29_in_leap_year_and_rejects_in_non_leap_year(client: AsyncClient) -> None:
    """Дата 02.29 допускается в високосном году и отклоняется в невисокосном."""
    leap_xml = b'<calendar year="2024" country="ru"><days><day d="02.29" t="2"/></days></calendar>'
    non_leap_xml = b'<calendar year="2027" country="ru"><days><day d="02.29" t="2"/></days></calendar>'

    leap_resp = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("2024.xml", leap_xml, "application/xml")},
    )
    assert leap_resp.status_code == 200
    assert leap_resp.json()["created"] == 1

    non_leap_resp = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("2027.xml", non_leap_xml, "application/xml")},
    )
    assert non_leap_resp.status_code == 422
    assert tuple(non_leap_resp.json()["detail"][0]["loc"]) == ("body", "file", "days", 0, "@d")


@pytest.mark.parametrize(
    ("day_attrs", "expected_attr"),
    [
        ('d="1.5" t="2"', "@d"),
        ('d="1.05" t="2"', "@d"),
        ('d="01.5" t="2"', "@d"),
        ('d="05.08" t="1" f="1.5"', "@f"),
        ('d="05.08" t="1" f="5.9"', "@f"),
    ],
)
async def test_import_rejects_non_two_digit_month_day_format_with_422(
    client: AsyncClient,
    day_attrs: str,
    expected_attr: str,
) -> None:
    """Форматы дат d и f без ровно двух цифр месяца и дня (например, '1.5') отклоняются с 422."""
    payload = (
        f'<?xml version="1.0" encoding="UTF-8"?><calendar year="2027" country="ru"><days><day {day_attrs}/></days></calendar>'
    ).encode()

    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("bad_mm_dd.xml", payload, "application/xml")},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert len(detail) == 1
    assert tuple(detail[0]["loc"]) == ("body", "file", "days", 0, expected_attr)


async def test_import_collects_all_errors_across_root_holidays_and_days_in_single_pass(
    client: AsyncClient,
) -> None:
    """Валидатор за один проход собирает все ошибки в корне, <holidays> и <days>."""
    payload = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" country="us" date="2026.99.01">
    <holidays>
        <holiday id="" title="Праздник без id"/>
        <holiday id="1" title="День Победы"/>
        <holiday id="2" title="день победы"/>
    </holidays>
    <days>
        <day d="02.30" t="1" h="1"/>
        <day d="05.09" t="1" h="1"/>
        <day d="05.09" t="9"/>
        <day d="02.20" t="2" h="1"/>
        <day d="03.08" t="1" h="999"/>
        <day d="04.30" t="2" f="04.30"/>
        <day d="05.01" t="1" f="02.30"/>
        <day d="05.02" t="3" f=""/>
    </days>
</calendar>""".encode()

    response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("all_errors.xml", payload, "application/xml")},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    locs = {tuple(item["loc"]) for item in detail}

    assert ("body", "file", "calendar", "@country") in locs
    assert ("body", "file", "calendar", "@date") in locs
    assert ("body", "file", "holidays", 0, "@id") in locs
    assert ("body", "file", "holidays", 2, "@title") in locs
    assert ("body", "file", "days", 0, "@d") in locs
    assert ("body", "file", "days", 2, "@d") in locs
    assert ("body", "file", "days", 2, "@t") in locs
    assert ("body", "file", "days", 3, "@h") in locs
    assert ("body", "file", "days", 4, "@h") in locs
    assert ("body", "file", "days", 5, "@f") in locs
    assert ("body", "file", "days", 6, "@f") in locs
    assert ("body", "file", "days", 7, "@f") in locs
    assert len(detail) == 12


async def test_import_validation_error_rolls_back_years_holidays_and_days(client: AsyncClient) -> None:
    """При любой ошибке валидации ни ревизия года, ни праздники, ни дни не сохраняются."""
    invalid_xml = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="праздник из откатившегося импорта"/>
    </holidays>
    <days>
        <day d="01.01" t="1" h="1"/>
        <day d="02.30" t="2"/>
    </days>
</calendar>""".encode()

    failed = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("invalid.xml", invalid_xml, "application/xml")},
    )
    assert failed.status_code == 422

    after_failed = await client.get("/api/v1/calendar", params={"year": 2027})
    assert after_failed.status_code == 200
    assert after_failed.json() == {"years": [], "days": []}

    valid_xml = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" date="2026.10.01" country="ru">
    <holidays>
        <holiday id="1" title="Праздник Из Откатившегося Импорта"/>
    </holidays>
    <days>
        <day d="01.01" t="1" h="1"/>
    </days>
</calendar>""".encode()

    succeeded = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("valid.xml", valid_xml, "application/xml")},
    )
    assert succeeded.status_code == 200

    after_valid = await client.get("/api/v1/calendar", params={"year": 2027})
    assert after_valid.status_code == 200
    body = after_valid.json()
    assert len(body["years"]) == 1
    assert body["years"][0]["xml_date"] == "2026-10-01"
    assert len(body["days"]) == 1
    assert body["days"][0]["holiday"]["title"] == "Праздник Из Откатившегося Импорта"


async def test_failed_reimport_does_not_corrupt_previously_imported_year(client: AsyncClient) -> None:
    """Невалидный повторный импорт не затрагивает ранее сохранённый календарь года."""
    valid_v1 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" date="2026.09.30" country="ru">
    <days>
        <day d="02.20" t="2"/>
    </days>
</calendar>"""
    invalid_v2 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" date="2026.10.15" country="ru">
    <days>
        <day d="04.30" t="2"/>
        <day d="02.29" t="2"/>
    </days>
</calendar>"""

    r1 = await client.post("/api/v1/calendar/import", files={"file": ("v1.xml", valid_v1, "application/xml")})
    assert r1.status_code == 200

    r2 = await client.post("/api/v1/calendar/import", files={"file": ("v2.xml", invalid_v2, "application/xml")})
    assert r2.status_code == 422

    cal = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    assert cal["years"][0]["xml_date"] == "2026-09-30"
    assert [day["day_date"] for day in cal["days"]] == ["2027-02-20"]

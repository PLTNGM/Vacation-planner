from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

FIXTURES_DIR = Path(__file__).resolve().parents[1] / "fixtures"


async def test_get_calendar_empty_year(client: AsyncClient) -> None:
    """Чтение календаря за год без данных возвращает 200 OK и пустые списки."""
    response = await client.get("/api/v1/calendar", params={"year": 2027})

    assert response.status_code == 200
    assert response.json() == {"years": [], "days": []}


async def test_import_calendar_xml_and_read_year(client: AsyncClient) -> None:
    """Первичный импорт XML сохраняет ревизию года, праздники и исключения, доступные через GET."""
    xml_bytes = (FIXTURES_DIR / "calendar.xml").read_bytes()

    import_response = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("calendar.xml", xml_bytes, "application/xml")},
    )

    assert import_response.status_code == 200
    import_body = import_response.json()
    assert import_body["year"] == 2027
    assert import_body["xml_date"] == "2026-09-30"
    assert import_body["imported_at"] is not None
    assert import_body["overwrite_manual"] is False
    assert import_body["created"] == 24
    assert import_body["updated"] == 0
    assert import_body["deleted"] == 0
    assert import_body["skipped_manual"] == 0
    assert import_body["skipped_manual_dates"] == []

    get_response = await client.get("/api/v1/calendar", params={"year": 2027})
    assert get_response.status_code == 200
    calendar_body = get_response.json()

    assert len(calendar_body["years"]) == 1
    assert calendar_body["years"][0]["year"] == 2027
    assert calendar_body["years"][0]["xml_date"] == "2026-09-30"
    assert calendar_body["years"][0]["lang"] == "ru"
    assert calendar_body["years"][0]["country"] == "ru"
    assert calendar_body["years"][0]["last_import_created"] == 24
    assert calendar_body["years"][0]["last_import_updated"] == 0
    assert calendar_body["years"][0]["last_import_deleted"] == 0
    assert calendar_body["years"][0]["last_import_skipped_manual"] == 0

    days = calendar_body["days"]
    assert len(days) == 24
    assert [day["day_date"] for day in days] == sorted(day["day_date"] for day in days)

    days_by_date = {day["day_date"]: day for day in days}
    assert days_by_date["2027-01-01"]["day_type"] == "holiday"
    assert days_by_date["2027-01-01"]["title"] == "Новогодние каникулы"
    assert days_by_date["2027-01-01"]["source"] == "xml_import"
    assert days_by_date["2027-01-01"]["transferred_from"] is None

    assert days_by_date["2027-02-20"]["day_type"] == "shortened"
    assert days_by_date["2027-02-20"]["title"] is None

    assert days_by_date["2027-02-22"]["day_type"] == "day_off"
    assert days_by_date["2027-02-22"]["title"] is None
    assert days_by_date["2027-02-22"]["transferred_from"] == "2027-02-20"

    assert days_by_date["2027-12-31"]["day_type"] == "day_off"
    assert days_by_date["2027-12-31"]["transferred_from"] == "2027-01-03"


async def test_import_working_day_and_stores_holiday_title_on_day(client: AsyncClient) -> None:
    """Импорт маппит t='3' в working_day и сохраняет название праздника прямо в дне-исключении."""
    xml_2027 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="1"/>
        <day d="05.15" t="3"/>
    </days>
</calendar>""".encode()

    xml_2028 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2028" lang="ru" date="2027.10.01" country="ru">
    <holidays>
        <holiday id="10" title="  день победы  "/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="10"/>
    </days>
</calendar>""".encode()

    r1 = await client.post("/api/v1/calendar/import", files={"file": ("2027.xml", xml_2027, "application/xml")})
    assert r1.status_code == 200
    assert r1.json()["created"] == 2

    r2 = await client.post("/api/v1/calendar/import", files={"file": ("2028.xml", xml_2028, "application/xml")})
    assert r2.status_code == 200
    assert r2.json()["created"] == 1

    cal_2027 = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    cal_2028 = (await client.get("/api/v1/calendar", params={"year": 2028})).json()

    days_2027 = {day["day_date"]: day for day in cal_2027["days"]}
    assert days_2027["2027-05-15"]["day_type"] == "working_day"
    assert days_2027["2027-05-15"]["title"] is None
    assert days_2027["2027-05-09"]["title"] == "День Победы"
    assert cal_2028["days"][0]["title"] == "день победы"

    cal_2026 = (await client.get("/api/v1/calendar", params={"year": 2026})).json()
    assert cal_2026 == {"years": [], "days": []}


async def test_reimport_year_updates_and_deletes_xml_days(client: AsyncClient) -> None:
    """Повторный импорт того же года обновляет существующие и удаляет отсутствующие xml_import дни."""
    xml_v1 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <days>
        <day d="02.20" t="2"/>
        <day d="02.22" t="1" f="02.20"/>
    </days>
</calendar>"""
    xml_v2 = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.10.15" country="ru">
    <days>
        <day d="02.20" t="2"/>
        <day d="04.30" t="2"/>
    </days>
</calendar>"""

    first = await client.post("/api/v1/calendar/import", files={"file": ("v1.xml", xml_v1, "application/xml")})
    assert first.status_code == 200
    assert first.json()["created"] == 2

    second = await client.post("/api/v1/calendar/import", files={"file": ("v2.xml", xml_v2, "application/xml")})
    assert second.status_code == 200
    second_body = second.json()
    assert second_body["xml_date"] == "2026-10-15"
    assert second_body["created"] == 1
    assert second_body["updated"] == 1
    assert second_body["deleted"] == 1

    cal = (await client.get("/api/v1/calendar", params={"year": 2027})).json()
    assert [day["day_date"] for day in cal["days"]] == ["2027-02-20", "2027-04-30"]
    assert cal["years"][0]["last_import_created"] == 1
    assert cal["years"][0]["last_import_updated"] == 1
    assert cal["years"][0]["last_import_deleted"] == 1
    assert cal["years"][0]["last_import_skipped_manual"] == 0


async def test_reimport_persists_skipped_manual_and_legacy_nulls_and_check_constraints(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Повторный импорт сохраняет skipped_manual, старые строки с NULL читаются, отрицательные значения отклоняются."""
    manual_res = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2027-04-30", "day_type": "day_off", "note": "Ручная правка"},
    )
    assert manual_res.status_code == 201

    xml_bytes = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.10.20" country="ru">
    <days>
        <day d="02.20" t="2"/>
        <day d="04.30" t="2"/>
    </days>
</calendar>"""
    import_res = await client.post("/api/v1/calendar/import", files={"file": ("v1.xml", xml_bytes, "application/xml")})
    assert import_res.status_code == 200
    assert import_res.json()["skipped_manual"] == 1

    meta = (await client.get("/api/v1/calendar", params={"year": 2027})).json()["years"][0]
    assert meta["last_import_created"] == 1
    assert meta["last_import_updated"] == 0
    assert meta["last_import_deleted"] == 0
    assert meta["last_import_skipped_manual"] == 1

    async with db_session_factory() as session:
        await session.execute(text("INSERT INTO calendar_years (year, lang, country) VALUES (2026, 'ru', 'ru')"))
        await session.commit()

    legacy_meta = (await client.get("/api/v1/calendar", params={"year": 2026})).json()["years"][0]
    assert legacy_meta["last_import_created"] is None
    assert legacy_meta["last_import_updated"] is None
    assert legacy_meta["last_import_deleted"] is None
    assert legacy_meta["last_import_skipped_manual"] is None

    async with db_session_factory() as session:
        with pytest.raises(IntegrityError):
            await session.execute(text("UPDATE calendar_years SET last_import_created = -1 WHERE year = 2026"))
            await session.commit()
        await session.rollback()

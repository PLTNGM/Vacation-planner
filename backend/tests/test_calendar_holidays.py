from httpx import AsyncClient


async def test_list_holidays_empty(client: AsyncClient) -> None:
    """Пустой справочник праздников возвращает 200 OK и пустой список."""
    response = await client.get("/api/v1/calendar/holidays")

    assert response.status_code == 200
    assert response.json() == []


async def test_create_holiday_and_list_sorted(client: AsyncClient) -> None:
    """POST создаёт праздник с нормализацией title, а GET возвращает отсортированный список."""
    r1 = await client.post("/api/v1/calendar/holidays", json={"title": "  Новый год  "})
    assert r1.status_code == 201
    h1 = r1.json()
    assert h1 == {"id": 1, "title": "Новый год"}

    r2 = await client.post("/api/v1/calendar/holidays", json={"title": "День Победы"})
    assert r2.status_code == 201
    h2 = r2.json()
    assert h2 == {"id": 2, "title": "День Победы"}

    r3 = await client.post("/api/v1/calendar/holidays", json={"title": "8 Марта"})
    assert r3.status_code == 201

    list_response = await client.get("/api/v1/calendar/holidays")
    assert list_response.status_code == 200
    assert [item["title"] for item in list_response.json()] == ["8 Марта", "День Победы", "Новый год"]


async def test_create_holiday_validation_errors(client: AsyncClient) -> None:
    """Пустое, состоящее из пробелов или длиннее 255 символов название отклоняется с 422."""
    empty_res = await client.post("/api/v1/calendar/holidays", json={"title": ""})
    assert empty_res.status_code == 422

    blank_res = await client.post("/api/v1/calendar/holidays", json={"title": "   \t\n  "})
    assert blank_res.status_code == 422

    too_long_res = await client.post("/api/v1/calendar/holidays", json={"title": "а" * 256})
    assert too_long_res.status_code == 422

    boundary_res = await client.post("/api/v1/calendar/holidays", json={"title": f"  {'а' * 255}  "})
    assert boundary_res.status_code == 201
    assert len(boundary_res.json()["title"]) == 255


async def test_create_holiday_case_insensitive_conflict(client: AsyncClient) -> None:
    """Создание дубликата праздника без учёта регистра и пробелов возвращает 409 Conflict."""
    first = await client.post("/api/v1/calendar/holidays", json={"title": "День Победы"})
    assert first.status_code == 201

    duplicate = await client.post("/api/v1/calendar/holidays", json={"title": "  день победы  "})
    assert duplicate.status_code == 409


async def test_update_holiday_rename_and_same_row_case_change(client: AsyncClient) -> None:
    """PATCH переименовывает праздник и допускает смену регистра у той же записи."""
    created = (await client.post("/api/v1/calendar/holidays", json={"title": "День Победы"})).json()
    holiday_id = created["id"]

    case_update = await client.patch(f"/api/v1/calendar/holidays/{holiday_id}", json={"title": "  день победы  "})
    assert case_update.status_code == 200
    assert case_update.json() == {"id": holiday_id, "title": "день победы"}

    rename = await client.patch(f"/api/v1/calendar/holidays/{holiday_id}", json={"title": "  9 Мая  "})
    assert rename.status_code == 200
    assert rename.json() == {"id": holiday_id, "title": "9 Мая"}


async def test_update_holiday_not_found_conflict_and_validation(client: AsyncClient) -> None:
    """PATCH возвращает 404 для отсутствующего ID, 409 при конфликте с другим праздником и 422 при невалидном title."""
    missing = await client.patch("/api/v1/calendar/holidays/999", json={"title": "Новый год"})
    assert missing.status_code == 404

    h1 = (await client.post("/api/v1/calendar/holidays", json={"title": "Новый год"})).json()
    h2 = (await client.post("/api/v1/calendar/holidays", json={"title": "Рождество"})).json()

    conflict = await client.patch(f"/api/v1/calendar/holidays/{h2['id']}", json={"title": "новый год"})
    assert conflict.status_code == 409

    invalid = await client.patch(f"/api/v1/calendar/holidays/{h1['id']}", json={"title": "   "})
    assert invalid.status_code == 422


async def test_delete_holiday_success_and_not_found(client: AsyncClient) -> None:
    """DELETE удаляет неиспользуемый праздник (204) и возвращает 404 для отсутствующего ID."""
    created = (await client.post("/api/v1/calendar/holidays", json={"title": "День знаний"})).json()
    holiday_id = created["id"]

    deleted = await client.delete(f"/api/v1/calendar/holidays/{holiday_id}")
    assert deleted.status_code == 204
    assert deleted.content == b""

    after_list = await client.get("/api/v1/calendar/holidays")
    assert after_list.status_code == 200
    assert after_list.json() == []

    missing = await client.delete(f"/api/v1/calendar/holidays/{holiday_id}")
    assert missing.status_code == 404


async def test_delete_holiday_referenced_by_calendar_day_returns_409(client: AsyncClient) -> None:
    """DELETE возвращает 409 Conflict, если на праздник ссылается хотя бы один праздничный день."""
    xml_bytes = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.09" t="1" h="1"/>
    </days>
</calendar>""".encode()
    imported = await client.post("/api/v1/calendar/import", files={"file": ("2027.xml", xml_bytes, "application/xml")})
    assert imported.status_code == 200

    holidays = (await client.get("/api/v1/calendar/holidays")).json()
    assert len(holidays) == 1
    holiday_id = holidays[0]["id"]

    delete_res = await client.delete(f"/api/v1/calendar/holidays/{holiday_id}")
    assert delete_res.status_code == 409

    still_exists = (await client.get("/api/v1/calendar/holidays")).json()
    assert still_exists == [{"id": holiday_id, "title": "День Победы"}]

from httpx import AsyncClient


async def test_list_roles_empty(client: AsyncClient) -> None:
    """Пустой справочник ролей возвращает 200 OK и пустой список."""
    response = await client.get("/api/v1/roles")

    assert response.status_code == 200
    assert response.json() == []


async def test_create_role_and_list_sorted(client: AsyncClient) -> None:
    """POST создаёт роль с нормализацией полей, а GET возвращает список по LOWER(name) ASC, id ASC."""
    r1 = await client.post(
        "/api/v1/roles",
        json={"name": "  разработчик  ", "description": "   ", "color": "#3b82f6"},
    )
    assert r1.status_code == 201
    role1 = r1.json()
    assert role1["id"] == 1
    assert role1["name"] == "разработчик"
    assert role1["description"] is None
    assert role1["color"] == "#3B82F6"
    assert "created_at" in role1
    assert "updated_at" in role1

    r2 = await client.post(
        "/api/v1/roles",
        json={"name": "Аналитик", "description": "  Бизнес и системный анализ  ", "color": " #aabbcc "},
    )
    assert r2.status_code == 201
    role2 = r2.json()
    assert role2["id"] == 2
    assert role2["name"] == "Аналитик"
    assert role2["description"] == "Бизнес и системный анализ"
    assert role2["color"] == "#AABBCC"

    r3 = await client.post(
        "/api/v1/roles",
        json={"name": "QA-инженер", "color": "#10B981"},
    )
    assert r3.status_code == 201

    list_response = await client.get("/api/v1/roles")
    assert list_response.status_code == 200
    assert [item["name"] for item in list_response.json()] == ["QA-инженер", "Аналитик", "разработчик"]


async def test_create_role_validation_errors(client: AsyncClient) -> None:
    """Некорректные name, description или color отклоняются с 422, а граничные длины допускаются."""
    empty_name = await client.post("/api/v1/roles", json={"name": "", "color": "#3B82F6"})
    assert empty_name.status_code == 422

    blank_name = await client.post("/api/v1/roles", json={"name": "   \t\n  ", "color": "#3B82F6"})
    assert blank_name.status_code == 422

    too_long_name = await client.post("/api/v1/roles", json={"name": "а" * 101, "color": "#3B82F6"})
    assert too_long_name.status_code == 422

    too_long_desc = await client.post(
        "/api/v1/roles",
        json={"name": "Роль", "description": "б" * 256, "color": "#3B82F6"},
    )
    assert too_long_desc.status_code == 422

    for bad_color in ("3B82F6", "#3B82F", "#3B82F61", "#GGGGGG", "#3B8", ""):
        res = await client.post("/api/v1/roles", json={"name": "Роль", "color": bad_color})
        assert res.status_code == 422, bad_color

    boundary = await client.post(
        "/api/v1/roles",
        json={"name": f"  {'а' * 100}  ", "description": f"  {'б' * 255}  ", "color": "#09afAF"},
    )
    assert boundary.status_code == 201
    data = boundary.json()
    assert len(data["name"]) == 100
    assert len(data["description"]) == 255
    assert data["color"] == "#09AFAF"


async def test_create_role_case_insensitive_conflict(client: AsyncClient) -> None:
    """Создание роли с дублирующимся названием без учёта регистра и пробелов возвращает 409 Conflict."""
    first = await client.post("/api/v1/roles", json={"name": "Аналитик", "color": "#3B82F6"})
    assert first.status_code == 201

    duplicate = await client.post("/api/v1/roles", json={"name": "  аналитик  ", "color": "#10B981"})
    assert duplicate.status_code == 409


async def test_get_role_by_id_and_errors(client: AsyncClient) -> None:
    """GET /{role_id} возвращает карточку роли (200), 404 для отсутствующей и 422 для невалидного ID."""
    created = (
        await client.post(
            "/api/v1/roles",
            json={"name": "Техпис", "description": "Документация", "color": "#f59e0b"},
        )
    ).json()

    fetched = await client.get(f"/api/v1/roles/{created['id']}")
    assert fetched.status_code == 200
    assert fetched.json() == created

    missing = await client.get("/api/v1/roles/999")
    assert missing.status_code == 404

    invalid_type = await client.get("/api/v1/roles/abc")
    assert invalid_type.status_code == 422

    non_positive = await client.get("/api/v1/roles/0")
    assert non_positive.status_code == 422


async def test_update_role_partial_and_reset_description(client: AsyncClient) -> None:
    """PATCH частично обновляет поля через model_fields_set, нормализует color и сбрасывает description."""
    created = (
        await client.post(
            "/api/v1/roles",
            json={"name": "Аналитик", "description": "Системный анализ", "color": "#3B82F6"},
        )
    ).json()
    role_id = created["id"]

    empty_patch = await client.patch(f"/api/v1/roles/{role_id}", json={})
    assert empty_patch.status_code == 200
    assert empty_patch.json()["name"] == "Аналитик"
    assert empty_patch.json()["description"] == "Системный анализ"
    assert empty_patch.json()["color"] == "#3B82F6"

    color_only = await client.patch(f"/api/v1/roles/{role_id}", json={"color": " #ff00aa "})
    assert color_only.status_code == 200
    assert color_only.json()["name"] == "Аналитик"
    assert color_only.json()["description"] == "Системный анализ"
    assert color_only.json()["color"] == "#FF00AA"

    clear_desc_null = await client.patch(f"/api/v1/roles/{role_id}", json={"description": None})
    assert clear_desc_null.status_code == 200
    assert clear_desc_null.json()["description"] is None

    set_desc = await client.patch(f"/api/v1/roles/{role_id}", json={"description": "  Новое описание  "})
    assert set_desc.status_code == 200
    assert set_desc.json()["description"] == "Новое описание"

    clear_desc_blank = await client.patch(f"/api/v1/roles/{role_id}", json={"description": "   "})
    assert clear_desc_blank.status_code == 200
    assert clear_desc_blank.json()["description"] is None

    case_rename = await client.patch(f"/api/v1/roles/{role_id}", json={"name": "  аналитик  "})
    assert case_rename.status_code == 200
    assert case_rename.json()["name"] == "аналитик"


async def test_update_role_errors_and_conflict(client: AsyncClient) -> None:
    """PATCH возвращает 404 при отсутствии роли, 409 при конфликте имени и 422 при null/невалидных обязательных полях."""
    missing = await client.patch("/api/v1/roles/999", json={"name": "Новая роль"})
    assert missing.status_code == 404

    r1 = (await client.post("/api/v1/roles", json={"name": "Аналитик", "color": "#3B82F6"})).json()
    r2 = (await client.post("/api/v1/roles", json={"name": "Разработчик", "color": "#10B981"})).json()

    conflict = await client.patch(f"/api/v1/roles/{r2['id']}", json={"name": "  аналитик  "})
    assert conflict.status_code == 409

    null_name = await client.patch(f"/api/v1/roles/{r1['id']}", json={"name": None})
    assert null_name.status_code == 422

    null_color = await client.patch(f"/api/v1/roles/{r1['id']}", json={"color": None})
    assert null_color.status_code == 422

    blank_name = await client.patch(f"/api/v1/roles/{r1['id']}", json={"name": "   "})
    assert blank_name.status_code == 422

    bad_color = await client.patch(f"/api/v1/roles/{r1['id']}", json={"color": "red"})
    assert bad_color.status_code == 422


async def test_delete_role_success_and_not_found(client: AsyncClient) -> None:
    """DELETE физически удаляет роль (204) и возвращает 404 для отсутствующего ID."""
    created = (await client.post("/api/v1/roles", json={"name": "Дизайнер", "color": "#EC4899"})).json()
    role_id = created["id"]

    deleted = await client.delete(f"/api/v1/roles/{role_id}")
    assert deleted.status_code == 204
    assert deleted.content == b""

    after_get = await client.get(f"/api/v1/roles/{role_id}")
    assert after_get.status_code == 404

    after_list = await client.get("/api/v1/roles")
    assert after_list.status_code == 200
    assert after_list.json() == []

    missing = await client.delete(f"/api/v1/roles/{role_id}")
    assert missing.status_code == 404

    invalid = await client.delete("/api/v1/roles/0")
    assert invalid.status_code == 422

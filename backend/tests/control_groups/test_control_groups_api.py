from httpx import AsyncClient


async def test_create_control_group_and_normalization(client: AsyncClient) -> None:
    """POST /api/v1/control-groups создаёт группу, нормализует строки и возвращает 201 Created."""
    response = await client.post(
        "/api/v1/control-groups",
        json={"name": "  Платформа отпусков  ", "description": "  Команда ядра  "},
    )
    assert response.status_code == 201
    payload = response.json()
    assert payload["id"] == 1
    assert payload["name"] == "Платформа отпусков"
    assert payload["description"] == "Команда ядра"
    assert payload["is_active"] is True
    assert isinstance(payload["created_at"], str)
    assert isinstance(payload["updated_at"], str)

    blank_desc_response = await client.post(
        "/api/v1/control-groups",
        json={"name": "Мобильная разработка", "description": "   \t  "},
    )
    assert blank_desc_response.status_code == 201
    assert blank_desc_response.json()["description"] is None


async def test_create_control_group_validation_and_boundaries(client: AsyncClient) -> None:
    """POST отклоняет невалидные поля с 422 и допускает граничные длины 150 и 255."""
    assert (await client.post("/api/v1/control-groups", json={"name": ""})).status_code == 422
    assert (await client.post("/api/v1/control-groups", json={"name": "   \n\t  "})).status_code == 422
    assert (await client.post("/api/v1/control-groups", json={"name": "а" * 151})).status_code == 422
    assert (await client.post("/api/v1/control-groups", json={"name": "Группа", "description": "б" * 256})).status_code == 422

    boundary = await client.post(
        "/api/v1/control-groups",
        json={"name": f"  {'а' * 150}  ", "description": f"  {'б' * 255}  "},
    )
    assert boundary.status_code == 201
    data = boundary.json()
    assert len(data["name"]) == 150
    assert len(data["description"]) == 255


async def test_create_control_group_case_insensitive_conflict(client: AsyncClient) -> None:
    """POST возвращает 409 Conflict при дубле названия без учёта регистра и пробелов."""
    first = await client.post("/api/v1/control-groups", json={"name": "Платформа Core"})
    assert first.status_code == 201

    duplicate = await client.post("/api/v1/control-groups", json={"name": "  платформа core  "})
    assert duplicate.status_code == 409


async def test_list_control_groups_empty_and_validation(client: AsyncClient) -> None:
    """GET /api/v1/control-groups возвращает пустой список с метаданными пагинации и валидирует query-параметры."""
    response = await client.get("/api/v1/control-groups")
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0, "limit": 50, "offset": 0}

    assert (await client.get("/api/v1/control-groups", params={"status": "unknown"})).status_code == 422
    assert (await client.get("/api/v1/control-groups", params={"limit": 0})).status_code == 422
    assert (await client.get("/api/v1/control-groups", params={"limit": 201})).status_code == 422
    assert (await client.get("/api/v1/control-groups", params={"offset": -1})).status_code == 422


async def test_list_control_groups_sorting_search_and_pagination(client: AsyncClient) -> None:
    """GET поддерживает сортировку LOWER(name), id, поиск q (ILIKE) и пагинацию limit/offset."""
    for name in ["Бета 100%", "альфа", "Бета 1000", "Гамма"]:
        created = await client.post("/api/v1/control-groups", json={"name": name})
        assert created.status_code == 201

    full_list = await client.get("/api/v1/control-groups")
    assert full_list.status_code == 200
    body = full_list.json()
    assert body["total"] == 4
    assert body["limit"] == 50
    assert body["offset"] == 0
    assert [item["name"] for item in body["items"]] == ["альфа", "Бета 100%", "Бета 1000", "Гамма"]
    assert all(item["active_members_count"] == 0 for item in body["items"])

    paged = await client.get("/api/v1/control-groups", params={"limit": 2, "offset": 1})
    assert paged.status_code == 200
    paged_body = paged.json()
    assert paged_body["total"] == 4
    assert paged_body["limit"] == 2
    assert paged_body["offset"] == 1
    assert [item["name"] for item in paged_body["items"]] == ["Бета 100%", "Бета 1000"]

    search_res = await client.get("/api/v1/control-groups", params={"q": "  бета 100%  "})
    assert search_res.status_code == 200
    search_body = search_res.json()
    assert search_body["total"] == 1
    assert [item["name"] for item in search_body["items"]] == ["Бета 100%"]

    blank_search = await client.get("/api/v1/control-groups", params={"q": "   "})
    assert blank_search.status_code == 200
    assert blank_search.json()["total"] == 4


async def test_get_control_group_detail_and_not_found(client: AsyncClient) -> None:
    """GET /api/v1/control-groups/{group_id} возвращает карточку группы с пустыми members/role_summary или 404/422."""
    created = (
        await client.post(
            "/api/v1/control-groups",
            json={"name": "Команда аналитики", "description": "Системные аналитики"},
        )
    ).json()
    group_id = created["id"]

    detail = await client.get(f"/api/v1/control-groups/{group_id}")
    assert detail.status_code == 200
    assert detail.json() == {
        **created,
        "members": [],
        "role_summary": [],
    }

    assert (await client.get("/api/v1/control-groups/999")).status_code == 404
    assert (await client.get("/api/v1/control-groups/0")).status_code == 422


async def test_patch_control_group_partial_update_nulls_and_conflicts(client: AsyncClient) -> None:
    """PATCH обновляет только переданные поля, сбрасывает description и отклоняет null для обязательных полей."""
    g1 = (
        await client.post(
            "/api/v1/control-groups",
            json={"name": "Команда А", "description": "Начальное описание"},
        )
    ).json()
    g2 = (await client.post("/api/v1/control-groups", json={"name": "Команда Б"})).json()
    g1_id = g1["id"]

    # Пустой PATCH оставляет поля без изменений
    empty_patch = await client.patch(f"/api/v1/control-groups/{g1_id}", json={})
    assert empty_patch.status_code == 200
    assert empty_patch.json()["name"] == "Команда А"
    assert empty_patch.json()["description"] == "Начальное описание"

    # Смена регистра имени на той же записи допустима; description не передан -> сохраняется
    case_rename = await client.patch(f"/api/v1/control-groups/{g1_id}", json={"name": "  команда а  "})
    assert case_rename.status_code == 200
    assert case_rename.json()["name"] == "команда а"
    assert case_rename.json()["description"] == "Начальное описание"

    # Явный null сбрасывает description в None
    clear_desc = await client.patch(f"/api/v1/control-groups/{g1_id}", json={"description": None})
    assert clear_desc.status_code == 200
    assert clear_desc.json()["description"] is None

    # Пробельное description также нормализуется в None
    await client.patch(f"/api/v1/control-groups/{g1_id}", json={"description": "Новое описание"})
    blank_desc = await client.patch(f"/api/v1/control-groups/{g1_id}", json={"description": "   "})
    assert blank_desc.status_code == 200
    assert blank_desc.json()["description"] is None

    # Явный null для name и is_active отклоняется с 422
    assert (await client.patch(f"/api/v1/control-groups/{g1_id}", json={"name": None})).status_code == 422
    assert (await client.patch(f"/api/v1/control-groups/{g1_id}", json={"is_active": None})).status_code == 422
    assert (await client.patch(f"/api/v1/control-groups/{g1_id}", json={"name": "   "})).status_code == 422

    # Конфликт с другой группой без учёта регистра -> 409
    assert (await client.patch(f"/api/v1/control-groups/{g1_id}", json={"name": "команда б"})).status_code == 409
    assert (await client.patch(f"/api/v1/control-groups/{g2['id']}", json={"name": "КОМАНДА А"})).status_code == 409

    # Отсутствующий ID -> 404, невалидный ID -> 422
    assert (await client.patch("/api/v1/control-groups/999", json={"name": "Новое"})).status_code == 404
    assert (await client.patch("/api/v1/control-groups/0", json={"name": "Новое"})).status_code == 422


async def test_archive_reactivate_status_filters_and_archived_name_conflict(client: AsyncClient) -> None:
    """DELETE архивирует группу (идемпотентно 204), архивное имя остаётся занятым (409), PATCH реактивирует."""
    active_group = (await client.post("/api/v1/control-groups", json={"name": "Активная группа"})).json()
    target_group = (await client.post("/api/v1/control-groups", json={"name": "Архивируемая группа"})).json()
    target_id = target_group["id"]

    # Первое удаление -> 204 и пустое тело
    delete_res = await client.delete(f"/api/v1/control-groups/{target_id}")
    assert delete_res.status_code == 204
    assert delete_res.content == b""

    # Повторное удаление архивной группы идемпотентно возвращает 204
    repeat_delete = await client.delete(f"/api/v1/control-groups/{target_id}")
    assert repeat_delete.status_code == 204

    # Несуществующий и невалидный ID -> 404 / 422
    assert (await client.delete("/api/v1/control-groups/999")).status_code == 404
    assert (await client.delete("/api/v1/control-groups/0")).status_code == 422

    # Карточка архивной группы доступна по ID с is_active=false
    detail = await client.get(f"/api/v1/control-groups/{target_id}")
    assert detail.status_code == 200
    assert detail.json()["is_active"] is False

    # Фильтры status=active | archived | all
    active_list = (await client.get("/api/v1/control-groups")).json()
    assert [item["id"] for item in active_list["items"]] == [active_group["id"]]
    assert active_list["total"] == 1

    archived_list = (await client.get("/api/v1/control-groups", params={"status": "archived"})).json()
    assert [item["id"] for item in archived_list["items"]] == [target_id]
    assert archived_list["total"] == 1

    all_list = (await client.get("/api/v1/control-groups", params={"status": "all"})).json()
    assert [item["id"] for item in all_list["items"]] == [active_group["id"], target_id]
    assert all_list["total"] == 2

    # Архивное имя остаётся глобально занятым (409 при POST и PATCH)
    assert (await client.post("/api/v1/control-groups", json={"name": "архивируемая группа"})).status_code == 409
    assert (
        await client.patch(
            f"/api/v1/control-groups/{active_group['id']}",
            json={"name": "АРХИВИРУЕМАЯ ГРУППА"},
        )
    ).status_code == 409

    # Реактивация через PATCH {"is_active": true}
    reactivated = await client.patch(f"/api/v1/control-groups/{target_id}", json={"is_active": True})
    assert reactivated.status_code == 200
    assert reactivated.json()["is_active"] is True

    after_reactivation = (await client.get("/api/v1/control-groups", params={"status": "active"})).json()
    assert [item["id"] for item in after_reactivation["items"]] == [active_group["id"], target_id]

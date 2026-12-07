from httpx import AsyncClient


async def test_calculate_period_without_calendar_entries_marks_year_unverified(client: AsyncClient) -> None:
    """Расчёт без записей календаря считает все дни (включая Сб/Вс) и помещает год в unverified_years."""
    response = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2027-07-05", "end_date": "2027-07-18"}]},
    )

    assert response.status_code == 200
    assert response.json() == {
        "periods": [
            {
                "start_date": "2027-07-05",
                "end_date": "2027-07-18",
                "calendar_days": 14,
                "vacation_days": 14,
                "excluded_holidays": 0,
            }
        ],
        "total": {
            "calendar_days": 14,
            "vacation_days": 14,
            "excluded_holidays": 0,
        },
        "unverified_years": [2027],
    }


async def test_calculate_excludes_only_holidays_and_counts_other_day_types(client: AsyncClient) -> None:
    """Исключаются только holiday; day_off, shortened, working_day и выходные засчитываются по 1 дню."""
    xml_2027 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="День Победы"/>
    </holidays>
    <days>
        <day d="05.07" t="2"/>
        <day d="05.09" t="1" h="1"/>
        <day d="05.10" t="1" f="05.09"/>
        <day d="05.15" t="3"/>
    </days>
</calendar>""".encode()
    import_res = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("2027.xml", xml_2027, "application/xml")},
    )
    assert import_res.status_code == 200

    response = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2027-05-07", "end_date": "2027-05-16"}]},
    )

    assert response.status_code == 200
    assert response.json() == {
        "periods": [
            {
                "start_date": "2027-05-07",
                "end_date": "2027-05-16",
                "calendar_days": 10,
                "vacation_days": 9,
                "excluded_holidays": 1,
            }
        ],
        "total": {
            "calendar_days": 10,
            "vacation_days": 9,
            "excluded_holidays": 1,
        },
        "unverified_years": [],
    }


async def test_calculate_period_consisting_solely_of_holidays_returns_zero_vacation_days(client: AsyncClient) -> None:
    """Период целиком из праздничных дней валиден и возвращает vacation_days=0."""
    xml_2027 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2027" lang="ru" date="2026.09.30" country="ru">
    <holidays>
        <holiday id="1" title="Новогодние каникулы"/>
    </holidays>
    <days>
        <day d="01.01" t="1" h="1"/>
        <day d="01.02" t="1" h="1"/>
        <day d="01.03" t="1" h="1"/>
    </days>
</calendar>""".encode()
    import_res = await client.post(
        "/api/v1/calendar/import",
        files={"file": ("2027.xml", xml_2027, "application/xml")},
    )
    assert import_res.status_code == 200

    response = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2027-01-01", "end_date": "2027-01-03"}]},
    )

    assert response.status_code == 200
    assert response.json() == {
        "periods": [
            {
                "start_date": "2027-01-01",
                "end_date": "2027-01-03",
                "calendar_days": 3,
                "vacation_days": 0,
                "excluded_holidays": 3,
            }
        ],
        "total": {
            "calendar_days": 3,
            "vacation_days": 0,
            "excluded_holidays": 3,
        },
        "unverified_years": [],
    }


async def test_calculate_manual_exceptions_in_unverified_year_and_sorted_unverified_years(client: AsyncClient) -> None:
    """Ручной holiday учитывается в расчёте, но год без записи в calendar_years попадает в sorted unverified_years."""
    xml_2028 = """<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2028" lang="ru" date="2027.09.30" country="ru">
    <holidays>
        <holiday id="1" title="Новый год"/>
    </holidays>
    <days>
        <day d="01.01" t="1" h="1"/>
    </days>
</calendar>""".encode()
    assert (
        await client.post(
            "/api/v1/calendar/import",
            files={"file": ("2028.xml", xml_2028, "application/xml")},
        )
    ).status_code == 200

    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "Корпоративный праздник"})).json()
    for day_date in ("2027-12-31", "2029-01-01"):
        day_res = await client.post(
            "/api/v1/calendar/days",
            json={"day_date": day_date, "day_type": "holiday", "holiday_id": holiday["id"]},
        )
        assert day_res.status_code == 201

    response = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2027-12-30", "end_date": "2029-01-02"}]},
    )

    # 2027: 30, 31 (2 дня, 1 праздник)
    # 2028: 366 дней (високосный год, 1 праздник 01.01)
    # 2029: 01, 02 (2 дня, 1 праздник)
    # Итого: 370 календарных дней, 3 праздника, 367 списываемых; 2027 и 2029 не подтверждены, 2028 подтверждён
    assert response.status_code == 200
    assert response.json() == {
        "periods": [
            {
                "start_date": "2027-12-30",
                "end_date": "2029-01-02",
                "calendar_days": 370,
                "vacation_days": 367,
                "excluded_holidays": 3,
            }
        ],
        "total": {
            "calendar_days": 370,
            "vacation_days": 367,
            "excluded_holidays": 3,
        },
        "unverified_years": [2027, 2029],
    }


async def test_calculate_rejects_empty_periods_with_422(client: AsyncClient) -> None:
    """Пустой список периодов отклоняется со статусом 422."""
    response = await client.post("/api/v1/vacations/calculate", json={"periods": []})

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert any(item["loc"][:2] == ["body", "periods"] for item in detail)


async def test_calculate_rejects_inverted_period_dates_with_422(client: AsyncClient) -> None:
    """Период с start_date > end_date отклоняется со статусом 422."""
    response = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2027-05-10", "end_date": "2027-05-01"}]},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert any(item["loc"][:3] == ["body", "periods", 0] for item in detail)


async def test_calculate_rejects_years_outside_allowed_range_with_422(client: AsyncClient) -> None:
    """Годы за пределами 1900..2100 отклоняются со статусом 422."""
    too_early = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "1899-12-31", "end_date": "1900-01-05"}]},
    )
    too_late = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2100-12-25", "end_date": "2101-01-01"}]},
    )

    assert too_early.status_code == 422
    assert any(item["loc"] == ["body", "periods", 0, "start_date"] for item in too_early.json()["detail"])

    assert too_late.status_code == 422
    assert any(item["loc"] == ["body", "periods", 0, "end_date"] for item in too_late.json()["detail"])

    boundary_ok = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "1900-01-01", "end_date": "1900-01-01"}]},
    )
    assert boundary_ok.status_code == 200
    assert boundary_ok.json()["unverified_years"] == [1900]


async def test_calculate_openapi_tag_and_single_day_periods(client: AsyncClient) -> None:
    """Эндпоинт зарегистрирован с тегом vacations и корректно считает однодневные периоды."""
    openapi_res = await client.get("/openapi.json")
    assert openapi_res.status_code == 200
    operation = openapi_res.json()["paths"]["/api/v1/vacations/calculate"]["post"]
    assert operation["tags"] == ["vacations"]

    holiday = (await client.post("/api/v1/calendar/holidays", json={"title": "День народного единства"})).json()
    assert (
        await client.post(
            "/api/v1/calendar/days",
            json={"day_date": "2027-11-04", "day_type": "holiday", "holiday_id": holiday["id"]},
        )
    ).status_code == 201

    holiday_day_res = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2027-11-04", "end_date": "2027-11-04"}]},
    )
    assert holiday_day_res.status_code == 200
    assert holiday_day_res.json() == {
        "periods": [
            {
                "start_date": "2027-11-04",
                "end_date": "2027-11-04",
                "calendar_days": 1,
                "vacation_days": 0,
                "excluded_holidays": 1,
            }
        ],
        "total": {"calendar_days": 1, "vacation_days": 0, "excluded_holidays": 1},
        "unverified_years": [2027],
    }

    work_day_res = await client.post(
        "/api/v1/vacations/calculate",
        json={"periods": [{"start_date": "2027-11-05", "end_date": "2027-11-05"}]},
    )
    assert work_day_res.status_code == 200
    assert work_day_res.json()["total"] == {"calendar_days": 1, "vacation_days": 1, "excluded_holidays": 0}

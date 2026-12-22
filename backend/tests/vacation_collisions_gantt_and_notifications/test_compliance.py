from pathlib import Path

from httpx import AsyncClient

from tests.vacation_requests_and_balances._helpers import (
    accrue_year,
    approve_vacation_request,
    cancel_vacation_request,
    create_employee,
    create_vacation_request,
    import_xml,
    reject_vacation_request,
)

CALENDAR_2027_XML = (Path(__file__).resolve().parents[1] / "fixtures" / "calendar.xml").read_bytes()
CALENDAR_2026_XML = b"""<?xml version="1.0" encoding="UTF-8"?>
<calendar year="2026" lang="ru" date="2025.09.30" country="ru">
    <holidays/>
    <days/>
</calendar>
"""


async def test_compliance_validation_not_found_and_empty_year(client: AsyncClient) -> None:
    """Проверяет 404/422 и базовый аудит для сотрудника без заявок в году."""
    not_found_resp = await client.get("/api/v1/employees/999999/compliance", params={"year": 2027})
    assert not_found_resp.status_code == 404

    employee = await create_employee(client, "Иванов", "Иван", "ivanov@example.com")
    emp_id = employee["id"]

    missing_year_resp = await client.get(f"/api/v1/employees/{emp_id}/compliance")
    assert missing_year_resp.status_code == 422

    low_year_resp = await client.get(f"/api/v1/employees/{emp_id}/compliance", params={"year": 1899})
    assert low_year_resp.status_code == 422

    high_year_resp = await client.get(f"/api/v1/employees/{emp_id}/compliance", params={"year": 2101})
    assert high_year_resp.status_code == 422

    resp = await client.get(f"/api/v1/employees/{emp_id}/compliance", params={"year": 2027})
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["employee_id"] == emp_id
    assert data["full_name"] == "Иванов Иван"
    assert data["is_active"] is True
    assert data["year"] == 2027
    assert data["annual_vacation_days"] == 28
    assert data["planned_vacation_days_in_year"] == 0
    assert data["has_violations"] is True

    checks_by_code = {check["code"]: check for check in data["checks"]}
    assert list(checks_by_code.keys()) == [
        "tk_125_min_14_days",
        "annual_quota_distribution",
        "non_working_days_only",
        "unverified_calendar_years",
    ]
    assert checks_by_code["tk_125_min_14_days"]["status"] == "violation"
    assert checks_by_code["tk_125_min_14_days"]["severity"] == "warning"

    assert checks_by_code["annual_quota_distribution"]["status"] == "violation"
    assert checks_by_code["annual_quota_distribution"]["severity"] == "warning"
    assert checks_by_code["annual_quota_distribution"]["details"]["remaining_to_plan"] == 28

    assert checks_by_code["non_working_days_only"]["status"] == "ok"
    assert checks_by_code["non_working_days_only"]["details"]["request_ids"] == []

    assert checks_by_code["unverified_calendar_years"]["status"] == "ok"
    assert checks_by_code["unverified_calendar_years"]["details"]["unverified_years"] == []
    assert checks_by_code["unverified_calendar_years"]["details"]["request_ids"] == []


async def test_compliance_tk_125_quota_and_ignored_statuses(client: AsyncClient) -> None:
    """Проверяет ст. 125 ТК РФ (>= 14 дней и < 14 норма), годовую квоту и игнорирование rejected/cancelled."""
    await import_xml(client, CALENDAR_2027_XML)

    # 1. Сотрудник с годовой нормой < 14 -> tk_125_min_14_days = not_applicable
    short_emp = await create_employee(
        client,
        "Малова",
        "Анна",
        "malova@example.com",
        annual_vacation_days=10,
    )
    short_resp = await client.get(f"/api/v1/employees/{short_emp['id']}/compliance", params={"year": 2027})
    assert short_resp.status_code == 200
    short_data = short_resp.json()
    short_checks = {c["code"]: c for c in short_data["checks"]}
    assert short_checks["tk_125_min_14_days"]["status"] == "not_applicable"
    assert short_checks["annual_quota_distribution"]["status"] == "violation"
    assert short_checks["annual_quota_distribution"]["details"]["remaining_to_plan"] == 10
    assert short_data["has_violations"] is True

    # 2. Сотрудник с нормой 28 дней: 10 + 10 + 8 = 28 (нет части >= 14), + rejected 14 дней не засчитывается
    emp = await create_employee(client, "Петров", "Пётр", "petrov@example.com", annual_vacation_days=28)
    reviewer = await create_employee(client, "Руков", "Олег", "rukov@example.com")
    await accrue_year(client, emp["id"], 2027)
    await accrue_year(client, emp["id"], 2028)

    # Rejected заявка на 14 дней (должна игнорироваться)
    rejected_req = await create_vacation_request(client, emp["id"], "2027-07-05", "2027-07-18")
    await reject_vacation_request(client, rejected_req["id"], reviewer_id=reviewer["id"])

    # Cancelled заявка на 14 дней (должна игнорироваться)
    cancelled_req = await create_vacation_request(client, emp["id"], "2027-08-02", "2027-08-15")
    await cancel_vacation_request(client, cancelled_req["id"], actor_employee_id=emp["id"])

    # Три дробные активные заявки: 10 + 10 + 8 = 28 (ни одна >= 14)
    req1 = await create_vacation_request(client, emp["id"], "2027-03-15", "2027-03-24")  # 10 дн.
    await approve_vacation_request(client, req1["id"], reviewer_id=reviewer["id"])
    await create_vacation_request(client, emp["id"], "2027-04-05", "2027-04-14")  # 10 дн. (pending)
    await create_vacation_request(client, emp["id"], "2027-05-17", "2027-05-24")  # 8 дн. (pending)

    split_resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert split_resp.status_code == 200
    split_data = split_resp.json()
    split_checks = {c["code"]: c for c in split_data["checks"]}
    assert split_data["planned_vacation_days_in_year"] == 28
    assert split_checks["annual_quota_distribution"]["status"] == "ok"
    assert split_checks["annual_quota_distribution"]["details"]["remaining_to_plan"] == 0
    assert split_checks["tk_125_min_14_days"]["status"] == "violation"
    assert split_data["has_violations"] is True

    # 3. Добавим ещё заявку на 14 дней -> теперь все 4 правила ok
    req4 = await create_vacation_request(client, emp["id"], "2027-09-06", "2027-09-19")
    ok_resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert ok_resp.status_code == 200
    ok_data = ok_resp.json()
    ok_checks = {c["code"]: c for c in ok_data["checks"]}
    assert ok_data["planned_vacation_days_in_year"] == 42
    assert ok_data["has_violations"] is False
    assert ok_checks["tk_125_min_14_days"]["status"] == "ok"
    assert ok_checks["tk_125_min_14_days"]["details"]["matching_request_ids"] == [req4["id"]]
    assert ok_checks["annual_quota_distribution"]["status"] == "ok"
    assert ok_checks["annual_quota_distribution"]["details"]["remaining_to_plan"] == 0
    assert ok_checks["non_working_days_only"]["status"] == "ok"
    assert ok_checks["unverified_calendar_years"]["status"] == "ok"


async def test_compliance_cross_year_allocation_and_tk_125_start_year(client: AsyncClient) -> None:
    """Проверяет разбивку переходящего отпуска по границам года и привязку ст. 125 к start_date.year."""
    await import_xml(client, CALENDAR_2026_XML, filename="calendar_2026.xml")
    await import_xml(client, CALENDAR_2027_XML, filename="calendar_2027.xml")

    emp = await create_employee(client, "Сидоров", "Сергей", "sidorov@example.com", annual_vacation_days=28)
    await accrue_year(client, emp["id"], 2026)
    await accrue_year(client, emp["id"], 2027)

    # 2026-12-21..2027-01-12: 23 календарных дня, 8 праздников (01.01..01.08.2027) -> 15 списываемых дней:
    # 11 дней в 2026 (21..31 дек) и 4 дня в 2027 (9..12 янв).
    req = await create_vacation_request(client, emp["id"], "2026-12-21", "2027-01-12")
    assert req["total_vacation_days"] == 15

    resp_2026 = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2026})
    assert resp_2026.status_code == 200
    data_2026 = resp_2026.json()
    checks_2026 = {c["code"]: c for c in data_2026["checks"]}
    assert data_2026["planned_vacation_days_in_year"] == 11
    assert checks_2026["tk_125_min_14_days"]["status"] == "ok"
    assert checks_2026["tk_125_min_14_days"]["details"]["matching_request_ids"] == [req["id"]]
    assert checks_2026["annual_quota_distribution"]["status"] == "violation"
    assert checks_2026["annual_quota_distribution"]["details"]["remaining_to_plan"] == 17

    resp_2027 = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert resp_2027.status_code == 200
    data_2027 = resp_2027.json()
    checks_2027 = {c["code"]: c for c in data_2027["checks"]}
    assert data_2027["planned_vacation_days_in_year"] == 4
    assert checks_2027["tk_125_min_14_days"]["status"] == "violation"
    assert checks_2027["annual_quota_distribution"]["status"] == "violation"
    assert checks_2027["annual_quota_distribution"]["details"]["remaining_to_plan"] == 24


async def test_compliance_non_working_days_only_with_calendar_exceptions(client: AsyncClient) -> None:
    """Проверяет правило non_working_days_only для Сб-Вс, day_off/holiday, working_day и shortened."""
    await import_xml(client, CALENDAR_2026_XML, filename="calendar_2026.xml")
    await import_xml(client, CALENDAR_2027_XML, filename="calendar_2027.xml")

    # Добавим рабочий выходной в субботу 2027-02-13
    wd_resp = await client.post(
        "/api/v1/calendar/days",
        json={"day_date": "2027-02-13", "day_type": "working_day"},
    )
    assert wd_resp.status_code == 201, wd_resp.text

    emp = await create_employee(client, "Кузнецов", "Алексей", "kuznetsov@example.com", annual_vacation_days=28)
    await accrue_year(client, emp["id"], 2027)

    # 1. Только Сб-Вс (2027-02-06..2027-02-07) -> нарушение
    weekend_req = await create_vacation_request(client, emp["id"], "2027-02-06", "2027-02-07")
    # 2. Перенесённый выходной day_off (2027-02-22 пн) + праздник (2027-02-23 вт) -> нарушение
    day_off_req = await create_vacation_request(client, emp["id"], "2027-02-22", "2027-02-23")
    # 3. Рабочий выходной (2027-02-13 сб, working_day) -> рабочий день есть
    await create_vacation_request(client, emp["id"], "2027-02-13", "2027-02-13")
    # 4. Сокращённый день (2027-04-30 пт, shortened) -> рабочий день есть
    await create_vacation_request(client, emp["id"], "2027-04-30", "2027-04-30")
    # 5. Переходящая заявка с рабочим днём в 2026 (2026-12-31 чт) и праздниками в 2027 (2027-01-01..03) -> рабочий день есть
    await create_vacation_request(client, emp["id"], "2026-12-31", "2027-01-03")

    resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert resp.status_code == 200
    data = resp.json()
    checks = {c["code"]: c for c in data["checks"]}

    assert checks["non_working_days_only"]["status"] == "violation"
    assert checks["non_working_days_only"]["severity"] == "warning"
    weekend_id = weekend_req["id"]
    day_off_id = day_off_req["id"]
    assert isinstance(weekend_id, int) and isinstance(day_off_id, int)
    assert checks["non_working_days_only"]["details"]["request_ids"] == sorted([weekend_id, day_off_id])


async def test_compliance_unverified_calendar_years(client: AsyncClient) -> None:
    """Проверяет выявление неподтверждённых ревизий календаря как по unverified_years, так и при удалении года."""
    await import_xml(client, CALENDAR_2027_XML, filename="calendar_2027.xml")

    emp = await create_employee(client, "Смирнов", "Дмитрий", "smirnov@example.com", annual_vacation_days=28)
    await accrue_year(client, emp["id"], 2027)
    await accrue_year(client, emp["id"], 2028)

    # Заявка полностью в подтверждённом 2027 году
    verified_2027_req = await create_vacation_request(client, emp["id"], "2027-07-05", "2027-07-18")
    assert verified_2027_req["unverified_years"] == []

    # Переходящая заявка 2027 -> 2028 (2028 не импортирован)
    cross_req = await create_vacation_request(client, emp["id"], "2027-12-27", "2028-01-09")
    assert cross_req["unverified_years"] == [2028]

    resp_2027 = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert resp_2027.status_code == 200
    checks_2027 = {c["code"]: c for c in resp_2027.json()["checks"]}
    assert checks_2027["unverified_calendar_years"]["status"] == "violation"
    assert checks_2027["unverified_calendar_years"]["details"]["unverified_years"] == [2028]
    assert checks_2027["unverified_calendar_years"]["details"]["request_ids"] == [cross_req["id"]]

    # Удаляем ревизию 2027 года: теперь и заявка в 2027 должна попасть в unverified_calendar_years
    del_resp = await client.delete("/api/v1/calendar/years/2027")
    assert del_resp.status_code == 204, del_resp.text

    resp_after_delete = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert resp_after_delete.status_code == 200
    checks_after = {c["code"]: c for c in resp_after_delete.json()["checks"]}
    assert checks_after["unverified_calendar_years"]["status"] == "violation"
    assert checks_after["unverified_calendar_years"]["details"]["unverified_years"] == [2027, 2028]
    req_id_1 = verified_2027_req["id"]
    req_id_2 = cross_req["id"]
    assert isinstance(req_id_1, int) and isinstance(req_id_2, int)
    assert checks_after["unverified_calendar_years"]["details"]["request_ids"] == sorted([req_id_1, req_id_2])


async def test_compliance_archived_employee_returns_200(client: AsyncClient) -> None:
    """Проверяет, что диагностика для архивного сотрудника возвращает 200 с флагом is_active=false."""
    await import_xml(client, CALENDAR_2027_XML, filename="calendar_2027.xml")

    emp = await create_employee(client, "Орлов", "Виктор", "orlov@example.com", annual_vacation_days=28)
    reviewer = await create_employee(client, "Волкова", "Елена", "volkova@example.com")
    await accrue_year(client, emp["id"], 2027)

    approved_req = await create_vacation_request(client, emp["id"], "2027-06-01", "2027-06-14")
    await approve_vacation_request(client, approved_req["id"], reviewer_id=reviewer["id"])
    # Pending-заявка будет автоматически отменена при архивации сотрудника
    await create_vacation_request(client, emp["id"], "2027-09-01", "2027-09-14")

    archive_resp = await client.delete(f"/api/v1/employees/{emp['id']}")
    assert archive_resp.status_code == 204

    resp = await client.get(f"/api/v1/employees/{emp['id']}/compliance", params={"year": 2027})
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["employee_id"] == emp["id"]
    assert data["is_active"] is False
    # 2027-06-01..2027-06-14 включает праздник 12 июня (итого 13 списываемых дней)
    assert data["planned_vacation_days_in_year"] == 13
    checks = {c["code"]: c for c in data["checks"]}
    assert checks["tk_125_min_14_days"]["status"] == "violation"
    assert checks["annual_quota_distribution"]["status"] == "violation"
    assert checks["annual_quota_distribution"]["details"]["remaining_to_plan"] == 15

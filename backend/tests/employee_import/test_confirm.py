from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.models.account import Account, ResponsibilityScope, SystemRole
from src.models.department import Department
from src.models.employee import Employee
from src.models.employee_import import EmployeeImport, EmployeeImportMode, EmployeeImportStatus
from src.models.position import Position
from src.models.workflow_notification import WorkflowNotification, WorkflowNotificationType
from src.services.security import hash_password
from tests.conftest import AuthClientFactory
from tests.employee_import._helpers import CANONICAL_HEADERS, build_xlsx_bytes

XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def test_confirm_merge_creates_updates_unchanged_archive_dicts_and_syncs_account(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """confirm(merge): создаёт/обновляет/unchanged, сохраняет is_active, создаёт справочники и синхронизирует Account.email."""
    old_updated_at = datetime(2025, 1, 1, 12, 0, tzinfo=UTC)
    async with db_session_factory() as db:
        dept = Department(name="Отдел разработки", is_active=True)
        pos_arch = Position(name="Старая должность", is_active=False)
        db.add_all([dept, pos_arch])
        await db.flush()

        emp_unchanged = Employee(
            tab_number="ТН-1",
            last_name="Неизменный",
            first_name="Николай",
            middle_name="Николаевич",
            email="same@x.ru",
            department_id=dept.id,
            department=dept.name,
            position_id=pos_arch.id,
            position=pos_arch.name,
            annual_vacation_days=28,
            is_active=True,
            updated_at=old_updated_at,
        )
        emp_email_change = Employee(
            tab_number="ТН-2",
            last_name="Сменапочты",
            first_name="Сергей",
            email="old-mail@x.ru",
            department_id=dept.id,
            department=dept.name,
            annual_vacation_days=31,
            is_active=True,
        )
        emp_archived = Employee(
            tab_number="ТН-3",
            last_name="Архивный",
            first_name="Андрей",
            email="arch@x.ru",
            annual_vacation_days=28,
            is_active=False,
        )
        db.add_all([emp_unchanged, emp_email_change, emp_archived])
        await db.flush()

        linked_account = Account(
            employee_id=emp_email_change.id,
            email="old-mail@x.ru",
            password_hash=hash_password("Secret123!"),
            system_role=SystemRole.EMPLOYEE,
            is_active=True,
            responsibility_scope=ResponsibilityScope.NONE,
        )
        db.add(linked_account)
        await db.commit()
        unchanged_id = emp_unchanged.id
        changed_id = emp_email_change.id
        archived_id = emp_archived.id
        linked_acc_id = linked_account.id

    rows = [
        CANONICAL_HEADERS,
        # 2: new employee (default 28 days, new dept & pos)
        ["ТН-10", "Новиков", "Никита", None, "new10@x.ru", "Новый Отдел", "Новая Должность", None],
        # 3: unchanged (different case for dept & archived pos)
        [None, "Неизменный", "Николай", None, "SAME@X.RU", "отдел разработки", "старая должность", None],
        # 4: email change -> syncs Account.email, empty annual_vacation_days preserves 31
        ["ТН-2", "Сменапочты", "Сергей", "Игоревич", "new-mail@x.ru", None, None, None],
        # 5: archived employee updated (is_active stays False)
        ["ТН-3", "Архивный", "Андрей", "Олегович", "arch@x.ru", None, None, 30],
        # 6: error row with its own department (must NOT create department)
        ["ТН-99", "Ошибочный", "Олег", None, "err@x.ru", "Фантомный отдел", "Фантомная должность", 999],
    ]
    preview = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("merge.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
    )
    assert preview.status_code == 200
    import_id = preview.json()["import_id"]

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "merge"},
    )
    assert confirm.status_code == 200
    body = confirm.json()
    assert body["import_id"] == import_id
    assert body["status"] == "completed"
    assert body["mode"] == "merge"
    assert body["total_rows"] == 5
    assert body["created"] == 1
    assert body["updated"] == 2
    assert body["unchanged"] == 1
    assert body["skipped_by_mode"] == 0
    assert body["error_rows"] == 1
    assert body["created_departments"] == ["Новый Отдел"]
    assert body["created_positions"] == ["Новая Должность"]
    assert body["protocol_url"] == f"/api/v1/employees/import/{import_id}/protocol"

    async with db_session_factory() as db:
        new_emp = (await db.execute(select(Employee).where(Employee.email == "new10@x.ru"))).scalar_one()
        assert new_emp.annual_vacation_days == 28
        assert new_emp.department == "Новый Отдел"
        assert new_emp.position == "Новая Должность"

        same_emp = await db.get(Employee, unchanged_id)
        assert same_emp is not None
        assert same_emp.updated_at == old_updated_at
        assert same_emp.tab_number == "ТН-1"
        assert same_emp.middle_name == "Николаевич"

        upd_emp = await db.get(Employee, changed_id)
        assert upd_emp is not None
        assert upd_emp.email == "new-mail@x.ru"
        assert upd_emp.annual_vacation_days == 31
        acc = await db.get(Account, linked_acc_id)
        assert acc is not None
        assert acc.email == "new-mail@x.ru"

        arch_emp = await db.get(Employee, archived_id)
        assert arch_emp is not None
        assert arch_emp.is_active is False
        assert arch_emp.middle_name == "Олегович"
        assert arch_emp.annual_vacation_days == 30

        pos_arch_reloaded = (await db.execute(select(Position).where(Position.name == "Старая должность"))).scalar_one()
        assert pos_arch_reloaded.is_active is False

        # Фантомные справочники из ошибочной строки НЕ созданы
        assert (await db.execute(select(func.count(Department.id)).where(Department.name == "Фантомный отдел"))).scalar_one() == 0
        assert (await db.execute(select(func.count(Position.id)).where(Position.name == "Фантомная должность"))).scalar_one() == 0

        # parsed_rows очищен, protocol_rows заполнен
        imp = await db.get(EmployeeImport, import_id)
        assert imp is not None
        assert imp.status == EmployeeImportStatus.COMPLETED
        assert imp.mode == EmployeeImportMode.MERGE
        assert imp.parsed_rows is None
        assert imp.protocol_rows is not None
        assert len(imp.protocol_rows) == 5

        # Создано уведомление import_completed
        notif = (
            await db.execute(
                select(WorkflowNotification).where(WorkflowNotification.dedup_key == f"employee_import:{import_id}:completed")
            )
        ).scalar_one()
        assert notif.type == WorkflowNotificationType.IMPORT_COMPLETED
        assert notif.link == f"/admin/employees/import?import_id={import_id}"

    # Повторный confirm -> 409
    again = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "merge"},
    )
    assert again.status_code == 409


async def test_confirm_add_skips_archived_and_does_not_create_skipped_dictionaries(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """В режиме add архивные и существующие строки пропускаются без создания их справочников."""
    async with db_session_factory() as db:
        db.add(
            Employee(
                tab_number="ТН-A",
                last_name="Архивов",
                first_name="Антон",
                email="arch-add@x.ru",
                is_active=False,
            )
        )
        await db.commit()

    rows = [
        CANONICAL_HEADERS,
        ["ТН-N", "Нов", "Иван", None, "brandnew@x.ru", "Отдел Нового", None, 28],
        ["ТН-A", "Архивов", "Антон", None, "arch-add@x.ru", "Отдел Пропущенного", "Должность Пропущенного", 30],
    ]
    preview = await client.post(
        "/api/v1/employees/import/preview",
        files={"file": ("add.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
    )
    import_id = preview.json()["import_id"]

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "add"},
    )
    assert confirm.status_code == 200
    body = confirm.json()
    assert body["created"] == 1
    assert body["skipped_by_mode"] == 1
    assert body["created_departments"] == ["Отдел Нового"]
    assert body["created_positions"] == []

    async with db_session_factory() as db:
        imp = await db.get(EmployeeImport, import_id)
        assert imp is not None and imp.protocol_rows is not None
        skipped_row = next(r for r in imp.protocol_rows if r["row"] == 3)
        assert skipped_row["status"] == "skipped"
        assert "архив" in skipped_row["message"].lower()


async def test_confirm_only_unchanged_completes_as_completed(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """created=0, updated=0, unchanged>0 завершается как completed с уведомлением import_completed."""
    async with db_session_factory() as db:
        db.add(
            Employee(
                tab_number="ТН-1",
                last_name="Иванов",
                first_name="Иван",
                email="ivan@x.ru",
                annual_vacation_days=28,
            )
        )
        await db.commit()

    rows = [CANONICAL_HEADERS, ["ТН-1", "Иванов", "Иван", None, "ivan@x.ru", None, None, 28]]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("same.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "update"},
    )
    assert confirm.status_code == 200
    body = confirm.json()
    assert body["status"] == "completed"
    assert body["created"] == 0
    assert body["updated"] == 0
    assert body["unchanged"] == 1

    async with db_session_factory() as db:
        notif = (
            await db.execute(
                select(WorkflowNotification).where(WorkflowNotification.dedup_key == f"employee_import:{import_id}:completed")
            )
        ).scalar_one()
        assert notif.type == WorkflowNotificationType.IMPORT_COMPLETED


async def test_confirm_zero_applied_commits_failed_and_notification_before_409(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """При created+updated+unchanged == 0 запись переводится в failed и коммитится вместе с import_failed до ответа 409."""
    rows = [CANONICAL_HEADERS, ["ТН-1", "Новый", "Н", None, "only-new@x.ru", None, None, 28]]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("zero.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "update"},
    )
    assert confirm.status_code == 409
    assert confirm.json()["import_id"] == import_id
    assert "detail" in confirm.json()

    async with db_session_factory() as db:
        imp = await db.get(EmployeeImport, import_id)
        assert imp is not None
        assert imp.status == EmployeeImportStatus.FAILED
        assert imp.mode == EmployeeImportMode.UPDATE
        assert imp.parsed_rows is None
        assert imp.protocol_rows is not None and len(imp.protocol_rows) == 1
        assert imp.error_message is not None
        notif = (
            await db.execute(
                select(WorkflowNotification).where(WorkflowNotification.dedup_key == f"employee_import:{import_id}:failed")
            )
        ).scalar_one()
        assert notif.type == WorkflowNotificationType.IMPORT_FAILED


async def test_confirm_expired_ttl_and_not_found_and_db_drift(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Проверяются 404, 409 при истёкшем TTL 24ч и построчная перепроверка дрейфа БД на confirm."""
    assert (
        await client.post(
            "/api/v1/employees/import/confirm",
            json={"import_id": 999999, "mode": "merge"},
        )
    ).status_code == 404

    rows = [
        CANONICAL_HEADERS,
        ["ТН-1", "Первый", "П", None, "drift1@x.ru", None, None, 28],
        ["ТН-2", "Второй", "В", None, "drift2@x.ru", None, None, 28],
    ]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("drift.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    # Дрейф БД между preview и confirm: ТН-1 занят сотрудником A, а drift1@x.ru — сотрудником B
    async with db_session_factory() as db:
        db.add_all(
            [
                Employee(tab_number="ТН-1", last_name="ЧужойА", first_name="А", email="other-a@x.ru"),
                Employee(tab_number="ТН-999", last_name="ЧужойБ", first_name="Б", email="drift1@x.ru"),
            ]
        )
        await db.commit()

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "merge"},
    )
    assert confirm.status_code == 200
    body = confirm.json()
    assert body["created"] == 1
    assert body["error_rows"] == 1

    # Истёкший TTL 24ч -> 409
    exp_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("exp.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]
    async with db_session_factory() as db:
        imp = await db.get(EmployeeImport, exp_id)
        assert imp is not None
        imp.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        await db.commit()

    assert (
        await client.post(
            "/api/v1/employees/import/confirm",
            json={"import_id": exp_id, "mode": "merge"},
        )
    ).status_code == 409
    async with db_session_factory() as db:
        exp_imp = await db.get(EmployeeImport, exp_id)
        assert exp_imp is not None
        assert exp_imp.status == EmployeeImportStatus.PREVIEW


async def test_confirm_unexpected_db_failure_rolls_back_and_records_failed_in_separate_session(
    auth_client_factory: AuthClientFactory,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """При системном сбое БД основная транзакция откатывается, а в отдельной сессии записываются failed и import_failed."""
    admin_client, _ = await auth_client_factory(system_role=SystemRole.ADMIN, email="sysfail-admin@x.ru")
    rows = [CANONICAL_HEADERS, ["ТН-S1", "Сбой", "С", None, "sysfail@x.ru", "Отдел Сбоя", None, 28]]
    import_id = (
        await admin_client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("boom.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    async def _boom(*_args: object, **_kwargs: object) -> None:
        raise SQLAlchemyError("simulated database outage")

    with (
        patch("src.db.async_session_factory", db_session_factory),
        patch("src.services.employee_import._apply_classified_rows", side_effect=_boom),
        pytest.raises(SQLAlchemyError, match="simulated database outage"),
    ):
        await admin_client.post(
            "/api/v1/employees/import/confirm",
            json={"import_id": import_id, "mode": "merge"},
        )

    async with db_session_factory() as db:
        assert (await db.execute(select(func.count(Employee.id)).where(Employee.email == "sysfail@x.ru"))).scalar_one() == 0
        imp = await db.get(EmployeeImport, import_id)
        assert imp is not None
        assert imp.status == EmployeeImportStatus.FAILED
        assert imp.mode == EmployeeImportMode.MERGE
        assert imp.parsed_rows is None
        assert imp.protocol_rows == []
        assert imp.error_message is not None
        assert "SQLAlchemyError" in imp.error_message
        assert "simulated database outage" not in imp.error_message
        notif = (
            await db.execute(
                select(WorkflowNotification).where(WorkflowNotification.dedup_key == f"employee_import:{import_id}:failed")
            )
        ).scalar_one()
        assert notif.type == WorkflowNotificationType.IMPORT_FAILED


async def test_confirm_savepoint_handles_swap_email_without_aborting_batch(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Обмен email внутри одного батча не роняет всю транзакцию: конфликты изолируются SAVEPOINT, валидная строка применяется."""
    async with db_session_factory() as db:
        db.add_all(
            [
                Employee(tab_number="ТН-A", last_name="Альфа", first_name="А", email="a@x.ru"),
                Employee(tab_number="ТН-B", last_name="Бета", first_name="Б", email="b@x.ru"),
            ]
        )
        await db.commit()

    rows = [
        CANONICAL_HEADERS,
        ["ТН-A", "Альфа", "А", None, "b@x.ru", None, None, 28],
        ["ТН-B", "Бета", "Б", None, "a@x.ru", None, None, 28],
        ["ТН-C", "Гамма", "Г", None, "c@x.ru", None, None, 28],
    ]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("swap.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "merge"},
    )
    assert confirm.status_code == 200
    body = confirm.json()
    assert body["created"] == 1
    assert body["error_rows"] == 2


async def test_confirm_two_rows_matching_same_employee_different_keys_rejected(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Две строки, совпавшие с одним сотрудником разными ключами (tab_number и email), отклоняются обе без порчи УЗ."""
    async with db_session_factory() as db:
        emp = Employee(tab_number="ТН-1", last_name="Один", first_name="О", email="old@x.ru", annual_vacation_days=28)
        db.add(emp)
        await db.flush()
        acc = Account(
            employee_id=emp.id,
            email="old@x.ru",
            password_hash=hash_password("Secret123!"),
            system_role=SystemRole.EMPLOYEE,
            is_active=True,
            responsibility_scope=ResponsibilityScope.NONE,
        )
        db.add(acc)
        await db.commit()
        emp_id, acc_id = emp.id, acc.id

    rows = [
        CANONICAL_HEADERS,
        ["ТН-1", "Один", "О", None, "new@x.ru", None, None, 30],
        [None, "Один", "О", None, "old@x.ru", None, None, 28],
    ]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("same_emp.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "merge"},
    )
    assert confirm.status_code == 409
    async with db_session_factory() as db:
        emp_reloaded = await db.get(Employee, emp_id)
        acc_reloaded = await db.get(Account, acc_id)
        assert emp_reloaded is not None and emp_reloaded.email == "old@x.ru" and emp_reloaded.annual_vacation_days == 28
        assert acc_reloaded is not None and acc_reloaded.email == "old@x.ru"


async def test_confirm_archived_department_preserved_empty_dicts_and_account_drift(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Архивный Department не разархивируется, пустые department/position сохраняются, дрейф Account.email ловится на confirm."""
    async with db_session_factory() as db:
        dept_arch = Department(name="Архивный отдел", is_active=False)
        pos = Position(name="Инженер", is_active=True)
        db.add_all([dept_arch, pos])
        await db.flush()
        emp1 = Employee(
            tab_number="ТН-D1",
            last_name="Отделов",
            first_name="О",
            email="d1@x.ru",
            department_id=dept_arch.id,
            department=dept_arch.name,
            position_id=pos.id,
            position=pos.name,
        )
        emp2 = Employee(tab_number="ТН-D2", last_name="ДрейфАкк", first_name="Д", email="d2@x.ru")
        db.add_all([emp1, emp2])
        await db.commit()
        dept_arch_id, pos_id, emp1_id = dept_arch.id, pos.id, emp1.id

    rows = [
        CANONICAL_HEADERS,
        # 2: empty dept/pos preserve existing; archived dept matched case-insensitively without unarchiving
        ["ТН-D1", "Отделов", "О", "Обновлённый", "d1@x.ru", "архивный отдел", None, None],
        # 3: account drift will take this email before confirm
        ["ТН-D2", "ДрейфАкк", "Д", None, "acc-drift@x.ru", None, None, 28],
    ]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("dept_drift.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    async with db_session_factory() as db:
        db.add(
            Account(
                employee_id=None,
                email="acc-drift@x.ru",
                password_hash=hash_password("Secret123!"),
                system_role=SystemRole.ADMIN,
                is_active=True,
                responsibility_scope=ResponsibilityScope.ALL,
            )
        )
        await db.commit()

    confirm = await client.post(
        "/api/v1/employees/import/confirm",
        json={"import_id": import_id, "mode": "update"},
    )
    assert confirm.status_code == 200
    body = confirm.json()
    assert body["updated"] == 1
    assert body["error_rows"] == 1

    async with db_session_factory() as db:
        dept_reloaded = await db.get(Department, dept_arch_id)
        assert dept_reloaded is not None and dept_reloaded.is_active is False
        emp1_reloaded = await db.get(Employee, emp1_id)
        assert emp1_reloaded is not None
        assert emp1_reloaded.department_id == dept_arch_id
        assert emp1_reloaded.position_id == pos_id
        assert emp1_reloaded.middle_name == "Обновлённый"


async def test_confirm_department_race_does_not_report_false_created(
    client: AsyncClient,
    db_session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Если подразделение успело создаться в параллельной транзакции, оно не попадает в created_departments."""
    from src.services.departments import get_or_create_department_by_name_with_status as real_get_or_create

    rows = [CANONICAL_HEADERS, ["ТН-DR", "ГонкаОтд", "Г", None, "dr@x.ru", "Конкурентный отдел", None, 28]]
    import_id = (
        await client.post(
            "/api/v1/employees/import/preview",
            files={"file": ("dept_race.xlsx", build_xlsx_bytes(rows), XLSX_CONTENT_TYPE)},
        )
    ).json()["import_id"]

    async def _concurrent_dept(db: AsyncSession, raw_name: str) -> tuple[Department, bool]:
        async with db_session_factory() as other_db:
            other_db.add(Department(name=raw_name, is_active=True))
            await other_db.commit()
        return await real_get_or_create(db, raw_name)

    with patch("src.services.employee_import.get_or_create_department_by_name_with_status", side_effect=_concurrent_dept):
        confirm = await client.post(
            "/api/v1/employees/import/confirm",
            json={"import_id": import_id, "mode": "add"},
        )
    assert confirm.status_code == 200
    assert confirm.json()["created"] == 1
    assert confirm.json()["created_departments"] == []

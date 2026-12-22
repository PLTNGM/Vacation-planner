from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from src.config import settings
from src.models.account import Account, ResponsibilityScope, SystemRole
from src.models.calendar import CalendarDay, CalendarYear, DaySource, DayType, Holiday
from src.models.collision_notification import (
    CollisionNotification,
    NotificationSeverity,
    NotificationStatus,
)
from src.models.control_group import ControlGroup
from src.models.department import Department
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.planning_campaign import (
    CampaignEventType,
    CampaignStatus,
    PlanningCampaign,
    PlanningCampaignEvent,
)
from src.models.position import Position
from src.models.role import Role
from src.models.vacation_balance import BalanceEntryType, VacationBalanceEntry
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.services.security import hash_password

TRUNCATE_ALL_SQL = (
    "TRUNCATE TABLE workflow_notifications, export_journal, planning_campaign_events, planning_campaigns, refresh_tokens, "
    "account_invite_scope_groups, account_invites, "
    "collision_notifications, vacation_balance_entries, request_messages, vacation_request_events, "
    "vacation_request_periods, vacation_requests, control_group_events, "
    "group_role_assignments, account_scope_groups, accounts, control_groups, employees, departments, "
    "positions, roles, calendar_days, holidays, calendar_years RESTART IDENTITY CASCADE"
)

_ARCHIVED_POSITION_NAMES: frozenset[str] = frozenset({"Разработчик (архив)"})


@dataclass(frozen=True, slots=True)
class SeedAccountCredential:
    """Учётная запись, созданная или найденная при сидировании."""

    email: str
    password: str
    system_role: str
    employee_id: int | None


@dataclass(frozen=True, slots=True)
class SeedSummary:
    """Сводка результатов сидирования БД."""

    year: int
    roles_count: int
    employees_count: int
    control_groups_count: int
    assignments_count: int
    vacation_requests_count: int
    notifications_count: int
    campaigns_count: int
    accounts: tuple[SeedAccountCredential, ...]


@dataclass(frozen=True, slots=True)
class _RoleSpec:
    name: str
    color: str
    description: str


@dataclass(frozen=True, slots=True)
class _EmployeeSpec:
    key: str
    last_name: str
    first_name: str
    middle_name: str | None
    email: str
    tab_number: str
    department: str
    position: str
    annual_vacation_days: int = 28
    is_active: bool = True
    carryover_days: int = 0


@dataclass(frozen=True, slots=True)
class _GroupSpec:
    key: str
    name: str
    description: str
    is_active: bool = True


_ROLE_SPECS: tuple[_RoleSpec, ...] = (
    _RoleSpec("Аналитик", "#FFD000", "Бизнес- и системный анализ требований"),
    _RoleSpec("Программист", "#151515", "Разработка и сопровождение сервисов"),
    _RoleSpec("Техпис", "#8A8478", "Техническая и эксплуатационная документация"),
    _RoleSpec("Тестировщик", "#C9A227", "Функциональное и интеграционное тестирование"),
    _RoleSpec("Руководитель проекта", "#6B6555", "Координация сроков и рисков команды"),
    _RoleSpec("DevOps", "#E7C94A", "CI/CD, инфраструктура и мониторинг"),
    _RoleSpec("Системный аналитик", "#FFE9A8", "Проектирование контрактов и интеграций"),
)

_EMPLOYEE_SPECS: tuple[_EmployeeSpec, ...] = (
    _EmployeeSpec(
        key="admin_emp",
        last_name="Вотинов",
        first_name="Ярослав",
        middle_name="Сергеевич",
        email="admin@vacation.local",
        tab_number="ТН-0001",
        department="ИТ-управление",
        position="Руководитель администрирования",
        annual_vacation_days=28,
        carryover_days=4,
    ),
    _EmployeeSpec(
        key="manager_emp",
        last_name="Соколова",
        first_name="Елена",
        middle_name="Андреевна",
        email="manager@vacation.local",
        tab_number="ТН-0002",
        department="Разработка",
        position="Руководитель отдела разработки",
        annual_vacation_days=31,
        carryover_days=2,
    ),
    _EmployeeSpec(
        key="employee_emp",
        last_name="Петров",
        first_name="Алексей",
        middle_name="Игоревич",
        email="employee@vacation.local",
        tab_number="ТН-0003",
        department="Разработка",
        position="Ведущий backend-разработчик",
        annual_vacation_days=28,
        carryover_days=3,
    ),
    _EmployeeSpec(
        key="smirnova",
        last_name="Смирнова",
        first_name="Мария",
        middle_name="Олеговна",
        email="smirnova@vacation.local",
        tab_number="ТН-0004",
        department="Аналитика",
        position="Ведущий системный аналитик",
        annual_vacation_days=28,
    ),
    _EmployeeSpec(
        key="kuznetsov",
        last_name="Кузнецов",
        first_name="Дмитрий",
        middle_name="Викторович",
        email="kuznetsov@vacation.local",
        tab_number="ТН-0005",
        department="Разработка",
        position="Frontend-разработчик",
        annual_vacation_days=28,
    ),
    _EmployeeSpec(
        key="orlova",
        last_name="Орлова",
        first_name="Анна",
        middle_name="Павловна",
        email="orlova@vacation.local",
        tab_number="ТН-0006",
        department="Тестирование",
        position="Старший QA-инженер",
        annual_vacation_days=28,
        carryover_days=5,
    ),
    _EmployeeSpec(
        key="volkov",
        last_name="Волков",
        first_name="Никита",
        middle_name="Александрович",
        email="volkov@vacation.local",
        tab_number="ТН-0007",
        department="Инфраструктура",
        position="DevOps-инженер",
        annual_vacation_days=31,
    ),
    _EmployeeSpec(
        key="morozova",
        last_name="Морозова",
        first_name="Ольга",
        middle_name="Николаевна",
        email="morozova@vacation.local",
        tab_number="ТН-0008",
        department="Документация",
        position="Технический писатель",
        annual_vacation_days=28,
    ),
    _EmployeeSpec(
        key="fedorov",
        last_name="Фёдоров",
        first_name="Артём",
        middle_name="Дмитриевич",
        email="fedorov@vacation.local",
        tab_number="ТН-0009",
        department="Аналитика",
        position="Бизнес-аналитик",
        annual_vacation_days=28,
    ),
    _EmployeeSpec(
        key="belova",
        last_name="Белова",
        first_name="Екатерина",
        middle_name="Романовна",
        email="belova@vacation.local",
        tab_number="ТН-0010",
        department="Тестирование",
        position="Инженер по нагрузочному тестированию",
        annual_vacation_days=28,
    ),
    _EmployeeSpec(
        key="archived_emp",
        last_name="Козлов",
        first_name="Сергей",
        middle_name="Петрович",
        email="kozlov.archive@vacation.local",
        tab_number="ТН-0099",
        department="Разработка",
        position="Разработчик (архив)",
        annual_vacation_days=28,
        is_active=False,
    ),
)

_GROUP_SPECS: tuple[_GroupSpec, ...] = (
    _GroupSpec(
        key="core",
        name="Платформа Ядро",
        description="Базовые сервисы авторизации, биллинга и API-шлюз",
    ),
    _GroupSpec(
        key="b2b",
        name="Личный кабинет B2B",
        description="Портал корпоративных клиентов и отчётность",
    ),
    _GroupSpec(
        key="mobile",
        name="Мобильное приложение",
        description="iOS/Android-клиент и BFF-слой",
    ),
    _GroupSpec(
        key="legacy",
        name="Легаси-портал 2024",
        description="Выведенный из эксплуатации контур сопровождения",
        is_active=False,
    ),
)

_FIXED_HOLIDAYS: tuple[tuple[int, int, str], ...] = (
    (1, 1, "Новогодние каникулы"),
    (1, 7, "Рождество Христово"),
    (2, 23, "День защитника Отечества"),
    (3, 8, "Международный женский день"),
    (5, 1, "Праздник Весны и Труда"),
    (5, 9, "День Победы"),
    (6, 12, "День России"),
    (11, 4, "День народного единства"),
)


async def _seed_calendar(session: AsyncSession, base_year: int) -> None:
    """Создаёт метаданные календаря и базовые праздники на текущий и следующий год."""
    holidays_by_title: dict[str, Holiday] = {}
    for _, _, title in _FIXED_HOLIDAYS:
        existing = (await session.execute(select(Holiday).where(func.lower(Holiday.title) == title.lower()))).scalar_one_or_none()
        if existing is None:
            existing = Holiday(title=title)
            session.add(existing)
            await session.flush()
        holidays_by_title[title] = existing

    for yr in (base_year, base_year + 1):
        cal_year = await session.get(CalendarYear, yr)
        if cal_year is None:
            session.add(CalendarYear(year=yr, lang="ru", country="RU"))
        for month, day, title in _FIXED_HOLIDAYS:
            day_date = date(yr, month, day)
            existing_day = await session.get(CalendarDay, day_date)
            if existing_day is None:
                session.add(
                    CalendarDay(
                        day_date=day_date,
                        day_type=DayType.HOLIDAY,
                        holiday_id=holidays_by_title[title].id,
                        source=DaySource.MANUAL,
                        note="Демо-праздник сидера",
                    )
                )


async def _seed_roles(session: AsyncSession) -> dict[str, Role]:
    """Создаёт или находит функциональные роли."""
    roles_by_name: dict[str, Role] = {}
    for spec in _ROLE_SPECS:
        role = (await session.execute(select(Role).where(func.lower(Role.name) == spec.name.lower()))).scalar_one_or_none()
        if role is None:
            role = Role(name=spec.name, description=spec.description, color=spec.color)
            session.add(role)
            await session.flush()
        roles_by_name[spec.name] = role
    return roles_by_name


async def _seed_departments(session: AsyncSession) -> dict[str, Department]:
    """Создаёт или находит демонстрационные подразделения с простой иерархией."""
    hierarchy: tuple[tuple[str, str | None], ...] = (
        ("ИТ-управление", None),
        ("Разработка", "ИТ-управление"),
        ("Аналитика", "ИТ-управление"),
        ("Тестирование", "ИТ-управление"),
        ("Инфраструктура", "ИТ-управление"),
        ("Документация", "ИТ-управление"),
    )
    departments_by_name: dict[str, Department] = {}
    for name, parent_name in hierarchy:
        dept = (await session.execute(select(Department).where(func.lower(Department.name) == name.lower()))).scalar_one_or_none()
        parent_id = departments_by_name[parent_name].id if parent_name is not None else None
        if dept is None:
            dept = Department(name=name, parent_id=parent_id, is_active=True)
            session.add(dept)
            await session.flush()
        departments_by_name[name] = dept
    return departments_by_name


async def _seed_positions(session: AsyncSession) -> dict[str, Position]:
    """Создаёт или находит демонстрационные должности из спецификаций сотрудников."""
    positions_by_lower_name: dict[str, Position] = {}
    for spec in _EMPLOYEE_SPECS:
        name = spec.position.strip()
        key = name.lower()
        if not name or key in positions_by_lower_name:
            continue
        should_be_active = name not in _ARCHIVED_POSITION_NAMES
        pos = (await session.execute(select(Position).where(func.lower(Position.name) == key))).scalar_one_or_none()
        if pos is None:
            pos = Position(name=name, is_active=should_be_active)
            session.add(pos)
            await session.flush()
        elif not should_be_active and pos.is_active:
            pos.is_active = False
            await session.flush()
        positions_by_lower_name[key] = pos
    return positions_by_lower_name


async def _seed_employees(
    session: AsyncSession,
    departments: dict[str, Department],
    positions: dict[str, Position],
) -> dict[str, Employee]:
    """Создаёт или находит сотрудников."""
    employees_by_key: dict[str, Employee] = {}
    for spec in _EMPLOYEE_SPECS:
        emp = (
            await session.execute(select(Employee).where(func.lower(Employee.email) == spec.email.lower()))
        ).scalar_one_or_none()
        dept = departments.get(spec.department)
        pos = positions.get(spec.position.strip().lower())
        if emp is None:
            emp = Employee(
                last_name=spec.last_name,
                first_name=spec.first_name,
                middle_name=spec.middle_name,
                email=spec.email,
                tab_number=spec.tab_number,
                department_id=dept.id if dept is not None else None,
                department=dept.name if dept is not None else spec.department,
                position_id=pos.id if pos is not None else None,
                position=pos.name if pos is not None else spec.position,
                annual_vacation_days=spec.annual_vacation_days,
                is_active=spec.is_active,
            )
            session.add(emp)
            await session.flush()
        employees_by_key[spec.key] = emp
    return employees_by_key


async def _seed_groups(session: AsyncSession) -> dict[str, ControlGroup]:
    """Создаёт или находит контрольные группы."""
    groups_by_key: dict[str, ControlGroup] = {}
    for spec in _GROUP_SPECS:
        group = (
            await session.execute(select(ControlGroup).where(func.lower(ControlGroup.name) == spec.name.lower()))
        ).scalar_one_or_none()
        if group is None:
            group = ControlGroup(name=spec.name, description=spec.description, is_active=spec.is_active)
            session.add(group)
            await session.flush()
        groups_by_key[spec.key] = group
    return groups_by_key


async def _seed_assignments(
    session: AsyncSession,
    groups: dict[str, ControlGroup],
    employees: dict[str, Employee],
    roles: dict[str, Role],
) -> int:
    """Назначает сотрудников в контрольные группы с поддержкой M:N и мульти-ролей."""
    matrix: list[tuple[str, str, tuple[str, ...]]] = [
        ("core", "manager_emp", ("Руководитель проекта", "Программист")),
        ("core", "employee_emp", ("Программист", "DevOps")),
        ("core", "smirnova", ("Системный аналитик", "Аналитик")),
        ("core", "kuznetsov", ("Программист",)),
        ("core", "orlova", ("Тестировщик",)),
        ("core", "volkov", ("DevOps",)),
        ("b2b", "manager_emp", ("Руководитель проекта",)),
        ("b2b", "employee_emp", ("Программист",)),
        ("b2b", "fedorov", ("Аналитик",)),
        ("b2b", "orlova", ("Тестировщик",)),
        ("b2b", "morozova", ("Техпис",)),
        ("mobile", "kuznetsov", ("Программист",)),
        ("mobile", "belova", ("Тестировщик",)),
        ("mobile", "smirnova", ("Системный аналитик",)),
        ("mobile", "volkov", ("DevOps",)),
        ("legacy", "archived_emp", ("Программист",)),
        ("legacy", "morozova", ("Техпис",)),
    ]

    created = 0
    for group_key, emp_key, role_names in matrix:
        group_id = groups[group_key].id
        emp_id = employees[emp_key].id
        for role_name in role_names:
            role_id = roles[role_name].id
            existing = await session.get(GroupRoleAssignment, (group_id, emp_id, role_id))
            if existing is None:
                session.add(GroupRoleAssignment(control_group_id=group_id, employee_id=emp_id, role_id=role_id))
                created += 1
    await session.flush()
    return created


async def _seed_balances(
    session: AsyncSession,
    employees: dict[str, Employee],
    base_year: int,
) -> None:
    """Начисляет годовую норму отпуска и перенесённые остатки активным сотрудникам."""
    admin_emp_id = employees["admin_emp"].id
    for spec in _EMPLOYEE_SPECS:
        if not spec.is_active:
            continue
        emp = employees[spec.key]
        existing_accrual = (
            await session.execute(
                select(VacationBalanceEntry.id).where(
                    VacationBalanceEntry.employee_id == emp.id,
                    VacationBalanceEntry.entry_type == BalanceEntryType.ANNUAL_ACCRUAL,
                    VacationBalanceEntry.accrual_year == base_year,
                )
            )
        ).scalar_one_or_none()
        if existing_accrual is None:
            session.add(
                VacationBalanceEntry(
                    employee_id=emp.id,
                    entry_type=BalanceEntryType.ANNUAL_ACCRUAL,
                    days_delta=emp.annual_vacation_days,
                    accrual_year=base_year,
                    comment=f"Начисление годовой нормы за {base_year} год",
                    created_by_employee_id=admin_emp_id,
                )
            )

        if spec.carryover_days != 0:
            carryover_comment = f"Перенесённый остаток на {base_year} год"
            existing_adj = (
                await session.execute(
                    select(VacationBalanceEntry.id).where(
                        VacationBalanceEntry.employee_id == emp.id,
                        VacationBalanceEntry.entry_type == BalanceEntryType.MANUAL_ADJUSTMENT,
                        VacationBalanceEntry.comment == carryover_comment,
                    )
                )
            ).scalar_one_or_none()
            if existing_adj is None:
                session.add(
                    VacationBalanceEntry(
                        employee_id=emp.id,
                        entry_type=BalanceEntryType.MANUAL_ADJUSTMENT,
                        days_delta=spec.carryover_days,
                        comment=carryover_comment,
                        created_by_employee_id=admin_emp_id,
                    )
                )
    await session.flush()


async def _seed_vacation_requests(
    session: AsyncSession,
    employees: dict[str, Employee],
    base_year: int,
) -> int:
    """Создаёт заявки на отпуск в разных статусах и списания по согласованным заявкам."""
    manager_id = employees["manager_emp"].id
    now = datetime.now(UTC)
    specs: list[dict[str, Any]] = [
        {
            "emp": "employee_emp",
            "start": date(base_year, 7, 6),
            "end": date(base_year, 7, 19),
            "calendar_days": 14,
            "vacation_days": 14,
            "status": VacationRequestStatus.APPROVED,
            "comment": "Основной летний отпуск",
            "reviewer_id": manager_id,
            "decision_comment": "Согласовано по графику",
        },
        {
            "emp": "kuznetsov",
            "start": date(base_year, 7, 13),
            "end": date(base_year, 7, 26),
            "calendar_days": 14,
            "vacation_days": 14,
            "status": VacationRequestStatus.PENDING,
            "comment": "Семейный отпуск в июле",
            "reviewer_id": None,
            "decision_comment": None,
        },
        {
            "emp": "smirnova",
            "start": date(base_year, 8, 3),
            "end": date(base_year, 8, 16),
            "calendar_days": 14,
            "vacation_days": 14,
            "status": VacationRequestStatus.APPROVED,
            "comment": "Плановый отпуск в августе",
            "reviewer_id": manager_id,
            "decision_comment": "Взаимозаменяемость обеспечена",
        },
        {
            "emp": "orlova",
            "start": date(base_year, 6, 15),
            "end": date(base_year, 6, 21),
            "calendar_days": 7,
            "vacation_days": 7,
            "status": VacationRequestStatus.PENDING,
            "comment": "Короткий отпуск в июне",
            "reviewer_id": None,
            "decision_comment": None,
        },
        {
            "emp": "volkov",
            "start": date(base_year, 9, 7),
            "end": date(base_year, 9, 20),
            "calendar_days": 14,
            "vacation_days": 14,
            "status": VacationRequestStatus.REJECTED,
            "comment": "Отпуск в сентябре",
            "reviewer_id": manager_id,
            "decision_comment": "Пересечение с окном релиза инфраструктуры",
        },
        {
            "emp": "morozova",
            "start": date(base_year, 5, 18),
            "end": date(base_year, 5, 24),
            "calendar_days": 7,
            "vacation_days": 7,
            "status": VacationRequestStatus.APPROVED,
            "comment": "Весенний отпуск",
            "reviewer_id": manager_id,
            "decision_comment": "Согласовано",
        },
    ]

    created = 0
    for item in specs:
        emp_id = employees[item["emp"]].id
        existing = (
            await session.execute(
                select(VacationRequest.id)
                .join(VacationRequestPeriod, VacationRequestPeriod.request_id == VacationRequest.id)
                .where(
                    VacationRequest.employee_id == emp_id,
                    VacationRequestPeriod.start_date == item["start"],
                    VacationRequestPeriod.end_date == item["end"],
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            continue

        start_date_val: date = item["start"]
        req = VacationRequest(
            employee_id=emp_id,
            planning_year=start_date_val.year,
            status=item["status"],
            total_calendar_days=item["calendar_days"],
            total_vacation_days=item["vacation_days"],
            total_excluded_holidays=0,
            unverified_years=[],
            comment=item["comment"],
            submitted_at=now - timedelta(days=3),
            reviewer_id=item["reviewer_id"],
            reviewed_at=now - timedelta(days=2) if item["reviewer_id"] is not None else None,
            decision_comment=item["decision_comment"],
            periods=[
                VacationRequestPeriod(
                    start_date=item["start"],
                    end_date=item["end"],
                    calendar_days=item["calendar_days"],
                    vacation_days=item["vacation_days"],
                    excluded_holidays=0,
                    unverified_years=[],
                    needs_revision=False,
                    revision_note=None,
                    sort_order=0,
                )
            ],
        )
        session.add(req)
        await session.flush()

        if item["status"] == VacationRequestStatus.APPROVED:
            session.add(
                VacationBalanceEntry(
                    employee_id=emp_id,
                    entry_type=BalanceEntryType.VACATION_DEDUCTION,
                    days_delta=-int(item["vacation_days"]),
                    vacation_request_id=req.id,
                    comment=f"Списание по согласованной заявке #{req.id}",
                    created_by_employee_id=item["reviewer_id"],
                )
            )
        created += 1

    await session.flush()
    return created


async def _seed_notifications(
    session: AsyncSession,
    employees: dict[str, Employee],
    groups: dict[str, ControlGroup],
    roles: dict[str, Role],
    base_year: int,
) -> int:
    """Создаёт уведомления о коллизиях для проверки колокольчика в шапке."""
    now = datetime.now(UTC)
    specs = [
        (
            "employee_emp",
            "manager_emp",
            "core",
            "Программист",
            date(base_year, 7, 13),
            date(base_year, 7, 19),
            NotificationSeverity.POTENTIAL,
            NotificationStatus.ACTIVE,
            "Пересечение по роли «Программист» в группе «Платформа Ядро» с Кузнецовым Д. В.",
            None,
            None,
        ),
        (
            "manager_emp",
            "admin_emp",
            "core",
            "Программист",
            date(base_year, 7, 13),
            date(base_year, 7, 19),
            NotificationSeverity.POTENTIAL,
            NotificationStatus.ACTIVE,
            "Требуется проверка взаимозаменяемости по роли «Программист» (13.07–19.07)",
            None,
            None,
        ),
        (
            "admin_emp",
            "manager_emp",
            "b2b",
            "Тестировщик",
            date(base_year, 6, 15),
            date(base_year, 6, 21),
            NotificationSeverity.CONFIRMED,
            NotificationStatus.ACTIVE,
            "Нагрузка на роль «Тестировщик» в группе «Личный кабинет B2B» (15.06–21.06)",
            None,
            None,
        ),
        (
            "admin_emp",
            "manager_emp",
            "mobile",
            "Системный аналитик",
            date(base_year, 5, 11),
            date(base_year, 5, 15),
            NotificationSeverity.POTENTIAL,
            NotificationStatus.RESOLVED,
            "Ранее выявленная коллизия по роли «Системный аналитик» урегулирована",
            now - timedelta(days=5),
            now - timedelta(days=4),
        ),
    ]

    created = 0
    for rec_key, snd_key, grp_key, role_name, start_d, end_d, severity, status, msg, read_at, resolved_at in specs:
        rec_id = employees[rec_key].id
        grp_id = groups[grp_key].id
        role_id = roles[role_name].id
        existing = (
            await session.execute(
                select(CollisionNotification.id).where(
                    CollisionNotification.recipient_employee_id == rec_id,
                    CollisionNotification.control_group_id == grp_id,
                    CollisionNotification.role_id == role_id,
                    CollisionNotification.collision_start_date == start_d,
                    CollisionNotification.message == msg,
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            continue

        session.add(
            CollisionNotification(
                recipient_employee_id=rec_id,
                sender_employee_id=employees[snd_key].id,
                control_group_id=grp_id,
                role_id=role_id,
                collision_start_date=start_d,
                collision_end_date=end_d,
                severity=severity,
                status=status,
                message=msg,
                read_at=read_at,
                resolved_at=resolved_at,
            )
        )
        created += 1

    await session.flush()
    return created


async def _seed_accounts(
    session: AsyncSession,
    employees: dict[str, Employee],
) -> tuple[SeedAccountCredential, ...]:
    """Создаёт или находит тестовые учётные записи для всех системных ролей."""
    specs: tuple[tuple[str, str, SystemRole, str | None], ...] = (
        ("admin@vacation.local", "Admin123!", SystemRole.ADMIN, "admin_emp"),
        ("tech-admin@vacation.local", "Admin123!", SystemRole.ADMIN, None),
        ("manager@vacation.local", "Manager123!", SystemRole.MANAGER, "manager_emp"),
        ("employee@vacation.local", "Employee123!", SystemRole.EMPLOYEE, "employee_emp"),
    )

    result: list[SeedAccountCredential] = []
    for email, password, sys_role, emp_key in specs:
        emp_id = employees[emp_key].id if emp_key is not None else None
        existing = (await session.execute(select(Account).where(func.lower(Account.email) == email.lower()))).scalar_one_or_none()
        if existing is None:
            existing = Account(
                employee_id=emp_id,
                email=email,
                password_hash=hash_password(password),
                system_role=sys_role,
                is_active=True,
                responsibility_scope=(
                    ResponsibilityScope.ALL if sys_role in (SystemRole.ADMIN, SystemRole.MANAGER) else ResponsibilityScope.NONE
                ),
            )
            session.add(existing)
            await session.flush()
        result.append(
            SeedAccountCredential(
                email=existing.email,
                password=password,
                system_role=existing.system_role.value,
                employee_id=existing.employee_id,
            )
        )
    return tuple(result)


async def _insert_seed_campaign(
    session: AsyncSession,
    *,
    year: int,
    stages_year: int,
    status: CampaignStatus,
    admin_account: Account,
    created_at: datetime,
    published_at: datetime,
    completed_at: datetime | None,
    events: tuple[tuple[CampaignEventType, datetime], ...],
) -> None:
    """Создаёт эталонную кампанию планирования и связанные события аудита."""
    campaign = PlanningCampaign(
        year=year,
        status=status,
        intake_start_date=date(stages_year, 10, 1),
        intake_end_date=date(stages_year, 10, 31),
        approval_start_date=date(stages_year, 11, 1),
        approval_end_date=date(stages_year, 11, 15),
        min_continuous_days=14,
        max_periods=3,
        responsible_account_id=admin_account.id,
        published_at=published_at,
        completed_at=completed_at,
        created_at=created_at,
        updated_at=completed_at or published_at,
    )
    session.add(campaign)
    await session.flush()

    for event_type, event_at in events:
        session.add(
            PlanningCampaignEvent(
                campaign_id=campaign.id,
                event_type=event_type,
                actor_account_id=admin_account.id,
                changes={},
                created_at=event_at,
            )
        )


async def _seed_campaigns(
    session: AsyncSession,
    target_year: int,
    admin_account: Account,
) -> None:
    """Создаёт завершённую (target_year - 1) и активную (target_year) кампании планирования."""
    done_year = target_year - 1
    existing_done = (
        await session.execute(select(PlanningCampaign.id).where(PlanningCampaign.year == done_year))
    ).scalar_one_or_none()
    if existing_done is None:
        done_stages_year = target_year - 2
        done_created_at = datetime(done_stages_year, 9, 15, 9, 0, tzinfo=UTC)
        done_published_at = datetime(done_stages_year, 10, 1, 9, 0, tzinfo=UTC)
        done_completed_at = datetime(done_stages_year, 11, 16, 18, 0, tzinfo=UTC)
        await _insert_seed_campaign(
            session,
            year=done_year,
            stages_year=done_stages_year,
            status=CampaignStatus.DONE,
            admin_account=admin_account,
            created_at=done_created_at,
            published_at=done_published_at,
            completed_at=done_completed_at,
            events=(
                (CampaignEventType.CREATED, done_created_at),
                (CampaignEventType.PUBLISHED, done_published_at),
                (CampaignEventType.COMPLETED, done_completed_at),
            ),
        )

    existing_target = (
        await session.execute(select(PlanningCampaign.id).where(PlanningCampaign.year == target_year))
    ).scalar_one_or_none()
    existing_active = (
        await session.execute(select(PlanningCampaign.id).where(PlanningCampaign.status == CampaignStatus.ACTIVE))
    ).scalar_one_or_none()
    if existing_target is None and existing_active is None:
        active_stages_year = target_year - 1
        active_created_at = datetime(active_stages_year, 9, 15, 9, 0, tzinfo=UTC)
        active_published_at = datetime(active_stages_year, 10, 1, 9, 0, tzinfo=UTC)
        await _insert_seed_campaign(
            session,
            year=target_year,
            stages_year=active_stages_year,
            status=CampaignStatus.ACTIVE,
            admin_account=admin_account,
            created_at=active_created_at,
            published_at=active_published_at,
            completed_at=None,
            events=(
                (CampaignEventType.CREATED, active_created_at),
                (CampaignEventType.PUBLISHED, active_published_at),
            ),
        )
    await session.flush()


async def seed_database(
    *,
    reset: bool = False,
    database_url: str | None = None,
    year: int | None = None,
) -> SeedSummary:
    """Заполняет БД демонстрационными данными (идемпотентно; при reset=True предварительно очищает таблицы)."""
    target_year = year or date.today().year
    url = database_url or settings.database_url
    engine = create_async_engine(url, poolclass=NullPool)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    try:
        async with session_factory() as session:
            if reset:
                await session.execute(text(TRUNCATE_ALL_SQL))
                await session.commit()

            await _seed_calendar(session, target_year)
            roles = await _seed_roles(session)
            departments = await _seed_departments(session)
            positions = await _seed_positions(session)
            employees = await _seed_employees(session, departments, positions)
            groups = await _seed_groups(session)
            await _seed_assignments(session, groups, employees, roles)
            await _seed_balances(session, employees, target_year)
            await _seed_vacation_requests(session, employees, target_year)
            await _seed_notifications(session, employees, groups, roles, target_year)
            accounts = await _seed_accounts(session, employees)
            admin_account = (
                await session.execute(select(Account).where(func.lower(Account.email) == "admin@vacation.local"))
            ).scalar_one()
            await _seed_campaigns(session, target_year, admin_account)
            await session.commit()

            roles_count = (await session.execute(select(func.count()).select_from(Role))).scalar_one()
            employees_count = (await session.execute(select(func.count()).select_from(Employee))).scalar_one()
            groups_count = (await session.execute(select(func.count()).select_from(ControlGroup))).scalar_one()
            assignments_count = (await session.execute(select(func.count()).select_from(GroupRoleAssignment))).scalar_one()
            requests_count = (await session.execute(select(func.count()).select_from(VacationRequest))).scalar_one()
            notifications_count = (await session.execute(select(func.count()).select_from(CollisionNotification))).scalar_one()
            campaigns_count = (await session.execute(select(func.count()).select_from(PlanningCampaign))).scalar_one()

            return SeedSummary(
                year=target_year,
                roles_count=roles_count,
                employees_count=employees_count,
                control_groups_count=groups_count,
                assignments_count=assignments_count,
                vacation_requests_count=requests_count,
                notifications_count=notifications_count,
                campaigns_count=campaigns_count,
                accounts=accounts,
            )
    finally:
        await engine.dispose()

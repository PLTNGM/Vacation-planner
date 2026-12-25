import logging
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Any, Literal, cast

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import defer

from src import db as db_module
from src.models.account import Account
from src.models.department import Department
from src.models.employee import Employee
from src.models.employee_import import EmployeeImport, EmployeeImportMode, EmployeeImportStatus
from src.models.position import Position
from src.models.workflow_notification import WorkflowNotificationType
from src.routers._helpers import get_entity_or_404
from src.schemas.employee_import import (
    EmployeeImportConfirmResponse,
    EmployeeImportDetailResponse,
    EmployeeImportErrorItem,
    EmployeeImportListItemResponse,
    EmployeeImportListResponse,
    EmployeeImportModeStats,
    EmployeeImportPreviewResponse,
)
from src.services.accounts import sync_linked_account_email
from src.services.campaigns import resolve_account_display_name
from src.services.departments import get_or_create_department_by_name_with_status
from src.services.employee_import_parser import (
    FIELD_LABELS,
    ParsedEmployeeRow,
    ProtocolRow,
    ProtocolRowStatus,
    format_partial_full_name,
    parse_employee_import_file,
    render_protocol_csv,
)
from src.services.positions import get_or_create_position_by_name_with_status
from src.services.workflow_notifications import emit_workflow_notifications

logger = logging.getLogger(__name__)

PREVIEW_TTL_HOURS = 24
MAX_ERRORS_IN_RESPONSE = 500
DEFAULT_ANNUAL_VACATION_DAYS = 28
_LOOKUP_CHUNK_SIZE = 2000
_MAX_ERROR_MESSAGE_LEN = 500

RowClassificationKind = Literal["error", "new", "existing_changed", "existing_unchanged"]


class EmployeeImportZeroAppliedError(Exception):
    """Ошибка подтверждения импорта: ни одна строка не применена (запись уже переведена в failed)."""

    def __init__(self, import_id: int, detail: str) -> None:
        self.import_id = import_id
        self.detail = detail
        super().__init__(detail)


@dataclass(frozen=True, slots=True)
class _LookupSnapshot:
    """Пакетно загруженный срез БД для классификации строк без N+1-запросов."""

    employees_by_tab: dict[str, Employee]
    employees_by_email: dict[str, Employee]
    accounts_by_email: dict[str, list[Account]]
    departments_by_lower_name: dict[str, Department]
    positions_by_lower_name: dict[str, Position]


@dataclass(frozen=True, slots=True)
class _DictRefs:
    """Ссылки на найденные или исходные строковые значения подразделения и должности для строки."""

    department: Department | None
    department_raw: str | None
    position: Position | None
    position_raw: str | None


@dataclass(frozen=True, slots=True)
class _ClassifiedRow:
    """Результат проверки одной строки файла относительно актуального состояния БД."""

    parsed: ParsedEmployeeRow
    kind: RowClassificationKind
    matched_employee: Employee | None
    errors: list[str]
    refs: _DictRefs
    changed_fields: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class _EmployeeFieldSnapshot:
    """Снимок обновляемых полей сотрудника для безопасного восстановления при откате SAVEPOINT."""

    last_name: str
    first_name: str
    middle_name: str | None
    email: str
    tab_number: str | None
    department_id: int | None
    department: str | None
    position_id: int | None
    position: str | None
    annual_vacation_days: int

    @classmethod
    def from_employee(cls, employee: Employee) -> "_EmployeeFieldSnapshot":
        return cls(
            last_name=employee.last_name,
            first_name=employee.first_name,
            middle_name=employee.middle_name,
            email=employee.email,
            tab_number=employee.tab_number,
            department_id=employee.department_id,
            department=employee.department,
            position_id=employee.position_id,
            position=employee.position,
            annual_vacation_days=employee.annual_vacation_days,
        )

    def restore_into(self, employee: Employee) -> None:
        employee.last_name = self.last_name
        employee.first_name = self.first_name
        employee.middle_name = self.middle_name
        employee.email = self.email
        employee.tab_number = self.tab_number
        employee.department_id = self.department_id
        employee.department = self.department
        employee.position_id = self.position_id
        employee.position = self.position
        employee.annual_vacation_days = self.annual_vacation_days


@dataclass(frozen=True, slots=True)
class _ApplyResult:
    """Агрегированный результат применения классифицированных строк на этапе confirm."""

    created_count: int
    updated_count: int
    unchanged_count: int
    skipped_count: int
    error_count: int
    created_departments: list[str]
    created_positions: list[str]
    protocol_rows: list[ProtocolRow]


@dataclass(slots=True)
class _DictResolutionState:
    """Кэш справочников и список фактически созданных записей в рамках одного confirm."""

    departments: dict[str, Department]
    positions: dict[str, Position]
    created_departments: list[str]
    created_positions: list[str]


def build_protocol_url(import_id: int) -> str:
    """Формирует относительный URL для скачивания CSV-протокола завершённого или упавшего импорта."""
    return f"/api/v1/employees/import/{import_id}/protocol"


def _iter_chunks[T](items: Sequence[T], size: int = _LOOKUP_CHUNK_SIZE) -> list[Sequence[T]]:
    """Разбивает последовательность ключей на чанки для безопасных IN-запросов в PostgreSQL."""
    return [items[idx : idx + size] for idx in range(0, len(items), size)]


def _to_parsed_row(raw: dict[str, Any]) -> ParsedEmployeeRow:
    """Нормализует элемент JSONB parsed_rows в типизированный ParsedEmployeeRow."""
    raw_errors = raw.get("parse_errors")
    parse_errors = [str(err) for err in raw_errors] if isinstance(raw_errors, list) else []
    return ParsedEmployeeRow(
        row=int(raw["row"]),
        tab_number=raw.get("tab_number"),
        last_name=raw.get("last_name"),
        first_name=raw.get("first_name"),
        middle_name=raw.get("middle_name"),
        email=raw.get("email"),
        department=raw.get("department"),
        position=raw.get("position"),
        annual_vacation_days=raw.get("annual_vacation_days"),
        parse_errors=parse_errors,
    )


async def _get_import_or_404(db: AsyncSession, import_id: int) -> EmployeeImport:
    """Возвращает сессию импорта по ID или выбрасывает 404 Not Found."""
    return await get_entity_or_404(
        db,
        EmployeeImport,
        import_id,
        f"Сессия импорта с id={import_id} не найдена",
    )


async def _load_lookup_snapshot(
    db: AsyncSession,
    rows: Sequence[ParsedEmployeeRow],
    *,
    for_update_employees: bool = False,
) -> _LookupSnapshot:
    """Загружает сотрудников, учётные записи, подразделения и должности пакетно для всех строк."""
    tab_keys = sorted({r["tab_number"].lower() for r in rows if r["tab_number"] is not None})
    email_keys = sorted({r["email"].lower() for r in rows if r["email"] is not None})
    dept_keys = sorted({r["department"].lower() for r in rows if r["department"] is not None})
    pos_keys = sorted({r["position"].lower() for r in rows if r["position"] is not None})

    employees_by_tab: dict[str, Employee] = {}
    employees_by_email: dict[str, Employee] = {}

    if tab_keys or email_keys:
        matched_ids: set[int] = set()
        for chunk in _iter_chunks(tab_keys):
            emp_rows = (await db.execute(select(Employee.id).where(func.lower(Employee.tab_number).in_(chunk)))).scalars().all()
            matched_ids.update(emp_rows)
        for chunk in _iter_chunks(email_keys):
            emp_rows = (await db.execute(select(Employee.id).where(func.lower(Employee.email).in_(chunk)))).scalars().all()
            matched_ids.update(emp_rows)

        for id_chunk in _iter_chunks(sorted(matched_ids)):
            stmt = select(Employee).where(Employee.id.in_(id_chunk)).order_by(Employee.id.asc())
            if for_update_employees:
                stmt = stmt.with_for_update()
            employees = (await db.execute(stmt)).scalars().all()
            for emp in employees:
                if emp.tab_number is not None:
                    employees_by_tab[emp.tab_number.lower()] = emp
                employees_by_email[emp.email.lower()] = emp

    accounts_by_email: dict[str, list[Account]] = {}
    for chunk in _iter_chunks(email_keys):
        accounts = (await db.execute(select(Account).where(func.lower(Account.email).in_(chunk)))).scalars().all()
        for acc in accounts:
            accounts_by_email.setdefault(acc.email.lower(), []).append(acc)

    departments_by_lower_name: dict[str, Department] = {}
    for chunk in _iter_chunks(dept_keys):
        depts = (await db.execute(select(Department).where(func.lower(Department.name).in_(chunk)))).scalars().all()
        for dept in depts:
            departments_by_lower_name[dept.name.lower()] = dept

    positions_by_lower_name: dict[str, Position] = {}
    for chunk in _iter_chunks(pos_keys):
        positions = (await db.execute(select(Position).where(func.lower(Position.name).in_(chunk)))).scalars().all()
        for pos in positions:
            positions_by_lower_name[pos.name.lower()] = pos

    return _LookupSnapshot(
        employees_by_tab=employees_by_tab,
        employees_by_email=employees_by_email,
        accounts_by_email=accounts_by_email,
        departments_by_lower_name=departments_by_lower_name,
        positions_by_lower_name=positions_by_lower_name,
    )


def _resolve_changed_fields(employee: Employee, row: ParsedEmployeeRow, refs: _DictRefs) -> tuple[str, ...]:
    """Определяет список полей, которые фактически изменятся при обновлении существующего сотрудника."""
    changed: list[str] = []
    assert row["last_name"] is not None
    assert row["first_name"] is not None
    assert row["email"] is not None

    if row["last_name"] != employee.last_name:
        changed.append(FIELD_LABELS["last_name"])
    if row["first_name"] != employee.first_name:
        changed.append(FIELD_LABELS["first_name"])
    if row["middle_name"] is not None and row["middle_name"] != employee.middle_name:
        changed.append(FIELD_LABELS["middle_name"])
    if row["email"].lower() != employee.email.lower():
        changed.append(FIELD_LABELS["email"])
    if row["tab_number"] is not None and row["tab_number"] != employee.tab_number:
        changed.append(FIELD_LABELS["tab_number"])
    if refs.department_raw is not None and (refs.department is None or employee.department_id != refs.department.id):
        changed.append(FIELD_LABELS["department"])
    if refs.position_raw is not None and (refs.position is None or employee.position_id != refs.position.id):
        changed.append(FIELD_LABELS["position"])
    if row["annual_vacation_days"] is not None and row["annual_vacation_days"] != employee.annual_vacation_days:
        changed.append(FIELD_LABELS["annual_vacation_days"])
    return tuple(changed)


def _classify_rows(rows: Sequence[ParsedEmployeeRow], snapshot: _LookupSnapshot) -> list[_ClassifiedRow]:
    """Классифицирует каждую строку файла по актуальному срезу БД (включая конфликт нескольких строк на одного сотрудника)."""
    classified: list[_ClassifiedRow] = []
    rows_by_matched_id: dict[int, list[int]] = defaultdict(list)

    for row in rows:
        refs = _DictRefs(
            department=snapshot.departments_by_lower_name.get(row["department"].lower())
            if row["department"] is not None
            else None,
            department_raw=row["department"],
            position=snapshot.positions_by_lower_name.get(row["position"].lower()) if row["position"] is not None else None,
            position_raw=row["position"],
        )

        errors = list(row["parse_errors"])
        if errors:
            classified.append(_ClassifiedRow(row, "error", None, errors, refs, ()))
            continue

        emp_by_tab = snapshot.employees_by_tab.get(row["tab_number"].lower()) if row["tab_number"] is not None else None
        emp_by_email = snapshot.employees_by_email.get(row["email"].lower()) if row["email"] is not None else None

        if emp_by_tab is not None and emp_by_email is not None and emp_by_tab.id != emp_by_email.id:
            errors.append(
                f"Конфликт сопоставления: табельный номер {row['tab_number']!r} принадлежит сотруднику id={emp_by_tab.id}, "
                f"а e-mail {row['email']!r} — сотруднику id={emp_by_email.id}"
            )
            classified.append(_ClassifiedRow(row, "error", None, errors, refs, ()))
            continue

        matched = emp_by_tab if emp_by_tab is not None else emp_by_email
        if matched is None:
            classified.append(_ClassifiedRow(row, "new", None, [], refs, ()))
            continue

        if row["email"] is not None and row["email"].lower() != matched.email.lower():
            email_lower = row["email"].lower()
            other_emp = snapshot.employees_by_email.get(email_lower)
            if other_emp is not None and other_emp.id != matched.id:
                errors.append(f"Рабочий e-mail {row['email']!r} уже занят другим сотрудником (id={other_emp.id})")
            if any(acc.employee_id != matched.id for acc in snapshot.accounts_by_email.get(email_lower, ())):
                errors.append(f"Рабочий e-mail {row['email']!r} уже занят другой учётной записью")

        idx = len(classified)
        rows_by_matched_id[matched.id].append(idx)

        if errors:
            classified.append(_ClassifiedRow(row, "error", matched, errors, refs, ()))
            continue

        changed_fields = _resolve_changed_fields(matched, row, refs)
        kind: RowClassificationKind = "existing_changed" if changed_fields else "existing_unchanged"
        classified.append(_ClassifiedRow(row, kind, matched, [], refs, changed_fields))

    # Несколько строк файла, совпавшие с одним и тем же сотрудником разными ключами (tab_number vs email),
    # отклоняются все, чтобы исключить тихую перезапись состояния сотрудника и связанной УЗ.
    for emp_id, indices in rows_by_matched_id.items():
        if len(indices) <= 1:
            continue
        row_nums = ", ".join(str(classified[idx].parsed["row"]) for idx in indices)
        conflict_msg = f"Несколько строк файла ссылаются на одного и того же сотрудника id={emp_id} (строки: {row_nums})"
        for idx in indices:
            item = classified[idx]
            classified[idx] = replace(
                item,
                kind="error",
                errors=[*item.errors, conflict_msg],
                changed_fields=(),
            )

    return classified


def _compute_mode_stats(classified: Sequence[_ClassifiedRow]) -> dict[EmployeeImportMode, EmployeeImportModeStats]:
    """Вычисляет прогноз распределения строк сразу для трёх режимов: add, update, merge."""
    new_count = sum(1 for item in classified if item.kind == "new")
    changed_count = sum(1 for item in classified if item.kind == "existing_changed")
    unchanged_count = sum(1 for item in classified if item.kind == "existing_unchanged")
    error_count = sum(1 for item in classified if item.kind == "error")

    return {
        EmployeeImportMode.ADD: EmployeeImportModeStats(
            create=new_count,
            update=0,
            unchanged=0,
            skip_by_mode=changed_count + unchanged_count,
            error=error_count,
        ),
        EmployeeImportMode.UPDATE: EmployeeImportModeStats(
            create=0,
            update=changed_count,
            unchanged=unchanged_count,
            skip_by_mode=new_count,
            error=error_count,
        ),
        EmployeeImportMode.MERGE: EmployeeImportModeStats(
            create=new_count,
            update=changed_count,
            unchanged=unchanged_count,
            skip_by_mode=0,
            error=error_count,
        ),
    }


def _collect_missing_dictionary_names(classified: Sequence[_ClassifiedRow]) -> tuple[list[str], list[str]]:
    """Собирает уникальные (по LOWER) отсутствующие подразделения и должности с сохранением регистра."""
    new_departments: dict[str, str] = {}
    new_positions: dict[str, str] = {}

    for item in classified:
        if item.kind not in ("new", "existing_changed"):
            continue
        if item.refs.department_raw is not None and item.refs.department is None:
            new_departments.setdefault(item.refs.department_raw.lower(), item.refs.department_raw)
        if item.refs.position_raw is not None and item.refs.position is None:
            new_positions.setdefault(item.refs.position_raw.lower(), item.refs.position_raw)

    return list(new_departments.values()), list(new_positions.values())


def _truncate_error_items(items: Sequence[EmployeeImportErrorItem]) -> tuple[list[EmployeeImportErrorItem], bool, int]:
    """Сортирует ошибки по row ASC, обрезает до 500 записей и возвращает (срез, truncated, total)."""
    sorted_items = sorted(items, key=lambda err: err.row)
    total = len(sorted_items)
    return sorted_items[:MAX_ERRORS_IN_RESPONSE], total > MAX_ERRORS_IN_RESPONSE, total


def _build_error_items_from_classified(
    classified: Sequence[_ClassifiedRow],
) -> tuple[list[EmployeeImportErrorItem], bool, int]:
    """Формирует отсортированный и усечённый до 500 записей список ошибок для preview/detail."""
    raw_items = [
        EmployeeImportErrorItem(
            row=item.parsed["row"],
            full_name=format_partial_full_name(
                item.parsed["last_name"],
                item.parsed["first_name"],
                item.parsed["middle_name"],
            ),
            tab_number=item.parsed["tab_number"],
            problem="; ".join(item.errors),
        )
        for item in classified
        if item.kind == "error"
    ]
    return _truncate_error_items(raw_items)


def _build_error_items_from_protocol(
    protocol_rows: Sequence[ProtocolRow],
) -> tuple[list[EmployeeImportErrorItem], bool]:
    """Формирует отсортированный и усечённый до 500 записей список ошибок из protocol_rows."""
    raw_items = [
        EmployeeImportErrorItem(
            row=item["row"],
            full_name=format_partial_full_name(
                item["last_name"],
                item["first_name"],
                item["middle_name"],
            ),
            tab_number=item["tab_number"],
            problem=item["message"],
        )
        for item in protocol_rows
        if item["status"] == "error"
    ]
    errors, truncated, _ = _truncate_error_items(raw_items)
    return errors, truncated


def _to_list_item_response(record: EmployeeImport, *, error_count_override: int | None = None) -> EmployeeImportListItemResponse:
    """Преобразует ORM-модель EmployeeImport в компактную запись журнала без JSONB-массивов строк."""
    protocol_url = None if record.status == EmployeeImportStatus.PREVIEW else build_protocol_url(record.id)
    return EmployeeImportListItemResponse(
        id=record.id,
        status=record.status,
        mode=record.mode,
        file_name=record.file_name,
        file_size=record.file_size,
        total_rows=record.total_rows,
        created_count=record.created_count,
        updated_count=record.updated_count,
        unchanged_count=record.unchanged_count,
        skipped_count=record.skipped_count,
        error_count=record.error_count if error_count_override is None else error_count_override,
        error_message=record.error_message,
        created_by_account_id=record.created_by_account_id,
        created_by_name=record.created_by_name,
        confirmed_by_account_id=record.confirmed_by_account_id,
        confirmed_by_name=record.confirmed_by_name,
        created_at=record.created_at,
        expires_at=record.expires_at,
        confirmed_at=record.confirmed_at,
        protocol_url=protocol_url,
    )


async def create_employee_import_preview(
    db: AsyncSession,
    *,
    current_account: Account,
    raw_filename: str | None,
    raw_bytes: bytes,
) -> EmployeeImportPreviewResponse:
    """Разбирает файл, классифицирует строки без записи в основные таблицы и сохраняет preview-сессию."""
    parsed_file = parse_employee_import_file(raw_filename, raw_bytes)
    snapshot = await _load_lookup_snapshot(db, parsed_file.rows, for_update_employees=False)
    classified = _classify_rows(parsed_file.rows, snapshot)

    new_rows = sum(1 for item in classified if item.kind == "new")
    existing_rows = sum(1 for item in classified if item.kind in ("existing_changed", "existing_unchanged"))
    errors, errors_truncated, error_rows = _build_error_items_from_classified(classified)
    mode_stats = _compute_mode_stats(classified)
    new_departments, new_positions = _collect_missing_dictionary_names(classified)

    now = datetime.now(UTC)
    expires_at = now + timedelta(hours=PREVIEW_TTL_HOURS)
    creator_name = resolve_account_display_name(current_account, viewer=current_account)

    record = EmployeeImport(
        status=EmployeeImportStatus.PREVIEW,
        mode=None,
        file_name=parsed_file.file_name,
        file_size=parsed_file.file_size,
        total_rows=len(parsed_file.rows),
        created_count=0,
        updated_count=0,
        unchanged_count=0,
        skipped_count=0,
        error_count=error_rows,
        ignored_columns=parsed_file.ignored_columns,
        created_departments=[],
        created_positions=[],
        parsed_rows=[cast(dict[str, Any], row) for row in parsed_file.rows],
        protocol_rows=None,
        error_message=None,
        created_by_account_id=current_account.id,
        created_by_name=creator_name,
        confirmed_by_account_id=None,
        confirmed_by_name=None,
        created_at=now,
        expires_at=expires_at,
        confirmed_at=None,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)

    return EmployeeImportPreviewResponse(
        import_id=record.id,
        status=EmployeeImportStatus.PREVIEW,
        file_name=record.file_name,
        file_size=record.file_size,
        total_rows=record.total_rows,
        new_rows=new_rows,
        existing_rows=existing_rows,
        error_rows=error_rows,
        mode_stats=mode_stats,
        ignored_columns=list(record.ignored_columns),
        new_departments=new_departments,
        new_positions=new_positions,
        errors=errors,
        errors_truncated=errors_truncated,
        created_at=record.created_at,
        expires_at=record.expires_at,
    )


async def list_employee_imports(
    db: AsyncSession,
    *,
    status_filter: EmployeeImportStatus | None = None,
    limit: int = 50,
    offset: int = 0,
) -> EmployeeImportListResponse:
    """Возвращает пагинированный журнал сессий импорта без загрузки JSONB parsed_rows и protocol_rows."""
    conditions = []
    if status_filter is not None:
        conditions.append(EmployeeImport.status == status_filter)

    total = int((await db.execute(select(func.count()).select_from(EmployeeImport).where(*conditions))).scalar_one())
    stmt = (
        select(EmployeeImport)
        .options(defer(EmployeeImport.parsed_rows), defer(EmployeeImport.protocol_rows))
        .where(*conditions)
        .order_by(EmployeeImport.created_at.desc(), EmployeeImport.id.desc())
        .limit(limit)
        .offset(offset)
    )
    records = (await db.execute(stmt)).scalars().all()
    return EmployeeImportListResponse(
        items=[_to_list_item_response(record) for record in records],
        total=total,
        limit=limit,
        offset=offset,
    )


async def get_employee_import_detail(db: AsyncSession, import_id: int) -> EmployeeImportDetailResponse:
    """Возвращает детальную карточку сессии импорта с согласованным счётчиком ошибок (до 500 записей, row ASC)."""
    record = await _get_import_or_404(db, import_id)

    error_count_override: int | None = None
    if record.status == EmployeeImportStatus.PREVIEW:
        parsed_rows = [_to_parsed_row(item) for item in (record.parsed_rows or [])]
        snapshot = await _load_lookup_snapshot(db, parsed_rows, for_update_employees=False)
        classified = _classify_rows(parsed_rows, snapshot)
        errors, errors_truncated, live_error_count = _build_error_items_from_classified(classified)
        error_count_override = live_error_count
    else:
        protocol_rows = cast(list[ProtocolRow], record.protocol_rows or [])
        errors, errors_truncated = _build_error_items_from_protocol(protocol_rows)

    base = _to_list_item_response(record, error_count_override=error_count_override)
    return EmployeeImportDetailResponse(
        **base.model_dump(),
        ignored_columns=list(record.ignored_columns),
        created_departments=list(record.created_departments),
        created_positions=list(record.created_positions),
        errors=errors,
        errors_truncated=errors_truncated,
    )


def _clamp_error_message(message: str) -> str:
    """Ограничивает текст причины ошибки длиной колонки error_message (500 символов)."""
    normalized = message.strip()
    if not normalized:
        return "Ошибка подтверждения импорта сотрудников"
    if len(normalized) <= _MAX_ERROR_MESSAGE_LEN:
        return normalized
    return normalized[: _MAX_ERROR_MESSAGE_LEN - 1].rstrip() + "…"


def _make_protocol_row(row: ParsedEmployeeRow, row_status: ProtocolRowStatus, message: str) -> ProtocolRow:
    """Создаёт элемент protocol_rows из распарсенной строки файла."""
    return ProtocolRow(
        row=row["row"],
        status=row_status,
        tab_number=row["tab_number"],
        last_name=row["last_name"],
        first_name=row["first_name"],
        middle_name=row["middle_name"],
        email=row["email"],
        message=message,
    )


def _archived_suffix(employee: Employee) -> str:
    """Возвращает поясняющую пометку для архивного сотрудника."""
    return "; архивный сотрудник (is_active не изменён)" if not employee.is_active else ""


async def _resolve_row_dictionaries(
    db: AsyncSession,
    refs: _DictRefs,
    state: _DictResolutionState,
) -> tuple[Department | None, Position | None, Department | None, Position | None]:
    """Разрешает или создаёт подразделение и должность внутри SAVEPOINT, возвращая (dept, pos, created_dept, created_pos)."""
    dept_obj: Department | None = None
    created_dept: Department | None = None
    if refs.department_raw is not None:
        dept_key = refs.department_raw.lower()
        dept_obj = state.departments.get(dept_key)
        if dept_obj is None:
            dept_obj, was_created = await get_or_create_department_by_name_with_status(db, refs.department_raw)
            if was_created:
                created_dept = dept_obj

    pos_obj: Position | None = None
    created_pos: Position | None = None
    if refs.position_raw is not None:
        pos_key = refs.position_raw.lower()
        pos_obj = state.positions.get(pos_key)
        if pos_obj is None:
            pos_obj, was_created = await get_or_create_position_by_name_with_status(db, refs.position_raw)
            if was_created:
                created_pos = pos_obj

    return dept_obj, pos_obj, created_dept, created_pos


def _commit_created_dictionaries(
    state: _DictResolutionState,
    dept_obj: Department | None,
    pos_obj: Position | None,
    created_dept: Department | None,
    created_pos: Position | None,
) -> None:
    """Фиксирует созданные или найденные в гонке справочники в кэше батча после успешного SAVEPOINT."""
    if dept_obj is not None:
        state.departments[dept_obj.name.lower()] = dept_obj
    if created_dept is not None:
        state.created_departments.append(created_dept.name)
    if pos_obj is not None:
        state.positions[pos_obj.name.lower()] = pos_obj
    if created_pos is not None:
        state.created_positions.append(created_pos.name)


async def _apply_failed_state_and_notification(
    db: AsyncSession,
    record: EmployeeImport,
    *,
    mode: EmployeeImportMode,
    actor_account_id: int,
    actor_name: str,
    file_name: str,
    confirmed_at: datetime,
    error_message: str,
    notification_text: str,
) -> None:
    """Переводит запись employee_imports в статус failed и создаёт уведомление import_failed (без commit)."""
    record.status = EmployeeImportStatus.FAILED
    record.mode = mode
    record.error_message = error_message
    record.parsed_rows = None
    record.confirmed_by_account_id = actor_account_id
    record.confirmed_by_name = actor_name
    record.confirmed_at = confirmed_at
    await emit_workflow_notifications(
        db,
        recipient_account_ids=(actor_account_id,),
        actor_account_id=actor_account_id,
        notification_type=WorkflowNotificationType.IMPORT_FAILED,
        title="Ошибка импорта сотрудников",
        notification_text=notification_text,
        link=f"/admin/employees/import?import_id={record.id}",
        dedup_key=f"employee_import:{record.id}:failed",
    )


async def _apply_classified_rows(
    db: AsyncSession,
    classified: Sequence[_ClassifiedRow],
    snapshot: _LookupSnapshot,
    mode: EmployeeImportMode,
) -> _ApplyResult:
    """Атомарно применяет валидные строки (каждая в SAVEPOINT) и формирует полный протокол."""
    state = _DictResolutionState(
        departments=dict(snapshot.departments_by_lower_name),
        positions=dict(snapshot.positions_by_lower_name),
        created_departments=[],
        created_positions=[],
    )
    protocol_rows: list[ProtocolRow] = []

    created_count = 0
    updated_count = 0
    unchanged_count = 0
    skipped_count = 0
    error_count = 0

    for item in sorted(classified, key=lambda c: c.parsed["row"]):
        row = item.parsed
        if item.kind == "error":
            error_count += 1
            protocol_rows.append(_make_protocol_row(row, "error", "; ".join(item.errors)))
            continue

        if item.kind == "new":
            if mode == EmployeeImportMode.UPDATE:
                skipped_count += 1
                protocol_rows.append(_make_protocol_row(row, "skipped", "Пропущено в режиме update (новый сотрудник)"))
                continue
            new_employee: Employee | None = None
            try:
                async with db.begin_nested():
                    dept_obj, pos_obj, created_dept, created_pos = await _resolve_row_dictionaries(db, item.refs, state)
                    assert row["last_name"] is not None
                    assert row["first_name"] is not None
                    assert row["email"] is not None
                    annual_days = (
                        row["annual_vacation_days"] if row["annual_vacation_days"] is not None else DEFAULT_ANNUAL_VACATION_DAYS
                    )
                    new_employee = Employee(
                        last_name=row["last_name"],
                        first_name=row["first_name"],
                        middle_name=row["middle_name"],
                        email=row["email"].lower(),
                        tab_number=row["tab_number"],
                        department_id=dept_obj.id if dept_obj is not None else None,
                        department=dept_obj.name if dept_obj is not None else None,
                        position_id=pos_obj.id if pos_obj is not None else None,
                        position=pos_obj.name if pos_obj is not None else None,
                        annual_vacation_days=annual_days,
                    )
                    db.add(new_employee)
                    await db.flush()
            except IntegrityError:
                if new_employee is not None and new_employee in db:
                    db.expunge(new_employee)
                error_count += 1
                protocol_rows.append(
                    _make_protocol_row(row, "error", "Конфликт уникальности e-mail или табельного номера при сохранении")
                )
                continue

            _commit_created_dictionaries(state, dept_obj, pos_obj, created_dept, created_pos)
            created_count += 1
            protocol_rows.append(_make_protocol_row(row, "created", "Создан сотрудник"))
            continue

        matched = item.matched_employee
        assert matched is not None
        if mode == EmployeeImportMode.ADD:
            skipped_count += 1
            protocol_rows.append(
                _make_protocol_row(
                    row,
                    "skipped",
                    f"Пропущено в режиме add (сотрудник уже существует{_archived_suffix(matched)})",
                )
            )
            continue

        if item.kind == "existing_unchanged":
            unchanged_count += 1
            protocol_rows.append(_make_protocol_row(row, "unchanged", f"Без изменений{_archived_suffix(matched)}"))
            continue

        prev_snapshot = _EmployeeFieldSnapshot.from_employee(matched)
        try:
            async with db.begin_nested():
                dept_obj, pos_obj, created_dept, created_pos = await _resolve_row_dictionaries(db, item.refs, state)
                assert row["last_name"] is not None
                assert row["first_name"] is not None
                assert row["email"] is not None
                matched.last_name = row["last_name"]
                matched.first_name = row["first_name"]
                if row["middle_name"] is not None:
                    matched.middle_name = row["middle_name"]
                if row["tab_number"] is not None:
                    matched.tab_number = row["tab_number"]
                if dept_obj is not None:
                    matched.department_id = dept_obj.id
                    matched.department = dept_obj.name
                if pos_obj is not None:
                    matched.position_id = pos_obj.id
                    matched.position = pos_obj.name
                if row["annual_vacation_days"] is not None:
                    matched.annual_vacation_days = row["annual_vacation_days"]
                if row["email"].lower() != prev_snapshot.email.lower():
                    matched.email = row["email"].lower()
                    await sync_linked_account_email(db, matched.id, matched.email)
                await db.flush()
        except IntegrityError:
            prev_snapshot.restore_into(matched)
            db.expire(matched)
            error_count += 1
            protocol_rows.append(
                _make_protocol_row(row, "error", "Конфликт уникальности e-mail или табельного номера при обновлении")
            )
            continue

        _commit_created_dictionaries(state, dept_obj, pos_obj, created_dept, created_pos)
        updated_count += 1
        fields_label = ", ".join(item.changed_fields)
        protocol_rows.append(_make_protocol_row(row, "updated", f"Обновлены поля: {fields_label}{_archived_suffix(matched)}"))

    return _ApplyResult(
        created_count=created_count,
        updated_count=updated_count,
        unchanged_count=unchanged_count,
        skipped_count=skipped_count,
        error_count=error_count,
        created_departments=state.created_departments,
        created_positions=state.created_positions,
        protocol_rows=protocol_rows,
    )


async def _record_unexpected_failure(
    *,
    import_id: int,
    mode: EmployeeImportMode,
    actor_account_id: int,
    actor_name: str,
    file_name: str,
    error_text: str,
) -> None:
    """Фиксирует статус failed и уведомление import_failed в отдельной сессии после rollback."""
    safe_error = _clamp_error_message(error_text)
    now = datetime.now(UTC)
    try:
        async with db_module.async_session_factory() as fail_db:
            fail_record = (
                await fail_db.execute(select(EmployeeImport).where(EmployeeImport.id == import_id).with_for_update())
            ).scalar_one_or_none()
            if fail_record is None or fail_record.status != EmployeeImportStatus.PREVIEW:
                return
            fail_record.created_count = 0
            fail_record.updated_count = 0
            fail_record.unchanged_count = 0
            fail_record.skipped_count = 0
            fail_record.error_count = fail_record.total_rows
            fail_record.created_departments = []
            fail_record.created_positions = []
            fail_record.protocol_rows = []
            await _apply_failed_state_and_notification(
                fail_db,
                fail_record,
                mode=mode,
                actor_account_id=actor_account_id,
                actor_name=actor_name,
                file_name=file_name,
                confirmed_at=now,
                error_message=safe_error,
                notification_text=f"Файл {file_name}: {safe_error}",
            )
            await fail_db.commit()
    except Exception:
        logger.exception("Не удалось сохранить статус failed для сессии импорта id=%s", import_id)


async def confirm_employee_import(
    db: AsyncSession,
    *,
    import_id: int,
    mode: EmployeeImportMode,
    current_account: Account,
) -> EmployeeImportConfirmResponse:
    """Подтверждает preview-сессию импорта с перепроверкой БД, SAVEPOINT-изоляцией и уведомлениями."""
    actor_account_id = current_account.id
    actor_name = resolve_account_display_name(current_account, viewer=current_account)

    record = (
        await db.execute(select(EmployeeImport).where(EmployeeImport.id == import_id).with_for_update())
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Сессия импорта с id={import_id} не найдена",
        )
    if record.status != EmployeeImportStatus.PREVIEW:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Сессия импорта с id={import_id} уже завершена (статус: {record.status.value})",
        )

    now = datetime.now(UTC)
    if now > record.expires_at:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Срок действия предпросмотра (24 ч) для импорта id={import_id} истёк",
        )

    file_name = record.file_name
    parsed_rows = [_to_parsed_row(item) for item in (record.parsed_rows or [])]

    try:
        snapshot = await _load_lookup_snapshot(db, parsed_rows, for_update_employees=True)
        classified = _classify_rows(parsed_rows, snapshot)
        result = await _apply_classified_rows(db, classified, snapshot, mode)

        record.mode = mode
        record.created_count = result.created_count
        record.updated_count = result.updated_count
        record.unchanged_count = result.unchanged_count
        record.skipped_count = result.skipped_count
        record.error_count = result.error_count
        record.created_departments = result.created_departments
        record.created_positions = result.created_positions
        record.parsed_rows = None
        record.protocol_rows = [cast(dict[str, Any], row) for row in result.protocol_rows]
        record.confirmed_by_account_id = actor_account_id
        record.confirmed_by_name = actor_name
        record.confirmed_at = now

        applied_total = result.created_count + result.updated_count + result.unchanged_count
        if applied_total == 0:
            err_msg = _clamp_error_message("Ни одна строка не была применена или подтверждена")
            await _apply_failed_state_and_notification(
                db,
                record,
                mode=mode,
                actor_account_id=actor_account_id,
                actor_name=actor_name,
                file_name=file_name,
                confirmed_at=now,
                error_message=err_msg,
                notification_text=(
                    f"Файл {file_name}: {err_msg} (пропущено: {result.skipped_count}, ошибок: {result.error_count})"
                ),
            )
            await db.commit()
            raise EmployeeImportZeroAppliedError(
                import_id=import_id,
                detail=f"Импорт #{import_id} завершился с ошибкой: {err_msg}",
            )

        record.status = EmployeeImportStatus.COMPLETED
        record.error_message = None
        if result.created_count == 0 and result.updated_count == 0 and result.unchanged_count > 0:
            notif_text = (
                f"Файл {file_name}: изменений нет — подтверждено строк без изменений: {result.unchanged_count} "
                f"(пропущено: {result.skipped_count}, ошибок: {result.error_count})"
            )
        else:
            notif_text = (
                f"Файл {file_name}: создано {result.created_count}, обновлено {result.updated_count}, "
                f"без изменений {result.unchanged_count}, пропущено {result.skipped_count}, ошибок {result.error_count}"
            )
        await emit_workflow_notifications(
            db,
            recipient_account_ids=(actor_account_id,),
            actor_account_id=actor_account_id,
            notification_type=WorkflowNotificationType.IMPORT_COMPLETED,
            title="Импорт сотрудников завершён",
            notification_text=notif_text,
            link=f"/admin/employees/import?import_id={import_id}",
            dedup_key=f"employee_import:{import_id}:completed",
        )
        await db.commit()
    except (HTTPException, EmployeeImportZeroAppliedError):
        raise
    except Exception as exc:
        logger.exception("Системная ошибка при подтверждении сессии импорта id=%s", import_id)
        await db.rollback()
        await _record_unexpected_failure(
            import_id=import_id,
            mode=mode,
            actor_account_id=actor_account_id,
            actor_name=actor_name,
            file_name=file_name,
            error_text=f"Системная ошибка при подтверждении импорта ({type(exc).__name__})",
        )
        raise

    return EmployeeImportConfirmResponse(
        import_id=import_id,
        status=EmployeeImportStatus.COMPLETED,
        mode=mode,
        total_rows=record.total_rows,
        created=result.created_count,
        updated=result.updated_count,
        unchanged=result.unchanged_count,
        skipped_by_mode=result.skipped_count,
        error_rows=result.error_count,
        created_departments=result.created_departments,
        created_positions=result.created_positions,
        confirmed_at=now,
        protocol_url=build_protocol_url(import_id),
    )


async def get_employee_import_protocol_csv(db: AsyncSession, import_id: int) -> tuple[str, bytes]:
    """Возвращает имя файла и CSV-протокол завершённой или упавшей сессии импорта (409 для preview)."""
    record = await _get_import_or_404(db, import_id)
    if record.status == EmployeeImportStatus.PREVIEW:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Протокол для сессии импорта id={import_id} доступен только после завершения (status: preview)",
        )
    protocol_rows = cast(list[ProtocolRow], record.protocol_rows or [])
    filename = f"employee-import-protocol-{import_id}.csv"
    return filename, render_protocol_csv(protocol_rows)

from collections.abc import Sequence
from urllib.parse import urlencode

from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.account import Account
from src.models.department import Department
from src.models.export_journal import DEFAULT_EXPORT_TEMPLATE, ExportJournal
from src.models.vacation_request import VacationRequestStatus
from src.schemas.export_journal import ExportJournalEntryResponse, ExportJournalListResponse
from src.schemas.reports import ReportTemplate
from src.services.employees import normalize_department_filter
from src.services.scope import AccessScope

MAX_DOWNLOAD_URL_LENGTH = 500
EXPORT_DOWNLOAD_PATH = "/api/v1/reports/vacation-schedule.xlsx"
EXPORT_TEMPLATE_LABELS: dict[ReportTemplate, str] = {
    ReportTemplate.ZUP_3_1: DEFAULT_EXPORT_TEMPLATE,
    ReportTemplate.T_7: "Унифицированная форма № Т-7",
}
_ALL_REQUEST_STATUS_VALUES: frozenset[str] = frozenset(item.value for item in VacationRequestStatus)


def format_export_status_filter(statuses: Sequence[VacationRequestStatus]) -> str:
    """Сериализует набор статусов выгрузки в код для export_journal.status_filter."""
    unique_values = {item.value for item in statuses}
    if not unique_values or unique_values == {VacationRequestStatus.APPROVED.value}:
        return "approved"
    if unique_values == {VacationRequestStatus.APPROVED.value, VacationRequestStatus.PENDING.value}:
        return "approved_pending"
    if unique_values == _ALL_REQUEST_STATUS_VALUES:
        return "all"
    return ",".join(sorted(unique_values))


def build_export_download_url(
    *,
    year: int,
    control_group_id: int | None,
    department: str | None,
    statuses: Sequence[VacationRequestStatus],
    template: ReportTemplate = ReportTemplate.ZUP_3_1,
) -> str | None:
    """Формирует относительную ссылку для повторной генерации `.xlsx` (None при превышении лимита колонки)."""
    params: list[tuple[str, str]] = [("year", str(year))]
    if control_group_id is not None:
        params.append(("control_group_id", str(control_group_id)))
    if department is not None:
        params.append(("department", department))
    for item in statuses:
        params.append(("status", item.value))
    if template != ReportTemplate.ZUP_3_1:
        params.append(("template", template.value))
    url = f"{EXPORT_DOWNLOAD_PATH}?{urlencode(params)}"
    return url if len(url) <= MAX_DOWNLOAD_URL_LENGTH else None


def resolve_export_user_name(account: Account) -> str:
    """Возвращает снэпшот отображаемого имени автора выгрузки (ФИО сотрудника или email)."""
    if account.employee is not None:
        return account.employee.full_name
    return account.email


async def record_export_journal_entry(
    db: AsyncSession,
    *,
    current_account: Account,
    year: int,
    department: str | None,
    control_group_id: int | None,
    control_group_name: str | None,
    statuses: Sequence[VacationRequestStatus],
    file_name: str,
    file_size: int,
    template: ReportTemplate = ReportTemplate.ZUP_3_1,
) -> ExportJournal:
    """Создаёт и фиксирует запись метаданных успешной выгрузки `.xlsx` в таблице export_journal."""
    normalized_department = normalize_department_filter(department)
    entry = ExportJournal(
        user_account_id=current_account.id,
        user_name=resolve_export_user_name(current_account),
        year=year,
        department=normalized_department,
        control_group_id=control_group_id,
        control_group_name=control_group_name,
        status_filter=format_export_status_filter(statuses),
        template=EXPORT_TEMPLATE_LABELS[template],
        file_name=file_name,
        file_size=file_size,
        download_url=build_export_download_url(
            year=year,
            control_group_id=control_group_id,
            department=normalized_department,
            statuses=statuses,
            template=template,
        ),
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)
    return entry


async def _load_department_names_lower(db: AsyncSession, department_ids: frozenset[int]) -> frozenset[str]:
    """Загружает нормализованные к нижнему регистру названия подразделений из дерева scope."""
    if not department_ids:
        return frozenset()
    rows = (await db.execute(select(func.lower(Department.name)).where(Department.id.in_(department_ids)))).scalars().all()
    return frozenset(name for name in rows if name)


async def _build_journal_scope_condition(
    db: AsyncSession,
    scope: AccessScope,
    current_account: Account,
) -> ColumnElement[bool] | None:
    """Строит SQL-предикат видимости записей export_journal по области ответственности руководителя."""
    if scope.is_unrestricted:
        return None

    own_unfiltered_clause = and_(
        ExportJournal.control_group_id.is_(None),
        ExportJournal.department.is_(None),
        ExportJournal.user_account_id == current_account.id,
    )

    if scope.is_groups_scoped_manager:
        assert scope.group_ids is not None
        if not scope.group_ids:
            return None
        return or_(
            ExportJournal.control_group_id.in_(scope.group_ids),
            own_unfiltered_clause,
        )

    if scope.is_department_scoped_manager:
        assert scope.department_ids is not None
        if not scope.department_ids:
            return None
        subtree_dept_names = await _load_department_names_lower(db, scope.department_ids)
        group_ids = scope.group_ids or frozenset()
        clauses: list[ColumnElement[bool]] = [ExportJournal.user_account_id == current_account.id]
        if subtree_dept_names:
            dept_match = and_(
                ExportJournal.department.is_not(None),
                func.lower(ExportJournal.department).in_(subtree_dept_names),
            )
            if group_ids:
                clauses.append(
                    and_(
                        dept_match,
                        or_(
                            ExportJournal.control_group_id.is_(None),
                            ExportJournal.control_group_id.in_(group_ids),
                        ),
                    )
                )
            else:
                clauses.append(
                    and_(
                        dept_match,
                        ExportJournal.control_group_id.is_(None),
                    )
                )
        return or_(*clauses)

    return None


async def list_export_journal_entries(
    db: AsyncSession,
    *,
    scope: AccessScope,
    current_account: Account,
    year: int | None = None,
    department: str | None = None,
    control_group_id: int | None = None,
    limit: int = 50,
    offset: int = 0,
) -> ExportJournalListResponse:
    """Возвращает пагинированный журнал выгрузок с учётом фильтров и области ответственности."""
    if not scope.is_unrestricted:
        if scope.is_groups_scoped_manager and not scope.group_ids:
            return ExportJournalListResponse(items=[], total=0, limit=limit, offset=offset)
        if scope.is_department_scoped_manager and not scope.department_ids:
            return ExportJournalListResponse(items=[], total=0, limit=limit, offset=offset)
        if not (scope.is_groups_scoped_manager or scope.is_department_scoped_manager):
            return ExportJournalListResponse(items=[], total=0, limit=limit, offset=offset)

    conditions: list[ColumnElement[bool]] = []
    scope_condition = await _build_journal_scope_condition(db, scope, current_account)
    if scope_condition is not None:
        conditions.append(scope_condition)
    if year is not None:
        conditions.append(ExportJournal.year == year)
    normalized_department = normalize_department_filter(department)
    if normalized_department is not None:
        conditions.append(func.lower(ExportJournal.department) == normalized_department.lower())
    if control_group_id is not None:
        conditions.append(ExportJournal.control_group_id == control_group_id)

    total = int((await db.execute(select(func.count(ExportJournal.id)).where(*conditions))).scalar_one())
    stmt = (
        select(ExportJournal)
        .where(*conditions)
        .order_by(ExportJournal.created_at.desc(), ExportJournal.id.desc())
        .limit(limit)
        .offset(offset)
    )
    rows = (await db.execute(stmt)).scalars().all()
    return ExportJournalListResponse(
        items=[ExportJournalEntryResponse.model_validate(row) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )

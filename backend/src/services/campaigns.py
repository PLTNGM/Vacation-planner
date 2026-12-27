import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any, overload

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, String, and_, case, cast, exists, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from src.models.account import Account, SystemRole
from src.models.calendar import CalendarYear
from src.models.control_group import ControlGroup
from src.models.employee import Employee
from src.models.group_role_assignment import GroupRoleAssignment
from src.models.planning_campaign import (
    CampaignEventType,
    CampaignStatus,
    PlanningCampaign,
    PlanningCampaignEvent,
)
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.models.workflow_notification import WorkflowNotification, WorkflowNotificationType
from src.routers._helpers import escape_like_pattern
from src.schemas.calendar import CalendarYearMetaResponse
from src.schemas.campaigns import (
    CampaignCreate,
    CampaignCurrentResponse,
    CampaignDetailResponse,
    CampaignEventResponse,
    CampaignLifecycleActionRequest,
    CampaignListResponse,
    CampaignPreviewGroupItem,
    CampaignPreviewResponse,
    CampaignPreviewWarning,
    CampaignPublicResponse,
    CampaignReminderResponse,
    CampaignResponse,
    CampaignUpdate,
    CurrentCampaignResponse,
    CurrentPublicCampaignResponse,
)
from src.schemas.errors import ValidationErrorItem, validation_error_item

REMINDER_COOLDOWN = timedelta(hours=24)


class CampaignReminderCooldownError(Exception):
    """Исключение для ответа 429 Too Many Requests при активном кулдауне рассылки напоминаний."""

    def __init__(self, *, detail: str, next_reminder_at: datetime, retry_after_seconds: int) -> None:
        super().__init__(detail)
        self.detail = detail
        self.next_reminder_at = next_reminder_at
        self.retry_after_seconds = retry_after_seconds


@overload
def compute_next_reminder_at(last_reminder_at: datetime) -> datetime: ...


@overload
def compute_next_reminder_at(last_reminder_at: None) -> None: ...


@overload
def compute_next_reminder_at(last_reminder_at: datetime | None) -> datetime | None: ...


def compute_next_reminder_at(last_reminder_at: datetime | None) -> datetime | None:
    """Вычисляет момент окончания суточного кулдауна рассылки (не обнуляется после истечения)."""
    if last_reminder_at is None:
        return None
    return last_reminder_at + REMINDER_COOLDOWN


def _campaign_reminder_dedup_prefix(campaign_id: int) -> str:
    """Формирует префикс dedup_key для ручных напоминаний указанной кампании."""
    return f"campaign_reminder:{campaign_id}:"


CAMPAIGN_TRACKED_FIELDS: tuple[str, ...] = (
    "year",
    "intake_start_date",
    "intake_end_date",
    "approval_start_date",
    "approval_end_date",
    "min_continuous_days",
    "max_periods",
    "responsible_account_id",
)


@dataclass(frozen=True, slots=True)
class CampaignProgressAggregates:
    """Серверные агрегаты прогресса планирования для одного года кампании."""

    active_employees_total: int
    active_groups_total: int
    filled_employees_count: int
    progress_percent: float


@dataclass(frozen=True, slots=True)
class _CampaignMergedValues:
    """Итоговые типизированные значения отслеживаемых полей кампании после слияния с патчем."""

    year: int
    intake_start_date: date
    intake_end_date: date
    approval_start_date: date
    approval_end_date: date
    min_continuous_days: int
    max_periods: int
    responsible_account_id: int


@dataclass(frozen=True, slots=True)
class _GroupStats:
    """Статистика активных участников и ролей в контрольной группе для предпросмотра публикации."""

    active_members_count: int
    roles_count: int


@overload
def resolve_account_display_name(account: Account, *, viewer: Account) -> str: ...


@overload
def resolve_account_display_name(account: Account | None, *, viewer: Account) -> str | None: ...


def resolve_account_display_name(account: Account | None, *, viewer: Account) -> str | None:
    """Возвращает отображаемое имя учётной записи с учётом правила приватности для технического admin."""
    if account is None:
        return None
    if account.employee is not None:
        return account.employee.full_name
    if viewer.system_role == SystemRole.ADMIN:
        return account.email
    return "Администратор системы"


async def fetch_campaign_progress_aggregates(
    db: AsyncSession,
    years: list[int],
) -> dict[int, CampaignProgressAggregates]:
    """Пакетно вычисляет прогресс кампаний для набора лет без N+1-запросов."""
    unique_years = list(dict.fromkeys(years))
    if not unique_years:
        return {}

    active_employees_total = int(
        (await db.execute(select(func.count(Employee.id)).where(Employee.is_active.is_(True)))).scalar_one()
    )
    active_groups_total = int(
        (await db.execute(select(func.count(ControlGroup.id)).where(ControlGroup.is_active.is_(True)))).scalar_one()
    )

    filled_by_year: dict[int, int] = dict.fromkeys(unique_years, 0)
    if active_employees_total > 0:
        min_year = min(unique_years)
        max_year = max(unique_years)
        year_cases = [
            func.count(
                func.distinct(
                    case(
                        (
                            and_(
                                VacationRequestPeriod.start_date <= date(target_year, 12, 31),
                                VacationRequestPeriod.end_date >= date(target_year, 1, 1),
                            ),
                            VacationRequest.employee_id,
                        ),
                        else_=None,
                    )
                )
            ).label(f"y_{target_year}")
            for target_year in unique_years
        ]
        stmt = (
            select(*year_cases)
            .select_from(VacationRequest)
            .join(VacationRequestPeriod, VacationRequestPeriod.request_id == VacationRequest.id)
            .join(Employee, Employee.id == VacationRequest.employee_id)
            .where(
                Employee.is_active.is_(True),
                VacationRequest.status.in_(
                    (VacationRequestStatus.PENDING, VacationRequestStatus.REVISION, VacationRequestStatus.APPROVED)
                ),
                VacationRequestPeriod.start_date <= date(max_year, 12, 31),
                VacationRequestPeriod.end_date >= date(min_year, 1, 1),
            )
        )
        row = (await db.execute(stmt)).one()
        for idx, target_year in enumerate(unique_years):
            filled_by_year[target_year] = int(row[idx] or 0)

    aggregates: dict[int, CampaignProgressAggregates] = {}
    for target_year in unique_years:
        filled_count = filled_by_year[target_year]
        progress_percent = round(filled_count / active_employees_total * 100, 1) if active_employees_total > 0 else 0.0
        aggregates[target_year] = CampaignProgressAggregates(
            active_employees_total=active_employees_total,
            active_groups_total=active_groups_total,
            filled_employees_count=filled_count,
            progress_percent=progress_percent,
        )
    return aggregates


def campaign_to_response(
    campaign: PlanningCampaign,
    *,
    aggregates: CampaignProgressAggregates,
    viewer: Account,
) -> CampaignResponse:
    """Преобразует ORM-модель PlanningCampaign в CampaignResponse."""
    return CampaignResponse(
        id=campaign.id,
        year=campaign.year,
        status=campaign.status,
        intake_start_date=campaign.intake_start_date,
        intake_end_date=campaign.intake_end_date,
        approval_start_date=campaign.approval_start_date,
        approval_end_date=campaign.approval_end_date,
        min_continuous_days=campaign.min_continuous_days,
        max_periods=campaign.max_periods,
        responsible_account_id=campaign.responsible_account_id,
        responsible_display_name=resolve_account_display_name(campaign.responsible_account, viewer=viewer),
        active_employees_total=aggregates.active_employees_total,
        active_groups_total=aggregates.active_groups_total,
        filled_employees_count=aggregates.filled_employees_count,
        progress_percent=aggregates.progress_percent,
        published_at=campaign.published_at,
        completed_at=campaign.completed_at,
        last_reminder_at=campaign.last_reminder_at,
        next_reminder_at=compute_next_reminder_at(campaign.last_reminder_at),
        created_at=campaign.created_at,
        updated_at=campaign.updated_at,
    )


def validate_campaign_dates(schedule: CampaignCreate | _CampaignMergedValues) -> None:
    """Проверяет согласованность дат этапов кампании планирования (422 при нарушении)."""
    errors: list[ValidationErrorItem] = []
    if schedule.intake_start_date > schedule.intake_end_date:
        errors.append(
            validation_error_item(
                ("body", "intake_end_date"),
                "Дата окончания приёма заявок на отпуск не может быть раньше даты начала",
            )
        )
    if schedule.approval_start_date > schedule.approval_end_date:
        errors.append(
            validation_error_item(
                ("body", "approval_end_date"),
                "Дата окончания согласования не может быть раньше даты начала",
            )
        )
    if schedule.approval_start_date < schedule.intake_end_date:
        errors.append(
            validation_error_item(
                ("body", "approval_start_date"),
                "Дата начала согласования не может быть раньше окончания приёма заявок на отпуск",
            )
        )
    if schedule.approval_end_date.year > schedule.year:
        errors.append(
            validation_error_item(
                ("body", "approval_end_date"),
                "Год окончания согласования не может превышать год кампании планирования",
            )
        )
    if errors:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=errors)


async def resolve_responsible_admin_account(
    db: AsyncSession,
    responsible_account_id: int | None,
    *,
    current_account: Account,
) -> Account:
    """Проверяет и возвращает активную учётную запись администратора для кампании."""
    if responsible_account_id is None or responsible_account_id == current_account.id:
        return current_account

    def _responsible_validation_error(message: str) -> HTTPException:
        return HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=[validation_error_item(("body", "responsible_account_id"), message)],
        )

    stmt = select(Account).options(joinedload(Account.employee)).where(Account.id == responsible_account_id)
    account = (await db.execute(stmt)).scalar_one_or_none()
    if account is None:
        raise _responsible_validation_error(f"Учётная запись с id={responsible_account_id} не найдена")
    if not account.is_active:
        raise _responsible_validation_error("Ответственная учётная запись неактивна")
    if account.employee_id is not None and (account.employee is None or not account.employee.is_active):
        raise _responsible_validation_error("Связанный сотрудник ответственной учётной записи архивирован")
    if account.system_role != SystemRole.ADMIN:
        raise _responsible_validation_error("Ответственным за кампанию может быть только администратор")
    return account


async def ensure_campaign_year_available(
    db: AsyncSession,
    year: int,
    *,
    exclude_campaign_id: int | None = None,
) -> None:
    """Проверяет отсутствие другой кампании на указанный календарный год (409 Conflict)."""
    stmt = select(PlanningCampaign.id).where(PlanningCampaign.year == year)
    if exclude_campaign_id is not None:
        stmt = stmt.where(PlanningCampaign.id != exclude_campaign_id)
    existing_id = (await db.execute(stmt.limit(1))).scalar_one_or_none()
    if existing_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Кампания планирования на {year} год уже существует",
        )


async def _commit_campaign_or_year_conflict(
    db: AsyncSession,
    *,
    year: int,
    exclude_campaign_id: int | None = None,
) -> None:
    """Фиксирует изменения кампании в БД и преобразует конфликт уникальности года в 409 Conflict."""
    try:
        await db.flush()
        await db.commit()
    except IntegrityError:
        await db.rollback()
        await ensure_campaign_year_available(db, year, exclude_campaign_id=exclude_campaign_id)
        raise


async def create_campaign(
    db: AsyncSession,
    payload: CampaignCreate,
    *,
    current_account: Account,
) -> CampaignResponse:
    """Создаёт новую кампанию планирования в статусе черновика и событие created."""
    validate_campaign_dates(payload)
    responsible_account = await resolve_responsible_admin_account(
        db,
        payload.responsible_account_id,
        current_account=current_account,
    )
    await ensure_campaign_year_available(db, payload.year)

    campaign = PlanningCampaign(
        year=payload.year,
        status=CampaignStatus.DRAFT,
        intake_start_date=payload.intake_start_date,
        intake_end_date=payload.intake_end_date,
        approval_start_date=payload.approval_start_date,
        approval_end_date=payload.approval_end_date,
        min_continuous_days=payload.min_continuous_days,
        max_periods=payload.max_periods,
        responsible_account_id=responsible_account.id,
        responsible_account=responsible_account,
    )
    db.add(campaign)
    db.add(
        PlanningCampaignEvent(
            campaign=campaign,
            event_type=CampaignEventType.CREATED,
            actor_account_id=current_account.id,
            changes={},
        )
    )
    await _commit_campaign_or_year_conflict(db, year=payload.year)
    await db.refresh(campaign)
    aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    return campaign_to_response(campaign, aggregates=aggregates, viewer=current_account)


def campaign_event_to_response(
    event: PlanningCampaignEvent,
    *,
    viewer: Account,
) -> CampaignEventResponse:
    """Преобразует ORM-событие кампании в CampaignEventResponse."""
    return CampaignEventResponse(
        id=event.id,
        event_type=event.event_type,
        actor_account_id=event.actor_account_id,
        actor_display_name=resolve_account_display_name(event.actor_account, viewer=viewer),
        comment=event.comment,
        changes=event.changes,
        created_at=event.created_at,
    )


def campaign_to_detail_response(
    campaign: PlanningCampaign,
    *,
    aggregates: CampaignProgressAggregates,
    viewer: Account,
) -> CampaignDetailResponse:
    """Преобразует ORM-модель PlanningCampaign с загруженными событиями в CampaignDetailResponse."""
    base = campaign_to_response(campaign, aggregates=aggregates, viewer=viewer)
    ordered_events = sorted(campaign.events, key=lambda event: (event.created_at, event.id), reverse=True)
    return CampaignDetailResponse(
        **base.model_dump(),
        events=[campaign_event_to_response(event, viewer=viewer) for event in ordered_events],
    )


async def _get_campaign_with_events_or_404(db: AsyncSession, campaign_id: int) -> PlanningCampaign:
    """Загружает кампанию планирования со всеми событиями и акторами или выбрасывает 404 Not Found."""
    stmt = (
        select(PlanningCampaign)
        .options(
            joinedload(PlanningCampaign.responsible_account).joinedload(Account.employee),
            selectinload(PlanningCampaign.events).joinedload(PlanningCampaignEvent.actor_account).joinedload(Account.employee),
        )
        .where(PlanningCampaign.id == campaign_id)
    )
    campaign = (await db.execute(stmt)).scalar_one_or_none()
    if campaign is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Кампания планирования с id={campaign_id} не найдена",
        )
    return campaign


async def get_campaign_detail(
    db: AsyncSession,
    campaign_id: int,
    *,
    viewer: Account,
) -> CampaignDetailResponse:
    """Возвращает детальную карточку кампании планирования с историей событий или 404."""
    campaign = await _get_campaign_with_events_or_404(db, campaign_id)
    aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    return campaign_to_detail_response(campaign, aggregates=aggregates, viewer=viewer)


async def list_campaigns(
    db: AsyncSession,
    *,
    status_filter: CampaignStatus | None = None,
    q: str | None = None,
    limit: int = 50,
    offset: int = 0,
    viewer: Account,
) -> CampaignListResponse:
    """Возвращает пагинированный список кампаний планирования с пакетным расчётом прогресса."""
    conditions: list[ColumnElement[bool]] = []
    if status_filter is not None:
        conditions.append(PlanningCampaign.status == status_filter)
    if q is not None:
        search = q.strip()
        if search:
            conditions.append(cast(PlanningCampaign.year, String).ilike(f"%{escape_like_pattern(search)}%", escape="\\"))

    total = int((await db.execute(select(func.count(PlanningCampaign.id)).where(*conditions))).scalar_one())
    if total == 0:
        return CampaignListResponse(items=[], total=0, limit=limit, offset=offset)

    items_stmt = (
        select(PlanningCampaign)
        .options(joinedload(PlanningCampaign.responsible_account).joinedload(Account.employee))
        .where(*conditions)
        .order_by(PlanningCampaign.year.desc(), PlanningCampaign.id.desc())
        .limit(limit)
        .offset(offset)
    )
    campaigns = (await db.execute(items_stmt)).scalars().all()
    aggregates_by_year = await fetch_campaign_progress_aggregates(db, [campaign.year for campaign in campaigns])
    return CampaignListResponse(
        items=[
            campaign_to_response(
                campaign,
                aggregates=aggregates_by_year[campaign.year],
                viewer=viewer,
            )
            for campaign in campaigns
        ],
        total=total,
        limit=limit,
        offset=offset,
    )


def _serialize_change_value(value: Any) -> Any:
    """Преобразует значение поля кампании в JSON-совместимый формат для diff аудита."""
    if isinstance(value, date):
        return value.isoformat()
    return value


async def _lock_campaign_or_404(
    db: AsyncSession,
    campaign_id: int,
    *,
    load_responsible: bool = False,
) -> PlanningCampaign:
    """Блокирует строку кампании (FOR UPDATE) или выбрасывает 404 Not Found."""
    stmt = select(PlanningCampaign).where(PlanningCampaign.id == campaign_id).with_for_update(of=PlanningCampaign)
    if load_responsible:
        stmt = stmt.options(joinedload(PlanningCampaign.responsible_account).joinedload(Account.employee))
    campaign = (await db.execute(stmt)).scalar_one_or_none()
    if campaign is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Кампания планирования с id={campaign_id} не найдена",
        )
    return campaign


def _compute_campaign_patch_diff(
    campaign: PlanningCampaign,
    payload: CampaignUpdate,
) -> tuple[_CampaignMergedValues, dict[str, dict[str, Any]]]:
    """Вычисляет итоговые значения полей и diff изменений для события updated."""
    merged = _CampaignMergedValues(
        year=payload.year if payload.year is not None else campaign.year,
        intake_start_date=(payload.intake_start_date if payload.intake_start_date is not None else campaign.intake_start_date),
        intake_end_date=(payload.intake_end_date if payload.intake_end_date is not None else campaign.intake_end_date),
        approval_start_date=(
            payload.approval_start_date if payload.approval_start_date is not None else campaign.approval_start_date
        ),
        approval_end_date=(payload.approval_end_date if payload.approval_end_date is not None else campaign.approval_end_date),
        min_continuous_days=(
            payload.min_continuous_days if payload.min_continuous_days is not None else campaign.min_continuous_days
        ),
        max_periods=payload.max_periods if payload.max_periods is not None else campaign.max_periods,
        responsible_account_id=(
            payload.responsible_account_id if payload.responsible_account_id is not None else campaign.responsible_account_id
        ),
    )
    changes: dict[str, dict[str, Any]] = {}
    for field_name in CAMPAIGN_TRACKED_FIELDS:
        old_val = getattr(campaign, field_name)
        new_val = getattr(merged, field_name)
        if new_val != old_val:
            changes[field_name] = {
                "old": _serialize_change_value(old_val),
                "new": _serialize_change_value(new_val),
            }
    return merged, changes


def _ensure_campaign_editable(
    campaign: PlanningCampaign,
    payload: CampaignUpdate,
    changes: dict[str, dict[str, Any]],
) -> None:
    """Проверяет ограничения жизненного цикла кампании при редактировании (409 Conflict)."""
    if campaign.status == CampaignStatus.DONE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Завершённая кампания доступна только для чтения",
        )
    if campaign.status == CampaignStatus.ACTIVE:
        if payload.year is not None and payload.year != campaign.year:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Нельзя изменить год планирования у опубликованной кампании",
            )
        if changes and not payload.confirm_active_edit:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Для изменения активной кампании требуется подтверждение",
            )


async def update_campaign(
    db: AsyncSession,
    campaign_id: int,
    payload: CampaignUpdate,
    *,
    current_account: Account,
) -> CampaignResponse:
    """Частично обновляет параметры кампании планирования и фиксирует событие updated."""
    campaign = await _lock_campaign_or_404(db, campaign_id, load_responsible=True)
    merged, changes = _compute_campaign_patch_diff(campaign, payload)
    _ensure_campaign_editable(campaign, payload, changes)

    validate_campaign_dates(merged)

    new_responsible_account = campaign.responsible_account
    if merged.responsible_account_id != campaign.responsible_account_id:
        new_responsible_account = await resolve_responsible_admin_account(
            db,
            merged.responsible_account_id,
            current_account=current_account,
        )

    if merged.year != campaign.year:
        await ensure_campaign_year_available(db, merged.year, exclude_campaign_id=campaign.id)

    for field_name in CAMPAIGN_TRACKED_FIELDS:
        if field_name in changes:
            setattr(campaign, field_name, getattr(merged, field_name))
    if new_responsible_account is not campaign.responsible_account:
        campaign.responsible_account = new_responsible_account

    should_record_event = bool(changes) or (campaign.status == CampaignStatus.ACTIVE and payload.comment is not None)
    if should_record_event:
        db.add(
            PlanningCampaignEvent(
                campaign_id=campaign.id,
                event_type=CampaignEventType.UPDATED,
                actor_account_id=current_account.id,
                comment=payload.comment,
                changes=changes,
            )
        )

    if changes or should_record_event:
        await _commit_campaign_or_year_conflict(db, year=merged.year, exclude_campaign_id=campaign_id)
        await db.refresh(campaign)

    aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    return campaign_to_response(campaign, aggregates=aggregates, viewer=current_account)


async def delete_campaign(db: AsyncSession, campaign_id: int) -> None:
    """Физически удаляет кампанию планирования в статусе черновика (события удаляются каскадно)."""
    campaign = await _lock_campaign_or_404(db, campaign_id)
    if campaign.status != CampaignStatus.DRAFT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Удалить можно только кампанию в статусе черновика",
        )
    await db.delete(campaign)
    await db.commit()


async def _get_active_campaign(db: AsyncSession) -> PlanningCampaign | None:
    """Возвращает единственную активную кампанию планирования или None."""
    stmt = select(PlanningCampaign).where(PlanningCampaign.status == CampaignStatus.ACTIVE).limit(1)
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_public_current_campaign(db: AsyncSession) -> CurrentPublicCampaignResponse:
    """Возвращает нечувствительную сводку текущей активной кампании для экрана входа."""
    campaign = await _get_active_campaign(db)
    if campaign is None:
        return CurrentPublicCampaignResponse(campaign=None)
    return CurrentPublicCampaignResponse(
        campaign=CampaignPublicResponse(
            id=campaign.id,
            year=campaign.year,
            status="active",
            intake_start_date=campaign.intake_start_date,
            intake_end_date=campaign.intake_end_date,
            approval_start_date=campaign.approval_start_date,
            approval_end_date=campaign.approval_end_date,
        )
    )


async def get_current_campaign(db: AsyncSession) -> CurrentCampaignResponse:
    """Возвращает текущую активную кампанию с серверными агрегатами прогресса."""
    campaign = await _get_active_campaign(db)
    if campaign is None:
        return CurrentCampaignResponse(campaign=None)
    aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    return CurrentCampaignResponse(
        campaign=CampaignCurrentResponse(
            id=campaign.id,
            year=campaign.year,
            status="active",
            intake_start_date=campaign.intake_start_date,
            intake_end_date=campaign.intake_end_date,
            approval_start_date=campaign.approval_start_date,
            approval_end_date=campaign.approval_end_date,
            min_continuous_days=campaign.min_continuous_days,
            max_periods=campaign.max_periods,
            active_employees_total=aggregates.active_employees_total,
            active_groups_total=aggregates.active_groups_total,
            filled_employees_count=aggregates.filled_employees_count,
            progress_percent=aggregates.progress_percent,
        )
    )


async def _get_other_active_campaign_year(
    db: AsyncSession,
    *,
    exclude_campaign_id: int,
) -> int | None:
    """Возвращает год другой активной кампании планирования или None."""
    return (
        await db.execute(
            select(PlanningCampaign.year)
            .where(
                PlanningCampaign.status == CampaignStatus.ACTIVE,
                PlanningCampaign.id != exclude_campaign_id,
            )
            .limit(1)
        )
    ).scalar_one_or_none()


async def get_campaign_preview(
    db: AsyncSession,
    campaign_id: int,
    *,
    viewer: Account,
) -> CampaignPreviewResponse:
    """Вычисляет срез готовности системы и предупреждения для публикации кампании."""
    campaign = await _get_campaign_with_events_or_404(db, campaign_id)
    aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    campaign_detail = campaign_to_detail_response(campaign, aggregates=aggregates, viewer=viewer)

    active_groups_stmt = (
        select(ControlGroup)
        .where(ControlGroup.is_active.is_(True))
        .order_by(func.lower(ControlGroup.name).asc(), ControlGroup.id.asc())
    )
    active_groups = (await db.execute(active_groups_stmt)).scalars().all()
    active_groups_total = len(active_groups)
    active_employees_total = aggregates.active_employees_total

    stats_by_group: dict[int, _GroupStats] = {}
    if active_groups:
        group_ids = [group.id for group in active_groups]
        group_stats_stmt = (
            select(
                GroupRoleAssignment.control_group_id,
                func.count(func.distinct(GroupRoleAssignment.employee_id)),
                func.count(func.distinct(GroupRoleAssignment.role_id)),
            )
            .join(Employee, Employee.id == GroupRoleAssignment.employee_id)
            .where(
                GroupRoleAssignment.control_group_id.in_(group_ids),
                Employee.is_active.is_(True),
            )
            .group_by(GroupRoleAssignment.control_group_id)
        )
        stats_by_group = {
            int(group_id): _GroupStats(
                active_members_count=int(members_cnt),
                roles_count=int(roles_cnt),
            )
            for group_id, members_cnt, roles_cnt in (await db.execute(group_stats_stmt)).all()
        }

    empty_stats = _GroupStats(active_members_count=0, roles_count=0)
    groups_items: list[CampaignPreviewGroupItem] = []
    for group in active_groups:
        stats = stats_by_group.get(group.id, empty_stats)
        groups_items.append(
            CampaignPreviewGroupItem(
                id=group.id,
                name=group.name,
                active_members_count=stats.active_members_count,
                roles_count=stats.roles_count,
            )
        )

    roles_count = int(
        (
            await db.execute(
                select(func.count(func.distinct(GroupRoleAssignment.role_id)))
                .select_from(GroupRoleAssignment)
                .join(Employee, Employee.id == GroupRoleAssignment.employee_id)
                .join(ControlGroup, ControlGroup.id == GroupRoleAssignment.control_group_id)
                .where(Employee.is_active.is_(True), ControlGroup.is_active.is_(True))
            )
        ).scalar_one()
    )

    assigned_in_active_group = (
        select(GroupRoleAssignment.employee_id)
        .join(ControlGroup, ControlGroup.id == GroupRoleAssignment.control_group_id)
        .where(
            GroupRoleAssignment.employee_id == Employee.id,
            ControlGroup.is_active.is_(True),
        )
    )
    unassigned_employees_count = int(
        (
            await db.execute(
                select(func.count(Employee.id)).where(
                    Employee.is_active.is_(True),
                    ~exists(assigned_in_active_group),
                )
            )
        ).scalar_one()
    )

    calendar_year = (await db.execute(select(CalendarYear).where(CalendarYear.year == campaign.year))).scalar_one_or_none()
    calendar_loaded = calendar_year is not None
    calendar_edition = CalendarYearMetaResponse.model_validate(calendar_year) if calendar_year is not None else None

    other_active_campaign_year = await _get_other_active_campaign_year(db, exclude_campaign_id=campaign.id)

    blocking_reasons: list[str] = []
    if campaign.status != CampaignStatus.DRAFT:
        blocking_reasons.append("Опубликовать можно только кампанию в статусе черновика")
    if other_active_campaign_year is not None:
        blocking_reasons.append(
            f"Уже существует активная кампания за {other_active_campaign_year} год. Завершите её перед публикацией новой"
        )
    if active_groups_total == 0:
        blocking_reasons.append("В системе нет ни одной активной контрольной группы")
    if active_employees_total == 0:
        blocking_reasons.append("В системе нет ни одного активного сотрудника")

    warnings: list[CampaignPreviewWarning] = []
    if not calendar_loaded:
        warnings.append(
            CampaignPreviewWarning(
                code="calendar_not_loaded",
                message=f"Производственный календарь за {campaign.year} год ещё не загружен",
                count=None,
            )
        )
    if unassigned_employees_count > 0:
        warnings.append(
            CampaignPreviewWarning(
                code="unassigned_employees",
                message=f"Не назначены в активные контрольные группы: {unassigned_employees_count} активных сотрудников",
                count=unassigned_employees_count,
            )
        )

    return CampaignPreviewResponse(
        campaign=campaign_detail,
        active_employees_total=active_employees_total,
        active_groups_total=active_groups_total,
        roles_count=roles_count,
        unassigned_employees_count=unassigned_employees_count,
        calendar_loaded=calendar_loaded,
        calendar_edition=calendar_edition,
        groups=groups_items,
        other_active_campaign_year=other_active_campaign_year,
        can_publish=len(blocking_reasons) == 0,
        blocking_reasons=blocking_reasons,
        warnings=warnings,
    )


async def publish_campaign(
    db: AsyncSession,
    campaign_id: int,
    payload: CampaignLifecycleActionRequest,
    *,
    current_account: Account,
) -> CampaignResponse:
    """Публикует кампанию планирования (draft -> active) и фиксирует событие published."""
    campaign = await _lock_campaign_or_404(db, campaign_id, load_responsible=True)
    if campaign.status != CampaignStatus.DRAFT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Опубликовать можно только кампанию в статусе черновика",
        )

    other_active_year = await _get_other_active_campaign_year(db, exclude_campaign_id=campaign.id)
    if other_active_year is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Уже существует активная кампания за {other_active_year} год. Завершите её перед публикацией новой",
        )

    aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    if aggregates.active_groups_total == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Невозможно опубликовать кампанию: в системе нет ни одной активной контрольной группы",
        )
    if aggregates.active_employees_total == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Невозможно опубликовать кампанию: в системе нет ни одного активного сотрудника",
        )

    campaign.status = CampaignStatus.ACTIVE
    campaign.published_at = datetime.now(UTC)
    db.add(
        PlanningCampaignEvent(
            campaign_id=campaign.id,
            event_type=CampaignEventType.PUBLISHED,
            actor_account_id=current_account.id,
            comment=payload.comment,
            changes={},
        )
    )
    # Локальный импорт разрывает цикл campaigns -> workflow_notifications -> scope -> campaigns.
    from src.services.workflow_notifications import (
        emit_workflow_notifications,
        find_active_account_ids_by_roles,
    )

    try:
        employee_account_ids = await find_active_account_ids_by_roles(db, (SystemRole.EMPLOYEE,))
        admin_account_ids = await find_active_account_ids_by_roles(db, (SystemRole.ADMIN,))
        admin_only_ids = [acc_id for acc_id in admin_account_ids if acc_id not in set(employee_account_ids)]
        await emit_workflow_notifications(
            db,
            recipient_account_ids=employee_account_ids,
            notification_type=WorkflowNotificationType.CAMPAIGN_STARTED,
            title=f"Кампания планирования {campaign.year} запущена",
            notification_text=(
                f"Открыт приём заявок на {campaign.year} год: "
                f"с {campaign.intake_start_date.isoformat()} по {campaign.intake_end_date.isoformat()}."
            ),
            actor_account_id=current_account.id,
            link="/dashboard",
        )
        await emit_workflow_notifications(
            db,
            recipient_account_ids=admin_only_ids,
            notification_type=WorkflowNotificationType.CAMPAIGN_STARTED,
            title=f"Кампания планирования {campaign.year} запущена",
            notification_text=f"Кампания планирования за {campaign.year} год переведена в статус активной.",
            actor_account_id=current_account.id,
            link="/admin/campaigns",
        )
        await db.flush()
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        concurrent_active_year = await _get_other_active_campaign_year(db, exclude_campaign_id=campaign_id)
        if concurrent_active_year is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Уже существует активная кампания за {concurrent_active_year} год. Завершите её перед публикацией новой"
                ),
            ) from exc
        if "uq_planning_campaigns_single_active" in str(exc):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Уже существует другая активная кампания. Завершите её перед публикацией новой",
            ) from exc
        raise
    await db.refresh(campaign)
    refreshed_aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    return campaign_to_response(campaign, aggregates=refreshed_aggregates, viewer=current_account)


async def complete_campaign(
    db: AsyncSession,
    campaign_id: int,
    payload: CampaignLifecycleActionRequest,
    *,
    current_account: Account,
) -> CampaignResponse:
    """Завершает активную кампанию планирования (active -> done) и фиксирует событие completed."""
    campaign = await _lock_campaign_or_404(db, campaign_id, load_responsible=True)
    if campaign.status != CampaignStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Завершить можно только активную кампанию",
        )

    now = datetime.now(UTC)
    campaign.status = CampaignStatus.DONE
    campaign.completed_at = max(now, campaign.published_at) if campaign.published_at is not None else now
    db.add(
        PlanningCampaignEvent(
            campaign_id=campaign.id,
            event_type=CampaignEventType.COMPLETED,
            actor_account_id=current_account.id,
            comment=payload.comment,
            changes={},
        )
    )
    # Локальный импорт разрывает цикл campaigns -> workflow_notifications -> scope -> campaigns.
    from src.services.workflow_notifications import (
        emit_workflow_notifications,
        find_active_account_ids_by_roles,
    )

    admin_account_ids = await find_active_account_ids_by_roles(db, (SystemRole.ADMIN,))
    await emit_workflow_notifications(
        db,
        recipient_account_ids=admin_account_ids,
        notification_type=WorkflowNotificationType.CAMPAIGN_COMPLETED,
        title=f"Кампания планирования {campaign.year} завершена",
        notification_text=f"Кампания планирования отпусков за {campaign.year} год успешно завершена.",
        actor_account_id=current_account.id,
        link="/admin/campaigns",
    )
    await db.flush()
    await db.commit()
    await db.refresh(campaign)
    aggregates = (await fetch_campaign_progress_aggregates(db, [campaign.year]))[campaign.year]
    return campaign_to_response(campaign, aggregates=aggregates, viewer=current_account)


def _ensure_reminder_cooldown_elapsed(campaign: PlanningCampaign, now: datetime) -> None:
    """Проверяет, что с момента последней рассылки напоминаний по кампании прошло 24 часа."""
    next_reminder_at = compute_next_reminder_at(campaign.last_reminder_at)
    if next_reminder_at is None or now >= next_reminder_at:
        return
    next_reminder_utc = next_reminder_at.astimezone(UTC)
    remaining_seconds = max(1, math.ceil((next_reminder_utc - now).total_seconds()))
    raise CampaignReminderCooldownError(
        detail=(
            "Напоминание по этой кампании уже отправлялось за последние 24 часа. "
            f"Повторить можно после {next_reminder_utc.isoformat().replace('+00:00', 'Z')}"
        ),
        next_reminder_at=next_reminder_utc,
        retry_after_seconds=remaining_seconds,
    )


async def _resolve_reminder_recipients(
    db: AsyncSession,
    campaign: PlanningCampaign,
    *,
    now: datetime,
) -> tuple[list[int], int]:
    """Вычисляет получателей напоминания и количество пропущенных активных сотрудников без заявки."""
    year_start = date(campaign.year, 1, 1)
    year_end = date(campaign.year, 12, 31)
    has_active_request = exists(
        select(VacationRequest.id)
        .join(VacationRequestPeriod, VacationRequestPeriod.request_id == VacationRequest.id)
        .where(
            VacationRequest.employee_id == Employee.id,
            VacationRequest.status.in_((VacationRequestStatus.PENDING, VacationRequestStatus.APPROVED)),
            VacationRequestPeriod.start_date <= year_end,
            VacationRequestPeriod.end_date >= year_start,
        )
    )
    candidates_stmt = (
        select(Employee.id, Account)
        .outerjoin(Account, Account.employee_id == Employee.id)
        .options(joinedload(Account.employee))
        .where(Employee.is_active.is_(True), ~has_active_request)
        .order_by(Employee.id.asc())
    )
    candidate_rows = (await db.execute(candidates_stmt)).all()

    # Локальный импорт разрывает цикл campaigns -> scope -> campaigns.
    from src.services.scope import is_account_effectively_active

    no_active_account_skipped = 0
    eligible_account_ids: list[int] = []
    for _employee_id, account in candidate_rows:
        if account is None or not is_account_effectively_active(account):
            no_active_account_skipped += 1
        else:
            eligible_account_ids.append(account.id)

    recently_reminded_ids: set[int] = set()
    if eligible_account_ids:
        cutoff = now - REMINDER_COOLDOWN
        dedup_prefix = _campaign_reminder_dedup_prefix(campaign.id)
        recent_stmt = (
            select(WorkflowNotification.recipient_account_id)
            .where(
                WorkflowNotification.recipient_account_id.in_(eligible_account_ids),
                WorkflowNotification.type == WorkflowNotificationType.CAMPAIGN_REMINDER,
                WorkflowNotification.created_at >= cutoff,
                WorkflowNotification.dedup_key.startswith(dedup_prefix, autoescape=True),
            )
            .distinct()
        )
        recently_reminded_ids = {int(acc_id) for acc_id in (await db.execute(recent_stmt)).scalars().all()}

    recipient_account_ids = [acc_id for acc_id in eligible_account_ids if acc_id not in recently_reminded_ids]
    skipped_count = no_active_account_skipped + (len(eligible_account_ids) - len(recipient_account_ids))
    return recipient_account_ids, skipped_count


async def remind_campaign_participants(
    db: AsyncSession,
    campaign_id: int,
    *,
    current_account: Account,
) -> CampaignReminderResponse:
    """Рассылает напоминания активным сотрудникам без pending/approved заявок за год кампании."""
    campaign = await _lock_campaign_or_404(db, campaign_id)
    if campaign.status != CampaignStatus.ACTIVE:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Напоминания можно отправлять только по активной кампании",
        )

    now = datetime.now(UTC)
    _ensure_reminder_cooldown_elapsed(campaign, now)

    recipient_account_ids, skipped_count = await _resolve_reminder_recipients(db, campaign, now=now)
    reminded_count = len(recipient_account_ids)
    if reminded_count == 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Нет сотрудников, которым требуется отправить напоминание",
        )

    event = PlanningCampaignEvent(
        campaign_id=campaign.id,
        event_type=CampaignEventType.REMINDED,
        actor_account_id=current_account.id,
        changes={"reminded_count": reminded_count, "skipped_count": skipped_count},
    )
    db.add(event)
    await db.flush()

    # Локальный импорт разрывает цикл campaigns -> workflow_notifications -> scope -> campaigns.
    from src.services.workflow_notifications import emit_workflow_notifications

    await emit_workflow_notifications(
        db,
        recipient_account_ids=recipient_account_ids,
        notification_type=WorkflowNotificationType.CAMPAIGN_REMINDER,
        title=f"Напоминание по кампании планирования {campaign.year}",
        notification_text=(
            f"Заполните и отправьте график отпусков за {campaign.year} год. "
            f"Приём заявок открыт до {campaign.intake_end_date.isoformat()}."
        ),
        actor_account_id=current_account.id,
        link="/dashboard",
        dedup_key=f"{_campaign_reminder_dedup_prefix(campaign.id)}{event.id}",
    )
    campaign.last_reminder_at = now
    await db.commit()

    return CampaignReminderResponse(
        campaign_id=campaign.id,
        reminded_count=reminded_count,
        skipped_count=skipped_count,
        last_reminder_at=now,
        next_reminder_at=compute_next_reminder_at(now),
    )

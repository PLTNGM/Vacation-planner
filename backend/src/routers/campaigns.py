from typing import Annotated

from fastapi import APIRouter, Body, Depends, Path, Query, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account
from src.models.planning_campaign import CampaignStatus
from src.routers._helpers import ensure_patch_fields_not_null
from src.schemas.campaigns import (
    CampaignCreate,
    CampaignDetailResponse,
    CampaignLifecycleActionRequest,
    CampaignListResponse,
    CampaignPreviewResponse,
    CampaignReminderCooldownResponse,
    CampaignReminderRequest,
    CampaignReminderResponse,
    CampaignResponse,
    CampaignUpdate,
    CurrentCampaignResponse,
    CurrentPublicCampaignResponse,
)
from src.services.campaigns import (
    CAMPAIGN_TRACKED_FIELDS,
    CampaignReminderCooldownError,
    complete_campaign,
    create_campaign,
    delete_campaign,
    get_campaign_detail,
    get_campaign_preview,
    get_current_campaign,
    get_public_current_campaign,
    list_campaigns,
    publish_campaign,
    remind_campaign_participants,
    update_campaign,
)

router = APIRouter(prefix="/api/v1/campaigns", tags=["campaigns"])

DEFAULT_PAGE_LIMIT = 50
MAX_PAGE_LIMIT = 200


# Статические маршруты /public-current и /current регистрируются строго до /{campaign_id},
# чтобы FastAPI не пытался распарсить их как числовой campaign_id.
@router.get("/public-current", response_model=CurrentPublicCampaignResponse)
async def get_public_current_campaign_endpoint(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CurrentPublicCampaignResponse:
    """Возвращает нечувствительные метаданные активной кампании для неавторизованной страницы входа."""
    return await get_public_current_campaign(db)


@router.get(
    "/current",
    response_model=CurrentCampaignResponse,
    dependencies=[Depends(get_current_account)],
)
async def get_current_campaign_endpoint(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CurrentCampaignResponse:
    """Возвращает текущую активную кампанию планирования с серверными агрегатами прогресса."""
    return await get_current_campaign(db)


@router.get("", response_model=CampaignListResponse)
async def list_campaigns_endpoint(
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
    status_filter: Annotated[CampaignStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_LIMIT)] = DEFAULT_PAGE_LIMIT,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> CampaignListResponse:
    """Возвращает пагинированный список кампаний планирования (год по убыванию)."""
    return await list_campaigns(
        db,
        status_filter=status_filter,
        q=q,
        limit=limit,
        offset=offset,
        viewer=current_account,
    )


@router.post("", response_model=CampaignResponse, status_code=status.HTTP_201_CREATED)
async def create_campaign_endpoint(
    payload: CampaignCreate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CampaignResponse:
    """Создаёт кампанию планирования отпусков в статусе черновика."""
    return await create_campaign(db, payload, current_account=current_account)


@router.get("/{campaign_id}", response_model=CampaignDetailResponse)
async def get_campaign_detail_endpoint(
    campaign_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(get_current_account)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CampaignDetailResponse:
    """Возвращает детальную карточку кампании планирования с историей событий."""
    return await get_campaign_detail(db, campaign_id, viewer=current_account)


@router.patch("/{campaign_id}", response_model=CampaignResponse)
async def update_campaign_endpoint(
    campaign_id: Annotated[int, Path(ge=1)],
    payload: CampaignUpdate,
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CampaignResponse:
    """Частично обновляет параметры кампании планирования (черновик или активная с подтверждением)."""
    ensure_patch_fields_not_null(payload, CAMPAIGN_TRACKED_FIELDS)
    return await update_campaign(db, campaign_id, payload, current_account=current_account)


@router.delete(
    "/{campaign_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(SystemRole.ADMIN))],
)
async def delete_campaign_endpoint(
    campaign_id: Annotated[int, Path(ge=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Удаляет кампанию планирования в статусе черновика."""
    await delete_campaign(db, campaign_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{campaign_id}/preview", response_model=CampaignPreviewResponse)
async def get_campaign_preview_endpoint(
    campaign_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CampaignPreviewResponse:
    """Возвращает срез готовности кампании к публикации (группы, календарь, блокировки и предупреждения)."""
    return await get_campaign_preview(db, campaign_id, viewer=current_account)


@router.post("/{campaign_id}/publish", response_model=CampaignResponse)
async def publish_campaign_endpoint(
    campaign_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[CampaignLifecycleActionRequest | None, Body()] = None,
) -> CampaignResponse:
    """Публикует кампанию планирования в статусе черновика (draft -> active)."""
    effective_payload = payload or CampaignLifecycleActionRequest()
    return await publish_campaign(db, campaign_id, effective_payload, current_account=current_account)


@router.post("/{campaign_id}/complete", response_model=CampaignResponse)
async def complete_campaign_endpoint(
    campaign_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[CampaignLifecycleActionRequest | None, Body()] = None,
) -> CampaignResponse:
    """Завершает активную кампанию планирования (active -> done)."""
    effective_payload = payload or CampaignLifecycleActionRequest()
    return await complete_campaign(db, campaign_id, effective_payload, current_account=current_account)


@router.post(
    "/{campaign_id}/reminders",
    response_model=CampaignReminderResponse,
    responses={
        409: {"description": "Кампания не активна или нет сотрудников для напоминания"},
        429: {
            "model": CampaignReminderCooldownResponse,
            "description": "Повторная рассылка недоступна до окончания суточного кулдауна",
        },
    },
)
async def remind_campaign_participants_endpoint(
    campaign_id: Annotated[int, Path(ge=1)],
    current_account: Annotated[Account, Depends(require_role(SystemRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
    payload: Annotated[CampaignReminderRequest | None, Body()] = None,
) -> CampaignReminderResponse | JSONResponse:
    """Отправляет напоминания активным сотрудникам без pending/approved заявок за год кампании."""
    _ = payload
    try:
        return await remind_campaign_participants(db, campaign_id, current_account=current_account)
    except CampaignReminderCooldownError as exc:
        body = CampaignReminderCooldownResponse(detail=exc.detail, next_reminder_at=exc.next_reminder_at)
        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content=body.model_dump(mode="json"),
            headers={"Retry-After": str(exc.retry_after_seconds)},
        )

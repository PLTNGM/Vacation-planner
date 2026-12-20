from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, get_current_account, require_role
from src.db import get_db
from src.models.account import Account
from src.models.planning_campaign import CampaignStatus
from src.routers._helpers import ensure_patch_fields_not_null
from src.schemas.campaigns import (
    CampaignCreate,
    CampaignDetailResponse,
    CampaignListResponse,
    CampaignResponse,
    CampaignUpdate,
)
from src.services.campaigns import (
    CAMPAIGN_TRACKED_FIELDS,
    create_campaign,
    delete_campaign,
    get_campaign_detail,
    list_campaigns,
    update_campaign,
)

router = APIRouter(prefix="/api/v1/campaigns", tags=["campaigns"])

DEFAULT_PAGE_LIMIT = 50
MAX_PAGE_LIMIT = 200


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

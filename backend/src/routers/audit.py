from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth import SystemRole, require_role
from src.db import get_db
from src.models.account import Account
from src.schemas.audit import AuditEventType, AuditProtocolResponse, AuditScope
from src.services.audit import list_audit_protocol
from src.services.scope import resolve_access_scope

router = APIRouter(prefix="/api/v1/audit", tags=["audit"])


@router.get("/protocol", response_model=AuditProtocolResponse)
async def get_audit_protocol_endpoint(
    current_account: Annotated[Account, Depends(require_role(SystemRole.MANAGER))],
    db: Annotated[AsyncSession, Depends(get_db)],
    scope_filter: Annotated[AuditScope | None, Query(alias="scope")] = None,
    entity_id: Annotated[int | None, Query(ge=1)] = None,
    event_type: Annotated[AuditEventType | None, Query(alias="type")] = None,
    author_id: Annotated[int | None, Query(ge=1)] = None,
    date_from: Annotated[date | None, Query()] = None,
    date_to: Annotated[date | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AuditProtocolResponse:
    """Возвращает единый протокол аудита (403 для employee, строгий scope и скрытие draft-событий для manager)."""
    access_scope = await resolve_access_scope(db, current_account)
    return await list_audit_protocol(
        db,
        viewer=current_account,
        scope=access_scope,
        scope_filter=scope_filter,
        entity_id=entity_id,
        event_type=event_type,
        author_id=author_id,
        date_from=date_from,
        date_to=date_to,
        limit=limit,
        offset=offset,
    )

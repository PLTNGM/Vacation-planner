from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from src.models.account import Account, SystemRole
from src.models.audit_event import VacationRequestEventType
from src.models.request_message import RequestMessage, RequestMessageAuthorRole, RequestMessageKind
from src.models.vacation_request import VacationRequest, VacationRequestPeriod, VacationRequestStatus
from src.models.workflow_notification import WorkflowNotificationType
from src.schemas.errors import validation_error_item
from src.schemas.vacation_request import RequestMessageCreate, RequestMessageResponse
from src.services.audit import record_vacation_request_event
from src.services.campaigns import resolve_account_display_name
from src.services.scope import AccessScope, ensure_request_visible_to_viewer
from src.services.workflow_notifications import (
    emit_workflow_notifications,
    find_active_employee_account_id,
    resolve_responsible_recipient_ids_for_employee,
)


def _resolve_message_author_name(
    message: RequestMessage,
    *,
    viewer: Account,
) -> str:
    """Возвращает отображаемое имя автора сообщения с учётом приватности email технического admin."""
    if message.author_account is not None:
        return resolve_account_display_name(message.author_account, viewer=viewer)
    if message.author_role == RequestMessageAuthorRole.SYSTEM:
        return "Система"
    return "Удалённый пользователь"


def build_request_message_response(
    message: RequestMessage,
    *,
    viewer: Account,
) -> RequestMessageResponse:
    """Преобразует ORM-модель сообщения заявки в схему ответа API."""
    return RequestMessageResponse(
        id=message.id,
        request_id=message.request_id,
        period_id=message.period_id,
        author_account_id=message.author_account_id,
        author_name=_resolve_message_author_name(message, viewer=viewer),
        author_role=message.author_role,
        kind=message.kind,
        reason=message.reason,
        text=message.text,
        created_at=message.created_at,
    )


async def _ensure_request_accessible(
    db: AsyncSession,
    request_id: int,
    *,
    scope: AccessScope,
) -> tuple[int, VacationRequestStatus]:
    """Проверяет существование заявки (404) и право доступа к её переписке (403)."""
    stmt = select(VacationRequest.employee_id, VacationRequest.status).where(VacationRequest.id == request_id)
    row = (await db.execute(stmt)).one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Заявка на отпуск с id={request_id} не найдена",
        )
    employee_id = int(row[0])
    req_status = row[1]
    ensure_request_visible_to_viewer(scope, employee_id, req_status)
    return employee_id, req_status


async def list_request_messages(
    db: AsyncSession,
    request_id: int,
    *,
    viewer: Account,
    scope: AccessScope,
) -> list[RequestMessageResponse]:
    """Возвращает сообщения ленты заявки в хронологическом порядке (created_at ASC, id ASC)."""
    await _ensure_request_accessible(db, request_id, scope=scope)
    stmt = (
        select(RequestMessage)
        .options(joinedload(RequestMessage.author_account).joinedload(Account.employee))
        .where(RequestMessage.request_id == request_id)
        .order_by(RequestMessage.created_at.asc(), RequestMessage.id.asc())
    )
    messages = (await db.execute(stmt)).scalars().all()
    return [build_request_message_response(message, viewer=viewer) for message in messages]


async def create_request_message(
    db: AsyncSession,
    request_id: int,
    payload: RequestMessageCreate,
    *,
    author: Account,
    scope: AccessScope,
) -> RequestMessageResponse:
    """Создаёт пользовательское сообщение или комментарий в ленте заявки с проверкой period_id."""
    employee_id, req_status = await _ensure_request_accessible(db, request_id, scope=scope)

    if payload.period_id is not None:
        period_exists = (
            await db.execute(
                select(VacationRequestPeriod.id).where(
                    VacationRequestPeriod.id == payload.period_id,
                    VacationRequestPeriod.request_id == request_id,
                )
            )
        ).scalar_one_or_none()
        if period_exists is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=[
                    validation_error_item(
                        ("body", "period_id"),
                        f"Период с id={payload.period_id} не принадлежит заявке id={request_id}",
                    )
                ],
            )

    message = RequestMessage(
        request_id=request_id,
        period_id=payload.period_id,
        author_account_id=author.id,
        author_role=RequestMessageAuthorRole(author.system_role.value),
        kind=RequestMessageKind(payload.kind),
        reason=None,
        text=payload.text,
    )
    db.add(message)
    await db.flush()
    record_vacation_request_event(
        db,
        request_id=request_id,
        event_type=(VacationRequestEventType.MESSAGE if payload.kind == "message" else VacationRequestEventType.COMMENT),
        actor_account_id=author.id,
        comment=payload.text,
        payload={
            "message_id": message.id,
            "period_id": payload.period_id,
            "kind": payload.kind,
            "author_role": author.system_role.value,
        },
        is_draft_event=(req_status == VacationRequestStatus.DRAFT),
    )

    if author.system_role == SystemRole.EMPLOYEE:
        recipient_ids = await resolve_responsible_recipient_ids_for_employee(
            db,
            employee_id,
            exclude_account_id=author.id,
        )
        await emit_workflow_notifications(
            db,
            recipient_account_ids=recipient_ids,
            notification_type=WorkflowNotificationType.EMPLOYEE_REPLY,
            title="Ответ сотрудника по заявке",
            notification_text=payload.text,
            actor_account_id=author.id,
            link=f"/admin/approvals?request_id={request_id}",
        )
    else:
        employee_account_id = await find_active_employee_account_id(db, employee_id)
        if employee_account_id is not None and employee_account_id != author.id:
            is_comment = message.kind == RequestMessageKind.COMMENT
            await emit_workflow_notifications(
                db,
                recipient_account_ids=(employee_account_id,),
                notification_type=(
                    WorkflowNotificationType.REQUEST_COMMENT if is_comment else WorkflowNotificationType.MANAGER_MESSAGE
                ),
                title="Комментарий к заявке" if is_comment else "Сообщение руководителя",
                notification_text=payload.text,
                actor_account_id=author.id,
                link=f"/my-vacations?request_id={request_id}",
            )
    await db.commit()

    stmt = (
        select(RequestMessage)
        .options(joinedload(RequestMessage.author_account).joinedload(Account.employee))
        .where(RequestMessage.id == message.id)
    )
    reloaded = (await db.execute(stmt)).scalar_one()
    return build_request_message_response(reloaded, viewer=author)

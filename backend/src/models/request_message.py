from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base
from src.models.account import Account
from src.models.vacation_request import VacationRequest, VacationRequestPeriod


class RequestMessageAuthorRole(StrEnum):
    """Роль автора сообщения в ленте заявки на отпуск на момент отправки."""

    EMPLOYEE = "employee"
    MANAGER = "manager"
    ADMIN = "admin"
    SYSTEM = "system"


class RequestMessageKind(StrEnum):
    """Тип записи в ленте переписки по заявке на отпуск."""

    MESSAGE = "message"
    REVISION = "revision"
    COMMENT = "comment"


_AUTHOR_ROLE_CHECK_SQL = "author_role IN ('employee', 'manager', 'admin', 'system')"
_KIND_CHECK_SQL = "kind IN ('message', 'revision', 'comment')"


class RequestMessage(Base):
    """Сообщение, замечание о возврате на доработку или комментарий в ленте заявки на отпуск."""

    __tablename__ = "request_messages"
    __table_args__ = (
        CheckConstraint(_AUTHOR_ROLE_CHECK_SQL, name="ck_request_messages_author_role_valid"),
        CheckConstraint(_KIND_CHECK_SQL, name="ck_request_messages_kind_valid"),
        CheckConstraint("btrim(text) <> ''", name="ck_request_messages_text_non_empty"),
        Index(
            "ix_request_messages_request_created_id",
            "request_id",
            "created_at",
            "id",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    request_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("vacation_requests.id", ondelete="CASCADE"),
        nullable=False,
    )
    period_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("vacation_request_periods.id", ondelete="SET NULL"),
        nullable=True,
    )
    author_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    author_role: Mapped[RequestMessageAuthorRole] = mapped_column(
        Enum(
            RequestMessageAuthorRole,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="request_message_author_role",
        ),
        nullable=False,
    )
    kind: Mapped[RequestMessageKind] = mapped_column(
        Enum(
            RequestMessageKind,
            values_callable=lambda enum_cls: [item.value for item in enum_cls],
            native_enum=False,
            length=20,
            name="request_message_kind",
        ),
        nullable=False,
    )
    reason: Mapped[str | None] = mapped_column(String(50), nullable=True)
    text: Mapped[str] = mapped_column(String(800), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    request: Mapped[VacationRequest] = relationship()
    period: Mapped[VacationRequestPeriod | None] = relationship()
    author_account: Mapped[Account | None] = relationship()

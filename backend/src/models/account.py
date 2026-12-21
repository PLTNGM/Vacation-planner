from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Enum,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from src.db import Base
from src.models.employee import Employee


class SystemRole(StrEnum):
    """Системная роль учётной записи с вложенной иерархией (admin > manager > employee)."""

    EMPLOYEE = "employee"
    MANAGER = "manager"
    ADMIN = "admin"

    def has_at_least(self, required: "SystemRole") -> bool:
        """Проверяет, что текущая роль не ниже требуемой в иерархии полномочий."""
        return _SYSTEM_ROLE_LEVEL[self] >= _SYSTEM_ROLE_LEVEL[required]


class ResponsibilityScope(StrEnum):
    """Область ответственности учётной записи (раздел «Пользователи и доступы»)."""

    NONE = "none"
    ALL = "all"
    DEPARTMENT = "department"
    GROUPS = "groups"


_SYSTEM_ROLE_LEVEL: dict[SystemRole, int] = {
    SystemRole.EMPLOYEE: 1,
    SystemRole.MANAGER: 2,
    SystemRole.ADMIN: 3,
}


def _responsibility_scope_enum() -> Enum:
    """Создаёт SQLAlchemy-тип Enum для хранения ResponsibilityScope в VARCHAR(20)."""
    return Enum(
        ResponsibilityScope,
        values_callable=lambda enum_cls: [item.value for item in enum_cls],
        native_enum=False,
        length=20,
        name="responsibility_scope",
    )


def _system_role_enum() -> Enum:
    """Создаёт SQLAlchemy-тип Enum для хранения SystemRole в VARCHAR(20)."""
    return Enum(
        SystemRole,
        values_callable=lambda enum_cls: [item.value for item in enum_cls],
        native_enum=False,
        length=20,
        name="system_role",
    )


class Account(Base):
    """Учётная запись для аутентификации и контроля доступа (RBAC)."""

    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint("btrim(email) <> ''", name="ck_accounts_email_non_empty"),
        CheckConstraint("btrim(password_hash) <> ''", name="ck_accounts_password_hash_non_empty"),
        CheckConstraint("system_role = 'admin' OR employee_id IS NOT NULL", name="ck_accounts_non_admin_requires_employee"),
        CheckConstraint(
            "(responsibility_scope = 'department' AND scope_department_id IS NOT NULL) "
            "OR (responsibility_scope <> 'department' AND scope_department_id IS NULL)",
            name="ck_accounts_scope_department_consistency",
        ),
        CheckConstraint(
            "(system_role = 'employee' AND responsibility_scope = 'none') "
            "OR (system_role = 'admin' AND responsibility_scope = 'all') "
            "OR (system_role = 'manager' AND responsibility_scope IN ('all', 'department', 'groups'))",
            name="ck_accounts_role_scope_consistency",
        ),
        Index("ix_accounts_role_active", "system_role", "is_active", "id"),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    employee_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=True,
    )
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    system_role: Mapped[SystemRole] = mapped_column(
        _system_role_enum(),
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("true"),
    )
    responsibility_scope: Mapped[ResponsibilityScope] = mapped_column(
        _responsibility_scope_enum(),
        nullable=False,
        default=ResponsibilityScope.NONE,
        server_default=text("'none'"),
    )
    scope_department_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=True,
    )
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    employee: Mapped[Employee | None] = relationship(Employee)
    scope_groups: Mapped[list["AccountScopeGroup"]] = relationship(
        back_populates="account",
        cascade="all, delete-orphan",
    )


class AccountScopeGroup(Base):
    """Привязка учётной записи к контрольным группам области ответственности."""

    __tablename__ = "account_scope_groups"
    __table_args__ = (Index("ix_account_scope_groups_control_group_id", "control_group_id"),)

    account_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="CASCADE"),
        primary_key=True,
    )
    control_group_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("control_groups.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    account: Mapped[Account] = relationship(back_populates="scope_groups")


Index("uq_accounts_lower_email", func.lower(Account.email), unique=True)
Index(
    "uq_accounts_employee_id",
    Account.employee_id,
    unique=True,
    postgresql_where=text("employee_id IS NOT NULL"),
)
Index(
    "ix_accounts_scope_department_id",
    Account.scope_department_id,
    postgresql_where=text("scope_department_id IS NOT NULL"),
)


class RefreshToken(Base):
    """Ротируемый opaque refresh-токен учётной записи (в БД хранится только SHA-256 хэш)."""

    __tablename__ = "refresh_tokens"
    __table_args__ = (CheckConstraint("btrim(token_hash) <> ''", name="ck_refresh_tokens_token_hash_non_empty"),)

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    account_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="CASCADE"),
        nullable=False,
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    replaced_by_token_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("refresh_tokens.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )


Index("uq_refresh_tokens_token_hash", RefreshToken.token_hash, unique=True)
Index(
    "ix_refresh_tokens_account_active",
    RefreshToken.account_id,
    RefreshToken.expires_at,
    postgresql_where=text("revoked_at IS NULL"),
)


class AccountInvite(Base):
    """Одноразовое приглашение для самостоятельной регистрации сотрудника (хранится SHA-256 хэш)."""

    __tablename__ = "account_invites"
    __table_args__ = (
        CheckConstraint("btrim(token_hash) <> ''", name="ck_account_invites_token_hash_non_empty"),
        CheckConstraint(
            "(responsibility_scope = 'department' AND scope_department_id IS NOT NULL) "
            "OR (responsibility_scope <> 'department' AND scope_department_id IS NULL)",
            name="ck_account_invites_scope_department_consistency",
        ),
        CheckConstraint(
            "(system_role = 'employee' AND responsibility_scope = 'none') "
            "OR (system_role = 'admin' AND responsibility_scope = 'all') "
            "OR (system_role = 'manager' AND responsibility_scope IN ('all', 'department', 'groups'))",
            name="ck_account_invites_role_scope_consistency",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, Identity(always=True), primary_key=True)
    employee_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("employees.id", ondelete="RESTRICT"),
        nullable=False,
    )
    system_role: Mapped[SystemRole] = mapped_column(
        _system_role_enum(),
        nullable=False,
    )
    responsibility_scope: Mapped[ResponsibilityScope] = mapped_column(
        _responsibility_scope_enum(),
        nullable=False,
        default=ResponsibilityScope.NONE,
        server_default=text("'none'"),
    )
    scope_department_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=True,
    )
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_by_account_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("accounts.id", ondelete="SET NULL"),
        nullable=True,
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    employee: Mapped[Employee] = relationship(Employee)
    scope_groups: Mapped[list["AccountInviteScopeGroup"]] = relationship(
        back_populates="invite",
        cascade="all, delete-orphan",
    )


class AccountInviteScopeGroup(Base):
    """Привязка приглашения к контрольным группам области ответственности."""

    __tablename__ = "account_invite_scope_groups"
    __table_args__ = (Index("ix_account_invite_scope_groups_control_group_id", "control_group_id"),)

    invite_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("account_invites.id", ondelete="CASCADE"),
        primary_key=True,
    )
    control_group_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("control_groups.id", ondelete="RESTRICT"),
        primary_key=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    invite: Mapped[AccountInvite] = relationship(back_populates="scope_groups")


Index("uq_account_invites_token_hash", AccountInvite.token_hash, unique=True)
Index(
    "ix_account_invites_employee_pending",
    AccountInvite.employee_id,
    AccountInvite.expires_at,
    postgresql_where=text("used_at IS NULL AND revoked_at IS NULL"),
)
Index(
    "ix_account_invites_scope_department_id",
    AccountInvite.scope_department_id,
    postgresql_where=text("scope_department_id IS NOT NULL"),
)

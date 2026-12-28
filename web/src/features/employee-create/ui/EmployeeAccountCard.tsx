import { Link } from "react-router-dom";

import {
  formatScopeLabel,
  ResponsibilityScopeSelector,
  scopeFromAccount,
  type ResponsibilityScope,
} from "@/features/access-manage";
import type {
  AccountInviteResponse,
  AccountResponse,
  ControlGroupListItemResponse,
  DepartmentResponse,
} from "@/shared/api/types";
import { roleLabels } from "@/shared/config/permissions";
import { Button, RadioGroup, Switch } from "@/shared/ui";

import { systemRoleOptions, type SystemRole } from "../model/useEmployeeForm";

type EmployeeAccountCardProps = {
  mode: "create" | "edit";
  account: AccountResponse | null;
  pendingInvites?: AccountInviteResponse[];
  pendingInvitesError?: string;
  pendingInvitesRetrying?: boolean;
  creationBlockedReason?: string;
  enabled: boolean;
  role: SystemRole | "";
  scope: ResponsibilityScope;
  initialScope: ResponsibilityScope;
  departments: DepartmentResponse[];
  groups: ControlGroupListItemResponse[];
  error?: string;
  disabled?: boolean;
  onEnabledChange: (enabled: boolean) => void;
  onRoleChange: (role: SystemRole) => void;
  onScopeChange: (scope: ResponsibilityScope) => void;
  onInteract?: () => void;
  onRetryPendingInvites?: () => void;
};

function formatInviteExpiry(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function inviteScopeLabel(
  invite: AccountInviteResponse,
  departments: DepartmentResponse[],
  groups: ControlGroupListItemResponse[],
): string {
  if (invite.system_role === "manager") {
    return formatScopeLabel(scopeFromAccount(invite), { departments, groups });
  }
  if (invite.system_role === "admin") return "Все подразделения";
  return "Не требуется";
}

/**
 * Правая карточка A2 «Учётная запись»: для нового сотрудника — создание приглашения,
 * для существующего — редактирование системной роли и области ответственности.
 * Статус (`is_active`) и блокировка остаются в разделе «Пользователи и доступы».
 */
export function EmployeeAccountCard({
  mode,
  account,
  pendingInvites = [],
  pendingInvitesError,
  pendingInvitesRetrying = false,
  creationBlockedReason,
  enabled,
  role,
  scope,
  initialScope,
  departments,
  groups,
  error,
  disabled = false,
  onEnabledChange,
  onRoleChange,
  onScopeChange,
  onInteract,
  onRetryPendingInvites,
}: EmployeeAccountCardProps) {
  const hasAccount = account !== null;
  const creationBlocked = !hasAccount && Boolean(creationBlockedReason);
  const showRoleSelector = hasAccount || (enabled && !creationBlocked);

  return (
    <section className="flex flex-col rounded-card border border-line bg-surface px-5 pb-3 pt-3.5 xl:scrollbar-subtle xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
      <h2 className="text-[16px] font-bold leading-5 text-ink">Учётная запись</h2>
      <p className="mt-0.5 text-[11.5px] leading-[14px] text-muted">
        {hasAccount
          ? "Системная роль и область ответственности"
          : "Доступ в систему и системная роль"}
      </p>

      {hasAccount ? (
        <div className="mt-3 rounded-control border border-line bg-surface-soft px-3 py-2.5">
          <p className="text-[12px] font-semibold leading-[15px] text-ink">
            Учётная запись существует
          </p>
          <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">{account.email}</p>
          <Link
            to="/admin/access"
            className="mt-1 inline-block text-[10.5px] font-semibold leading-[13px] text-ink hover:underline"
          >
            Статус и доступ — в «Пользователи и доступы»
          </Link>
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[13px] font-semibold leading-4 text-ink">Создать учётную запись</p>
              <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">
                {mode === "edit"
                  ? "Будет выпущено одноразовое приглашение"
                  : "Приглашение уйдёт на e-mail"}
              </p>
            </div>
            <Switch
              checked={enabled}
              disabled={disabled || creationBlocked}
              onCheckedChange={onEnabledChange}
              aria-label="Создать учётную запись"
            />
          </div>

          {creationBlockedReason ? (
            <p
              role="note"
              className="border-danger/30 bg-danger/5 mt-2 rounded-control border px-3 py-2 text-[10.5px] leading-[13px] text-danger"
            >
              {creationBlockedReason}
            </p>
          ) : null}

          {pendingInvitesError ? (
            <div
              role="alert"
              className="border-danger/30 bg-danger/5 mt-2 flex flex-col items-start gap-1.5 rounded-control border px-3 py-2 text-[10.5px] leading-[13px] text-danger"
            >
              <span>Не удалось загрузить активные приглашения: {pendingInvitesError}</span>
              {onRetryPendingInvites ? (
                <Button
                  variant="secondary"
                  className="h-8 px-3 text-[11px]"
                  disabled={pendingInvitesRetrying}
                  onClick={onRetryPendingInvites}
                >
                  {pendingInvitesRetrying ? "Загрузка..." : "Повторить"}
                </Button>
              ) : null}
            </div>
          ) : null}

          {pendingInvites.length > 0 ? (
            <div className="mt-3 flex flex-col gap-2">
              <p className="text-[11.5px] font-semibold leading-[14px] text-ink">
                Активные приглашения
              </p>
              {pendingInvites.map((invite) => (
                <div
                  key={invite.id}
                  className="rounded-control border border-line bg-surface-soft px-3 py-2"
                >
                  <p className="text-[11.5px] font-semibold leading-[15px] text-ink">
                    {roleLabels[invite.system_role]}
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">
                    Область ответственности: {inviteScopeLabel(invite, departments, groups)}
                  </p>
                  <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">
                    Действует до {formatInviteExpiry(invite.expires_at)}
                  </p>
                </div>
              ))}
              <p
                role="note"
                className="rounded-control border border-accent-border bg-accent-soft px-3 py-2 text-[10.5px] leading-[13px] text-ink-soft"
              >
                Повторный выпуск приглашения автоматически отзовёт предыдущее.
              </p>
            </div>
          ) : null}
        </>
      )}

      <div className="mt-3 h-px bg-line" />

      <RadioGroup
        label="Системная роль"
        name="systemRole"
        value={role}
        options={systemRoleOptions}
        disabled={disabled || !showRoleSelector}
        onValueChange={(next) => onRoleChange(next as SystemRole)}
        className="mt-3 xl:min-h-0 xl:flex-1"
      />

      {role === "manager" && showRoleSelector ? (
        <ResponsibilityScopeSelector
          scope={scope}
          departments={departments}
          groups={groups}
          initialScope={initialScope}
          disabled={disabled}
          onChange={onScopeChange}
          onInteract={onInteract}
        />
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-micro text-danger">
          {error}
        </p>
      ) : null}
    </section>
  );
}

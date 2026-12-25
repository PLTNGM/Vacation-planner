import { Link } from "react-router-dom";

import { ResponsibilityScopeSelector, type ResponsibilityScope } from "@/features/access-manage";
import type {
  AccountResponse,
  ControlGroupListItemResponse,
  DepartmentResponse,
} from "@/shared/api/types";
import { RadioGroup, Switch } from "@/shared/ui";

import { systemRoleOptions, type SystemRole } from "../model/useEmployeeForm";

type EmployeeAccountCardProps = {
  mode: "create" | "edit";
  account: AccountResponse | null;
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
};

/**
 * Правая карточка A2 «Учётная запись»: для нового сотрудника — создание приглашения,
 * для существующего — редактирование системной роли и области ответственности.
 * Статус (`is_active`) и блокировка остаются в разделе «Пользователи и доступы».
 */
export function EmployeeAccountCard({
  mode,
  account,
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
}: EmployeeAccountCardProps) {
  const hasAccount = account !== null;
  const showRoleSelector = hasAccount || enabled;

  return (
    <section className="scrollbar-subtle flex min-h-0 flex-1 flex-col overflow-y-auto rounded-card border border-line bg-surface px-5 pb-3 pt-3.5">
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
            disabled={disabled}
            onCheckedChange={onEnabledChange}
            aria-label="Создать учётную запись"
          />
        </div>
      )}

      <div className="mt-3 h-px bg-line" />

      <RadioGroup
        label="Системная роль"
        name="systemRole"
        value={role}
        options={systemRoleOptions}
        disabled={disabled || !showRoleSelector}
        onValueChange={(next) => onRoleChange(next as SystemRole)}
        className="mt-3 min-h-0 flex-1"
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

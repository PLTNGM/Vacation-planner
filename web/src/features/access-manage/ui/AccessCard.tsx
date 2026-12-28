import { KeyRound } from "lucide-react";
import { useState } from "react";

import { useToast } from "@/app/providers/useToast";
import { useUpdateAccountMutation } from "@/entities/account";
import { isApiError } from "@/shared/api/errors";
import type {
  AccountResponse,
  ControlGroupListItemResponse,
  DepartmentResponse,
} from "@/shared/api/types";
import { roleLabels, type SystemRole } from "@/shared/config/permissions";
import { cn } from "@/shared/lib/cn";
import { Button, Switch } from "@/shared/ui";

import {
  effectiveScopeForRole,
  getAccountDisplayName,
  getInitials,
  ROLE_DESCRIPTIONS,
  ROLE_ORDER,
  scopeFromAccount,
  scopesEqual,
  scopeToAccountUpdate,
  validateScope,
  type ResponsibilityScope,
} from "../model/access";
import { ResetPasswordModal } from "./ResetPasswordModal";
import { ResponsibilityScopeSelector } from "./ResponsibilityScopeSelector";

type AccessCardProps = {
  account: AccountResponse;
  departments: DepartmentResponse[];
  groups: ControlGroupListItemResponse[];
  onSaved?: () => void;
};

function RadioMark({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-pill border",
        selected ? "border-ink bg-ink" : "border-line bg-surface",
      )}
    >
      {selected ? <span className="h-2 w-2 rounded-pill bg-accent" /> : null}
    </span>
  );
}

/** A11 · Карточка доступа выбранного пользователя (`/admin/access`). */
export function AccessCard({ account, departments, groups, onSaved }: AccessCardProps) {
  const { notify } = useToast();
  const updateMutation = useUpdateAccountMutation();

  const displayName = getAccountDisplayName(account);
  const [initialScope, setInitialScope] = useState<ResponsibilityScope>(() =>
    scopeFromAccount(account),
  );
  const [role, setRole] = useState<SystemRole>(account.system_role);
  const [active, setActive] = useState(account.is_active);
  const [scope, setScope] = useState<ResponsibilityScope>(() => initialScope);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);

  const isSaving = updateMutation.isPending;
  const effectiveScope = effectiveScopeForRole(role, scope);
  const roleChanged = role !== account.system_role;
  const activeChanged = active !== account.is_active;
  const scopeChanged = !scopesEqual(effectiveScope, initialScope);
  const isDirty = roleChanged || activeChanged || scopeChanged;

  const changeRole = (next: SystemRole) => {
    setRole(next);
    setFormError(null);
  };

  const handleSave = async () => {
    if (!isDirty) return;
    setFormError(null);
    // Валидируем область (включая запрет архивных ссылок), только когда она меняется или выдаётся роль manager.
    if (role === "manager" && (roleChanged || scopeChanged)) {
      const scopeError = validateScope(role, effectiveScope, { departments, groups });
      if (scopeError) {
        setFormError(scopeError);
        return;
      }
    }

    try {
      const saved = await updateMutation.mutateAsync({
        accountId: account.id,
        payload: {
          ...(roleChanged || activeChanged ? { system_role: role, is_active: active } : {}),
          ...(scopeChanged ? scopeToAccountUpdate(effectiveScope) : {}),
        },
      });
      const savedScope = scopeFromAccount(saved);
      setInitialScope(savedScope);
      setScope(savedScope);
      notify({
        title: "Изменения сохранены",
        description: displayName,
        tone: "success",
      });
      onSaved?.();
    } catch (error) {
      setFormError(
        isApiError(error) ? error.message : "Не удалось сохранить изменения. Попробуйте ещё раз.",
      );
    }
  };

  return (
    <section
      aria-labelledby="access-card-title"
      className="flex min-w-0 flex-col rounded-card border border-line bg-surface xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:min-h-0 xl:overflow-hidden 2xl:row-span-1 2xl:row-start-2"
    >
      <div className="xl:scrollbar-subtle flex flex-col px-4 pb-2 pt-4 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:px-6">
        <h2 id="access-card-title" className="text-[18px] font-bold leading-[22px] text-ink">
          Карточка доступа
        </h2>
        <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
          {displayName} · {roleLabels[role].toLowerCase()}
        </p>

        <div className="mt-1.5 flex items-center gap-3">
          <span
            aria-hidden
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-pill bg-accent text-[16px] font-bold leading-[19px] text-ink"
          >
            {getInitials(displayName)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-bold leading-[17px] text-ink">{displayName}</p>
            <p className="mt-1 truncate text-[10.5px] leading-[13px] text-muted">{account.email}</p>
          </div>
        </div>

        <div aria-hidden className="mt-3 h-px w-full shrink-0 bg-line" />

        <p className="mt-3 text-[11.5px] leading-[14px] text-muted">Системная роль</p>
        <div
          role="radiogroup"
          aria-label="Системная роль"
          className="mt-1.5 flex flex-col gap-1.5 2xl:mt-2 2xl:gap-2"
        >
          {ROLE_ORDER.map((option) => {
            const selected = role === option;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={isSaving}
                onClick={() => changeRole(option)}
                className={cn(
                  "flex min-h-10 w-full items-center gap-3 rounded-control border px-3.5 py-2 text-left transition-colors 2xl:px-4 2xl:py-3",
                  "disabled:pointer-events-none disabled:opacity-60",
                  selected
                    ? "border-accent bg-accent-soft"
                    : "border-line bg-surface hover:bg-surface-soft",
                )}
              >
                <RadioMark selected={selected} />
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-semibold leading-[15px] text-ink">
                    {roleLabels[option]}
                  </span>
                  <span className="mt-0.5 block text-[10.5px] leading-[13px] text-muted">
                    {ROLE_DESCRIPTIONS[option]}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {role === "manager" ? (
          <ResponsibilityScopeSelector
            scope={scope}
            departments={departments}
            groups={groups}
            initialScope={initialScope}
            disabled={isSaving}
            onChange={setScope}
            onInteract={() => setFormError(null)}
          />
        ) : null}

        <div aria-hidden className="mt-2 h-px w-full shrink-0 bg-line" />

        <div className="mt-3 flex items-center justify-between gap-3">
          <span id="account-status-label" className="text-[11.5px] leading-[14px] text-muted">
            Статус учётной записи
          </span>
          <Switch
            checked={active}
            disabled={isSaving}
            aria-labelledby="account-status-label"
            onCheckedChange={(checked) => {
              setActive(checked);
              setFormError(null);
            }}
          />
        </div>
        <p className="mt-1 text-[11.5px] font-semibold leading-[15px] text-ink">
          {active ? "Активна" : "Заблокирована"}
        </p>
        <p className="mt-1 text-[10.5px] leading-[13px] text-muted">
          {active
            ? "Пользователь может входить в систему"
            : "Пользователь не сможет войти в систему"}
        </p>

        <div aria-hidden className="mt-3 h-px w-full shrink-0 bg-line" />

        <p className="mt-3 text-[10.5px] leading-[13px] text-muted">
          При увольнении доступ блокируется, активные роли снимаются.
        </p>

        <button
          type="button"
          onClick={() => setResetPasswordOpen(true)}
          className="mt-3 inline-flex h-6 items-center gap-2 self-start text-[11.5px] font-semibold leading-[15px] text-ink transition-colors hover:text-accent-deep"
        >
          <KeyRound aria-hidden size={16} strokeWidth={1.5} className="text-muted" />
          Сбросить пароль
        </button>
      </div>

      <div className="shrink-0 px-4 pb-4 pt-2 xl:px-6">
        {formError ? (
          <div
            role="alert"
            className="mb-3 rounded-control border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11px] leading-[15px] text-danger"
          >
            {formError}
          </div>
        ) : null}

        <Button
          className="h-11 w-full text-[12.5px]"
          disabled={isSaving || !isDirty}
          onClick={() => {
            void handleSave();
          }}
        >
          {isSaving ? "Сохраняем…" : "Сохранить изменения"}
        </Button>
        <p className="mt-2 text-[10px] leading-[12px] text-faint">
          Изменения применяются сразу после сохранения
        </p>

        {resetPasswordOpen ? (
          <ResetPasswordModal account={account} onClose={() => setResetPasswordOpen(false)} />
        ) : null}
      </div>
    </section>
  );
}

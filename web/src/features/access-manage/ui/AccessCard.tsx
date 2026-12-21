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
import { Button, Select, Switch } from "@/shared/ui";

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
  type ResponsibilityScopeKind,
} from "../model/access";
import { ResetPasswordModal } from "./ResetPasswordModal";

type AccessCardProps = {
  account: AccountResponse;
  departments: DepartmentResponse[];
  groups: ControlGroupListItemResponse[];
  onSaved?: () => void;
};

type ScopeOption = {
  value: Exclude<ResponsibilityScopeKind, "none">;
  label: string;
};

const SCOPE_OPTIONS: ScopeOption[] = [
  { value: "all", label: "Все подразделения" },
  { value: "department", label: "Конкретное подразделение" },
  { value: "groups", label: "Контрольные группы" },
];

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

  const availableDepartments = departments.filter(
    (department) =>
      department.is_active ||
      department.id === scope.departmentId ||
      department.id === initialScope.departmentId,
  );
  const availableGroups = groups.filter(
    (group) =>
      group.is_active ||
      scope.groupIds.includes(group.id) ||
      initialScope.groupIds.includes(group.id),
  );
  const selectedDepartmentArchived =
    role === "manager" &&
    scope.kind === "department" &&
    scope.departmentId !== null &&
    departments.some((department) => department.id === scope.departmentId && !department.is_active);
  const selectedArchivedGroups =
    role === "manager" && scope.kind === "groups"
      ? groups.filter((group) => scope.groupIds.includes(group.id) && !group.is_active)
      : [];

  const changeRole = (next: SystemRole) => {
    setRole(next);
    setFormError(null);
  };

  const changeScopeKind = (kind: ScopeOption["value"]) => {
    setFormError(null);
    setScope((current) => {
      if (kind === "all") return { kind: "all", departmentId: null, groupIds: [] };
      if (kind === "department") {
        return {
          kind: "department",
          departmentId: current.kind === "department" ? current.departmentId : null,
          groupIds: [],
        };
      }
      return {
        kind: "groups",
        departmentId: null,
        groupIds: current.kind === "groups" ? current.groupIds : [],
      };
    });
  };

  const toggleGroup = (groupId: number) => {
    setFormError(null);
    setScope((current) => ({
      ...current,
      groupIds: current.groupIds.includes(groupId)
        ? current.groupIds.filter((id) => id !== groupId)
        : [...current.groupIds, groupId],
    }));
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
          ...(roleChanged || activeChanged
            ? { system_role: role, is_active: active }
            : {}),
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
      className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface"
    >
      <div className="scrollbar-subtle flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-2 pt-4">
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
        <div role="radiogroup" aria-label="Системная роль" className="mt-1.5 flex flex-col gap-1.5">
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
                  "flex h-10 w-full items-center gap-3 rounded-control border px-3.5 text-left transition-colors",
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
          <>
            <div aria-hidden className="mt-2.5 h-px w-full shrink-0 bg-line" />

            <p className="mt-3 text-[11.5px] leading-[14px] text-muted">Область ответственности</p>
            <div
              role="radiogroup"
              aria-label="Область ответственности"
              className="mt-1.5 flex flex-col gap-1"
            >
              {SCOPE_OPTIONS.map((option) => {
                const selected = scope.kind === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={isSaving}
                    onClick={() => changeScopeKind(option.value)}
                    className="flex h-[26px] w-full items-center gap-3 text-left disabled:pointer-events-none disabled:opacity-60"
                  >
                    <RadioMark selected={selected} />
                    <span className="text-[11.5px] font-medium leading-[15px] text-ink-soft">
                      {option.label}
                    </span>
                  </button>
                );
              })}
            </div>

            {scope.kind === "department" ? (
              <>
                <Select
                  aria-label="Подразделение"
                  className="mt-2 h-10 text-[11.5px]"
                  value={scope.departmentId === null ? "" : String(scope.departmentId)}
                  disabled={isSaving}
                  onChange={(event) => {
                    const value = event.target.value;
                    setFormError(null);
                    setScope((current) => ({
                      ...current,
                      kind: "department",
                      departmentId: value ? Number(value) : null,
                      groupIds: [],
                    }));
                  }}
                >
                  <option value="">Выберите подразделение</option>
                  {availableDepartments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.is_active ? department.name : `${department.name} (в архиве)`}
                    </option>
                  ))}
                </Select>
                {selectedDepartmentArchived ? (
                  <p className="mt-1.5 text-[10.5px] leading-[13px] text-danger">
                    Подразделение в архиве — для сохранения области выберите активное подразделение.
                  </p>
                ) : null}
              </>
            ) : null}

            {scope.kind === "groups" ? (
              <>
                <div className="scrollbar-subtle mt-2 flex max-h-[132px] flex-col gap-1.5 overflow-y-auto rounded-control border border-line bg-surface-soft p-2.5">
                  {availableGroups.length === 0 ? (
                    <p className="text-[10.5px] leading-[13px] text-muted">Активных групп нет</p>
                  ) : (
                    availableGroups.map((group) => (
                      <label
                        key={group.id}
                        className="flex cursor-pointer items-center gap-2 text-[11px] leading-[14px] text-ink-soft"
                      >
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 accent-[#FFD000]"
                          checked={scope.groupIds.includes(group.id)}
                          disabled={isSaving}
                          onChange={() => toggleGroup(group.id)}
                        />
                        <span className={cn("truncate", !group.is_active && "text-muted")}>
                          {group.is_active ? group.name : `${group.name} (в архиве)`}
                        </span>
                      </label>
                    ))
                  )}
                </div>
                {selectedArchivedGroups.length > 0 ? (
                  <p className="mt-1.5 text-[10.5px] leading-[13px] text-danger">
                    Выбраны архивные группы — снимите отметки перед сохранением области.
                  </p>
                ) : null}
              </>
            ) : null}
          </>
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

      <div className="shrink-0 px-6 pb-4 pt-2">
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

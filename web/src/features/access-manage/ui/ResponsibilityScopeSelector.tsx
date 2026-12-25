import type {
  ControlGroupListItemResponse,
  DepartmentResponse,
  ResponsibilityScopeKind,
} from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { Select } from "@/shared/ui";

import { EMPTY_SCOPE, type ResponsibilityScope } from "../model/access";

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

export type ResponsibilityScopeSelectorProps = {
  scope: ResponsibilityScope;
  departments: DepartmentResponse[];
  groups: ControlGroupListItemResponse[];
  /** Исходная область, чтобы не терять архивные привязки при редактировании. */
  initialScope?: ResponsibilityScope;
  disabled?: boolean;
  onChange: (scope: ResponsibilityScope) => void;
  /** Вызывается при любом действии пользователя, чтобы сбросить внешнюю ошибку формы. */
  onInteract?: () => void;
};

/** Селектор области ответственности руководителя (общий для A11 и карточки сотрудника). */
export function ResponsibilityScopeSelector({
  scope,
  departments,
  groups,
  initialScope = EMPTY_SCOPE,
  disabled = false,
  onChange,
  onInteract,
}: ResponsibilityScopeSelectorProps) {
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
    scope.kind === "department" &&
    scope.departmentId !== null &&
    departments.some((department) => department.id === scope.departmentId && !department.is_active);
  const selectedArchivedGroups =
    scope.kind === "groups"
      ? groups.filter((group) => scope.groupIds.includes(group.id) && !group.is_active)
      : [];

  const changeScopeKind = (kind: ScopeOption["value"]) => {
    onInteract?.();
    if (kind === "all") {
      onChange({ kind: "all", departmentId: null, groupIds: [] });
      return;
    }
    if (kind === "department") {
      onChange({
        kind: "department",
        departmentId: scope.kind === "department" ? scope.departmentId : null,
        groupIds: [],
      });
      return;
    }
    onChange({
      kind: "groups",
      departmentId: null,
      groupIds: scope.kind === "groups" ? scope.groupIds : [],
    });
  };

  const toggleGroup = (groupId: number) => {
    onInteract?.();
    onChange({
      ...scope,
      groupIds: scope.groupIds.includes(groupId)
        ? scope.groupIds.filter((id) => id !== groupId)
        : [...scope.groupIds, groupId],
    });
  };

  return (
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
              disabled={disabled}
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
            disabled={disabled}
            onChange={(event) => {
              const value = event.target.value;
              onInteract?.();
              onChange({
                ...scope,
                kind: "department",
                departmentId: value ? Number(value) : null,
                groupIds: [],
              });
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
                    disabled={disabled}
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
  );
}

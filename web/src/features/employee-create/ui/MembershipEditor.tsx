import { Plus, X } from "lucide-react";

import type { Membership, SelectOption } from "../model/useEmployeeForm";

import { Button, Select } from "@/shared/ui";

type MembershipEditorProps = {
  groups: SelectOption[];
  roles: SelectOption[];
  memberships: Membership[];
  draft: Membership;
  canAdd: boolean;
  disabled?: boolean;
  onDraftChange: (membership: Membership) => void;
  onAdd: () => void;
  onRemove: (membership: Membership) => void;
};

function optionName(options: SelectOption[], id: string): string {
  return options.find((option) => option.id === id)?.name ?? "";
}

const LABEL = "text-[11.5px] leading-[14px]";

/** Участия показываем максимум в два ряда по две карточки. */
const MEMBERSHIP_LIMIT = 4;

/**
 * Блок «Контрольные группы» формы сотрудника (A2): участие `M:N` —
 * сотрудник + группа + роль в команде, роль задаётся в каждой группе отдельно.
 */
export function MembershipEditor({
  groups,
  roles,
  memberships,
  draft,
  canAdd,
  disabled = false,
  onDraftChange,
  onAdd,
  onRemove,
}: MembershipEditorProps) {
  /** Когда участий больше лимита, последнюю ячейку занимает счётчик — рядов всё равно два. */
  const visibleCount =
    memberships.length > MEMBERSHIP_LIMIT ? MEMBERSHIP_LIMIT - 1 : memberships.length;

  return (
    <section className="shrink-0">
      <h2 className="text-[16px] leading-5 font-bold text-ink">Контрольные группы</h2>
      <p className="mt-0.5 text-[11.5px] leading-[14px] text-muted">
        Роль задаётся отдельно в каждой группе
      </p>

      <div className="mt-2.5 grid gap-2.5 sm:grid-cols-[minmax(0,400px)_minmax(0,260px)_44px] sm:items-end">
        <Select
          label="Контрольная группа"
          labelClassName={LABEL}
          value={draft.groupId}
          disabled={disabled}
          onChange={(event) => onDraftChange({ ...draft, groupId: event.target.value })}
        >
          <option value="">Выберите группу</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </Select>

        <Select
          label="Роль в команде"
          labelClassName={LABEL}
          value={draft.roleId}
          disabled={disabled}
          onChange={(event) => onDraftChange({ ...draft, roleId: event.target.value })}
        >
          <option value="">Выберите роль</option>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </Select>

        <Button
          type="button"
          aria-label="Добавить участие в контрольной группе"
          title="Добавить участие в контрольной группе"
          onClick={onAdd}
          disabled={disabled || !canAdd}
          className="h-11 w-11 px-0"
        >
          <Plus aria-hidden size={16} strokeWidth={2} />
        </Button>
      </div>

      <div className="mt-2 min-h-[78px]">
        {memberships.length > 0 ? (
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {memberships.slice(0, visibleCount).map((membership) => {
              const label = `${optionName(groups, membership.groupId)} · ${optionName(
                roles,
                membership.roleId,
              )}`;

              return (
                <li
                  key={`${membership.groupId}:${membership.roleId}`}
                  className="flex h-9 min-w-0 items-center justify-between gap-2 rounded-control border border-accent-border bg-accent-soft px-3"
                >
                  <span className="truncate text-[11.5px] leading-[14px] font-semibold text-ink">
                    {label}
                  </span>
                  <button
                    type="button"
                    aria-label={`Убрать участие: ${label}`}
                    disabled={disabled}
                    onClick={() => onRemove(membership)}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-badge text-ink-soft hover:bg-surface hover:text-ink disabled:opacity-50"
                  >
                    <X aria-hidden size={14} strokeWidth={2} />
                  </button>
                </li>
              );
            })}

            {memberships.length > MEMBERSHIP_LIMIT ? (
              <li className="flex h-9 min-w-0 items-center justify-center rounded-control border border-dashed border-line px-3 text-[11.5px] leading-[14px] font-medium text-muted">
                + ещё {memberships.length - visibleCount}
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

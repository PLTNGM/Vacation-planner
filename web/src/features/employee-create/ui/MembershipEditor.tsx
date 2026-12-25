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
  notice?: string;
  onDraftChange: (membership: Membership) => void;
  onAdd: () => void;
  onRemove: (membership: Membership) => void;
};

function optionName(options: SelectOption[], id: string): string {
  return options.find((option) => option.id === id)?.name ?? "";
}

const LABEL = "text-[11.5px] leading-[14px]";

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
  notice,
  onDraftChange,
  onAdd,
  onRemove,
}: MembershipEditorProps) {
  return (
    <section className="shrink-0">
      <h2 className="text-[16px] font-bold leading-5 text-ink">Контрольные группы</h2>
      <p className="mt-0.5 text-[11.5px] leading-[14px] text-muted">
        Роль задаётся отдельно в каждой группе
      </p>

      {notice ? (
        <p
          role="note"
          className="border-danger/30 bg-danger/5 mt-2 rounded-control border px-3 py-2 text-[10.5px] leading-[13px] text-danger"
        >
          {notice}
        </p>
      ) : null}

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
            {memberships.map((membership) => {
              const label = `${optionName(groups, membership.groupId)} · ${optionName(
                roles,
                membership.roleId,
              )}`;

              return (
                <li
                  key={`${membership.groupId}:${membership.roleId}`}
                  className="flex h-9 min-w-0 items-center justify-between gap-2 rounded-control border border-accent-border bg-accent-soft px-3"
                >
                  <span className="truncate text-[11.5px] font-semibold leading-[14px] text-ink">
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
          </ul>
        ) : null}
      </div>
    </section>
  );
}

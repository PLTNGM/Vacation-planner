import type { ControlGroupMemberResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { CountBadge, RowActionsMenu, SearchInput } from "@/shared/ui";

import { avatarClassFor, initialsOf } from "../lib/format";

const ADMIN_GRID = "grid grid-cols-[minmax(0,360px)_minmax(0,1fr)_44px] items-center gap-x-4";
const READONLY_GRID = "grid grid-cols-[minmax(0,360px)_minmax(0,1fr)] items-center gap-x-4";

type GroupMembersCardProps = {
  members: ControlGroupMemberResponse[];
  totalMembers: number;
  query: string;
  onQueryChange: (value: string) => void;
  canManage: boolean;
  isGroupActive: boolean;
  onEditRoles: (member: ControlGroupMemberResponse) => void;
  onRemove: (member: ControlGroupMemberResponse) => void;
  onAddFirst: () => void;
};

/** Карточка A5 «Участники»: поиск, список сотрудников со всеми назначенными ролями и действия. */
export function GroupMembersCard({
  members,
  totalMembers,
  query,
  onQueryChange,
  canManage,
  isGroupActive,
  onEditRoles,
  onRemove,
  onAddFirst,
}: GroupMembersCardProps) {
  const gridClass = canManage ? ADMIN_GRID : READONLY_GRID;

  const avatarText = (avatarClass: string) =>
    avatarClass === "bg-avatar-1" || avatarClass === "bg-avatar-2"
      ? "text-accent-ink"
      : "text-ink-soft";

  return (
    <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] leading-[22px] font-bold text-ink">Участники</h2>
            <CountBadge>{totalMembers}</CountBadge>
          </div>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">Роли участников в группе</p>
        </div>

        <SearchInput
          className="h-9 w-[300px] text-[11.5px]"
          placeholder="Поиск по ФИО или email"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </header>

      <div className="scrollbar-subtle mt-[22px] flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          className={`${gridClass} mx-6 shrink-0 border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Сотрудник</span>
          <span>Роли</span>
          {canManage ? <span className="sr-only">Действия</span> : null}
        </div>

        <ul className="flex shrink-0 flex-col">
          {members.map((member, index) => {
            const avatarClass = avatarClassFor(index);
            const initials = initialsOf(member.last_name, member.first_name, member.full_name);

            return (
              <li
                key={member.employee_id}
                className={`${gridClass} mx-6 min-h-[68px] border-b border-line-soft py-2.5 last:border-b-0`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-[10.5px] leading-[13px] font-semibold",
                      avatarClass,
                      avatarText(avatarClass),
                    )}
                  >
                    {initials}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                      {member.full_name}
                    </span>
                    {member.email ? (
                      <span className="mt-0.5 block truncate text-[10.5px] leading-[13px] text-faint">
                        {member.email}
                      </span>
                    ) : null}
                  </span>
                </span>

                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {member.roles.map((role) => (
                    <span
                      key={role.id}
                      className="inline-flex items-center gap-1.5 rounded-chip border border-line-soft bg-surface-soft px-2.5 py-1 text-[11.5px] leading-[14px] font-medium text-ink-soft"
                    >
                      <span
                        aria-hidden
                        className="h-2 w-2 shrink-0 rounded-pill border border-line-soft"
                        style={{ backgroundColor: role.color }}
                      />
                      <span>{role.name}</span>
                    </span>
                  ))}
                </span>

                {canManage ? (
                  <span className="flex justify-end">
                    <RowActionsMenu
                      ariaLabel={`Действия: ${member.full_name}`}
                      items={[
                        ...(isGroupActive
                          ? [
                              {
                                label: "Изменить роли в группе",
                                onClick: () => onEditRoles(member),
                              },
                            ]
                          : []),
                        {
                          label: "Убрать из группы",
                          tone: "danger" as const,
                          onClick: () => onRemove(member),
                        },
                      ]}
                    />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>

        {members.length === 0 && totalMembers === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <p className="text-h3 font-semibold text-ink">В группе пока нет участников</p>
            <p className="max-w-[360px] text-caption text-muted">
              {canManage
                ? "Добавьте сотрудников и назначьте каждому роли в команде."
                : "Список участников контрольной группы пока пуст."}
            </p>
            {canManage && isGroupActive ? (
              <button
                type="button"
                onClick={onAddFirst}
                className="mt-2 text-[12px] font-semibold text-ink hover:underline"
              >
                Добавить участника
              </button>
            ) : null}
          </div>
        ) : null}

        {members.length === 0 && totalMembers > 0 ? (
          <p className="px-6 py-10 text-center text-caption text-muted">Участники не найдены</p>
        ) : null}
      </div>

      <footer className="mx-6 flex shrink-0 items-center justify-between gap-2 border-t border-line py-3 text-[10.5px] leading-[13px]">
        <span className="text-muted">
          Показано {members.length} из {totalMembers} участников
        </span>
        <span className="text-faint">Все участники группы</span>
      </footer>
    </section>
  );
}

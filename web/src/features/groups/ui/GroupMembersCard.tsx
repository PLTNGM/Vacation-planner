import { mockGroupRoles, roleSwatchClass, type GroupMember } from "@/mocks/groups";
import { cn } from "@/shared/lib/cn";
import { CountBadge, RowActionsMenu, SearchInput } from "@/shared/ui";

const GRID = "grid grid-cols-[minmax(0,496px)_minmax(0,1fr)_44px] items-center gap-x-4";

type GroupMembersCardProps = {
  members: GroupMember[];
  totalMembers: number;
  query: string;
  onQueryChange: (value: string) => void;
  onChangeRole: (member: GroupMember) => void;
  onMakeManager: (member: GroupMember) => void;
  onRemove: (member: GroupMember) => void;
  onAddFirst: () => void;
};

/** Карточка A5 «Участники»: поиск, список с ролями и меню действий строки. */
export function GroupMembersCard({
  members,
  totalMembers,
  query,
  onQueryChange,
  onChangeRole,
  onMakeManager,
  onRemove,
  onAddFirst,
}: GroupMembersCardProps) {
  const avatarText = (avatarClass: string) =>
    avatarClass === "bg-avatar-1" || avatarClass === "bg-avatar-2"
      ? "text-accent-ink"
      : "text-ink-soft";

  const roleOf = (roleId: string) =>
    mockGroupRoles.find((role) => role.id === roleId) ?? {
      id: roleId,
      name: "Без роли",
      colorKey: "muted",
    };

  return (
    <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] leading-[22px] font-bold text-ink">Участники</h2>
            <CountBadge>{totalMembers}</CountBadge>
          </div>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">Роль участника в группе</p>
        </div>

        <SearchInput
          className="h-9 w-[300px] text-[11.5px]"
          placeholder="Поиск по ФИО или табельному"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </header>

      <div className="scrollbar-subtle mt-[22px] flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          className={`${GRID} mx-6 shrink-0 border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Сотрудник</span>
          <span>Роль</span>
          <span className="sr-only">Действия</span>
        </div>

        <ul className="flex shrink-0 flex-col">
          {members.map((member) => {
            const role = roleOf(member.roleId);
            return (
              <li
                key={member.id}
                className={`${GRID} mx-6 h-[68px] border-b border-line-soft last:border-b-0`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-[10.5px] leading-[13px] font-semibold",
                      member.avatarClass,
                      avatarText(member.avatarClass),
                    )}
                  >
                    {member.initials}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                      {member.fullName}
                    </span>
                    <span className="mt-0.5 block truncate text-[10.5px] leading-[13px] text-faint">
                      {member.email}
                    </span>
                  </span>
                </span>

                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-pill",
                      roleSwatchClass(role.colorKey),
                    )}
                  />
                  <span className="truncate text-[12.5px] leading-[15px] text-ink-soft">
                    {role.name}
                  </span>
                </span>

                <span className="flex justify-end">
                  <RowActionsMenu
                    ariaLabel={`Действия: ${member.fullName}`}
                    items={[
                      {
                        label: "Сменить роль в группе",
                        onClick: () => onChangeRole(member),
                      },
                      {
                        label: "Назначить руководителем",
                        onClick: () => onMakeManager(member),
                      },
                      {
                        label: "Убрать из группы",
                        tone: "danger",
                        onClick: () => onRemove(member),
                      },
                    ]}
                  />
                </span>
              </li>
            );
          })}
        </ul>

        {members.length === 0 && totalMembers === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <p className="text-h3 font-semibold text-ink">В группе пока нет участников</p>
            <p className="max-w-[360px] text-caption text-muted">
              Добавьте сотрудников и назначьте каждому роль в команде.
            </p>
            <button
              type="button"
              onClick={onAddFirst}
              className="mt-2 text-[12px] font-semibold text-ink hover:underline"
            >
              Добавить участника
            </button>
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

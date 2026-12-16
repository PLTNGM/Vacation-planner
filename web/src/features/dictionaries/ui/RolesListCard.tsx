import { mockRolePalette, type RoleRecord } from "@/mocks/dictionaries";
import { cn } from "@/shared/lib/cn";
import { CountBadge, RowActionsMenu, SearchInput, StatusChip } from "@/shared/ui";

const GRID =
  "grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_110px_minmax(0,0.9fr)_44px] items-center gap-x-4";

type RolesListCardProps = {
  roles: RoleRecord[];
  total: number;
  query: string;
  onQueryChange: (value: string) => void;
  selectedId: string | null;
  onEdit: (role: RoleRecord) => void;
  onToggleArchive: (role: RoleRecord) => void;
  onDelete: (role: RoleRecord) => void;
};

/** Карточка списка ролей в команде (A4.1): цвет для Ганта, группы и статус. */
export function RolesListCard({
  roles,
  total,
  query,
  onQueryChange,
  selectedId,
  onEdit,
  onToggleArchive,
  onDelete,
}: RolesListCardProps) {
  const activeCount = roles.filter((role) => role.status === "active").length;

  return (
    <section className="flex min-h-0 flex-col rounded-card border border-line bg-surface">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] leading-[22px] font-bold text-ink">Роли в командах</h2>
            <CountBadge>{total}</CountBadge>
          </div>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Цвет роли используется на диаграмме Ганта
          </p>
        </div>

        <SearchInput
          className="h-9 w-[280px] text-[11.5px]"
          placeholder="Поиск роли"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </header>

      <div className="scrollbar-subtle mt-[22px] flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          className={`${GRID} mx-6 shrink-0 border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Роль</span>
          <span>Цвет</span>
          <span>Групп</span>
          <span>Статус</span>
          <span className="sr-only">Действия</span>
        </div>

        <ul className="flex shrink-0 flex-col">
          {roles.map((role) => {
            const color = mockRolePalette.find((item) => item.key === role.colorKey);
            const archived = role.status === "archived";

            return (
              <li
                key={role.id}
                className={cn(
                  "mx-6 grid h-[68px] cursor-pointer grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_110px_minmax(0,0.9fr)_44px] items-center gap-x-4 border-b border-line-soft transition-colors last:border-b-0",
                  selectedId === role.id ? "bg-surface-soft" : "hover:bg-surface-soft",
                )}
                onClick={() => onEdit(role)}
              >
                <span className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                  {role.name}
                </span>

                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className={cn(
                      "h-4 w-11 rounded-[4px] border border-line-soft",
                      color?.swatchClass ?? "bg-accent",
                    )}
                  />
                  <span className="text-[10.5px] leading-[13px] font-medium text-faint">
                    {color?.hex ?? "#FFD000"}
                  </span>
                </span>

                <span className="text-[13px] leading-4 font-semibold text-ink">{role.groups}</span>

                <span>
                  <StatusChip tone={archived ? "muted" : "dark"} className="min-w-[88px]">
                    {archived ? "Архив" : "Активна"}
                  </StatusChip>
                </span>

                <span className="flex justify-end">
                  <RowActionsMenu
                    ariaLabel={`Действия: ${role.name}`}
                    items={[
                      { label: "Редактировать роль", onClick: () => onEdit(role) },
                      {
                        label: archived ? "Вернуть из архива" : "В архив",
                        onClick: () => onToggleArchive(role),
                      },
                      { label: "Удалить роль", tone: "danger", onClick: () => onDelete(role) },
                    ]}
                  />
                </span>
              </li>
            );
          })}
        </ul>

        {roles.length === 0 ? (
          <p className="px-6 py-10 text-center text-caption text-muted">Роли не найдены</p>
        ) : null}
      </div>

      <footer className="mx-6 shrink-0 border-t border-line py-3 text-[10.5px] leading-[13px] text-muted">
        Всего {total} ролей · {activeCount} активных · архивные не предлагаются в новых назначениях
      </footer>
    </section>
  );
}

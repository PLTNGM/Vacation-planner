import type { RoleResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { Button, CountBadge, EmptyState, RowActionsMenu, SearchInput, Skeleton } from "@/shared/ui";

const ADMIN_GRID =
  "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,0.9fr)_44px] items-center gap-x-4";
const READONLY_GRID =
  "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_minmax(0,0.9fr)] items-center gap-x-4";

type RolesListCardProps = {
  roles: RoleResponse[];
  total: number;
  query: string;
  onQueryChange: (value: string) => void;
  selectedId: number | null;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  canManage: boolean;
  onEdit: (role: RoleResponse) => void;
  onDelete: (role: RoleResponse) => void;
};

/** Карточка списка функциональных ролей в команде (A4.1): название, описание и цвет для Ганта. */
export function RolesListCard({
  roles,
  total,
  query,
  onQueryChange,
  selectedId,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  canManage,
  onEdit,
  onDelete,
}: RolesListCardProps) {
  const gridClass = canManage ? ADMIN_GRID : READONLY_GRID;

  return (
    <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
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
          className={`${gridClass} mx-6 shrink-0 border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Роль</span>
          <span>Описание</span>
          <span>Цвет</span>
          {canManage ? <span className="sr-only">Действия</span> : null}
        </div>

        {isLoading ? (
          <div aria-label="Загрузка списка ролей" className="flex flex-col">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className={cn(
                  "mx-6 h-[68px] border-b border-line-soft last:border-b-0",
                  gridClass,
                )}
              >
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-4 w-24" />
                {canManage ? <Skeleton className="ml-auto h-7 w-7" /> : null}
              </div>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Не удалось загрузить роли"
            description={errorMessage ?? "Проверьте соединение и попробуйте снова"}
            action={
              <Button variant="secondary" onClick={onRetry}>
                Повторить
              </Button>
            }
          />
        ) : (
          <>
            <ul className="flex shrink-0 flex-col">
              {roles.map((role) => {
                const colorHex = role.color.toUpperCase();

                return (
                  <li
                    key={role.id}
                    className={cn(
                      "mx-6 h-[68px] border-b border-line-soft transition-colors last:border-b-0",
                      gridClass,
                      canManage ? "cursor-pointer" : "",
                      canManage && selectedId === role.id
                        ? "bg-surface-soft"
                        : canManage
                          ? "hover:bg-surface-soft"
                          : "",
                    )}
                    onClick={canManage ? () => onEdit(role) : undefined}
                  >
                    <span className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                      {role.name}
                    </span>

                    <span
                      className={cn(
                        "truncate text-[12px] leading-[15px]",
                        role.description ? "text-ink-soft" : "text-faint",
                      )}
                    >
                      {role.description ?? "—"}
                    </span>

                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden
                        className="h-4 w-11 rounded-[4px] border border-line-soft"
                        style={{ backgroundColor: colorHex }}
                      />
                      <span className="text-[10.5px] leading-[13px] font-medium text-faint">
                        {colorHex}
                      </span>
                    </span>

                    {canManage ? (
                      <span className="flex justify-end">
                        <RowActionsMenu
                          ariaLabel={`Действия: ${role.name}`}
                          items={[
                            { label: "Редактировать роль", onClick: () => onEdit(role) },
                            {
                              label: "Удалить роль",
                              tone: "danger",
                              onClick: () => onDelete(role),
                            },
                          ]}
                        />
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            {roles.length === 0 ? (
              total === 0 ? (
                <EmptyState
                  title="Роли не найдены"
                  description={
                    canManage
                      ? "Создайте первую функциональную роль в панели справа"
                      : "Список функциональных ролей пока пуст"
                  }
                />
              ) : (
                <p className="px-6 py-10 text-center text-caption text-muted">Роли не найдены</p>
              )
            ) : null}
          </>
        )}
      </div>

      <footer className="mx-6 shrink-0 border-t border-line py-3 text-[10.5px] leading-[13px] text-muted">
        Всего ролей: {total}
      </footer>
    </section>
  );
}

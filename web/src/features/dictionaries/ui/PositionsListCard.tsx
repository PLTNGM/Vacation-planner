import type { PositionResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import {
  Button,
  CountBadge,
  EmptyState,
  RowActionsMenu,
  SearchInput,
  Skeleton,
  StatusChip,
} from "@/shared/ui";

const ADMIN_GRID =
  "grid grid-cols-[minmax(0,1.4fr)_140px_minmax(0,0.9fr)_44px] items-center gap-x-4";
const READONLY_GRID =
  "grid grid-cols-[minmax(0,1.4fr)_140px_minmax(0,0.9fr)] items-center gap-x-4";

type PositionsListCardProps = {
  positions: PositionResponse[];
  allPositions: PositionResponse[];
  total: number;
  query: string;
  onQueryChange: (value: string) => void;
  selectedId: number | null;
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string;
  onRetry?: () => void;
  canManage?: boolean;
  onEdit: (position: PositionResponse) => void;
  onToggleArchive: (position: PositionResponse) => void;
  onDelete: (position: PositionResponse) => void;
};

/** Карточка списка должностей (A4.2): численность сотрудников и статус. */
export function PositionsListCard({
  positions,
  allPositions,
  total,
  query,
  onQueryChange,
  selectedId,
  isLoading = false,
  isError = false,
  errorMessage,
  onRetry,
  canManage = true,
  onEdit,
  onToggleArchive,
  onDelete,
}: PositionsListCardProps) {
  const activeCount = allPositions.filter((item) => item.is_active).length;
  const gridClass = canManage ? ADMIN_GRID : READONLY_GRID;

  return (
    <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] leading-[22px] font-bold text-ink">Должности</h2>
            <CountBadge>{total}</CountBadge>
          </div>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Подставляются в карточку сотрудника и печатные формы
          </p>
        </div>

        <SearchInput
          className="h-9 w-[280px] text-[11.5px]"
          placeholder="Поиск должности"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </header>

      <div className="scrollbar-subtle mt-[22px] flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          className={`${gridClass} mx-6 shrink-0 border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Должность</span>
          <span>Сотрудников</span>
          <span>Статус</span>
          {canManage ? <span className="sr-only">Действия</span> : null}
        </div>

        {isLoading ? (
          <div aria-label="Загрузка списка должностей" className="flex flex-col">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className={cn(
                  "mx-6 h-[68px] border-b border-line-soft last:border-b-0",
                  gridClass,
                )}
              >
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-5 w-20" />
                {canManage ? <Skeleton className="ml-auto h-7 w-7" /> : null}
              </div>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Не удалось загрузить должности"
            description={errorMessage ?? "Проверьте соединение и попробуйте снова"}
            action={
              onRetry ? (
                <Button variant="secondary" onClick={onRetry}>
                  Повторить
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <ul className="flex shrink-0 flex-col">
              {positions.map((position) => {
                const archived = !position.is_active;

                return (
                  <li
                    key={position.id}
                    className={cn(
                      "mx-6 h-[68px] border-b border-line-soft transition-colors last:border-b-0",
                      gridClass,
                      canManage ? "cursor-pointer" : "",
                      canManage && selectedId === position.id
                        ? "bg-surface-soft"
                        : canManage
                          ? "hover:bg-surface-soft"
                          : "",
                    )}
                    onClick={canManage ? () => onEdit(position) : undefined}
                  >
                    <span className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                      {position.name}
                    </span>
                    <span className="text-[13px] leading-4 font-semibold text-ink">
                      {position.employees_count}
                    </span>
                    <span>
                      <StatusChip tone={archived ? "muted" : "dark"} className="min-w-[88px]">
                        {archived ? "Архив" : "Активна"}
                      </StatusChip>
                    </span>
                    {canManage ? (
                      <span className="flex justify-end">
                        <RowActionsMenu
                          ariaLabel={`Действия: ${position.name}`}
                          items={[
                            { label: "Редактировать", onClick: () => onEdit(position) },
                            {
                              label: archived ? "Вернуть из архива" : "В архив",
                              onClick: () => onToggleArchive(position),
                            },
                            {
                              label: "Удалить",
                              tone: "danger",
                              onClick: () => onDelete(position),
                            },
                          ]}
                        />
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            {positions.length === 0 ? (
              <p className="px-6 py-10 text-center text-caption text-muted">Должности не найдены</p>
            ) : null}
          </>
        )}
      </div>

      <footer className="mx-6 shrink-0 border-t border-line py-3 text-[10.5px] leading-[13px] text-muted">
        Всего {total} должностей · {activeCount} активных · удаление используемых записей заменяется
        архивированием
      </footer>
    </section>
  );
}

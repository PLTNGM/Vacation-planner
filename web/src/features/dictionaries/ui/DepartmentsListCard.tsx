import type { DepartmentRecord } from "../model/dictionaries-data";
import { cn } from "@/shared/lib/cn";
import { CountBadge, RowActionsMenu, SearchInput, StatusChip } from "@/shared/ui";

const ADMIN_GRID =
  "grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_120px_minmax(0,0.9fr)_44px] items-center gap-x-4";
const READONLY_GRID =
  "grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_120px_minmax(0,0.9fr)] items-center gap-x-4";

type DepartmentsListCardProps = {
  departments: DepartmentRecord[];
  allDepartments: DepartmentRecord[];
  total: number;
  query: string;
  onQueryChange: (value: string) => void;
  selectedId: string | null;
  canManage?: boolean;
  onEdit: (department: DepartmentRecord) => void;
  onToggleArchive: (department: DepartmentRecord) => void;
  onDelete: (department: DepartmentRecord) => void;
};

/** Карточка списка подразделений (A4.2): родитель, численность и статус. */
export function DepartmentsListCard({
  departments,
  allDepartments,
  total,
  query,
  onQueryChange,
  selectedId,
  canManage = true,
  onEdit,
  onToggleArchive,
  onDelete,
}: DepartmentsListCardProps) {
  const activeCount = departments.filter((item) => item.status === "active").length;
  const gridClass = canManage ? ADMIN_GRID : READONLY_GRID;

  const parentName = (parentId: string | null) =>
    parentId ? (allDepartments.find((item) => item.id === parentId)?.name ?? "—") : "—";

  return (
    <section className="flex min-h-0 min-w-0 flex-col rounded-card border border-line bg-surface">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[18px] leading-[22px] font-bold text-ink">Подразделения</h2>
            <CountBadge>{total}</CountBadge>
          </div>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Используются в карточках сотрудников и фильтрах
          </p>
        </div>

        <SearchInput
          className="h-9 w-[280px] text-[11.5px]"
          placeholder="Поиск подразделения"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </header>

      <div className="scrollbar-subtle mt-[22px] flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          className={`${gridClass} mx-6 shrink-0 border-b border-line-soft pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Подразделение</span>
          <span>Родитель</span>
          <span>Сотрудников</span>
          <span>Статус</span>
          {canManage ? <span className="sr-only">Действия</span> : null}
        </div>

        <ul className="flex shrink-0 flex-col">
          {departments.map((department) => {
            const archived = department.status === "archived";

            return (
              <li
                key={department.id}
                className={cn(
                  "mx-6 h-[68px] border-b border-line-soft transition-colors last:border-b-0",
                  gridClass,
                  canManage ? "cursor-pointer" : "",
                  canManage && selectedId === department.id
                    ? "bg-surface-soft"
                    : canManage
                      ? "hover:bg-surface-soft"
                      : "",
                )}
                onClick={canManage ? () => onEdit(department) : undefined}
              >
                <span className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                  {department.name}
                </span>
                <span className="truncate text-[12px] leading-[15px] text-ink-soft">
                  {parentName(department.parentId)}
                </span>
                <span className="text-[13px] leading-4 font-semibold text-ink">
                  {department.employees}
                </span>
                <span>
                  <StatusChip tone={archived ? "muted" : "dark"} className="min-w-[88px]">
                    {archived ? "Архив" : "Активна"}
                  </StatusChip>
                </span>
                {canManage ? (
                  <span className="flex justify-end">
                    <RowActionsMenu
                      ariaLabel={`Действия: ${department.name}`}
                      items={[
                        { label: "Редактировать", onClick: () => onEdit(department) },
                        {
                          label: archived ? "Вернуть из архива" : "В архив",
                          onClick: () => onToggleArchive(department),
                        },
                        { label: "Удалить", tone: "danger", onClick: () => onDelete(department) },
                      ]}
                    />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>

        {departments.length === 0 ? (
          <p className="px-6 py-10 text-center text-caption text-muted">Подразделения не найдены</p>
        ) : null}
      </div>

      <footer className="mx-6 shrink-0 border-t border-line py-3 text-[10.5px] leading-[13px] text-muted">
        Всего {total} подразделений · {activeCount} активных · удаление используемых записей
        заменяется архивированием
      </footer>
    </section>
  );
}

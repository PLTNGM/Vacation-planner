import { ChevronDown, ChevronLeft, ChevronRight, Download, Filter } from "lucide-react";
import { useMemo, useState } from "react";

import {
  mockDepartmentsFilter,
  mockMonitoringEmployees,
  mockMonitoringSummary,
  mockStatusChips,
  monitoringToneClass,
  type MonitoringEmployee,
} from "@/mocks/dashboard-monitoring";
import { cn } from "@/shared/lib/cn";
import { SearchInput, StatusChip } from "@/shared/ui";

const GRID =
  "grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,1fr)_245px_140px] items-center gap-x-3";

type MonitoringCardProps = {
  onExport: () => void;
};

function matchesChip(employee: MonitoringEmployee, chip: string): boolean {
  if (chip === "all") return true;
  if (chip === "filled") return employee.status === "draft";
  if (chip === "missing") return employee.status === "empty";
  return false;
}

/** Правая карточка A9 «Мониторинг заполнения»: поиск, фильтры, чипы статусов и таблица. */
export function MonitoringCard({ onExport }: MonitoringCardProps) {
  const summary = mockMonitoringSummary;
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("all");
  const [statusChip, setStatusChip] = useState("all");
  const [page, setPage] = useState(1);
  const totalPages = 27;

  const rows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return mockMonitoringEmployees.filter((employee) => {
      if (!matchesChip(employee, statusChip)) return false;
      if (department !== "all" && employee.department !== department) return false;
      if (!normalized) return true;
      return (
        employee.fullName.toLowerCase().includes(normalized) ||
        employee.department.toLowerCase().includes(normalized) ||
        employee.position.toLowerCase().includes(normalized)
      );
    });
  }, [query, department, statusChip]);

  return (
    <section className="relative flex min-h-[max-content] min-w-0 flex-1 flex-col rounded-card border border-line bg-surface px-6 pt-[clamp(14px,1.9vh,20px)] pb-[clamp(10px,1.5vh,16px)]">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[18px] leading-[22px] font-bold text-ink">Мониторинг заполнения</h2>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Статус пожеланий на {summary.asOf}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            className="h-9 w-[216px] text-[11.5px]"
            placeholder="Поиск сотрудника"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          <div className="relative">
            <Filter
              aria-hidden
              size={14}
              strokeWidth={1.5}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
            />
            <select
              aria-label="Подразделение"
              value={department}
              onChange={(event) => setDepartment(event.target.value)}
              className="h-9 w-[196px] appearance-none rounded-control border border-line bg-surface pr-8 pl-8 text-[11.5px] font-medium text-ink-soft focus:border-accent focus:outline-none"
            >
              <option value="all">Все подразделения</option>
              {mockDepartmentsFilter.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden
              size={14}
              strokeWidth={1.8}
              className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
            />
          </div>

          <button
            type="button"
            onClick={onExport}
            className="flex h-9 items-center gap-1.5 rounded-control border border-line bg-surface px-3 text-[11.5px] leading-[14px] font-semibold text-ink transition-colors hover:bg-surface-soft"
          >
            <Download aria-hidden size={14} strokeWidth={1.8} />
            Excel
          </button>
        </div>
      </header>

      <div className="mt-[clamp(10px,1.5vh,16px)] flex shrink-0 flex-wrap items-center gap-2">
        {mockStatusChips.map((chip) => {
          const selected = chip.value === statusChip;
          const warning = chip.tone === "warning";
          return (
            <button
              key={chip.value}
              type="button"
              onClick={() => {
                setStatusChip(chip.value);
                setPage(1);
              }}
              className={cn(
                "flex h-8 items-center gap-2 rounded-pill border px-3.5 text-[11.5px] leading-[14px] transition-colors",
                selected
                  ? "border-ink bg-ink"
                  : warning
                    ? "border-accent-border bg-accent-soft"
                    : "border-line bg-surface hover:bg-surface-soft",
              )}
            >
              <span
                className={cn(
                  "font-semibold",
                  selected
                    ? "text-onDark"
                    : warning
                      ? "font-medium text-ink"
                      : "font-medium text-ink-soft",
                )}
              >
                {chip.label}
              </span>
              <span
                className={cn(
                  "font-bold",
                  selected
                    ? "text-accent"
                    : warning
                      ? "text-ink"
                      : "text-faint",
                )}
              >
                {chip.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-[clamp(8px,1.1vh,12px)] flex-1">
        <div
          className={`${GRID} border-b border-line-soft pt-1.5 pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
        >
          <span>Сотрудник</span>
          <span>Подразделение</span>
          <span>Должность</span>
          <span>Пожелания</span>
          <span>Статус</span>
        </div>

        <ul>
          {rows.map((employee) => {
            const ratio = Math.round((employee.filledDays / employee.normDays) * 100);
            return (
              <li
                key={employee.id}
                className={`${GRID} h-[clamp(46px,5.55vh,60px)] border-b border-line-soft`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-[10.5px] leading-[13px] font-semibold",
                      employee.avatarClass,
                    )}
                  >
                    {employee.initials}
                  </span>
                  <span className="truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                    {employee.fullName}
                  </span>
                </span>

                <span className="truncate text-[12px] leading-[15px] text-muted">
                  {employee.department}
                </span>

                <span className="truncate text-[12px] leading-[15px] text-ink-soft">
                  {employee.position}
                </span>

                <span className="flex items-center gap-2.5">
                  <span className="h-1.5 w-[110px] shrink-0 overflow-hidden rounded-dot bg-line-muted">
                    <span
                      className={cn("block h-full rounded-dot", monitoringToneClass[employee.tone])}
                      style={{ width: `${ratio}%` }}
                    />
                  </span>
                  <span className="text-[11.5px] leading-[14px] font-medium text-muted">
                    {employee.filledDays}/{employee.normDays}
                  </span>
                </span>

                <span>
                  {employee.status === "empty" ? (
                    <StatusChip tone="outline" className="min-w-[110px]">
                      Не заполнено
                    </StatusChip>
                  ) : (
                    <StatusChip tone="muted" className="min-w-[86px]">
                      Черновик
                    </StatusChip>
                  )}
                </span>
              </li>
            );
          })}
        </ul>

        {rows.length === 0 ? (
          <p className="px-6 py-10 text-center text-caption text-muted">Сотрудники не найдены</p>
        ) : null}
      </div>

      <div className="absolute right-6 bottom-4 flex items-center gap-3">
        <button
          type="button"
          aria-label="Предыдущая страница"
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          className="flex h-8 w-8 items-center justify-center rounded-chip border border-line bg-surface text-ink transition-colors hover:bg-surface-soft"
        >
          <ChevronLeft aria-hidden size={16} strokeWidth={1.8} />
        </button>
        <span className="text-[11.5px] leading-[15px] font-semibold text-ink-soft">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          aria-label="Следующая страница"
          onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
          className="flex h-8 w-8 items-center justify-center rounded-chip border border-line bg-surface text-ink transition-colors hover:bg-surface-soft"
        >
          <ChevronRight aria-hidden size={16} strokeWidth={1.8} />
        </button>
      </div>
    </section>
  );
}

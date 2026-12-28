import { ChevronDown, ChevronLeft, ChevronRight, Download, Filter } from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/shared/lib/cn";
import { isOneOf, isString, useSessionState } from "@/shared/lib/useSessionState";
import { Button, EmptyState, SearchInput, Skeleton, StatusChip, type StatusTone } from "@/shared/ui";

import type {
  MonitoringEmployeeRow,
  MonitoringStatus,
  MonitoringStatusFilter,
  MonitoringSummary,
} from "../model/monitoring";

const GRID =
  "grid grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,1fr)_245px_150px] items-center gap-x-3";
const PAGE_SIZE = 10;

type MonitoringCardProps = {
  selectedYear: number;
  rows: MonitoringEmployeeRow[];
  departments: string[];
  summary: MonitoringSummary;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  onExport: () => void;
};

const PROGRESS_TONE_CLASS: Record<MonitoringStatus, string> = {
  approved: "bg-ink",
  pending: "bg-accent",
  rejected: "bg-faint",
  empty: "bg-disabled",
};

const STATUS_CHIP_META: Record<MonitoringStatus, { label: string; tone: StatusTone }> = {
  approved: { label: "Согласовано", tone: "dark" },
  pending: { label: "На согласовании", tone: "accent" },
  rejected: { label: "Отклонено", tone: "muted" },
  empty: { label: "Без заявок", tone: "outline" },
};

/** Правая карточка «Мониторинг планирования»: поиск, фильтры, чипы статусов и таблица. */
export function MonitoringCard({
  selectedYear,
  rows,
  departments,
  summary,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  onExport,
}: MonitoringCardProps) {
  const [query, setQuery] = useSessionState("vp:monitoring:query", "", isString);
  const [department, setDepartment] = useSessionState("vp:monitoring:department", "all", isString);
  const [statusChip, setStatusChip] = useSessionState<MonitoringStatusFilter>(
    "vp:monitoring:status",
    "all",
    isOneOf("all", "pending", "approved", "rejected", "empty"),
  );
  const [page, setPage] = useState(1);

  const effectiveDepartment =
    department !== "all" && !departments.includes(department) ? "all" : department;

  const statusChips: {
    value: MonitoringStatusFilter;
    label: string;
    count: number;
    tone: "active" | "neutral" | "warning";
  }[] = [
    { value: "all", label: "Все", count: rows.length, tone: "active" },
    {
      value: "pending",
      label: "На согласовании",
      count: summary.pendingEmployeesCount,
      tone: "neutral",
    },
    {
      value: "approved",
      label: "Согласовано",
      count: summary.approvedEmployeesCount,
      tone: "neutral",
    },
    {
      value: "rejected",
      label: "Отклонено",
      count: summary.rejectedEmployeesCount,
      tone: "neutral",
    },
    {
      value: "empty",
      label: "Без заявок",
      count: summary.emptyEmployeesCount,
      tone: "warning",
    },
  ];

  const filteredRows = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusChip !== "all" && row.status !== statusChip) return false;
      if (effectiveDepartment !== "all" && (row.employee.department?.trim() ?? "") !== effectiveDepartment) {
        return false;
      }
      if (!normalized) return true;
      return (
        row.employee.full_name.toLowerCase().includes(normalized) ||
        row.employee.email.toLowerCase().includes(normalized) ||
        (row.employee.department ?? "").toLowerCase().includes(normalized) ||
        (row.employee.position ?? "").toLowerCase().includes(normalized)
      );
    });
  }, [rows, query, effectiveDepartment, statusChip]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, currentPage]);

  return (
    <section className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-card border border-line bg-surface px-6 pt-[clamp(14px,1.9vh,20px)] pb-[clamp(56px,7vh,64px)]">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[18px] leading-[22px] font-bold text-ink">
            Мониторинг планирования
          </h2>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Активные сотрудники и заявки на отпуск за {selectedYear} год
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            className="h-9 w-[216px] text-[11.5px]"
            placeholder="Поиск сотрудника"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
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
              value={effectiveDepartment}
              onChange={(event) => {
                setDepartment(event.target.value);
                setPage(1);
              }}
              className="h-9 w-[196px] appearance-none rounded-control border border-line bg-surface pr-8 pl-8 text-[11.5px] font-medium text-ink-soft focus:border-accent focus:outline-none"
            >
              <option value="all">Все подразделения</option>
              {departments.map((item) => (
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
        {statusChips.map((chip) => {
          const selected = chip.value === statusChip;
          const warning = chip.tone === "warning";
          return (
            <button
              key={chip.value}
              type="button"
              aria-pressed={selected}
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
                  selected ? "text-accent" : warning ? "text-ink" : "text-faint",
                )}
              >
                {chip.count}
              </span>
            </button>
          );
        })}
      </div>

      <div
        className={`${GRID} mt-[clamp(8px,1.1vh,12px)] shrink-0 border-b border-line-soft pt-1.5 pb-2 text-table-head font-bold whitespace-nowrap text-faint uppercase`}
      >
        <span>Сотрудник</span>
        <span>Подразделение</span>
        <span>Должность</span>
        <span>Заявки на отпуск</span>
        <span>Статус</span>
      </div>

      <div className="mt-0.5 min-h-0 flex-1 overflow-hidden">
        {isLoading ? (
          <div
            aria-label="Загрузка мониторинга сотрудников"
            className="flex h-full flex-col"
          >
            {Array.from({ length: 10 }).map((_, index) => (
              <div
                key={index}
                className={`${GRID} max-h-[clamp(46px,5.55vh,60px)] min-h-0 flex-1 border-b border-line-soft`}
              >
                <Skeleton className="h-4 w-44" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-2 w-36" />
                <Skeleton className="h-6 w-24" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <EmptyState
            title="Не удалось загрузить данные мониторинга"
            description={errorMessage ?? "Проверьте соединение с сервером и попробуйте снова"}
            action={
              <Button variant="secondary" onClick={onRetry}>
                Повторить
              </Button>
            }
          />
        ) : (
          <ul className="flex h-full flex-col">
            {pageRows.map((row) => {
                const { employee } = row;
                const normDays = employee.annual_vacation_days;
                const ratio =
                  normDays > 0
                    ? Math.min(100, Math.round((row.plannedDays / normDays) * 100))
                    : row.plannedDays > 0
                      ? 100
                      : 0;
                const chipMeta = STATUS_CHIP_META[row.status];

                return (
                  <li
                    key={employee.id}
                    className={`${GRID} max-h-[clamp(46px,5.55vh,60px)] min-h-0 flex-1 border-b border-line-soft`}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-[10.5px] leading-[13px] font-semibold",
                          row.avatarClass,
                        )}
                      >
                        {row.initials}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] leading-[15px] font-semibold text-ink">
                          {employee.full_name}
                        </span>
                        <span className="block truncate text-[11px] leading-[14px] text-muted">
                          {employee.email}
                        </span>
                      </span>
                    </span>

                    <span className="truncate text-[12px] leading-[15px] text-muted">
                      {employee.department ?? "—"}
                    </span>

                    <span className="truncate text-[12px] leading-[15px] text-ink-soft">
                      {employee.position ?? "—"}
                    </span>

                    <span className="flex items-center gap-2.5">
                      <span className="h-1.5 w-[110px] shrink-0 overflow-hidden rounded-dot bg-line-muted">
                        <span
                          className={cn("block h-full rounded-dot", PROGRESS_TONE_CLASS[row.status])}
                          style={{ width: `${ratio}%` }}
                        />
                      </span>
                      <span className="text-[11.5px] leading-[14px] font-medium text-muted">
                        {row.plannedDays}/{normDays} дн.
                      </span>
                    </span>

                    <span>
                      <StatusChip tone={chipMeta.tone} className="min-w-[116px]">
                        {chipMeta.label}
                      </StatusChip>
                    </span>
                  </li>
                );
              })}
          </ul>
        )}

        {!isLoading && !isError && pageRows.length === 0 ? (
          <p className="px-6 py-10 text-center text-caption text-muted">
            Сотрудники не найдены
          </p>
        ) : null}
      </div>

      <div className="absolute right-6 bottom-4 flex items-center gap-3">
        <button
          type="button"
          aria-label="Предыдущая страница"
          disabled={currentPage <= 1}
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          className="flex h-8 w-8 items-center justify-center rounded-chip border border-line bg-surface text-ink transition-colors hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronLeft aria-hidden size={16} strokeWidth={1.8} />
        </button>
        <span className="text-[11.5px] leading-[15px] font-semibold text-ink-soft">
          {currentPage} / {totalPages}
        </span>
        <button
          type="button"
          aria-label="Следующая страница"
          disabled={currentPage >= totalPages}
          onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
          className="flex h-8 w-8 items-center justify-center rounded-chip border border-line bg-surface text-ink transition-colors hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronRight aria-hidden size={16} strokeWidth={1.8} />
        </button>
      </div>
    </section>
  );
}

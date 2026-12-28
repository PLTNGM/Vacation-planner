import { ChevronDown, ChevronLeft, ChevronRight, Download, Filter } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { cn } from "@/shared/lib/cn";
import { isOneOf, isString, useSessionState } from "@/shared/lib/useSessionState";
import {
  Button,
  EmptyState,
  SearchInput,
  Skeleton,
  StatusChip,
  type StatusTone,
} from "@/shared/ui";

import type {
  MonitoringEmployeeRow,
  MonitoringStatus,
  MonitoringStatusFilter,
  MonitoringSummary,
} from "../model/monitoring";

const GRID_COLUMNS =
  "min-[1440px]:grid-cols-[minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(175px,180px)_minmax(120px,140px)] 2xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.8fr)_minmax(0,1fr)_245px_150px]";
const DESKTOP_ROW =
  "min-[1440px]:grid min-[1440px]:min-h-0 min-[1440px]:flex-1 min-[1440px]:items-center min-[1440px]:gap-x-2 min-[1440px]:gap-y-0 2xl:gap-x-3";
const DESKTOP_PAGE_SIZE = 10;
const COMPACT_PAGE_SIZE = 7;
const COMPACT_PAGE_QUERY = "(max-width: 1479px)";

function readPageSize(): number {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return DESKTOP_PAGE_SIZE;
  }
  return window.matchMedia(COMPACT_PAGE_QUERY).matches ? COMPACT_PAGE_SIZE : DESKTOP_PAGE_SIZE;
}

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
  const [pageSize, setPageSize] = useState(readPageSize);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;

    const mediaQuery = window.matchMedia(COMPACT_PAGE_QUERY);
    const updatePageSize = () => {
      setPageSize(mediaQuery.matches ? COMPACT_PAGE_SIZE : DESKTOP_PAGE_SIZE);
      setPage(1);
    };

    updatePageSize();
    mediaQuery.addEventListener?.("change", updatePageSize);
    return () => mediaQuery.removeEventListener?.("change", updatePageSize);
  }, []);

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
      if (
        effectiveDepartment !== "all" &&
        (row.employee.department?.trim() ?? "") !== effectiveDepartment
      ) {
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

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, currentPage, pageSize]);

  return (
    <section className="relative order-1 flex min-w-0 flex-col overflow-hidden rounded-card border border-line bg-surface px-4 pb-4 pt-4 min-[1440px]:order-2 min-[1440px]:min-h-0 min-[1440px]:flex-1 min-[1440px]:px-6 min-[1440px]:pb-[clamp(56px,7vh,64px)] min-[1440px]:pt-[clamp(14px,1.9vh,20px)]">
      <header className="flex shrink-0 flex-col gap-3 min-[1440px]:flex-row min-[1440px]:flex-wrap min-[1440px]:items-start min-[1440px]:justify-between min-[1440px]:gap-4">
        <div className="min-w-0">
          <h2 className="text-[18px] font-bold leading-[22px] text-ink">Мониторинг планирования</h2>
          <p className="mt-1 text-[11.5px] leading-[14px] text-muted">
            Активные сотрудники и заявки на отпуск за {selectedYear} год
          </p>
        </div>

        <div className="flex w-full shrink-0 flex-wrap items-center gap-2 min-[1440px]:w-auto min-[1440px]:justify-end 2xl:justify-start">
          <SearchInput
            containerClassName="w-full sm:w-auto"
            className="h-9 w-full text-[11.5px] sm:w-[216px]"
            placeholder="Поиск сотрудника"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />

          <div className="relative min-w-0 flex-1 sm:flex-none">
            <Filter
              aria-hidden
              size={14}
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <select
              aria-label="Подразделение"
              value={effectiveDepartment}
              onChange={(event) => {
                setDepartment(event.target.value);
                setPage(1);
              }}
              className="h-9 w-full appearance-none rounded-control border border-line bg-surface pl-8 pr-8 text-[11.5px] font-medium text-ink-soft focus:border-accent focus:outline-none sm:w-[196px]"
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
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted"
            />
          </div>

          <button
            type="button"
            onClick={onExport}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-control border border-line bg-surface px-3 text-[11.5px] font-semibold leading-[14px] text-ink transition-colors hover:bg-surface-soft"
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
        className={cn(
          "mt-[clamp(8px,1.1vh,12px)] hidden shrink-0 whitespace-nowrap border-b border-line-soft pb-2 pt-1.5 text-table-head font-bold uppercase text-faint min-[1440px]:grid min-[1440px]:items-center min-[1440px]:gap-x-2 2xl:gap-x-3",
          GRID_COLUMNS,
        )}
      >
        <span>Сотрудник</span>
        <span>Подразделение</span>
        <span>Должность</span>
        <span>Заявки на отпуск</span>
        <span>Статус</span>
      </div>

      <div className="mt-0.5 overflow-hidden min-[1440px]:min-h-0 min-[1440px]:flex-1">
        {isLoading ? (
          <div
            aria-label="Загрузка мониторинга сотрудников"
            className="flex flex-col min-[1440px]:h-full"
          >
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={index}
                className={cn(
                  "flex flex-col gap-2.5 border-b border-line-soft py-3.5 min-[1440px]:max-h-[clamp(46px,5.55vh,60px)] min-[1440px]:gap-y-0 min-[1440px]:py-0",
                  DESKTOP_ROW,
                  GRID_COLUMNS,
                )}
              >
                <div className="flex min-w-0 items-center gap-3 min-[1440px]:col-start-1">
                  <Skeleton className="h-8 w-8 rounded-pill" />
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-4 w-36 max-w-full" />
                    <Skeleton className="mt-1.5 h-3 w-44 max-w-full" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 min-[1440px]:contents">
                  <Skeleton className="hidden h-4 w-24 min-[1440px]:col-start-2 min-[1440px]:block" />
                  <Skeleton className="hidden h-4 w-28 min-[1440px]:col-start-3 min-[1440px]:block" />
                  <Skeleton className="h-2 w-28 max-w-full min-[1440px]:col-start-4 min-[1440px]:w-36" />
                  <Skeleton className="h-6 w-24 min-[1440px]:col-start-5" />
                </div>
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
          <ul className="flex flex-col min-[1440px]:h-full">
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
                  className={cn(
                    "flex flex-col gap-2.5 border-b border-line-soft py-3.5 min-[1440px]:max-h-[clamp(46px,5.55vh,60px)] min-[1440px]:py-0",
                    DESKTOP_ROW,
                    GRID_COLUMNS,
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3 min-[1440px]:col-start-1">
                    <span
                      className={cn(
                        "flex h-8 w-8 shrink-0 items-center justify-center rounded-pill text-[10.5px] font-semibold leading-[13px]",
                        row.avatarClass,
                      )}
                    >
                      {row.initials}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-semibold leading-[15px] text-ink">
                        {employee.full_name}
                      </span>
                      <span className="block truncate text-[11px] leading-[14px] text-muted">
                        {employee.email}
                      </span>
                    </span>
                  </span>

                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-[15px] min-[1440px]:contents">
                    <span className="min-w-0 text-muted min-[1440px]:col-start-2 min-[1440px]:truncate">
                      {employee.department ?? "—"}
                    </span>
                    <span aria-hidden className="text-faint min-[1440px]:hidden">
                      ·
                    </span>
                    <span className="min-w-0 text-ink-soft min-[1440px]:col-start-3 min-[1440px]:truncate">
                      {employee.position ?? "—"}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 min-[1440px]:contents">
                    <span className="flex items-center gap-2.5 min-[1440px]:col-start-4">
                      <span className="h-1.5 w-[110px] shrink-0 overflow-hidden rounded-dot bg-line-muted">
                        <span
                          className={cn(
                            "block h-full rounded-dot",
                            PROGRESS_TONE_CLASS[row.status],
                          )}
                          style={{ width: `${ratio}%` }}
                        />
                      </span>
                      <span className="text-[11.5px] font-medium leading-[14px] text-muted">
                        {row.plannedDays}/{normDays} дн.
                      </span>
                    </span>

                    <span className="min-[1440px]:col-start-5">
                      <StatusChip tone={chipMeta.tone} className="min-w-[116px]">
                        {chipMeta.label}
                      </StatusChip>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {!isLoading && !isError && pageRows.length === 0 ? (
          <p className="px-4 py-10 text-center text-caption text-muted min-[1440px]:px-6">
            Сотрудники не найдены
          </p>
        ) : null}
      </div>

      <div className="mt-3 flex shrink-0 items-center justify-end gap-3 min-[1440px]:absolute min-[1440px]:bottom-4 min-[1440px]:right-6 min-[1440px]:mt-0">
        <button
          type="button"
          aria-label="Предыдущая страница"
          disabled={currentPage <= 1}
          onClick={() => setPage((current) => Math.max(1, current - 1))}
          className="flex h-8 w-8 items-center justify-center rounded-chip border border-line bg-surface text-ink transition-colors hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronLeft aria-hidden size={16} strokeWidth={1.8} />
        </button>
        <span className="text-[11.5px] font-semibold leading-[15px] text-ink-soft">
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

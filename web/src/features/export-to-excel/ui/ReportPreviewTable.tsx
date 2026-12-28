import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { Button, EmptyState, Skeleton } from "@/shared/ui";

import { formatPeriodShort, reportStatusCodeLabel, type ReportRow } from "../model/report";

const LIST_GRID = "grid-cols-[126px_240px_200px_200px_220px_110px_110px_110px_minmax(0,1fr)]";

function StatusChip({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 w-[100px] items-center justify-center rounded-[12px] text-[10.5px] font-medium leading-[13px]",
        status === "approved"
          ? "bg-ink text-onDark"
          : status === "pending"
            ? "border border-accent-border bg-accent-soft text-ink"
            : "bg-surface-muted text-muted",
      )}
    >
      {reportStatusCodeLabel(status)}
    </span>
  );
}

type ReportPreviewTableProps = {
  rows: readonly ReportRow[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
};

/** A10 · карточка «Предпросмотр выгрузки» (список строк). */
export function ReportPreviewTable({
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  emptyTitle = "Нет данных для выгрузки",
  emptyDescription = "За выбранный период нет заявок подходящего статуса. Измените фильтры или вернитесь к согласованию заявок.",
}: ReportPreviewTableProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const shownCount = pageRows.length;

  return (
    <section
      aria-label="Предпросмотр выгрузки"
      className="flex w-full flex-col overflow-hidden rounded-card border border-line bg-surface px-4 pt-4 xl:min-h-0 xl:flex-1 xl:px-6"
    >
      <div className="flex shrink-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-[16px] font-bold leading-[19px] text-ink">Предпросмотр выгрузки</h2>
        {!isLoading && !isError ? (
          <span className="text-[10.5px] leading-[13px] text-faint">
            {shownCount} {pluralize(shownCount, ["строка", "строки", "строк"])} из{" "}
            {formatNumber(total)}
          </span>
        ) : null}
      </div>

      <div className="scrollbar-subtle mt-4 min-h-0 overflow-x-auto overflow-y-hidden xl:mt-[25px] xl:flex-1">
        <div className="flex min-h-0 min-w-[1416px] flex-col xl:h-full">
          <div
            className={cn(
              "grid h-[28px] shrink-0 items-center gap-x-0 text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.05em] text-faint",
              LIST_GRID,
            )}
          >
            <span>Табельный</span>
            <span>ФИО</span>
            <span>Подразделение</span>
            <span>Должность</span>
            <span>Период</span>
            <span className="text-center">Календ.</span>
            <span className="text-center">Списыв.</span>
            <span className="text-center">Праздн.</span>
            <span>Статус</span>
          </div>

          <div className="min-h-0 xl:flex-1 xl:overflow-y-auto">
            {isLoading ? (
              <div aria-label="Загрузка предпросмотра выгрузки">
                {Array.from({ length: pageSize }, (_, index) => (
                  <div
                    key={index}
                    className={cn(
                      "grid h-[52px] items-center border-t border-line-soft",
                      LIST_GRID,
                    )}
                  >
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-3 w-40" />
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="mx-auto h-3 w-8" />
                    <Skeleton className="mx-auto h-3 w-8" />
                    <Skeleton className="mx-auto h-3 w-6" />
                    <Skeleton className="h-6 w-[100px]" />
                  </div>
                ))}
              </div>
            ) : isError ? (
              <EmptyState
                title="Не удалось загрузить данные для выгрузки"
                description={errorMessage ?? "Проверьте соединение с сервером и попробуйте снова"}
                action={
                  <Button variant="secondary" onClick={onRetry}>
                    Повторить
                  </Button>
                }
              />
            ) : pageRows.length === 0 ? (
              <EmptyState title={emptyTitle} description={emptyDescription} />
            ) : (
              <ul>
                {pageRows.map(({ request, period, employee }) => (
                  <li
                    key={`${request.id}-${period.id}`}
                    className={cn(
                      "grid h-[52px] items-center border-b border-line-soft text-[11.5px] leading-[14px]",
                      LIST_GRID,
                    )}
                  >
                    <span className="truncate font-medium text-muted">
                      {employee.tab_number ?? "—"}
                    </span>
                    <span className="truncate pr-3 text-[12px] font-semibold leading-[15px] text-ink">
                      {employee.full_name}
                    </span>
                    <span className="truncate pr-3 text-ink-soft">
                      {employee.department?.trim() || "—"}
                    </span>
                    <span className="truncate pr-3 text-ink-soft">
                      {employee.position?.trim() || "—"}
                    </span>
                    <span className="truncate pr-3 font-medium text-ink">
                      {formatPeriodShort(period.start_date, period.end_date)}
                    </span>
                    <span className="text-center font-medium text-ink-soft">
                      {period.calendar_days}
                    </span>
                    <span className="text-center font-medium text-ink-soft">
                      {period.vacation_days}
                    </span>
                    <span className="text-center font-medium text-ink-soft">
                      {period.excluded_holidays}
                    </span>
                    <span>
                      <StatusChip status={request.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-t border-line">
        <span className="text-[10.5px] leading-[13px] text-muted">
          {total === 0
            ? "Показано 0 строк"
            : `Показано ${shownCount} из ${formatNumber(total)} строк`}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="Предыдущая страница"
            disabled={currentPage <= 1 || isLoading || isError}
            onClick={() => onPageChange(currentPage - 1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-line bg-surface text-ink-soft transition-colors hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronLeft aria-hidden size={14} strokeWidth={1.8} />
          </button>
          <span className="min-w-[48px] text-center text-[10.5px] font-semibold leading-[13px] text-ink-soft">
            {currentPage} / {totalPages}
          </span>
          <button
            type="button"
            aria-label="Следующая страница"
            disabled={currentPage >= totalPages || isLoading || isError}
            onClick={() => onPageChange(currentPage + 1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-line bg-surface text-ink-soft transition-colors hover:bg-surface-soft disabled:pointer-events-none disabled:opacity-40"
          >
            <ChevronRight aria-hidden size={14} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </section>
  );
}

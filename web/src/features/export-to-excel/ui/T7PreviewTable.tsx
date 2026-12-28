import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { formatNumber } from "@/shared/lib/format";
import { Button, EmptyState, Skeleton } from "@/shared/ui";

import { formatEmployeeInitials, formatReportDate, type ReportRow } from "../model/report";

const T7_COLUMNS = "142px 252px 292px 251px 122px 122px 95px minmax(0,1fr)";
const T7_GRID_STYLE = { gridTemplateColumns: T7_COLUMNS };

type T7PreviewTableProps = {
  rows: readonly ReportRow[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
};

/** A10 · таблица «График отпусков» в формате унифицированной формы Т-7. */
export function T7PreviewTable({
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: T7PreviewTableProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const shownCount = pageRows.length;

  return (
    <section
      aria-label="График отпусков"
      className="flex w-full flex-col rounded-card border border-line bg-surface px-4 pt-4 xl:h-[622px] xl:shrink-0 xl:px-6 xl:pt-4"
    >
      <div className="flex shrink-0 flex-wrap items-baseline gap-x-5 gap-y-1">
        <h2 className="text-[16px] font-bold leading-[19px] text-ink">График отпусков</h2>
        {!isLoading && !isError ? (
          <span className="text-[10.5px] leading-[13px] text-faint">
            {shownCount} строк из {formatNumber(total)} · унифицированная форма № Т-7
          </span>
        ) : null}
        <span className="ml-auto text-[11px] leading-[14px] text-faint">6 граф · файл .xlsx</span>
      </div>

      <div className="scrollbar-subtle mt-3 min-h-0 overflow-x-auto overflow-y-hidden xl:flex-1">
        <div className="flex min-h-0 min-w-[1400px] flex-col xl:h-full">
          <div
            className="grid h-[54px] shrink-0 items-end text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.05em] text-faint"
            style={T7_GRID_STYLE}
          >
            <span className="pb-[13px]">Табельный</span>
            <span className="pb-[13px]">Фамилия И.О.</span>
            <span className="pb-[13px]">Структурное подразделение</span>
            <span className="pb-[13px]">Должность</span>
            <div
              style={{ gridColumn: "5 / span 3" }}
              className="flex h-full flex-col items-center justify-end pb-[3px]"
            >
              <span>Отпуск</span>
              <div
                className="mt-[5px] grid w-full"
                style={{ gridTemplateColumns: "122px 122px 95px" }}
              >
                <span className="text-center">Начало</span>
                <span className="text-center">Окончание</span>
                <span className="text-center">Дней</span>
              </div>
            </div>
            <span className="pb-[13px] pl-[62px]">Примечание</span>
          </div>

          <div className="min-h-0 xl:flex-1 xl:overflow-y-auto">
            {isLoading ? (
              <div aria-label="Загрузка графика отпусков">
                {Array.from({ length: pageSize }, (_, index) => (
                  <div
                    key={index}
                    className="grid h-[46px] items-center border-t border-line-soft"
                    style={T7_GRID_STYLE}
                  >
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-3 w-36" />
                    <Skeleton className="h-3 w-32" />
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="mx-auto h-3 w-16" />
                    <Skeleton className="mx-auto h-3 w-16" />
                    <Skeleton className="mx-auto h-3 w-8" />
                    <Skeleton className="ml-[62px] h-3 w-24" />
                  </div>
                ))}
              </div>
            ) : isError ? (
              <EmptyState
                title="Не удалось загрузить график отпусков"
                description={errorMessage ?? "Проверьте соединение с сервером и попробуйте снова"}
                action={
                  <Button variant="secondary" onClick={onRetry}>
                    Повторить
                  </Button>
                }
              />
            ) : pageRows.length === 0 ? (
              <EmptyState
                title="Нет заявок для графика"
                description="За выбранный период нет согласованных заявок подходящего статуса. Измените параметры выгрузки."
              />
            ) : (
              <ul>
                {pageRows.map(({ request, period, employee }) => (
                  <li
                    key={`${request.id}-${period.id}`}
                    className="grid h-[46px] items-center border-b border-line-soft text-[11.5px] leading-[14px]"
                    style={T7_GRID_STYLE}
                  >
                    <span className="truncate pr-2 font-medium text-muted">
                      {employee.tab_number ?? "—"}
                    </span>
                    <span className="truncate pr-3 text-[12px] font-semibold leading-[15px] text-ink">
                      {formatEmployeeInitials(employee)}
                    </span>
                    <span className="truncate pr-3 text-ink-soft">
                      {employee.department?.trim() || "—"}
                    </span>
                    <span className="truncate pr-3 text-ink-soft">
                      {employee.position?.trim() || "—"}
                    </span>
                    <span className="truncate pr-2 font-medium text-ink">
                      {formatReportDate(period.start_date)}
                    </span>
                    <span className="truncate pr-2 font-medium text-ink">
                      {formatReportDate(period.end_date)}
                    </span>
                    <span className="text-center font-medium text-ink-soft">
                      {period.calendar_days}
                    </span>
                    <span
                      className={cn(
                        "truncate pl-[62px] text-[11px]",
                        request.comment?.trim() ? "text-ink-soft" : "text-faint",
                      )}
                      title={request.comment ?? undefined}
                    >
                      {request.comment?.trim() || "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      <div className="flex h-12 shrink-0 items-center justify-between gap-3 border-t border-line">
        <span className="text-[11px] leading-[14px] text-muted">
          Показано {shownCount} из {formatNumber(total)} строк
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
          <span className="min-w-[52px] text-center text-[11.5px] font-medium leading-[14px] text-ink-soft">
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

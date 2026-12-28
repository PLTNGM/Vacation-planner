import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { formatNumber } from "@/shared/lib/format";
import { Button, EmptyState, Skeleton } from "@/shared/ui";

import { REPORT_1C_COLUMNS, type Report1cRow } from "../model/report";

const GRID_COLUMNS =
  "120px 220px 180px 180px 240px 190px 110px 110px 120px 115px 135px 130px 130px 240px";
const GRID_STYLE = { gridTemplateColumns: GRID_COLUMNS };

function cellText(value: string | number): string {
  if (typeof value === "number") return String(value);
  return value.trim() ? value : "—";
}

type Report1cPreviewTableProps = {
  rows: readonly Report1cRow[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
};

/** A10 · таблица «График отпусков» в формате шаблона 1С: ЗУП 3.1 (14 колонок, #120). */
export function Report1cPreviewTable({
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  isLoading,
  isError,
  errorMessage,
  onRetry,
}: Report1cPreviewTableProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const shownCount = pageRows.length;

  return (
    <section
      aria-label="График отпусков 1С: ЗУП 3.1"
      className="flex h-[480px] w-full shrink-0 flex-col rounded-card border border-line bg-surface px-4 pt-4 sm:h-[560px] xl:h-[622px] xl:px-6 xl:pt-4"
    >
      <div className="flex shrink-0 flex-wrap items-baseline gap-x-5 gap-y-1">
        <h2 className="text-[16px] font-bold leading-[19px] text-ink">
          График отпусков — 1С: ЗУП 3.1
        </h2>
        {!isLoading && !isError ? (
          <span className="text-[10.5px] leading-[13px] text-faint">
            {shownCount} строк из {formatNumber(total)} · лист «График отпусков» + лист «Сводка»
          </span>
        ) : null}
        <span className="ml-auto text-[11px] leading-[14px] text-faint">
          14 колонок · файл .xlsx
        </span>
      </div>

      {isLoading ? (
        <div
          aria-label="Загрузка графика отпусков 1С"
          className="mt-3 min-h-0 flex-1 overflow-hidden"
        >
          <div className="min-w-[2220px]">
            <div
              className="grid h-[44px] items-center border-b border-line bg-surface-soft"
              style={GRID_STYLE}
            >
              {REPORT_1C_COLUMNS.map((column) => (
                <Skeleton key={column.key} className="mx-3 h-3 w-24" />
              ))}
            </div>
            {Array.from({ length: pageSize }, (_, index) => (
              <div
                key={index}
                className="grid h-[44px] items-center border-b border-line-soft"
                style={GRID_STYLE}
              >
                {REPORT_1C_COLUMNS.map((column) => (
                  <Skeleton key={column.key} className="mx-3 h-3 w-20" />
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : isError ? (
        <div className="mt-3 flex min-h-0 flex-1 items-center justify-center">
          <EmptyState
            title="Не удалось загрузить график отпусков"
            description={errorMessage ?? "Проверьте соединение с сервером и попробуйте снова"}
            action={
              <Button variant="secondary" onClick={onRetry}>
                Повторить
              </Button>
            }
          />
        </div>
      ) : pageRows.length === 0 ? (
        <div className="mt-3 flex min-h-0 flex-1 items-center justify-center">
          <EmptyState
            title="Нет заявок для графика"
            description="За выбранный период нет согласованных заявок подходящего статуса. Измените параметры выгрузки."
          />
        </div>
      ) : (
        <div className="scrollbar-subtle mt-3 min-h-0 flex-1 overflow-auto rounded-[10px] border border-line-soft">
          <div className="min-w-[2220px]">
            <div
              className="sticky top-0 z-10 grid h-[44px] items-center border-b border-line bg-surface-soft text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.05em] text-faint"
              style={GRID_STYLE}
            >
              {REPORT_1C_COLUMNS.map((column) => (
                <span
                  key={column.key}
                  className={cn("truncate px-3", column.numeric && "text-center")}
                >
                  {column.label}
                </span>
              ))}
            </div>
            <ul>
              {pageRows.map((item) => (
                <li
                  key={item.key}
                  className="grid h-[44px] items-center border-b border-line-soft text-[11.5px] leading-[14px] last:border-b-0"
                  style={GRID_STYLE}
                >
                  {REPORT_1C_COLUMNS.map((column) => {
                    const value = cellText(item[column.key]);
                    return (
                      <span
                        key={column.key}
                        title={value === "—" ? undefined : value}
                        className={cn(
                          "truncate px-3",
                          column.key === "fullName"
                            ? "text-[12px] font-semibold leading-[15px] text-ink"
                            : column.numeric
                              ? "text-center font-medium text-ink-soft"
                              : "text-ink-soft",
                          (column.key === "tabNumber" ||
                            column.key === "controlGroups" ||
                            column.key === "requestStatus" ||
                            column.key === "employeeStatus" ||
                            column.key === "comment") &&
                            "text-[11px]",
                        )}
                      >
                        {value}
                      </span>
                    );
                  })}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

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

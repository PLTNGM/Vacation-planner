import { ChevronLeft, ChevronRight } from "lucide-react";

import type { CalendarDayResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";

import {
  createExceptionMap,
  formatFullDate,
  formatMonthSubtitle,
  formatMonthTitle,
  getCellLabel,
  getEffectiveDayType,
  getMonthGrid,
  monthKey,
  WEEKDAYS_SHORT,
} from "../model/calendarDays";

const LEGEND_ITEMS = [
  { label: "Рабочий", boxClassName: "border-line bg-surface" },
  { label: "Выходной", boxClassName: "border-line-muted bg-page" },
  { label: "Праздник", boxClassName: "border-accent-border bg-accent-soft" },
  { label: "Сокращённый", boxClassName: "border-accent bg-surface" },
] as const;

type MonthViewProps = {
  year: number;
  month: number;
  days: readonly CalendarDayResponse[];
  selectedDate: string;
  onSelectDate: (date: string) => void;
  onBack: () => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
};

/** A7 · календарь месяца 7 × 5–6 с легендой и навигацией. */
export function MonthView({
  year,
  month,
  days,
  selectedDate,
  onSelectDate,
  onBack,
  onPrevMonth,
  onNextMonth,
  onToday,
}: MonthViewProps) {
  const exceptions = createExceptionMap(days);
  const grid = getMonthGrid(year, month);
  const prefix = `${monthKey(year, month)}-`;
  const subtitleDate = selectedDate.startsWith(prefix) ? selectedDate : `${prefix}01`;
  const subtitle = formatMonthSubtitle(subtitleDate, exceptions.get(subtitleDate));

  return (
    <section
      aria-label={`Календарь месяца ${formatMonthTitle(month, year)}`}
      className="flex w-full flex-col overflow-hidden rounded-card border border-line bg-surface px-3 pb-4 pt-3 sm:px-4 sm:pb-5 xl:h-full xl:min-h-0 xl:px-6 xl:pb-6 xl:pt-4"
    >
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
            <h2 className="text-[22px] font-bold leading-[27px] text-ink">
              {formatMonthTitle(month, year)}
            </h2>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-7 items-center gap-1.5 text-[12px] font-medium leading-[15px] text-ink-soft transition-colors hover:text-ink"
            >
              <ChevronLeft aria-hidden size={14} strokeWidth={1.8} />
              Все месяцы
            </button>
          </div>
          <p className="mt-[3px] text-[11px] leading-[13px] text-muted">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2.5 sm:justify-start sm:pt-0.5">
          <button
            type="button"
            onClick={onToday}
            className="h-7 px-1 text-[10.5px] font-medium leading-[14px] text-muted transition-colors hover:text-ink"
          >
            Сегодня
          </button>
          <button
            type="button"
            aria-label="Предыдущий месяц"
            onClick={onPrevMonth}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-line bg-surface text-ink transition-colors hover:bg-surface-soft"
          >
            <ChevronLeft aria-hidden size={16} strokeWidth={1.6} />
          </button>
          <button
            type="button"
            aria-label="Следующий месяц"
            onClick={onNextMonth}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-line bg-surface text-ink transition-colors hover:bg-surface-soft"
          >
            <ChevronRight aria-hidden size={16} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      <div className="mt-3 grid shrink-0 grid-cols-7 gap-x-[4px] sm:mt-[23px] sm:gap-x-[6px]">
        {WEEKDAYS_SHORT.map((weekday) => (
          <span
            key={weekday}
            className="text-center text-[10px] font-bold leading-[13px] tracking-[0.06em] text-faint"
          >
            {weekday}
          </span>
        ))}
      </div>

      <div className="mt-2 grid grid-cols-7 grid-rows-6 gap-[4px] sm:mt-[9px] sm:gap-[6px] xl:min-h-0 xl:flex-1">
        {grid.map((cell) => {
          const exception = exceptions.get(cell.date);
          const type = getEffectiveDayType(cell.date, exception);
          const isSelected = cell.date === selectedDate && cell.inMonth;
          const label = getCellLabel(type);
          const showDot = type === "shortened";

          let cellClass =
            "relative flex h-full min-h-[56px] w-full flex-col items-start rounded-[10px] border text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:min-h-[64px] xl:min-h-0";
          if (isSelected) {
            cellClass = cn(cellClass, "border-transparent bg-ink");
          } else if (!cell.inMonth) {
            cellClass = cn(cellClass, "border-line-soft bg-surface-soft");
          } else if (type === "holiday") {
            cellClass = cn(cellClass, "border-accent-border bg-accent-soft");
          } else if (type === "day_off") {
            cellClass = cn(cellClass, "border-line-muted bg-page");
          } else {
            cellClass = cn(cellClass, "border-line bg-surface hover:bg-surface-soft");
          }

          return (
            <button
              key={cell.date}
              type="button"
              aria-label={`${formatFullDate(cell.date)}, ${cell.inMonth ? label : "другой месяц"}`}
              aria-pressed={isSelected}
              title={exception?.title ?? undefined}
              onClick={() => onSelectDate(cell.date)}
              className={cellClass}
            >
              <span
                className={cn(
                  "pl-[6px] pt-[6px] sm:pl-[8px] sm:pt-[8px] xl:pl-[10px]",
                  isSelected
                    ? "text-[16px] font-bold leading-[19px] text-onDark"
                    : !cell.inMonth
                      ? "text-[14px] font-semibold leading-[17px] text-disabled"
                      : type === "day_off"
                        ? "text-[14px] font-semibold leading-[17px] text-muted"
                        : "text-[14px] font-semibold leading-[17px] text-ink",
                )}
              >
                {Number(cell.date.slice(8, 10))}
              </span>

              {showDot ? (
                <span
                  aria-hidden
                  className="absolute right-[6px] top-[7px] h-[6px] w-[6px] rounded-full bg-accent xl:bottom-[46px] xl:left-[10px] xl:right-auto xl:top-auto"
                />
              ) : null}

              {cell.inMonth ? (
                <>
                  {isSelected ? (
                    <span
                      aria-hidden
                      className="absolute bottom-[29px] left-[10px] hidden h-[3px] w-5 rounded-[2px] bg-accent xl:block"
                    />
                  ) : null}

                  <span
                    className={cn(
                      "absolute bottom-[8px] left-[6px] hidden text-[9.5px] font-medium leading-[11px] sm:bottom-[10px] sm:left-[8px] sm:block xl:bottom-[13px] xl:left-[10px]",
                      isSelected
                        ? "text-accent"
                        : type === "holiday" || type === "shortened"
                          ? "text-accent-deep"
                          : "text-faint",
                    )}
                  >
                    {label}
                  </span>
                </>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex shrink-0 flex-wrap items-center gap-x-[10px] gap-y-2 sm:mt-[22px] xl:flex-nowrap">
        {LEGEND_ITEMS.map((item) => (
          <div
            key={item.label}
            className="flex w-[calc(50%-5px)] min-w-0 items-center gap-2 sm:w-[150px]"
          >
            <span
              aria-hidden
              className={cn("h-3 w-3 shrink-0 rounded-[3px] border", item.boxClassName)}
            />
            <span className="text-[10.5px] leading-[13px] text-muted">{item.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

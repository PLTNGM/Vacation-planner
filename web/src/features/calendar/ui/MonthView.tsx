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
  const subtitleDate = selectedDate.startsWith(prefix)
    ? selectedDate
    : `${prefix}01`;
  const subtitle = formatMonthSubtitle(subtitleDate, exceptions.get(subtitleDate));

  return (
    <section
      aria-label={`Календарь месяца ${formatMonthTitle(month, year)}`}
      className="flex h-full min-h-0 w-full max-w-[1010px] flex-col overflow-hidden rounded-card border border-line bg-surface px-6 pt-4 pb-6"
    >
      <div className="flex shrink-0 items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h2 className="text-[22px] leading-[27px] font-bold text-ink">
              {formatMonthTitle(month, year)}
            </h2>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-7 items-center gap-1.5 text-[12px] leading-[15px] font-medium text-ink-soft transition-colors hover:text-ink"
            >
              <ChevronLeft aria-hidden size={14} strokeWidth={1.8} />
              Все месяцы
            </button>
          </div>
          <p className="mt-[3px] text-[11px] leading-[13px] text-muted">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 pt-0.5">
          <button
            type="button"
            onClick={onToday}
            className="h-7 px-1 text-[10.5px] leading-[14px] font-medium text-muted transition-colors hover:text-ink"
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

      <div className="mt-[23px] grid shrink-0 grid-cols-7 gap-x-[6px]">
        {WEEKDAYS_SHORT.map((weekday) => (
          <span
            key={weekday}
            className="text-center text-[10px] leading-[13px] font-bold tracking-[0.06em] text-faint"
          >
            {weekday}
          </span>
        ))}
      </div>

      <div className="mt-[9px] grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-[6px]">
        {grid.map((cell) => {
          const exception = exceptions.get(cell.date);
          const type = getEffectiveDayType(cell.date, exception);
          const isSelected = cell.date === selectedDate && cell.inMonth;
          const label = getCellLabel(type);
          const showDot = type === "shortened";

          let cellClass =
            "relative flex h-full w-full flex-col items-start rounded-[10px] border text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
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
              aria-label={`${formatFullDate(cell.date)}, ${
                cell.inMonth ? label : "другой месяц"
              }`}
              aria-pressed={isSelected}
              title={exception?.holiday?.title ?? undefined}
              onClick={() => onSelectDate(cell.date)}
              className={cellClass}
            >
              <span
                className={cn(
                  "pt-[8px] pl-[10px]",
                  isSelected
                    ? "text-[16px] leading-[19px] font-bold text-onDark"
                    : !cell.inMonth
                      ? "text-[14px] leading-[17px] font-semibold text-disabled"
                      : type === "day_off"
                        ? "text-[14px] leading-[17px] font-semibold text-muted"
                        : "text-[14px] leading-[17px] font-semibold text-ink",
                )}
              >
                {Number(cell.date.slice(8, 10))}
              </span>

              {showDot ? (
                <span
                  aria-hidden
                  className="absolute bottom-[46px] left-[10px] h-[6px] w-[6px] rounded-full bg-accent"
                />
              ) : null}

              {cell.inMonth ? (
                <>
                  {isSelected ? (
                    <span
                      aria-hidden
                      className="absolute bottom-[29px] left-[10px] h-[3px] w-5 rounded-[2px] bg-accent"
                    />
                  ) : null}

                  <span
                    className={cn(
                      "absolute bottom-[13px] left-[10px] text-[9.5px] leading-[11px] font-medium",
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

      <div className="mt-[22px] flex shrink-0 items-center gap-[10px]">
        {LEGEND_ITEMS.map((item) => (
          <div key={item.label} className="flex w-[150px] items-center gap-2">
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

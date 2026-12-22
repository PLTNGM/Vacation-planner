import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

import { MONTHS_GENITIVE, MONTHS_NOMINATIVE, WEEKDAYS_SHORT } from "@/features/calendar";
import type { CalendarDayResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";

type PeriodCalendarProps = {
  year: number;
  startDate: string;
  endDate: string;
  days: readonly CalendarDayResponse[];
  onRangeSelect: (startDate: string, endDate: string) => void;
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function dateIso(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

/** Компактный календарь выбора периода с подсветкой дней производственного календаря. */
export function PeriodCalendar({
  year,
  startDate,
  endDate,
  days,
  onRangeSelect,
}: PeriodCalendarProps) {
  const initialMonth = startDate.startsWith(`${year}-`)
    ? Number(startDate.slice(5, 7)) - 1
    : 0;
  const [monthIndex, setMonthIndex] = useState(() =>
    Number.isInteger(initialMonth) && initialMonth >= 0 && initialMonth <= 11 ? initialMonth : 0,
  );

  const daysByDate = useMemo(() => {
    const map = new Map<string, CalendarDayResponse>();
    for (const day of days) map.set(day.day_date, day);
    return map;
  }, [days]);

  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const firstWeekday = (new Date(Date.UTC(year, monthIndex, 1)).getUTCDay() + 6) % 7;

  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => dateIso(year, monthIndex, index + 1)),
  ];

  const handleSelect = (date: string) => {
    if (!startDate || (startDate && endDate)) {
      onRangeSelect(date, "");
      return;
    }
    if (date < startDate) {
      onRangeSelect(date, startDate);
    } else {
      onRangeSelect(startDate, date);
    }
  };

  return (
    <div
      aria-label="Календарь выбора периода"
      className="rounded-[10px] border border-line-soft bg-surface p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Предыдущий месяц"
          disabled={monthIndex <= 0}
          onClick={() => setMonthIndex((current) => Math.max(0, current - 1))}
          className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-line text-ink-soft disabled:opacity-40"
        >
          <ChevronLeft aria-hidden size={14} strokeWidth={1.8} />
        </button>
        <p className="text-[12px] leading-[15px] font-semibold text-ink">
          {MONTHS_NOMINATIVE[monthIndex]} {year}
        </p>
        <button
          type="button"
          aria-label="Следующий месяц"
          disabled={monthIndex >= 11}
          onClick={() => setMonthIndex((current) => Math.min(11, current + 1))}
          className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-line text-ink-soft disabled:opacity-40"
        >
          <ChevronRight aria-hidden size={14} strokeWidth={1.8} />
        </button>
      </div>

      <div className="mt-2 grid grid-cols-7 gap-1 text-center text-[9.5px] font-bold text-faint">
        {WEEKDAYS_SHORT.map((weekday) => (
          <span key={weekday}>{weekday}</span>
        ))}
      </div>

      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((date, index) => {
          if (!date) {
            return <span key={`empty-${index}`} className="h-8" />;
          }
          const dayNumber = Number(date.slice(8, 10));
          const calendarDay = daysByDate.get(date);
          const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
          const effectiveType =
            calendarDay?.day_type ??
            (weekday >= 5 ? ("day_off" as const) : ("working" as const));
          const isEndpoint = date === startDate || date === endDate;
          const inRange =
            Boolean(startDate && endDate) && date > startDate && date < endDate;
          const typeClass =
            effectiveType === "holiday"
              ? "bg-accent-soft text-ink"
              : effectiveType === "shortened"
                ? "bg-[#FFF3D6] text-[#8A6D00]"
                : effectiveType === "working_day"
                  ? "bg-accent-hover text-ink"
                  : effectiveType === "day_off"
                    ? "bg-surface-muted text-muted"
                    : "bg-surface text-ink";
          const typeLabel =
            effectiveType === "holiday"
              ? "Праздник"
              : effectiveType === "shortened"
                ? "Сокращённый день"
                : effectiveType === "working_day"
                  ? "Рабочий выходной"
                  : effectiveType === "day_off"
                    ? "Выходной"
                    : "Рабочий день";
          return (
            <button
              key={date}
              type="button"
              aria-label={`${dayNumber} ${MONTHS_GENITIVE[monthIndex]} ${year} — ${typeLabel}`}
              aria-pressed={isEndpoint || inRange}
              onClick={() => handleSelect(date)}
              className={cn(
                "flex h-8 items-center justify-center rounded-[7px] text-[11px] leading-[13px] font-semibold transition-colors",
                isEndpoint
                  ? "bg-ink text-onDark"
                  : inRange
                    ? "bg-accent-soft text-ink ring-1 ring-accent-border"
                    : typeClass,
              )}
            >
              {dayNumber}
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px] leading-[12px] text-muted">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-accent-soft" />
          Праздник
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-surface-muted" />
          Выходной / перенос
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-[#FFF3D6]" />
          Сокращённый
        </span>
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2.5 rounded-[3px] bg-accent-hover" />
          Рабочий выходной
        </span>
      </div>
    </div>
  );
}

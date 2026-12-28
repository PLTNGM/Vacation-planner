import { Check } from "lucide-react";

import type { CalendarDayResponse, CalendarDayType } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateShort } from "@/shared/lib/date";

import {
  DAY_TYPE_BADGE_CLASSES,
  DAY_TYPE_LABELS,
  DAY_TYPE_WIDTH_CLASSES,
} from "../model/calendarDays";

const EXCEPTIONS_GRID_COLUMNS =
  "sm:grid-cols-[minmax(0,1.05fr)_minmax(0,1.15fr)_minmax(0,2fr)_minmax(0,1.25fr)_minmax(0,1.35fr)] sm:gap-x-4";

const EXCEPTIONS_HEADERS = ["Дата", "Тип", "Праздник", "Источник", "Статус"] as const;

type TypeBadgeProps = {
  type: CalendarDayType;
  className?: string;
};

export function DayTypeBadge({ type, className }: TypeBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center justify-center whitespace-nowrap rounded-[11px] text-[10.5px] font-semibold leading-[13px]",
        DAY_TYPE_BADGE_CLASSES[type],
        DAY_TYPE_WIDTH_CLASSES[type],
        className,
      )}
    >
      {DAY_TYPE_LABELS[type]}
    </span>
  );
}

type ExceptionRowProps = {
  day: CalendarDayResponse;
  onSelect?: (day: CalendarDayResponse) => void;
};

export function ExceptionRow({ day, onSelect }: ExceptionRowProps) {
  const content = (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:contents">
        <span className="text-[12.5px] font-semibold leading-[15px] text-ink sm:col-start-1">
          {formatDateShort(day.day_date)}
        </span>
        <span className="sm:col-start-2">
          <DayTypeBadge type={day.day_type} />
        </span>
      </div>
      <span className="min-w-0 break-words text-[12.5px] leading-[15px] text-ink-soft sm:col-start-3 sm:truncate sm:pr-3">
        {day.title ?? "—"}
      </span>
      <div className="flex w-full items-center justify-between gap-3 sm:contents">
        <span className="sm:col-start-4">
          <span className="inline-flex h-5 w-[88px] items-center justify-center rounded-[10px] bg-surface-muted text-[10px] font-medium leading-[13px] text-muted">
            {day.source}
          </span>
        </span>
        <span className="inline-flex items-center gap-2 sm:col-start-5">
          <Check aria-hidden size={13} strokeWidth={2} className="text-ink" />
          <span className="text-[10.5px] font-medium leading-[13px] text-ink-soft">
            Подтверждён
          </span>
        </span>
      </div>
    </>
  );

  const rowClassName = cn(
    "flex w-full flex-col gap-2 border-b border-line-soft py-3 text-left sm:grid sm:h-11 sm:items-center sm:gap-x-4 sm:gap-y-0 sm:px-0 sm:py-0",
    EXCEPTIONS_GRID_COLUMNS,
  );

  if (onSelect) {
    return (
      <button
        type="button"
        onClick={() => onSelect(day)}
        className={cn(rowClassName, "transition-colors hover:bg-surface-soft")}
      >
        {content}
      </button>
    );
  }

  return <div className={rowClassName}>{content}</div>;
}

type ExceptionsTableProps = {
  days: readonly CalendarDayResponse[];
  onSelectDay?: (day: CalendarDayResponse) => void;
  emptyMessage?: string;
};

/** Таблица дней-исключений: шапка 5 колонок и строки 44 px (A6 / «Все дни года»). */
export function ExceptionsTable({
  days,
  onSelectDay,
  emptyMessage = "Дней-исключений пока нет — год идёт по базовой пятидневке",
}: ExceptionsTableProps) {
  return (
    <div className="min-w-0">
      <div
        className={cn(
          "hidden h-[26px] items-start text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.06em] text-faint sm:grid",
          EXCEPTIONS_GRID_COLUMNS,
        )}
      >
        {EXCEPTIONS_HEADERS.map((header) => (
          <span key={header}>{header}</span>
        ))}
      </div>

      {days.length === 0 ? (
        <p className="py-10 text-center text-[12.5px] text-muted">{emptyMessage}</p>
      ) : (
        <div>
          {days.map((day) => (
            <ExceptionRow key={day.day_date} day={day} onSelect={onSelectDay} />
          ))}
        </div>
      )}
    </div>
  );
}

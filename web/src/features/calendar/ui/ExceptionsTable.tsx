import { Check } from "lucide-react";

import type { CalendarDayResponse, CalendarDayType } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatDateShort } from "@/shared/lib/date";

import { DAY_TYPE_BADGE_CLASSES, DAY_TYPE_LABELS, DAY_TYPE_WIDTH_CLASSES } from "../model/calendarDays";

const EXCEPTIONS_GRID_COLUMNS =
  "grid-cols-[minmax(0,1.05fr)_minmax(0,1.15fr)_minmax(0,2fr)_minmax(0,1.25fr)_minmax(0,1.35fr)] gap-x-4";

const EXCEPTIONS_HEADERS = ["Дата", "Тип", "Праздник", "Источник", "Статус"] as const;

type TypeBadgeProps = {
  type: CalendarDayType;
  className?: string;
};

export function DayTypeBadge({ type, className }: TypeBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center justify-center rounded-[11px] text-[10.5px] leading-[13px] font-semibold whitespace-nowrap",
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
      <span className="text-[12.5px] leading-[15px] font-semibold text-ink">
        {formatDateShort(day.day_date)}
      </span>
      <span>
        <DayTypeBadge type={day.day_type} />
      </span>
      <span className="truncate pr-3 text-[12.5px] leading-[15px] text-ink-soft">
        {day.title ?? "—"}
      </span>
      <span>
        <span className="inline-flex h-5 w-[88px] items-center justify-center rounded-[10px] bg-surface-muted text-[10px] leading-[13px] font-medium text-muted">
          {day.source}
        </span>
      </span>
      <span className="inline-flex items-center gap-2">
        <Check aria-hidden size={13} strokeWidth={2} className="text-ink" />
        <span className="text-[10.5px] leading-[13px] font-medium text-ink-soft">
          Подтверждён
        </span>
      </span>
    </>
  );

  const rowClassName = cn(
    "grid h-11 w-full items-center border-b border-line-soft px-0 text-left",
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
          "grid h-[26px] items-start text-[9.5px] leading-[11px] font-bold tracking-[0.06em] text-faint uppercase",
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

import { Plus } from "lucide-react";

import type { CalendarDayResponse } from "@/shared/api/types";

import {
  formatDays,
  getMonthSummaries,
  getYearSummary,
  sortDaysByDate,
} from "../model/calendarDays";
import { ExceptionsTable } from "./ExceptionsTable";

const CARD_DAYS_LIMIT = 6;

type CalendarCardProps = {
  year: number;
  days: readonly CalendarDayResponse[];
  canEdit: boolean;
  onOpenMonth: (month: number) => void;
  onOpenAllDays: () => void;
  onAddException: () => void;
};

/** A6 · карточка производственного календаря: сводка, исключения и месяцы. */
export function CalendarCard({
  year,
  days,
  canEdit,
  onOpenMonth,
  onOpenAllDays,
  onAddException,
}: CalendarCardProps) {
  const summary = getYearSummary(year, days);
  const months = getMonthSummaries(year, days);
  const sortedDays = sortDaysByDate(days);
  const visibleDays = sortedDays.slice(0, CARD_DAYS_LIMIT);

  const stats = [
    { value: summary.totalDays, label: "дней в году" },
    { value: summary.workingDays, label: "рабочих" },
    { value: summary.offDays, label: "выходных" },
    { value: summary.holidaysCount, label: "праздников" },
  ];

  return (
    <section
      aria-label={`Производственный календарь ${year}`}
      className="flex w-full flex-col rounded-card border border-line bg-surface px-4 pb-4 pt-4 xl:h-full xl:min-h-0 xl:overflow-y-auto xl:px-6 xl:pb-5 xl:pt-5"
    >
      <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex h-[72px] flex-col rounded-[12px] bg-surface-soft px-3 pt-[10px] sm:px-[14px]"
          >
            <span className="text-[24px] font-bold leading-[29px] text-ink">{stat.value}</span>
            <span className="mt-[7px] text-[10px] leading-[12px] text-muted">{stat.label}</span>
          </div>
        ))}
      </div>

      <div className="mt-3 flex shrink-0 flex-wrap items-center justify-between gap-2 sm:h-[30px] sm:flex-nowrap sm:gap-3">
        <h2 className="text-[16px] font-bold leading-[19px] text-ink">Дни-исключения</h2>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={onOpenAllDays}
            className="text-[10.5px] font-medium leading-[13px] text-muted transition-colors hover:text-ink"
          >
            Все дни года
          </button>

          {canEdit ? (
            <button
              type="button"
              onClick={onAddException}
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-[10px] border border-line bg-surface text-[12px] font-semibold leading-[15px] text-ink transition-colors hover:bg-surface-soft sm:h-[30px] sm:w-[184px]"
            >
              <Plus aria-hidden size={12} strokeWidth={1.6} />
              Добавить исключение
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-4 min-h-0 shrink-0">
        <ExceptionsTable days={visibleDays} />
      </div>

      <div className="mt-auto shrink-0 border-t border-line pt-5">
        <h3 className="text-[14px] font-bold leading-[17px] text-ink">Календарь по месяцам</h3>
        <p className="mt-1 text-[10.5px] leading-[13px] text-faint">
          {canEdit
            ? "Выберите месяц, чтобы изменить дни-исключения"
            : "Выберите месяц, чтобы посмотреть календарь"}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3 xl:grid-cols-4 xl:gap-x-[14px] xl:gap-y-3">
          {months.map((month) => (
            <button
              key={month.month}
              type="button"
              onClick={() => onOpenMonth(month.month)}
              aria-label={`${month.title} ${year}: ${formatDays(month.days)}, ${month.work} рабочих, ${month.off} выходных`}
              className="h-[100px] rounded-[10px] bg-surface-soft px-3 py-3 text-left transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-[14px] [@media(max-height:1050px)]:h-[86px]"
            >
              <span className="block text-[12px] font-semibold leading-[15px] text-ink">
                {month.title}
              </span>
              <span className="mt-[5px] block text-[10px] leading-[12px] text-muted">
                {formatDays(month.days)}
              </span>
              <span className="mt-[10px] block h-[6px] w-full overflow-hidden rounded-[3px] bg-line-muted">
                <span
                  className="block h-full rounded-[3px] bg-ink"
                  style={{ width: `${month.fill}px` }}
                />
              </span>
              <span className="mt-[8px] block text-[10px] leading-[12px] text-faint">
                {month.work} раб. · {month.off} вых.
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

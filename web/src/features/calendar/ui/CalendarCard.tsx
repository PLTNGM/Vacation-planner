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
      className="flex h-full min-h-0 w-full flex-col overflow-y-auto rounded-card border border-line bg-surface px-6 pt-5 pb-5"
    >
      <div className="grid shrink-0 grid-cols-4 gap-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex h-[72px] flex-col rounded-[12px] bg-surface-soft px-[14px] pt-[10px]"
          >
            <span className="text-[24px] leading-[29px] font-bold text-ink">
              {stat.value}
            </span>
            <span className="mt-[7px] text-[10px] leading-[12px] text-muted">
              {stat.label}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-3 flex h-[30px] shrink-0 items-center justify-between gap-3">
        <h2 className="text-[16px] leading-[19px] font-bold text-ink">Дни-исключения</h2>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenAllDays}
            className="text-[10.5px] leading-[13px] font-medium text-muted transition-colors hover:text-ink"
          >
            Все дни года
          </button>

          {canEdit ? (
            <button
              type="button"
              onClick={onAddException}
              className="inline-flex h-[30px] w-[184px] items-center justify-center gap-2 rounded-[10px] border border-line bg-surface text-[12px] leading-[15px] font-semibold text-ink transition-colors hover:bg-surface-soft"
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
        <h3 className="text-[14px] leading-[17px] font-bold text-ink">
          Календарь по месяцам
        </h3>
        <p className="mt-1 text-[10.5px] leading-[13px] text-faint">
          {canEdit
            ? "Выберите месяц, чтобы изменить дни-исключения"
            : "Выберите месяц, чтобы посмотреть календарь"}
        </p>

        <div className="mt-3 grid grid-cols-4 gap-x-[14px] gap-y-3">
          {months.map((month) => (
            <button
              key={month.month}
              type="button"
              onClick={() => onOpenMonth(month.month)}
              aria-label={`${month.title} ${year}: ${formatDays(month.days)}, ${month.work} рабочих, ${month.off} выходных`}
              className="h-[100px] rounded-[10px] bg-surface-soft px-[14px] py-3 text-left transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [@media(max-height:1050px)]:h-[86px]"
            >
              <span className="block text-[12px] leading-[15px] font-semibold text-ink">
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

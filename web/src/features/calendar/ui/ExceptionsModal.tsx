import type { CalendarDayResponse } from "@/shared/api/types";
import { Button, Modal } from "@/shared/ui";

import { formatDays, getYearSummary, sortDaysByDate } from "../model/calendarDays";
import { ExceptionsTable } from "./ExceptionsTable";

type ExceptionsModalProps = {
  open: boolean;
  year: number;
  days: readonly CalendarDayResponse[];
  onClose: () => void;
  onSelectDay?: (day: CalendarDayResponse) => void;
};

/** Модальное окно «Все дни года»: полный прокручиваемый список дней-исключений. */
export function ExceptionsModal({ open, year, days, onClose, onSelectDay }: ExceptionsModalProps) {
  const sortedDays = sortDaysByDate(days);
  const summary = getYearSummary(year, sortedDays);

  return (
    <Modal
      open={open}
      title="Все дни года"
      description={`Дни-исключения ${year} · ${summary.exceptionsCount} из ${formatDays(summary.totalDays)}`}
      onClose={onClose}
      className="max-w-[1060px]"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Закрыть
        </Button>
      }
    >
      <div className="py-2">
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          {[
            { value: summary.totalDays, label: "дней в году" },
            { value: summary.workingDays, label: "рабочих" },
            { value: summary.offDays, label: "выходных" },
            { value: summary.holidaysCount, label: "праздников" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="flex flex-col gap-0.5 rounded-[10px] bg-surface-soft px-3 py-2 sm:flex-row sm:items-baseline sm:gap-2"
            >
              <span className="text-[16px] font-bold leading-[20px] text-ink">{stat.value}</span>
              <span className="text-[10.5px] leading-[13px] text-muted">{stat.label}</span>
            </div>
          ))}
        </div>

        <ExceptionsTable days={sortedDays} onSelectDay={onSelectDay} />

        {onSelectDay && sortedDays.length > 0 ? (
          <p className="mt-3 text-[10px] leading-[12px] text-faint">
            Нажмите на строку, чтобы открыть день в режиме месяца.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

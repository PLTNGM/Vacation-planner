import { AlertTriangle, CalendarRange, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import type { CalendarDayResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { Button, Card } from "@/shared/ui";

import {
  formatEmployeePeriodRange,
  type DraftValidationError,
  type EmployeePeriodDraft,
  type PeriodConflictInfo,
} from "../model/vacations";
import { PeriodCalendar } from "./PeriodCalendar";

type PeriodEditorCardProps = {
  year: number;
  periods: readonly EmployeePeriodDraft[];
  onChange: (periods: EmployeePeriodDraft[]) => void;
  calendarDays: readonly CalendarDayResponse[];
  calendarLoaded: boolean;
  totalCalendarDays: number | null;
  totalVacationDays: number | null;
  totalExcludedHolidays: number | null;
  isCalculating: boolean;
  calculationError: string | null;
  errors: readonly DraftValidationError[];
  warnings: readonly string[];
  revisionPeriodIds: ReadonlySet<string>;
  conflicts: Record<string, PeriodConflictInfo>;
  maxPeriods?: number | null;
  otherPeriodsCount?: number;
  disabled?: boolean;
};

let periodSequence = 0;

function createPeriodId(): string {
  periodSequence += 1;
  return `period-${Date.now()}-${periodSequence}`;
}

/** C2/C4 · редактор периодов заявки с календарём, расчётом и конфликтами. */
export function PeriodEditorCard({
  year,
  periods,
  onChange,
  calendarDays,
  calendarLoaded,
  totalCalendarDays,
  totalVacationDays,
  totalExcludedHolidays,
  isCalculating,
  calculationError,
  errors,
  warnings,
  revisionPeriodIds,
  conflicts,
  maxPeriods = null,
  otherPeriodsCount = 0,
  disabled = false,
}: PeriodEditorCardProps) {
  const [activePeriodId, setActivePeriodId] = useState<string | null>(null);
  const limitReached =
    maxPeriods !== null && periods.length + otherPeriodsCount >= maxPeriods;
  const activePeriod =
    periods.find((period) => period.id === activePeriodId) ?? periods[0] ?? null;

  const updatePeriod = (periodId: string, patch: Partial<EmployeePeriodDraft>) => {
    onChange(
      periods.map((period) =>
        period.id === periodId
          ? {
              ...period,
              ...patch,
              calendarDays: undefined,
              vacationDays: undefined,
              excludedHolidays: undefined,
            }
          : period,
      ),
    );
  };

  const addPeriod = () => {
    const id = createPeriodId();
    onChange([...periods, { id, startDate: "", endDate: "" }]);
    setActivePeriodId(id);
  };

  const removePeriod = (periodId: string) => {
    onChange(periods.filter((period) => period.id !== periodId));
    if (activePeriodId === periodId) setActivePeriodId(null);
  };

  return (
    <Card
      title="Периоды отпуска"
      subtitle={`Год кампании: ${year} · добавьте один или несколько периодов${
        maxPeriods !== null ? ` (максимум ${maxPeriods})` : ""
      }`}
      count={periods.length}
      actions={
        !disabled ? (
          <Button
            variant="secondary"
            onClick={addPeriod}
            disabled={limitReached}
            title={
              limitReached
                ? `Достигнут лимит периодов кампании: ${maxPeriods}`
                : undefined
            }
            className="h-9 px-3 text-[11.5px] font-semibold"
          >
            <Plus aria-hidden size={14} strokeWidth={1.8} />
            Добавить период
          </Button>
        ) : null
      }
      bodyClassName="flex flex-col gap-3 py-4"
    >
      {limitReached ? (
        <p className="rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11px] leading-[15px] text-muted">
          Достигнут лимит периодов кампании — {maxPeriods}. Удалите период, чтобы добавить новый.
        </p>
      ) : null}
      {periods.length === 0 ? (
        <div className="rounded-[10px] border border-dashed border-line px-4 py-6 text-center">
          <p className="text-[12px] leading-[15px] font-semibold text-ink">
            Периоды пока не добавлены
          </p>
          <p className="mt-1 text-[11px] leading-[15px] text-muted">
            Нажмите «Добавить период» и выберите даты начала и окончания в календаре.
          </p>
        </div>
      ) : (
        <>
          {!calendarLoaded ? (
            <p className="rounded-[8px] border border-[#F4D58D] bg-[#FFF8E5] px-3 py-2 text-[11px] leading-[15px] text-[#7A5B00]">
              Производственный календарь на {year} год не загружен — расчёт предварительный.
            </p>
          ) : null}

          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <ul className="space-y-2" aria-label="Периоды заявки">
              {periods.map((period, index) => {
                const conflict = conflicts[period.id];
                const needsRevision = revisionPeriodIds.has(period.id);
                const rowHasConflict = Boolean(conflict?.hasBlocking);
                const isActive = activePeriod?.id === period.id;
                return (
                  <li
                    key={period.id}
                    className={cn(
                      "rounded-[10px] border px-3 py-2.5 transition-colors",
                      rowHasConflict
                        ? "border-danger-border bg-danger-soft/50"
                        : needsRevision
                          ? "border-[#E3B341] bg-[#FFF8E5]"
                          : isActive
                            ? "border-accent bg-accent-soft/30"
                            : "border-line-soft bg-surface",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActivePeriodId(period.id)}
                        className="text-left text-[11.5px] leading-[15px] font-semibold text-ink"
                      >
                        Период {index + 1}
                        {needsRevision ? (
                          <span className="ml-2 rounded-[8px] bg-[#FFF3D6] px-1.5 py-0.5 text-[9px] font-semibold text-[#8A6D00]">
                            Нужно изменить
                          </span>
                        ) : null}
                      </button>
                      {!disabled ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActivePeriodId(period.id)}
                            className="inline-flex h-7 items-center rounded-[7px] border border-line bg-surface px-2 text-[10.5px] font-semibold text-ink-soft hover:bg-surface-soft"
                          >
                            Изменить период
                          </button>
                          <button
                            type="button"
                            aria-label={`Удалить период ${index + 1}`}
                            onClick={() => removePeriod(period.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] border border-line bg-surface text-danger hover:bg-danger-soft"
                          >
                            <Trash2 aria-hidden size={13} strokeWidth={1.7} />
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] leading-[12px] font-semibold text-muted">
                          Начало периода
                        </span>
                        <input
                          type="date"
                          aria-label={`Начало периода ${index + 1}`}
                          value={period.startDate}
                          disabled={disabled}
                          min={`${year}-01-01`}
                          max={`${year}-12-31`}
                          onChange={(event) =>
                            updatePeriod(period.id, { startDate: event.target.value })
                          }
                          className="h-8 rounded-[8px] border border-line bg-surface px-2.5 text-[11.5px] text-ink focus:border-accent focus:outline-none disabled:bg-surface-soft"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[10px] leading-[12px] font-semibold text-muted">
                          Окончание периода
                        </span>
                        <input
                          type="date"
                          aria-label={`Окончание периода ${index + 1}`}
                          value={period.endDate}
                          disabled={disabled}
                          min={`${year}-01-01`}
                          max={`${year}-12-31`}
                          onChange={(event) =>
                            updatePeriod(period.id, { endDate: event.target.value })
                          }
                          className="h-8 rounded-[8px] border border-line bg-surface px-2.5 text-[11.5px] text-ink focus:border-accent focus:outline-none disabled:bg-surface-soft"
                        />
                      </label>
                    </div>

                    <p className="mt-2 text-[10.5px] leading-[13px] text-muted">
                      {formatEmployeePeriodRange(period)}
                      {period.calendarDays != null
                        ? ` · ${period.calendarDays} календ. · ${period.vacationDays ?? 0} списыв. · праздников: ${period.excludedHolidays ?? 0}`
                        : period.startDate && period.endDate
                          ? " · расчёт..."
                          : ""}
                    </p>

                    {conflict?.messages.length ? (
                      <ul className="mt-1.5 space-y-1 text-[10.5px] leading-[14px] text-danger">
                        {conflict.messages.map((message) => (
                          <li key={message} className="flex items-start gap-1.5">
                            <AlertTriangle
                              aria-hidden
                              size={12}
                              strokeWidth={1.7}
                              className="mt-0.5 shrink-0"
                            />
                            {message}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>

            {activePeriod && !disabled ? (
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-[10.5px] leading-[13px] text-muted">
                  <CalendarRange aria-hidden size={13} strokeWidth={1.7} />
                  Выберите дату начала и окончания для периода{" "}
                  {periods.findIndex((period) => period.id === activePeriod.id) + 1}
                </p>
                <PeriodCalendar
                  key={`${activePeriod.id}-${activePeriod.startDate.slice(0, 7)}`}
                  year={year}
                  startDate={activePeriod.startDate}
                  endDate={activePeriod.endDate}
                  days={calendarDays}
                  onRangeSelect={(startDate, endDate) =>
                    updatePeriod(activePeriod.id, { startDate, endDate })
                  }
                />
              </div>
            ) : null}
          </div>
        </>
      )}

      <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Итоговый расчёт">
        <div className="rounded-[8px] bg-surface-soft px-3 py-2 text-[11px] leading-[14px]">
          <span className="block text-[10px] text-faint">Календарных дней</span>
          <strong className="font-semibold text-ink">
            {isCalculating ? "…" : (totalCalendarDays ?? "—")}
          </strong>
        </div>
        <div className="rounded-[8px] bg-surface-soft px-3 py-2 text-[11px] leading-[14px]">
          <span className="block text-[10px] text-faint">Списываемых дней</span>
          <strong className="font-semibold text-ink">
            {isCalculating ? "…" : (totalVacationDays ?? "—")}
          </strong>
        </div>
        <div className="rounded-[8px] bg-surface-soft px-3 py-2 text-[11px] leading-[14px]">
          <span className="block text-[10px] text-faint">Исключено праздников</span>
          <strong className="font-semibold text-ink">
            {isCalculating ? "…" : (totalExcludedHolidays ?? "—")}
          </strong>
        </div>
      </div>

      {calculationError ? (
        <p role="alert" className="rounded-[8px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger">
          Не удалось рассчитать периоды: {calculationError}
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <ul className="space-y-1 rounded-[8px] border border-[#F4D58D] bg-[#FFF8E5] px-3 py-2 text-[11px] leading-[15px] text-[#7A5B00]">
          {warnings.map((warning) => (
            <li key={warning} className="flex items-start gap-1.5">
              <AlertTriangle aria-hidden size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
              {warning}
            </li>
          ))}
        </ul>
      ) : null}

      {errors.length > 0 ? (
        <div role="alert" className="rounded-[8px] border border-danger-border bg-danger-soft px-3 py-2">
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-danger uppercase">
            Проверьте заявку
          </p>
          <ul className="mt-1 space-y-1 text-[11px] leading-[15px] text-danger">
            {errors.map((error) => (
              <li key={`${error.code}-${error.message}`}>{error.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}

import { AlertTriangle, Info } from "lucide-react";

import { Button, Modal } from "@/shared/ui";

import {
  EMPLOYEE_SUBMIT_CONTRACT_NOTE,
  formatEmployeePeriodLabel,
  type DraftValidationError,
} from "../model/vacations";
import type { EmployeePeriodDraft } from "../model/employee-store";

type SubmitRequestModalProps = {
  open: boolean;
  employeeName: string;
  periods: readonly EmployeePeriodDraft[];
  totalVacationDays: number;
  totalCalendarDays: number;
  managerName: string | null;
  errors: readonly DraftValidationError[];
  warnings: readonly string[];
  isRevision: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

/** Подтверждение отправки заявки руководителю (C3/C4). */
export function SubmitRequestModal({
  open,
  employeeName,
  periods,
  totalVacationDays,
  totalCalendarDays,
  managerName,
  errors,
  warnings,
  isRevision,
  isSubmitting,
  onClose,
  onConfirm,
}: SubmitRequestModalProps) {
  const hasErrors = errors.length > 0;
  return (
    <Modal
      open={open}
      title={isRevision ? "Отправить заявку повторно" : "Отправить руководителю"}
      description={`${employeeName} · периодов: ${periods.length}`}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      className="max-w-[600px]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Отмена
          </Button>
          <Button onClick={onConfirm} disabled={hasErrors || isSubmitting}>
            {isSubmitting
              ? "Отправка..."
              : isRevision
                ? "Отправить повторно"
                : "Отправить руководителю"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        <div>
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Периоды заявки
          </p>
          <ul className="mt-1.5 space-y-1.5">
            {periods.map((period) => (
              <li
                key={period.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11.5px] leading-[15px]"
              >
                <span className="font-semibold text-ink">
                  {formatEmployeePeriodLabel(period)}
                </span>
                <span className="text-muted">
                  {period.calendarDays ?? 0} календ. · {period.vacationDays ?? 0} списыв.
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11.5px] leading-[15px]">
          <div className="rounded-[8px] bg-surface-soft px-3 py-2">
            <span className="block text-[10px] text-faint">Календарных дней</span>
            <strong className="font-semibold text-ink">{totalCalendarDays}</strong>
          </div>
          <div className="rounded-[8px] bg-surface-soft px-3 py-2">
            <span className="block text-[10px] text-faint">Списываемых дней</span>
            <strong className="font-semibold text-ink">{totalVacationDays}</strong>
          </div>
        </div>

        <p className="text-[11.5px] leading-[15px] text-muted">
          Руководитель:{" "}
          <strong className="font-semibold text-ink">
            {managerName ?? "не назначен — уточните у администратора"}
          </strong>
        </p>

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

        {hasErrors ? (
          <div role="alert" className="rounded-[8px] border border-danger-border bg-danger-soft px-3 py-2">
            <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-danger uppercase">
              Исправьте ошибки перед отправкой
            </p>
            <ul className="mt-1 space-y-1 text-[11px] leading-[15px] text-danger">
              {errors.map((error) => (
                <li key={`${error.code}-${error.message}`}>{error.message}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="flex items-start gap-1.5 text-[10.5px] leading-[14px] text-faint">
          <Info aria-hidden size={12} strokeWidth={1.7} className="mt-0.5 shrink-0" />
          {EMPLOYEE_SUBMIT_CONTRACT_NOTE}
        </p>
      </div>
    </Modal>
  );
}

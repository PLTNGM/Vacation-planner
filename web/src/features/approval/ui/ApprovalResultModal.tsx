import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

import { Button, Modal } from "@/shared/ui";

import type { ApprovalRunReport } from "../model/approval";

export type ApprovalResultModalProps = {
  open: boolean;
  report: ApprovalRunReport | null;
  isLoading: boolean;
  onForceApprove: () => void;
  onClose: () => void;
};

/** Итог согласования: успешные заявки, ошибки и предложение force=true для 409-коллизий (R4). */
export function ApprovalResultModal({
  open,
  report,
  isLoading,
  onForceApprove,
  onClose,
}: ApprovalResultModalProps) {
  if (!open || !report) return null;

  const forceable = report.failed.filter((failure) => failure.canForce);
  const blocked = report.failed.filter((failure) => !failure.canForce);
  const hasFailures = report.failed.length > 0;

  return (
    <Modal
      open={open}
      title={hasFailures ? "Согласование завершено с замечаниями" : "Заявки согласованы"}
      description={`Согласовано: ${report.approved.length} · не удалось: ${report.failed.length}`}
      onClose={() => {
        if (!isLoading) onClose();
      }}
      className="max-w-[600px]"
      footer={
        <Button variant="secondary" onClick={onClose} disabled={isLoading}>
          Закрыть
        </Button>
      }
    >
      <div className="space-y-3 pb-2">
        {report.approved.length > 0 ? (
          <section aria-label="Согласованные заявки">
            <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              Согласовано
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {report.approved.map((entry) => (
                <li
                  key={entry.requestId}
                  className="flex items-start gap-2 rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11.5px] leading-[15px] text-ink"
                >
                  <CheckCircle2
                    aria-hidden
                    size={14}
                    strokeWidth={1.7}
                    className="mt-0.5 shrink-0 text-ink"
                  />
                  <span>
                    <span className="font-semibold">{entry.employeeName}</span>
                    {" · "}
                    {entry.periodLabel}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {forceable.length > 0 ? (
          <section aria-label="Коллизии, требующие подтверждения">
            <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              Подтверждённые коллизии (409)
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {forceable.map((failure) => (
                <li
                  key={failure.requestId}
                  className="rounded-[8px] border border-[#F4D58D] bg-[#FFF8E5] px-3 py-2 text-[11px] leading-[15px] text-[#7A5B00]"
                >
                  <p className="flex items-start gap-1.5 font-semibold">
                    <AlertTriangle
                      aria-hidden
                      size={13}
                      strokeWidth={1.7}
                      className="mt-0.5 shrink-0"
                    />
                    {failure.employeeName} · {failure.periodLabel}
                  </p>
                  <p className="mt-0.5">{failure.message}</p>
                </li>
              ))}
            </ul>
            <Button className="mt-2" size="sm" onClick={onForceApprove} disabled={isLoading}>
              {isLoading
                ? "Согласование..."
                : `Согласовать с коллизией (${forceable.length})`}
            </Button>
            <p className="mt-1.5 text-[10.5px] leading-[14px] text-faint">
              Запрос уйдёт с force=true и комментарием об обосновании. Действие фиксируется в
              истории как «Согласовано с обоснованием».
            </p>
          </section>
        ) : null}

        {blocked.length > 0 ? (
          <section aria-label="Заявки с ошибками согласования">
            <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              Не удалось согласовать
            </p>
            <ul className="mt-1.5 space-y-1.5">
              {blocked.map((failure) => (
                <li
                  key={failure.requestId}
                  className="rounded-[8px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger"
                >
                  <p className="flex items-start gap-1.5 font-semibold">
                    <XCircle aria-hidden size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
                    {failure.employeeName} · {failure.periodLabel}
                  </p>
                  <p className="mt-0.5">{failure.message}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="text-[10.5px] leading-[14px] text-faint">
          Уведомления сотрудникам о согласовании — демо-заглушка до появления backend-контракта
          workflow-уведомлений (#89).
        </p>
      </div>
    </Modal>
  );
}

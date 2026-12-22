import { AlertTriangle } from "lucide-react";

import { Button, Modal } from "@/shared/ui";

import { formatApprovalPeriod, type ApprovalRequestItem } from "../model/approval";

export type ApprovalConfirmModalProps = {
  open: boolean;
  items: ApprovalRequestItem[];
  isLoading: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Подтверждение согласования одной или нескольких заявок (R4). */
export function ApprovalConfirmModal({
  open,
  items,
  isLoading,
  onConfirm,
  onCancel,
}: ApprovalConfirmModalProps) {
  const collisionCount = items.filter((item) => item.hasConfirmedCollision).length;

  return (
    <Modal
      open={open}
      title="Подтвердить согласование"
      description={`Выбрано заявок: ${items.length}`}
      onClose={() => {
        if (!isLoading) onCancel();
      }}
      className="max-w-[560px]"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={isLoading}>
            Отмена
          </Button>
          <Button onClick={onConfirm} disabled={isLoading || items.length === 0}>
            {isLoading ? "Согласование..." : `Согласовать (${items.length})`}
          </Button>
        </>
      }
    >
      <div className="space-y-3 pb-2">
        <p className="text-[11.5px] leading-[16px] text-muted">
          Согласованные заявки перейдут в статус «Согласована», а периоды — в статус
          «Согласован». Сотрудники получат уведомления.
        </p>

        <ul className="space-y-1.5">
          {items.map((item) => {
            const employeeName = item.employee?.full_name ?? item.request.employee_full_name;
            return (
              <li
                key={item.request.id}
                className="rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11.5px] leading-[15px]"
              >
                <p className="font-semibold text-ink">{employeeName}</p>
                <p className="mt-0.5 text-muted">
                  {formatApprovalPeriod(item.request.start_date, item.request.end_date)} ·{" "}
                  {item.request.vacation_days} дн. отпуска
                  {item.groups.length > 0
                    ? ` · ${item.groups.map((group) => group.name).join(", ")}`
                    : ""}
                </p>
              </li>
            );
          })}
        </ul>

        {collisionCount > 0 ? (
          <p className="flex items-start gap-1.5 rounded-[8px] border border-[#F4D58D] bg-[#FFF8E5] px-3 py-2 text-[11px] leading-[15px] text-[#7A5B00]">
            <AlertTriangle aria-hidden size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
            У заявок с подтверждённой коллизией ({collisionCount}) API вернёт 409 — после
            подтверждения можно будет согласовать их принудительно с force=true.
          </p>
        ) : null}

        <p className="text-[10.5px] leading-[14px] text-faint">
          Уведомление сотруднику в текущей версии — демо-заглушка: реальная отправка появится после
          backend-контракта workflow-уведомлений.
        </p>
      </div>
    </Modal>
  );
}

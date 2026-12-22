import { AlertTriangle, Info } from "lucide-react";
import { useCallback, useContext, useId, useState } from "react";

import { AuthContext } from "@/app/providers/auth-context";
import {
  useCancelVacationRequestMutation,
  useReturnVacationRequestMutation,
} from "@/entities/vacation-request";
import {
  recordApprovalCancellation,
  recordReturnForRevision,
} from "@/features/manager-workflow";
import { isApiError } from "@/shared/api/errors";
import { Button, Modal } from "@/shared/ui";

import {
  CANCEL_APPROVAL_NOTIFICATION_STUB,
  composeRevisionComment,
  getRevisionReason,
  REVISION_FORM_LIMITS,
  REVISION_NOTIFICATION_STUB,
  REVISION_REASONS,
  validateReturnForRevision,
  type ReturnForRevisionMode,
  type ReturnForRevisionResult,
  type ReturnForRevisionTarget,
  type ReturnForRevisionValidation,
  type RevisionReasonCode,
} from "../model/revision";

export type ReturnForRevisionModalProps = {
  open: boolean;
  target: ReturnForRevisionTarget;
  mode: ReturnForRevisionMode;
  authorName?: string;
  onClose: () => void;
  onSubmitted?: (result: ReturnForRevisionResult) => void;
};

/**
 * R5 · «Вернуть на доработку» (а также «Отменить согласование» для администратора).
 * Вызывает реальные API POST /return и POST /cancel (#105); события истории
 * временно дублируются в mock-слое до появления audit/protocol (#106).
 */
export function ReturnForRevisionModal({
  open,
  target,
  mode,
  authorName,
  onClose,
  onSubmitted,
}: ReturnForRevisionModalProps) {
  const fieldId = useId();
  const auth = useContext(AuthContext);
  const resolvedAuthor = authorName ?? auth?.user?.name ?? undefined;

  const [reasonCode, setReasonCode] = useState<RevisionReasonCode | null>(
    mode === "cancel-approval" ? "other" : null,
  );
  const [comment, setComment] = useState("");
  const [selectedPeriodIds, setSelectedPeriodIds] = useState<string[]>(() =>
    target.periods.map((period) => period.id),
  );
  const [touched, setTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const returnMutation = useReturnVacationRequestMutation();
  const cancelMutation = useCancelVacationRequestMutation();
  const isSubmitting = returnMutation.isPending || cancelMutation.isPending;
  const isCancel = mode === "cancel-approval";
  const handleClose = useCallback(() => {
    if (!isSubmitting) onClose();
  }, [isSubmitting, onClose]);

  const selectedPeriods = target.periods.filter((period) =>
    selectedPeriodIds.includes(period.id),
  );

  const errors: ReturnForRevisionValidation = validateReturnForRevision({
    mode,
    reasonCode,
    comment,
    selectedPeriodIds,
  });

  const showErrors = touched ? errors : {};

  const togglePeriod = (periodId: string) => {
    setSelectedPeriodIds((current) =>
      current.includes(periodId)
        ? current.filter((id) => id !== periodId)
        : [...current, periodId],
    );
  };

  const handleSubmit = async () => {
    setTouched(true);
    if (Object.keys(errors).length > 0) return;
    setSubmitError(null);

    const reasonLabel = isCancel
      ? "Отмена согласования"
      : getRevisionReason(reasonCode ?? "other").label;
    const composedComment = composeRevisionComment({
      mode,
      reasonLabel,
      comment,
      periods: selectedPeriods,
    });

    try {
      if (isCancel) {
        await cancelMutation.mutateAsync({
          requestId: target.requestId,
          payload: { comment: composedComment },
        });
        recordApprovalCancellation({
          requestId: target.requestId,
          groupId: target.groupId,
          employeeName: target.employeeName,
          periodLabel: target.periodLabel,
          comment: composedComment,
          authorName: resolvedAuthor,
        });
      } else {
        const numericPeriodIds = selectedPeriods
          .map((period) => Number(period.id))
          .filter((id) => Number.isInteger(id) && id >= 1);
        if (numericPeriodIds.length !== selectedPeriods.length) {
          setSubmitError("Не удалось определить идентификаторы выбранных периодов.");
          return;
        }
        await returnMutation.mutateAsync({
          requestId: target.requestId,
          payload: {
            reason: reasonCode as RevisionReasonCode,
            period_ids: numericPeriodIds,
            comment: comment.trim() || null,
          },
        });
        recordReturnForRevision({
          requestId: target.requestId,
          groupId: target.groupId,
          reasonLabel,
          comment: comment.trim() || null,
          periodLabel: selectedPeriods.map((period) => period.label).join("; "),
          periods: selectedPeriods,
          authorName: resolvedAuthor,
        });
      }

      const result: ReturnForRevisionResult = {
        requestId: target.requestId,
        groupId: target.groupId,
        employeeId: target.employeeId,
        employeeName: target.employeeName,
        periodLabel: target.periodLabel,
        reasonCode: isCancel ? null : reasonCode,
        reasonLabel,
        comment: comment.trim(),
        periods: selectedPeriods,
        mode,
        composedComment,
        status: isCancel ? "cancelled" : "revision",
        notificationStub: isCancel
          ? CANCEL_APPROVAL_NOTIFICATION_STUB
          : REVISION_NOTIFICATION_STUB,
        createdAt: new Date().toISOString(),
      };
      onSubmitted?.(result);
      onClose();
    } catch (error) {
      setSubmitError(
        isApiError(error)
          ? error.message
          : "Не удалось сохранить решение. Проверьте соединение и попробуйте снова.",
      );
    }
  };

  return (
    <Modal
      open={open}
      title={isCancel ? "Отменить согласование" : "Вернуть заявку на доработку"}
      description={`${target.employeeName} · ${target.periodLabel}${
        target.groupName ? ` · ${target.groupName}` : ""
      }`}
      onClose={handleClose}
      className="max-w-[600px]"
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={isSubmitting}>
            Отмена
          </Button>
          <Button
            onClick={() => {
              void handleSubmit();
            }}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? "Отправка..."
              : isCancel
                ? "Отменить согласование"
                : "Отправить"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        <div className="rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3">
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Заявка
          </p>
          <p className="mt-1 text-[12px] leading-[16px] font-semibold text-ink">
            {target.employeeName}
          </p>
          <p className="mt-0.5 text-[11px] leading-[14px] text-muted">
            Период: {target.periodLabel}
          </p>
          {target.groupName ? (
            <p className="mt-0.5 text-[11px] leading-[14px] text-muted">
              Контрольная группа: {target.groupName}
            </p>
          ) : null}
        </div>

        {isCancel ? (
          <p className="flex items-start gap-1.5 rounded-[8px] border border-[#F4D58D] bg-[#FFF8E5] px-3 py-2 text-[11px] leading-[15px] text-[#7A5B00]">
            <AlertTriangle aria-hidden size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
            Согласованную заявку можно вернуть только через «Отменить согласование». Действие
            доступно администратору и требует обоснования.
          </p>
        ) : (
          <fieldset>
            <legend className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
              Причина возврата <span className="text-danger">*</span>
            </legend>
            <div className="mt-2 space-y-1.5">
              {REVISION_REASONS.map((reason) => {
                const radioId = `${fieldId}-reason-${reason.code}`;
                const checked = reasonCode === reason.code;
                return (
                  <label
                    key={reason.code}
                    htmlFor={radioId}
                    className={`flex cursor-pointer items-start gap-2 rounded-[8px] border px-2.5 py-2 text-[11.5px] leading-[15px] ${
                      checked
                        ? "border-accent bg-accent-soft/40"
                        : "border-line-soft bg-surface hover:border-line"
                    }`}
                  >
                    <input
                      id={radioId}
                      type="radio"
                      name={`${fieldId}-reason`}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--color-ink)]"
                      checked={checked}
                      onChange={() => setReasonCode(reason.code)}
                    />
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">{reason.label}</span>
                      <span className="mt-0.5 block text-[10.5px] leading-[13px] text-muted">
                        {reason.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {showErrors.reason ? (
              <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
                {showErrors.reason}
              </p>
            ) : null}
          </fieldset>
        )}

        <fieldset>
          <legend className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Периоды к изменению <span className="text-danger">*</span>
          </legend>
          {target.periods.length === 0 ? (
            <p className="mt-2 rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11.5px] text-muted">
              В заявке нет периодов для возврата.
            </p>
          ) : (
            <div className="mt-2 space-y-1.5">
              {target.periods.map((period) => (
                <label
                  key={period.id}
                  className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-line-soft px-2.5 py-2 text-[11.5px] text-ink"
                >
                  <input
                    type="checkbox"
                    aria-label={`Изменить период: ${period.label}`}
                    className="h-3.5 w-3.5 accent-[var(--color-ink)]"
                    checked={selectedPeriodIds.includes(period.id)}
                    onChange={() => togglePeriod(period.id)}
                  />
                  <span className="min-w-0 flex-1">{period.label}</span>
                </label>
              ))}
            </div>
          )}
          {showErrors.periods ? (
            <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
              {showErrors.periods}
            </p>
          ) : null}
        </fieldset>

        <div>
          <label
            htmlFor={`${fieldId}-comment`}
            className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase"
          >
            {isCancel ? "Обоснование отмены согласования" : "Комментарий"}
            {isCancel || reasonCode === "other" ? (
              <span className="text-danger"> *</span>
            ) : (
              <span className="normal-case tracking-normal text-faint"> (необязательно)</span>
            )}
          </label>
          <textarea
            id={`${fieldId}-comment`}
            rows={3}
            maxLength={REVISION_FORM_LIMITS.maxCommentLength}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder={
              isCancel
                ? "Укажите, почему согласование отменяется"
                : "Что именно нужно исправить сотруднику"
            }
            className="mt-1.5 w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2 text-[11.5px] leading-[16px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
          />
          {showErrors.comment ? (
            <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
              {showErrors.comment}
            </p>
          ) : null}
        </div>

        {submitError ? (
          <p
            role="alert"
            className="rounded-[8px] border border-danger-border bg-danger-soft px-3 py-2 text-[11px] leading-[15px] text-danger"
          >
            {submitError}
          </p>
        ) : null}

        <p className="flex items-start gap-1.5 text-[10.5px] leading-[14px] text-faint">
          <Info aria-hidden size={12} strokeWidth={1.7} className="mt-0.5 shrink-0" />
          {isCancel ? CANCEL_APPROVAL_NOTIFICATION_STUB : REVISION_NOTIFICATION_STUB}
        </p>
      </div>
    </Modal>
  );
}

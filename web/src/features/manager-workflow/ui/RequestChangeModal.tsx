import { useId, useMemo, useState } from "react";

import { useDispatchCollisionNotificationsMutation } from "@/entities/notification";
import {
  useCreateVacationRequestMessageMutation,
  useReturnVacationRequestMutation,
} from "@/entities/vacation-request";
import { isApiError } from "@/shared/api/errors";
import type {
  CollisionNotificationDispatchResponse,
  VacationRequestStatus,
} from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";
import { Button, Modal } from "@/shared/ui";

export type ChangeRequestRecipient = {
  employeeId: number;
  fullName: string;
  requestId?: number | null;
  requestStatus?: VacationRequestStatus | null;
  periodId?: number | null;
};

export type ChangeRequestModalMode = "change" | "message";

export type ChangeRequestTarget = {
  groupId: number;
  groupName: string;
  roleId?: number | null;
  roleName?: string | null;
  dateFrom: string;
  dateTo: string;
  recipients: ChangeRequestRecipient[];
  source: "vacation" | "collision";
};

type TemplateId = "move" | "substitute" | "custom";

const MAX_MESSAGE_LENGTH = 800;

const TEMPLATE_OPTIONS: { value: TemplateId; label: string }[] = [
  { value: "move", label: "Перенести отпуск из-за коллизии" },
  { value: "substitute", label: "Согласовать замену на период отсутствия" },
  { value: "custom", label: "Свой текст" },
];

function datesLabel(target: ChangeRequestTarget): string {
  return target.dateFrom === target.dateTo
    ? formatDateRu(target.dateFrom)
    : `${formatDateRu(target.dateFrom)} — ${formatDateRu(target.dateTo)}`;
}

function buildTemplateText(template: TemplateId, target: ChangeRequestTarget): string {
  const dates = datesLabel(target);
  const rolePart = target.roleName ? ` по роли «${target.roleName}»` : "";
  if (template === "substitute") {
    return `Просим согласовать замену на период ${dates} в группе «${target.groupName}»${rolePart}: сотрудник уходит в отпуск. Пожалуйста, подтвердите возможность замены или предложите другие даты.`;
  }
  return `Просим изменить период отпуска ${dates} в группе «${target.groupName}»${rolePart}: возникает коллизия взаимозаменяемости. Пожалуйста, выберите другие даты или согласуйте замену.`;
}

type RequestChangeModalProps = {
  open: boolean;
  target: ChangeRequestTarget;
  mode?: ChangeRequestModalMode;
  authorName?: string;
  onClose: () => void;
  onSent?: (response: CollisionNotificationDispatchResponse) => void;
};

/**
 * R3 · модалка «Запросить изменение» (mode="change" переводит pending/approved заявки на доработку)
 * или «Написать сотруднику» (mode="message" только добавляет сообщение в ленту заявки).
 */
export function RequestChangeModal({
  open,
  target,
  mode = "change",
  onClose,
  onSent,
}: RequestChangeModalProps) {
  const textareaId = useId();
  const errorId = useId();
  const [templateId, setTemplateId] = useState<TemplateId>("move");
  const [message, setMessage] = useState(() => buildTemplateText("move", target));
  const [selectedIds, setSelectedIds] = useState<number[]>(() =>
    target.recipients.map((recipient) => recipient.employeeId),
  );
  const [touched, setTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const dispatchMutation = useDispatchCollisionNotificationsMutation();
  const createMessageMutation = useCreateVacationRequestMessageMutation();
  const returnMutation = useReturnVacationRequestMutation();

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedRecipients = target.recipients.filter((recipient) =>
    selectedSet.has(recipient.employeeId),
  );
  const allSelected =
    target.recipients.length > 0 && selectedRecipients.length === target.recipients.length;
  const trimmedMessage = message.trim();
  const isEmpty = trimmedMessage.length === 0;
  const isTooLong = trimmedMessage.length > MAX_MESSAGE_LENGTH;
  const noRecipients = selectedRecipients.length === 0;
  const isValid = !isEmpty && !isTooLong && !noRecipients;
  const isSubmitting =
    dispatchMutation.isPending || createMessageMutation.isPending || returnMutation.isPending;

  const toggleRecipient = (employeeId: number) => {
    setSelectedIds((current) =>
      current.includes(employeeId)
        ? current.filter((id) => id !== employeeId)
        : [...current, employeeId],
    );
  };

  const toggleAll = () => {
    setSelectedIds(
      allSelected ? [] : target.recipients.map((recipient) => recipient.employeeId),
    );
  };

  const handleTemplateChange = (next: TemplateId) => {
    setTemplateId(next);
    if (next === "custom") return;
    setMessage(buildTemplateText(next, target));
  };

  const handleMessageChange = (value: string) => {
    setMessage(value);
    setTemplateId("custom");
  };

  const handleSubmit = async () => {
    setTouched(true);
    if (!isValid) return;
    setSubmitError(null);
    try {
      const requestTargets = new Map<
        number,
        { status: VacationRequestStatus | null; periodIds: Set<number> }
      >();
      for (const recipient of selectedRecipients) {
        if (typeof recipient.requestId !== "number") continue;
        const current = requestTargets.get(recipient.requestId) ?? {
          status: recipient.requestStatus ?? null,
          periodIds: new Set<number>(),
        };
        if (current.status === null && recipient.requestStatus) {
          current.status = recipient.requestStatus;
        }
        if (typeof recipient.periodId === "number") {
          current.periodIds.add(recipient.periodId);
        }
        requestTargets.set(recipient.requestId, current);
      }
      const requestIds = Array.from(requestTargets.keys());
      const returnedRequestIds: number[] = [];
      const messageRequestIds: number[] = [];
      for (const [requestId, info] of requestTargets) {
        const canReturn =
          mode === "change" &&
          (info.status === "pending" || info.status === "approved") &&
          info.periodIds.size > 0;
        if (canReturn) {
          returnedRequestIds.push(requestId);
        } else {
          messageRequestIds.push(requestId);
        }
      }
      const shouldDispatchCollisions = target.source === "collision" || requestIds.length === 0;
      const response: CollisionNotificationDispatchResponse = shouldDispatchCollisions
        ? await dispatchMutation.mutateAsync({
            control_group_id: target.groupId,
            role_id: target.roleId ?? null,
            date_from: target.dateFrom,
            date_to: target.dateTo,
            recipient_employee_ids: selectedRecipients.map((recipient) => recipient.employeeId),
            message: trimmedMessage,
          })
        : {
            created: requestIds.length,
            updated: 0,
            skipped: 0,
            items: [],
          };
      await Promise.all([
        ...returnedRequestIds.map((requestId) =>
          returnMutation.mutateAsync({
            requestId,
            payload: {
              reason: "collision",
              period_ids: Array.from(requestTargets.get(requestId)?.periodIds ?? []),
              comment: trimmedMessage,
            },
          }),
        ),
        ...messageRequestIds.map((requestId) =>
          createMessageMutation.mutateAsync({
            requestId,
            payload: { text: trimmedMessage, kind: "message" },
          }),
        ),
      ]);
      onSent?.(response);
      onClose();
    } catch (error) {
      setSubmitError(
        isApiError(error)
          ? error.message
          : "Не удалось отправить сообщение. Проверьте соединение и попробуйте снова.",
      );
    }
  };

  return (
    <Modal
      open={open}
      title={mode === "change" ? "Запросить изменение" : "Написать сотруднику"}
      description={`Группа «${target.groupName}» · получатели подставлены автоматически`}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      className="max-w-[600px]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Отмена
          </Button>
          <Button
            onClick={() => {
              void handleSubmit();
            }}
            disabled={!isValid || isSubmitting}
          >
            {isSubmitting ? "Отправка..." : "Отправить"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pb-2">
        <div>
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Конфликтные даты
          </p>
          <p className="mt-1 text-[12px] leading-[16px] font-semibold text-ink">
            {datesLabel(target)}
          </p>
          {target.roleName ? (
            <p className="mt-0.5 text-[11px] leading-[14px] text-muted">
              Роль: {target.roleName}
            </p>
          ) : null}
        </div>

        <fieldset>
          <legend className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Получатели
          </legend>
          {target.recipients.length === 0 ? (
            <p className="mt-2 rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11.5px] text-muted">
              Нет получателей для отправки сообщения.
            </p>
          ) : (
            <>
              {target.recipients.length > 1 ? (
                <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-[8px] border border-line-soft bg-surface-soft px-2.5 py-2 text-[11.5px] font-semibold text-ink">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-[var(--color-ink)]"
                    checked={allSelected}
                    onChange={toggleAll}
                  />
                  Выбрать всех
                </label>
              ) : null}
              <div className="mt-2 space-y-1.5">
                {target.recipients.map((recipient) => (
                  <label
                    key={recipient.employeeId}
                    className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-line-soft px-2.5 py-2 text-[11.5px] text-ink"
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-[var(--color-ink)]"
                      checked={selectedSet.has(recipient.employeeId)}
                      onChange={() => toggleRecipient(recipient.employeeId)}
                    />
                    <span className="min-w-0 flex-1 truncate">{recipient.fullName}</span>
                  </label>
                ))}
              </div>
              {noRecipients ? (
                <p role="alert" className="mt-1.5 text-[11px] leading-[14px] text-danger">
                  Выберите хотя бы одного получателя.
                </p>
              ) : null}
            </>
          )}
        </fieldset>

        <div>
          <label
            htmlFor="change-request-template"
            className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase"
          >
            Шаблон сообщения
          </label>
          <div className="relative mt-1.5">
            <select
              id="change-request-template"
              aria-label="Шаблон сообщения"
              value={templateId}
              onChange={(event) => handleTemplateChange(event.target.value as TemplateId)}
              className="h-9 w-full rounded-control border border-line bg-surface px-3 text-[11.5px] font-medium text-ink-soft focus:border-accent focus:outline-none"
            >
              {TEMPLATE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={textareaId}
              className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase"
            >
              Комментарий
            </label>
            <span
              className={
                trimmedMessage.length > MAX_MESSAGE_LENGTH
                  ? "text-[10px] text-danger"
                  : "text-[10px] text-faint"
              }
            >
              {trimmedMessage.length} / {MAX_MESSAGE_LENGTH}
            </span>
          </div>
          <textarea
            id={textareaId}
            aria-label="Комментарий"
            aria-invalid={touched && (isEmpty || isTooLong)}
            aria-describedby={errorId}
            value={message}
            onChange={(event) => handleMessageChange(event.target.value)}
            onBlur={() => setTouched(true)}
            rows={4}
            placeholder="Напишите сообщение сотруднику..."
            className="mt-1.5 w-full resize-y rounded-control border border-line bg-surface px-3 py-2 text-[11.5px] leading-[16px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
          />
          <p id={errorId} role="alert" className="mt-1 text-[11px] leading-[14px] text-danger">
            {isEmpty ? "Сообщение не может быть пустым." : null}
            {isTooLong ? `Превышен лимит ${MAX_MESSAGE_LENGTH} символов.` : null}
          </p>
        </div>

        <section
          aria-label="Предпросмотр сообщения"
          className="rounded-[10px] border border-line-soft bg-surface-soft px-3.5 py-3"
        >
          <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Предпросмотр
          </p>
          <p className="mt-2 text-[11px] leading-[15px] text-muted">
            Кому:{" "}
            <span className="font-semibold text-ink">
              {selectedRecipients.length > 0
                ? selectedRecipients.map((recipient) => recipient.fullName).join(", ")
                : "получатели не выбраны"}
            </span>
          </p>
          <p className="mt-1 text-[11px] leading-[15px] text-muted">
            Даты: <span className="font-semibold text-ink">{datesLabel(target)}</span>
          </p>
          <p className="mt-2 text-[11.5px] leading-[16px] whitespace-pre-wrap text-ink-soft">
            {trimmedMessage || "Текст сообщения не заполнен."}
          </p>
        </section>

        {submitError ? (
          <p
            role="alert"
            className="rounded-[8px] border border-danger-border bg-danger-soft px-3 py-2 text-[11.5px] leading-[15px] text-danger"
          >
            {submitError}
          </p>
        ) : null}

        <p className="rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[10.5px] leading-[14px] text-muted">
          {mode === "change"
            ? "После отправки заявка сотрудника перейдёт в статус «На доработке», согласование будет отменено, а сообщение сохранится в ленте заявки (request_messages)."
            : "После отправки сообщение сохранится в ленте заявки (request_messages), статус заявки не изменится."}
        </p>
      </div>
    </Modal>
  );
}

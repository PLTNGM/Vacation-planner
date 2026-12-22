import type { RevisionReasonCode, VacationRequestStatus } from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";

export type { RevisionReasonCode };

export type RevisionReason = {
  code: RevisionReasonCode;
  label: string;
  description: string;
};

/** Причины возврата заявки на доработку (R5), согласованные со сценарием C4. */
export const REVISION_REASONS: RevisionReason[] = [
  {
    code: "collision",
    label: "Коллизия взаимозаменяемости",
    description: "На эти даты в роли не остаётся доступных сотрудников",
  },
  {
    code: "forbidden_dates",
    label: "Запретные даты",
    description: "Период попадает в запретные даты",
  },
  {
    code: "min_continuous",
    label: "Не хватает непрерывной части",
    description: "Не хватает непрерывной части 14 дней",
  },
  {
    code: "other",
    label: "Другая причина",
    description: "Опишите причину в комментарии",
  },
];

export function getRevisionReason(code: RevisionReasonCode): RevisionReason {
  return REVISION_REASONS.find((reason) => reason.code === code) ?? REVISION_REASONS[0];
}

export type RevisionPeriod = {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
};

export type RevisionRequestStatus = VacationRequestStatus | "revision";

/** Заявка/период, для которого открывается форма возврата на доработку (R5). */
export type ReturnForRevisionTarget = {
  requestId: number;
  groupId: number | null;
  groupName: string | null;
  employeeId: number | null;
  employeeName: string;
  periodLabel: string;
  periods: RevisionPeriod[];
  status: RevisionRequestStatus;
  source: "approval" | "gantt";
};

export type ReturnForRevisionMode = "revision" | "cancel-approval";

export type ReturnForRevisionPayload = {
  requestId: number;
  groupId: number | null;
  employeeId: number | null;
  employeeName: string;
  periodLabel: string;
  reasonCode: RevisionReasonCode | null;
  reasonLabel: string;
  comment: string;
  periods: RevisionPeriod[];
  mode: ReturnForRevisionMode;
  /** Текст, который уходит в API и в историю заявки. */
  composedComment: string;
};

export type ReturnForRevisionResult = ReturnForRevisionPayload & {
  status: "revision" | "cancelled";
  notificationStub: string;
  createdAt: string;
};

export const REVISION_FORM_LIMITS = {
  minCommentLength: 3,
  maxCommentLength: 800,
} as const;

export const REVISION_NOTIFICATION_STUB =
  "Заявка переведена в статус «На доработке» на сервере; замечание сохранено в ленте заявки (request_messages).";

export const CANCEL_APPROVAL_NOTIFICATION_STUB =
  "Согласование отменено на сервере; списанные дни возвращены на баланс сотрудника.";

export function formatRevisionPeriod(startDate: string, endDate: string): string {
  return startDate === endDate
    ? formatDateRu(startDate)
    : `${formatDateRu(startDate)} — ${formatDateRu(endDate)}`;
}

export function createRevisionPeriod(
  id: string | number,
  startDate: string,
  endDate: string,
): RevisionPeriod {
  return {
    id: String(id),
    label: formatRevisionPeriod(startDate, endDate),
    startDate,
    endDate,
  };
}

export function createReturnTargetFromPeriod(input: {
  requestId: number;
  periodId?: number;
  groupId: number | null;
  groupName: string | null;
  employeeId: number | null;
  employeeName: string;
  startDate: string;
  endDate: string;
  status: RevisionRequestStatus;
  source: "approval" | "gantt";
  periods?: RevisionPeriod[];
  extraPeriods?: RevisionPeriod[];
}): ReturnForRevisionTarget {
  const basePeriods =
    input.periods && input.periods.length > 0
      ? input.periods
      : [createRevisionPeriod(input.periodId ?? input.requestId, input.startDate, input.endDate)];
  const periods = [...basePeriods, ...(input.extraPeriods ?? [])];
  const periodLabel = basePeriods.map((period) => period.label).join("; ");
  return {
    requestId: input.requestId,
    groupId: input.groupId,
    groupName: input.groupName,
    employeeId: input.employeeId,
    employeeName: input.employeeName,
    periodLabel,
    periods,
    status: input.status,
    source: input.source,
  };
}

export function composeRevisionComment(input: {
  mode: ReturnForRevisionMode;
  reasonLabel: string;
  comment: string;
  periods: RevisionPeriod[];
}): string {
  const comment = input.comment.trim();
  const periodsLabel = input.periods.map((period) => period.label).join("; ");
  if (input.mode === "cancel-approval") {
    return `Отмена согласования. Периоды к изменению: ${periodsLabel}. Обоснование: ${comment}`;
  }
  const reasonPart = `Причина возврата: ${input.reasonLabel}.`;
  const periodsPart = `Периоды к изменению: ${periodsLabel}.`;
  return comment
    ? `${reasonPart} ${periodsPart} Комментарий: ${comment}`
    : `${reasonPart} ${periodsPart}`;
}

export type ReturnForRevisionValidation = {
  reason?: string;
  comment?: string;
  periods?: string;
  form?: string;
};

export function validateReturnForRevision(input: {
  mode: ReturnForRevisionMode;
  reasonCode: RevisionReasonCode | null;
  comment: string;
  selectedPeriodIds: string[];
  reasonRequiredMessage?: string;
}): ReturnForRevisionValidation {
  const errors: ReturnForRevisionValidation = {};
  const comment = input.comment.trim();
  const isCancel = input.mode === "cancel-approval";

  if (!isCancel && !input.reasonCode) {
    errors.reason = input.reasonRequiredMessage ?? "Укажите причину возврата заявки.";
  }
  if (input.selectedPeriodIds.length === 0) {
    errors.periods = "Отметьте хотя бы один период, который нужно изменить.";
  }
  if (isCancel) {
    if (!comment) {
      errors.comment = "Укажите обоснование отмены согласования.";
    } else if (comment.length < REVISION_FORM_LIMITS.minCommentLength) {
      errors.comment = `Обоснование должно содержать не менее ${REVISION_FORM_LIMITS.minCommentLength} символов.`;
    }
  } else if (input.reasonCode === "other" && !comment) {
    errors.comment = "Для причины «Другая причина» комментарий обязателен.";
  }

  if (comment.length > REVISION_FORM_LIMITS.maxCommentLength) {
    errors.comment = `Комментарий не должен превышать ${REVISION_FORM_LIMITS.maxCommentLength} символов.`;
  }

  return errors;
}

import type { VacationRequestStatus } from "@/shared/api/types";

/**
 * Локальные mock-данные для истории заявок (R7).
 *
 * ВАЖНО: это временный frontend-слой до появления backend-контракта
 * `vacation_request_events` и `audit/protocol` (#106).
 * Статусы и переписка (`request_messages`) переведены на реальный API (#105).
 */

export type MockRequestStatus = VacationRequestStatus;

export type RequestMessageKind = "message" | "revision" | "comment";

export type RequestMessage = {
  id: string;
  requestId: number;
  authorName: string;
  authorRole: "manager" | "employee" | "admin" | "system";
  text: string;
  kind: RequestMessageKind;
  createdAt: string;
};

export type AuditEventType =
  | "created"
  | "submitted"
  | "message"
  | "comment"
  | "period_changed"
  | "returned"
  | "resubmitted"
  | "approval_cancelled"
  | "approved"
  | "rejected"
  | "approved_with_reason"
  | "status_changed";

export type AuditEvent = {
  id: string;
  requestId: number | null;
  groupId: number | null;
  type: AuditEventType;
  title: string;
  description: string | null;
  authorName: string;
  createdAt: string;
};

export type RevisionPeriodNotice = {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
};

/** Структурированное замечание руководителя для баннера C4. */
export type RevisionNotice = {
  reasonLabel: string;
  comment: string | null;
  periods: RevisionPeriodNotice[];
  authorName: string;
  createdAt: string;
};

export type MockWorkflowState = {
  messagesByRequest: Record<number, RequestMessage[]>;
  revisionByRequest: Record<number, RevisionNotice>;
  auditEvents: AuditEvent[];
};

export type RecordChangeRequestInput = {
  groupId: number;
  requestIds: number[];
  message: string;
  authorName?: string;
  recipients?: string[];
};

export type RecordReturnForRevisionInput = {
  groupId: number | null;
  requestId: number;
  reasonLabel: string;
  comment: string | null;
  periodLabel: string;
  periods?: RevisionPeriodNotice[];
  authorName?: string;
};

export type RecordEmployeeResubmissionInput = {
  requestId: number;
  groupId: number | null;
  employeeName: string;
  periodLabel: string;
  comment?: string | null;
  authorName?: string;
};

const EMPTY_STATE: MockWorkflowState = {
  messagesByRequest: {},
  revisionByRequest: {},
  auditEvents: [],
};

let state: MockWorkflowState = EMPTY_STATE;
const listeners = new Set<() => void>();
let sequence = 0;

function emit(next: MockWorkflowState) {
  state = next;
  for (const listener of listeners) listener();
}

function nextId(prefix: string): string {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

export function subscribeMockWorkflow(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMockWorkflowSnapshot(): MockWorkflowState {
  return state;
}

export function resetMockWorkflowStore(): void {
  sequence = 0;
  emit(EMPTY_STATE);
}

export const MOCK_WORKFLOW_CONTRACT_NOTE =
  "Демо-данные: требуется backend-контракт request_messages и статус «На доработке»";

export const MOCK_AUDIT_CONTRACT_NOTE =
  "Демо-данные: требуется backend-контракт истории и аудита заявок";

export function recordChangeRequest(input: RecordChangeRequestInput): void {
  const createdAt = new Date().toISOString();
  const authorName = input.authorName ?? "Руководитель";
  const text = input.message.trim();
  const requestIds = Array.from(new Set(input.requestIds));
  const messagesByRequest = { ...state.messagesByRequest };
  const revisionByRequest = { ...state.revisionByRequest };
  const auditEvents = [...state.auditEvents];

  for (const requestId of requestIds) {
    revisionByRequest[requestId] = {
      reasonLabel: "Запрошено изменение периода",
      comment: text,
      periods: [],
      authorName,
      createdAt,
    };
    const message: RequestMessage = {
      id: nextId("message"),
      requestId,
      authorName,
      authorRole: "manager",
      text,
      kind: "message",
      createdAt,
    };
    messagesByRequest[requestId] = [...(messagesByRequest[requestId] ?? []), message];
    auditEvents.push({
      id: nextId("audit"),
      requestId,
      groupId: input.groupId,
      type: "message",
      title: "Запрошено изменение периода",
      description: input.recipients?.length
        ? `Получатели: ${input.recipients.join(", ")}. ${text}`
        : text,
      authorName,
      createdAt,
    });
  }

  emit({ ...state, messagesByRequest, revisionByRequest, auditEvents });
}

export function recordReturnForRevision(input: RecordReturnForRevisionInput): void {
  const createdAt = new Date().toISOString();
  const authorName = input.authorName ?? "Руководитель";
  const messagesByRequest = { ...state.messagesByRequest };
  const revisionByRequest = { ...state.revisionByRequest };
  const auditEvents = [...state.auditEvents];
  const text = input.comment?.trim()
    ? `${input.reasonLabel}: ${input.comment.trim()}`
    : input.reasonLabel;

  revisionByRequest[input.requestId] = {
    reasonLabel: input.reasonLabel,
    comment: input.comment?.trim() || null,
    periods: input.periods ?? [],
    authorName,
    createdAt,
  };

  const message: RequestMessage = {
    id: nextId("message"),
    requestId: input.requestId,
    authorName,
    authorRole: "manager",
    text: `Возврат на доработку (${input.periodLabel}). ${text}`,
    kind: "revision",
    createdAt,
  };
  messagesByRequest[input.requestId] = [
    ...(messagesByRequest[input.requestId] ?? []),
    message,
  ];
  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: "returned",
    title: "Заявка возвращена на доработку",
    description: `Период: ${input.periodLabel}. Причина: ${text}`,
    authorName,
    createdAt,
  });

  emit({ ...state, messagesByRequest, revisionByRequest, auditEvents });
}

export function recordEmployeeSubmission(input: RecordEmployeeResubmissionInput): void {
  const createdAt = new Date().toISOString();
  const authorName = input.authorName ?? input.employeeName;
  const auditEvents = [...state.auditEvents];
  const comment = input.comment?.trim() || null;
  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: "submitted",
    title: "Заявка отправлена на проверку",
    description: `Сотрудник: ${input.employeeName}. Периоды: ${input.periodLabel}.${
      comment ? ` Комментарий: ${comment}` : ""
    }`,
    authorName,
    createdAt,
  });
  emit({ ...state, auditEvents });
}

export function recordEmployeeResubmission(input: RecordEmployeeResubmissionInput): void {
  const createdAt = new Date().toISOString();
  const authorName = input.authorName ?? input.employeeName;
  const revisionByRequest = { ...state.revisionByRequest };
  delete revisionByRequest[input.requestId];
  const messagesByRequest = { ...state.messagesByRequest };
  const auditEvents = [...state.auditEvents];
  const comment = input.comment?.trim() || null;

  if (comment) {
    const message: RequestMessage = {
      id: nextId("message"),
      requestId: input.requestId,
      authorName,
      authorRole: "employee",
      text: comment,
      kind: "comment",
      createdAt,
    };
    messagesByRequest[input.requestId] = [
      ...(messagesByRequest[input.requestId] ?? []),
      message,
    ];
  }

  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: "resubmitted",
    title: "Заявка повторно отправлена на проверку",
    description: `Сотрудник: ${input.employeeName}. Периоды: ${input.periodLabel}.${
      comment ? ` Комментарий: ${comment}` : ""
    }`,
    authorName,
    createdAt,
  });

  emit({ ...state, messagesByRequest, revisionByRequest, auditEvents });
}

export function recordApprovalCancellation(input: {
  requestId: number;
  groupId: number | null;
  employeeName: string;
  periodLabel: string;
  comment: string;
  authorName?: string;
}): void {
  const createdAt = new Date().toISOString();
  const authorName = input.authorName ?? "Администратор";
  const messagesByRequest = { ...state.messagesByRequest };
  const auditEvents = [...state.auditEvents];
  const comment = input.comment.trim();
  const revisionByRequest = {
    ...state.revisionByRequest,
  };
  delete revisionByRequest[input.requestId];

  const message: RequestMessage = {
    id: nextId("message"),
    requestId: input.requestId,
    authorName,
    authorRole: "admin",
    text: `Согласование отменено (${input.periodLabel}). Обоснование: ${comment}`,
    kind: "revision",
    createdAt,
  };
  messagesByRequest[input.requestId] = [
    ...(messagesByRequest[input.requestId] ?? []),
    message,
  ];
  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: "approval_cancelled",
    title: "Согласование отменено",
    description: `Сотрудник: ${input.employeeName}. Период: ${input.periodLabel}. Обоснование: ${comment}`,
    authorName,
    createdAt,
  });

  emit({ ...state, messagesByRequest, revisionByRequest, auditEvents });
}

export function recordApprovalDecision(input: {
  requestId: number;
  groupId: number | null;
  employeeName: string;
  periodLabel: string;
  authorName?: string;
  note?: string | null;
  withReason?: boolean;
}): void {
  const createdAt = new Date().toISOString();
  const authorName = input.authorName ?? "Руководитель";
  const auditEvents = [...state.auditEvents];
  const note = input.note?.trim() || null;
  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: input.withReason ? "approved_with_reason" : "approved",
    title: input.withReason ? "Согласовано с обоснованием" : "Заявка согласована",
    description: `Сотрудник: ${input.employeeName}. Период: ${input.periodLabel}.${
      note ? ` Обоснование: ${note}` : ""
    }`,
    authorName,
    createdAt,
  });
  emit({ ...state, auditEvents });
}

export function recordEmployeeReply(input: {
  requestId: number;
  groupId: number | null;
  employeeName: string;
  text: string;
}): void {
  const createdAt = new Date().toISOString();
  const text = input.text.trim();
  if (!text) return;
  const messagesByRequest = { ...state.messagesByRequest };
  const auditEvents = [...state.auditEvents];
  const message: RequestMessage = {
    id: nextId("message"),
    requestId: input.requestId,
    authorName: input.employeeName,
    authorRole: "employee",
    text,
    kind: "comment",
    createdAt,
  };
  messagesByRequest[input.requestId] = [
    ...(messagesByRequest[input.requestId] ?? []),
    message,
  ];
  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: "comment",
    title: "Комментарий сотрудника",
    description: text,
    authorName: input.employeeName,
    createdAt,
  });
  emit({ ...state, messagesByRequest, auditEvents });
}

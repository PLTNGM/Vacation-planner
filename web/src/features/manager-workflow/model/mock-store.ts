import type { VacationRequestStatus } from "@/shared/api/types";

/**
 * Локальные mock-данные для сценариев руководителя (R3, R5, R7).
 *
 * ВАЖНО: это временный frontend-слой до появления backend-контрактов
 * `request_messages`, `request_workflow_events` и статуса `revision`.
 * Все записи живут только в памяти вкладки и помечаются в UI как демо.
 */

export type MockRequestStatus = VacationRequestStatus | "revision";

export type RequestMessageKind = "message" | "revision" | "comment";

export type RequestMessage = {
  id: string;
  requestId: number;
  authorName: string;
  authorRole: "manager" | "employee" | "system";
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

export type MockWorkflowState = {
  statusOverrides: Record<number, MockRequestStatus>;
  messagesByRequest: Record<number, RequestMessage[]>;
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
  authorName?: string;
};

const EMPTY_STATE: MockWorkflowState = {
  statusOverrides: {},
  messagesByRequest: {},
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
  const statusOverrides = { ...state.statusOverrides };
  const messagesByRequest = { ...state.messagesByRequest };
  const auditEvents = [...state.auditEvents];

  for (const requestId of requestIds) {
    statusOverrides[requestId] = "revision";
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
    auditEvents.push({
      id: nextId("audit"),
      requestId,
      groupId: input.groupId,
      type: "status_changed",
      title: "Статус изменён на «На доработке»",
      description: "Демо-переход статуса до появления backend-статуса revision.",
      authorName,
      createdAt,
    });
  }

  emit({ ...state, statusOverrides, messagesByRequest, auditEvents });
}

export function recordReturnForRevision(input: RecordReturnForRevisionInput): void {
  const createdAt = new Date().toISOString();
  const authorName = input.authorName ?? "Руководитель";
  const statusOverrides = { ...state.statusOverrides, [input.requestId]: "revision" as const };
  const messagesByRequest = { ...state.messagesByRequest };
  const auditEvents = [...state.auditEvents];
  const text = input.comment?.trim()
    ? `${input.reasonLabel}: ${input.comment.trim()}`
    : input.reasonLabel;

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
  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: "status_changed",
    title: "Статус изменён на «На доработке»",
    description: "Демо-переход статуса до появления backend-статуса revision.",
    authorName,
    createdAt,
  });

  emit({ ...state, statusOverrides, messagesByRequest, auditEvents });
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
  const statusOverrides = { ...state.statusOverrides, [input.requestId]: "revision" as const };
  const messagesByRequest = { ...state.messagesByRequest };
  const auditEvents = [...state.auditEvents];
  const comment = input.comment.trim();

  const message: RequestMessage = {
    id: nextId("message"),
    requestId: input.requestId,
    authorName,
    authorRole: "manager",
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
  auditEvents.push({
    id: nextId("audit"),
    requestId: input.requestId,
    groupId: input.groupId,
    type: "status_changed",
    title: "Статус изменён на «На доработке»",
    description:
      "Демо-переход статуса после отмены согласования до появления backend-статуса revision.",
    authorName,
    createdAt,
  });

  emit({ ...state, statusOverrides, messagesByRequest, auditEvents });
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

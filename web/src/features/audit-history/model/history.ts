import { getCampaignTrackedFieldLabel } from "@/entities/campaign";
import type { AuditEvent } from "@/features/manager-workflow";
import type {
  CampaignDetailResponse,
  ControlGroupListItemResponse,
  VacationRequestResponse,
} from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";

export type HistoryScope = "request" | "group" | "campaign";

export type HistoryEventType =
  | "created"
  | "submitted"
  | "comment"
  | "message"
  | "period_changed"
  | "returned"
  | "resubmitted"
  | "approved"
  | "approved_with_reason"
  | "rejected"
  | "approval_cancelled"
  | "status_changed"
  | "group_created"
  | "group_updated"
  | "campaign_created"
  | "campaign_updated"
  | "campaign_published"
  | "campaign_completed";

export type HistoryEventSource = "api" | "mock" | "demo";

export type HistoryEvent = {
  id: string;
  type: HistoryEventType;
  title: string;
  description: string | null;
  authorName: string;
  createdAt: string;
  source: HistoryEventSource;
  requestId?: number | null;
  groupId?: number | null;
  campaignId?: number | null;
};

export type HistoryFilters = {
  type: HistoryEventType | "all";
  author: string;
  dateFrom: string;
  dateTo: string;
};

export const DEFAULT_HISTORY_FILTERS: HistoryFilters = {
  type: "all",
  author: "all",
  dateFrom: "",
  dateTo: "",
};

export const HISTORY_SCOPE_LABELS: Record<HistoryScope, string> = {
  request: "Заявка",
  group: "Контрольная группа",
  campaign: "Кампания",
};

export const HISTORY_EVENT_TYPE_LABELS: Record<HistoryEventType, string> = {
  created: "Создание заявки",
  submitted: "Отправка заявки",
  comment: "Комментарий",
  message: "Сообщение руководителя",
  period_changed: "Изменение периода",
  returned: "Возврат на доработку",
  resubmitted: "Повторная отправка заявки",
  approved: "Согласование",
  approved_with_reason: "Согласование с обоснованием",
  rejected: "Отказ",
  approval_cancelled: "Отмена согласования",
  status_changed: "Изменение статуса",
  group_created: "Создание группы",
  group_updated: "Изменение группы",
  campaign_created: "Создание кампании",
  campaign_updated: "Изменение кампании",
  campaign_published: "Публикация кампании",
  campaign_completed: "Завершение кампании",
};

export const HISTORY_TYPE_FILTER_OPTIONS: {
  value: HistoryEventType;
  label: string;
}[] = (Object.keys(HISTORY_EVENT_TYPE_LABELS) as HistoryEventType[]).map((value) => ({
  value,
  label: HISTORY_EVENT_TYPE_LABELS[value],
}));

export const HISTORY_SOURCE_LABELS: Record<HistoryEventSource, string> = {
  api: "API",
  mock: "Демо (mock-сессия)",
  demo: "Макет (нужен backend)",
};

/**
 * Явные требования к backend для полноценного журнала аудита (R7).
 * Отображаются на странице истории и фиксируются в PR.
 */
export const HISTORY_BACKEND_REQUIREMENTS: Record<HistoryScope, string> = {
  request:
    "Backend: добавить GET /api/v1/vacation-requests/{id}/history с полями id, request_id, event_type, author_id, author_name, comment, payload, created_at, а также поля submitted_at, period_changes, workflow_status. Сейчас события строятся из created_at, reviewer/reviewed_at/decision_comment и локального mock-слоя текущей сессии.",
  group:
    "Backend: добавить GET /api/v1/control-groups/{id}/history с полями id, control_group_id, event_type (created/updated/member_added/member_removed/role_changed), author_id, author_name, payload, created_at. Сейчас доступны только created_at/updated_at группы, mock-события текущей сессии и макетные события.",
  campaign:
    "Backend: кампания уже отдаёт реальные события GET /api/v1/campaigns/{id} (events[]: id, event_type, actor_account_id, actor_display_name, comment, changes, created_at). Для единого протокола потребуется общий эндпоинт GET /api/v1/audit/protocol?scope=&entity_id=&type=&author=&date_from=&date_to=.",
};

export const HISTORY_PROTOCOL_CONTRACT_NOTE =
  "Выгрузка протокола формируется на клиенте в JSON (schema_version 1.0). Ожидаемый серверный контракт: GET /api/v1/audit/protocol с фильтрами scope, entity_id, type, author, date_from, date_to и тем же форматом ответа.";

function eventTimestamp(iso: string): number {
  const timestamp = Date.parse(iso);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function sortHistoryEvents(events: HistoryEvent[]): HistoryEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((left, right) => {
      const diff = eventTimestamp(right.event.createdAt) - eventTimestamp(left.event.createdAt);
      if (diff !== 0) return diff;
      return left.index - right.index;
    })
    .map(({ event }) => event);
}

function periodDescription(startDate?: string, endDate?: string): string {
  if (!startDate || !endDate) return "";
  return startDate === endDate
    ? `Период: ${formatDateRu(startDate)}`
    : `Период: ${formatDateRu(startDate)} — ${formatDateRu(endDate)}`;
}

function mapAuditEvent(event: AuditEvent, source: HistoryEventSource = "mock"): HistoryEvent {
  const type = (event.type in HISTORY_EVENT_TYPE_LABELS
    ? event.type
    : "status_changed") as HistoryEventType;
  return {
    id: event.id,
    type,
    title: event.title,
    description: event.description,
    authorName: event.authorName,
    createdAt: event.createdAt,
    source,
    requestId: event.requestId,
    groupId: event.groupId,
  };
}

export function buildRequestHistoryEvents(input: {
  requestId: number | null;
  request: VacationRequestResponse | null;
  employeeName: string | null;
  mockEvents: readonly AuditEvent[];
}): HistoryEvent[] {
  const { requestId, request, employeeName, mockEvents } = input;
  const events: HistoryEvent[] = [];

  if (request) {
    const name = employeeName ?? request.employee_full_name;
    const period = request.periods
      .map((item) => periodDescription(item.start_date, item.end_date))
      .filter(Boolean)
      .join("; ");

    events.push({
      id: `api-request-${request.id}-created`,
      type: "created",
      title: "Заявка создана",
      description: period || null,
      authorName: name,
      createdAt: request.created_at,
      source: "api",
      requestId: request.id,
    });

    events.push({
      id: `demo-request-${request.id}-submitted`,
      type: "submitted",
      title: "Заявка отправлена на согласование",
      description:
        "Поле submitted_at отсутствует в API — показана дата создания заявки. Требуется поле submitted_at в контракте заявки.",
      authorName: name,
      createdAt: request.created_at,
      source: "demo",
      requestId: request.id,
    });

    if (request.comment) {
      events.push({
        id: `api-request-${request.id}-comment`,
        type: "comment",
        title: "Комментарий сотрудника",
        description: request.comment,
        authorName: name,
        createdAt: request.created_at,
        source: "api",
        requestId: request.id,
      });
    }

    if (request.reviewed_at) {
      const reviewer = request.reviewer_full_name ?? "Руководитель";
      const decisionDescription = request.decision_comment
        ? `Комментарий: ${request.decision_comment}`
        : null;
      if (request.status === "approved") {
        const withReason = Boolean(request.decision_comment?.trim());
        events.push({
          id: `api-request-${request.id}-approved`,
          type: withReason ? "approved_with_reason" : "approved",
          title: withReason ? "Согласовано с обоснованием" : "Заявка согласована",
          description: decisionDescription,
          authorName: reviewer,
          createdAt: request.reviewed_at,
          source: "api",
          requestId: request.id,
        });
      } else if (request.status === "rejected") {
        events.push({
          id: `api-request-${request.id}-rejected`,
          type: "rejected",
          title: "Заявка отклонена",
          description: decisionDescription,
          authorName: reviewer,
          createdAt: request.reviewed_at,
          source: "api",
          requestId: request.id,
        });
      } else if (request.status === "cancelled") {
        events.push({
          id: `api-request-${request.id}-cancelled`,
          type: "approval_cancelled",
          title: "Заявка отозвана",
          description: decisionDescription,
          authorName: reviewer,
          createdAt: request.reviewed_at,
          source: "api",
          requestId: request.id,
        });
      }
    }
  }

  for (const auditEvent of mockEvents) {
    if (requestId != null && auditEvent.requestId !== requestId) continue;
    if (requestId == null) continue;
    events.push(mapAuditEvent(auditEvent));
  }

  return sortHistoryEvents(events);
}

export function buildGroupHistoryEvents(input: {
  group: ControlGroupListItemResponse | null;
  mockEvents: readonly AuditEvent[];
}): HistoryEvent[] {
  const { group, mockEvents } = input;
  const events: HistoryEvent[] = [];

  if (group) {
    events.push({
      id: `demo-group-${group.id}-created`,
      type: "group_created",
      title: `Контрольная группа «${group.name}» создана`,
      description:
        "Событие восстановлено по полю created_at группы. Состав участников и роли в событии недоступны — требуется журнал аудита контрольной группы.",
      authorName: "Система",
      createdAt: group.created_at,
      source: "demo",
      groupId: group.id,
    });

    if (group.updated_at && group.updated_at !== group.created_at) {
      events.push({
        id: `demo-group-${group.id}-updated`,
        type: "group_updated",
        title: `Контрольная группа «${group.name}» обновлена`,
        description:
          "Доступно только поле updated_at без перечня изменений. Требуется GET /api/v1/control-groups/{id}/history.",
        authorName: "Система",
        createdAt: group.updated_at,
        source: "demo",
        groupId: group.id,
      });
    }

    for (const auditEvent of mockEvents) {
      if (auditEvent.groupId !== group.id) continue;
      events.push(mapAuditEvent(auditEvent));
    }
  }

  return sortHistoryEvents(events);
}

function campaignEventDescription(event: CampaignDetailResponse["events"][number]): string | null {
  const parts: string[] = [];
  if (event.comment?.trim()) {
    parts.push(event.comment.trim());
  }
  const changes = Object.entries(event.changes ?? {});
  if (changes.length > 0) {
    const lines = changes.map(([field, diff]) => {
      const label = getCampaignTrackedFieldLabel(field);
      return `${label}: ${String(diff.old)} → ${String(diff.new)}`;
    });
    parts.push(lines.join("; "));
  }
  return parts.length > 0 ? parts.join(". ") : null;
}

export function buildCampaignHistoryEvents(
  campaign: CampaignDetailResponse | null,
): HistoryEvent[] {
  if (!campaign) return [];
  const events: HistoryEvent[] = campaign.events.map((event) => {
    const typeByEvent = {
      created: "campaign_created",
      updated: "campaign_updated",
      published: "campaign_published",
      completed: "campaign_completed",
    } as const;
    const type = typeByEvent[event.event_type] ?? "campaign_updated";
    return {
      id: `campaign-${campaign.id}-event-${event.id}`,
      type,
      title: eventTitleForCampaign(type),
      description: campaignEventDescription(event),
      authorName: event.actor_display_name ?? "Система",
      createdAt: event.created_at,
      source: "api",
      campaignId: campaign.id,
    };
  });
  return sortHistoryEvents(events);
}

function eventTitleForCampaign(type: HistoryEvent["type"]): string {
  switch (type) {
    case "campaign_created":
      return "Кампания создана";
    case "campaign_published":
      return "Кампания опубликована";
    case "campaign_completed":
      return "Кампания завершена";
    default:
      return "Параметры кампании изменены";
  }
}

function localDatePart(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function filterHistoryEvents(
  events: readonly HistoryEvent[],
  filters: HistoryFilters,
): HistoryEvent[] {
  return events.filter((event) => {
    if (filters.type !== "all" && event.type !== filters.type) return false;
    if (filters.author !== "all" && event.authorName !== filters.author) return false;
    const date = localDatePart(event.createdAt);
    if (filters.dateFrom && date < filters.dateFrom) return false;
    if (filters.dateTo && date > filters.dateTo) return false;
    return true;
  });
}

export function getHistoryAuthors(events: readonly HistoryEvent[]): string[] {
  return Array.from(new Set(events.map((event) => event.authorName))).sort((left, right) =>
    left.localeCompare(right, "ru"),
  );
}

export type HistoryProtocol = {
  schema_version: "1.0";
  generated_at: string;
  scope: HistoryScope;
  entity: { id: number | null; title: string };
  filters: HistoryFilters;
  events: HistoryEvent[];
};

export function buildHistoryProtocol(input: {
  generatedAt?: string;
  scope: HistoryScope;
  entity: { id: number | null; title: string };
  filters: HistoryFilters;
  events: readonly HistoryEvent[];
}): HistoryProtocol {
  return {
    schema_version: "1.0",
    generated_at: input.generatedAt ?? new Date().toISOString(),
    scope: input.scope,
    entity: input.entity,
    filters: input.filters,
    events: [...input.events],
  };
}

export function serializeHistoryProtocol(protocol: HistoryProtocol): string {
  return JSON.stringify(protocol, null, 2);
}

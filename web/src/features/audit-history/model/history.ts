import { getCampaignTrackedFieldLabel } from "@/entities/campaign";
import type {
  AuditProtocolItemResponse,
  AuditScope,
  CampaignDetailResponse,
  ControlGroupHistoryEventResponse,
  VacationRequestHistoryEventResponse,
} from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";

export type HistoryScope = AuditScope;

export type HistoryEventType =
  | "created"
  | "submitted"
  | "resubmitted"
  | "period_changed"
  | "message"
  | "comment"
  | "returned"
  | "approved"
  | "approved_with_reason"
  | "rejected"
  | "withdrawn"
  | "approval_cancelled"
  | "cancelled"
  | "updated"
  | "archived"
  | "member_added"
  | "member_removed"
  | "role_changed"
  | "published"
  | "completed"
  | "reminded";

export type HistoryEventSource = "api";

export type HistoryEvent = {
  id: string;
  scope: HistoryScope;
  type: HistoryEventType;
  title: string;
  description: string | null;
  authorId: number | null;
  authorName: string;
  createdAt: string;
  source: HistoryEventSource;
  requestId?: number | null;
  groupId?: number | null;
  campaignId?: number | null;
};

export type HistoryAuthorOption = {
  id: string;
  name: string;
};

export type HistoryFilters = {
  type: HistoryEventType | "all";
  authorId: string;
  dateFrom: string;
  dateTo: string;
};

export const DEFAULT_HISTORY_FILTERS: HistoryFilters = {
  type: "all",
  authorId: "all",
  dateFrom: "",
  dateTo: "",
};

export const HISTORY_SCOPE_LABELS: Record<HistoryScope, string> = {
  request: "Заявка",
  group: "Контрольная группа",
  campaign: "Кампания",
};

export const HISTORY_EVENT_TYPE_LABELS: Record<HistoryEventType, string> = {
  created: "Создание",
  submitted: "Отправка заявки",
  resubmitted: "Повторная отправка заявки",
  period_changed: "Изменение периода",
  message: "Сообщение",
  comment: "Комментарий",
  returned: "Возврат на доработку",
  approved: "Согласование",
  approved_with_reason: "Согласование с обоснованием",
  rejected: "Отказ",
  withdrawn: "Отзыв заявки",
  approval_cancelled: "Отмена согласования",
  cancelled: "Отмена",
  updated: "Обновление",
  archived: "Архивация",
  member_added: "Добавление участника",
  member_removed: "Исключение участника",
  role_changed: "Изменение ролей",
  published: "Публикация кампании",
  completed: "Завершение кампании",
  reminded: "Напоминания отправлены",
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
};

const GROUP_FIELD_LABELS: Record<string, string> = {
  name: "Название",
  description: "Описание",
  is_active: "Активность",
};

function eventTimestamp(iso: string): number {
  const timestamp = Date.parse(iso);
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function sortHistoryEvents(events: HistoryEvent[]): HistoryEvent[] {
  return [...events].sort((left, right) => {
    const diff = eventTimestamp(right.createdAt) - eventTimestamp(left.createdAt);
    if (diff !== 0) return diff;
    const scopeCmp = left.scope.localeCompare(right.scope);
    if (scopeCmp !== 0) return scopeCmp;
    return right.id.localeCompare(left.id);
  });
}

function normalizeEventType(rawType: string): HistoryEventType {
  return rawType in HISTORY_EVENT_TYPE_LABELS ? (rawType as HistoryEventType) : "updated";
}

function formatEventTitle(scope: HistoryScope, type: HistoryEventType): string {
  if (scope === "request") {
    switch (type) {
      case "created":
        return "Заявка создана";
      case "submitted":
        return "Заявка отправлена на согласование";
      case "resubmitted":
        return "Заявка отправлена повторно";
      case "period_changed":
        return "Периоды заявки изменены";
      case "message":
        return "Сообщение по заявке";
      case "comment":
        return "Комментарий к заявке";
      case "returned":
        return "Заявка возвращена на доработку";
      case "approved":
        return "Заявка согласована";
      case "approved_with_reason":
        return "Согласовано с обоснованием";
      case "rejected":
        return "Заявка отклонена";
      case "withdrawn":
        return "Заявка отозвана";
      case "approval_cancelled":
        return "Согласование отменено";
      case "cancelled":
        return "Заявка отменена";
      default:
        return HISTORY_EVENT_TYPE_LABELS[type];
    }
  }
  if (scope === "group") {
    switch (type) {
      case "created":
        return "Контрольная группа создана";
      case "updated":
        return "Контрольная группа обновлена";
      case "archived":
        return "Контрольная группа архивирована";
      case "member_added":
        return "Добавлен участник";
      case "member_removed":
        return "Участник исключён";
      case "role_changed":
        return "Изменены роли участника";
      default:
        return HISTORY_EVENT_TYPE_LABELS[type];
    }
  }
  switch (type) {
    case "created":
      return "Кампания создана";
    case "updated":
      return "Параметры кампании изменены";
    case "published":
      return "Кампания опубликована";
    case "completed":
      return "Кампания завершена";
    case "reminded":
      return "Напоминания отправлены";
    default:
      return HISTORY_EVENT_TYPE_LABELS[type];
  }
}

function formatPeriodsSummary(rawPeriods: unknown): string | null {
  if (!Array.isArray(rawPeriods) || rawPeriods.length === 0) return null;
  const formatted = rawPeriods
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const start = (item as Record<string, unknown>).start_date;
      const end = (item as Record<string, unknown>).end_date;
      if (typeof start !== "string" || typeof end !== "string") return null;
      return start === end
        ? formatDateRu(start)
        : `${formatDateRu(start)} — ${formatDateRu(end)}`;
    })
    .filter((value): value is string => value !== null);
  return formatted.length > 0 ? `Периоды: ${formatted.join("; ")}` : null;
}

function formatChangesDiff(
  rawChanges: unknown,
  labelResolver: (field: string) => string,
): string | null {
  if (!rawChanges || typeof rawChanges !== "object") return null;
  const entries = Object.entries(rawChanges as Record<string, unknown>);
  if (entries.length === 0) return null;
  const lines = entries
    .map(([field, diff]) => {
      if (!diff || typeof diff !== "object") return null;
      const oldVal = (diff as Record<string, unknown>).old;
      const newVal = (diff as Record<string, unknown>).new;
      return `${labelResolver(field)}: ${String(oldVal ?? "—")} → ${String(newVal ?? "—")}`;
    })
    .filter((value): value is string => value !== null);
  return lines.length > 0 ? lines.join("; ") : null;
}

function formatRequestDescription(
  eventType: HistoryEventType,
  comment: string | null,
  payload: Record<string, unknown>,
): string | null {
  const parts: string[] = [];
  if (comment?.trim()) parts.push(comment.trim());
  if (eventType === "returned" && Array.isArray(payload.period_ids) && payload.period_ids.length > 0) {
    parts.push(`Периоды (ID): ${payload.period_ids.join(", ")}`);
  }
  const newPeriods = formatPeriodsSummary(payload.new_periods ?? payload.periods);
  if (newPeriods && (eventType === "created" || eventType === "period_changed")) {
    parts.push(newPeriods);
  }
  return parts.length > 0 ? parts.join(". ") : null;
}

function formatGroupDescription(
  eventType: HistoryEventType,
  payload: Record<string, unknown>,
): string | null {
  const parts: string[] = [];
  const employeeName = payload.employee_full_name;
  if (typeof employeeName === "string" && employeeName.trim()) {
    parts.push(`Сотрудник: ${employeeName.trim()}`);
  }
  if (eventType === "member_added" && Array.isArray(payload.role_names) && payload.role_names.length > 0) {
    parts.push(`Роли: ${payload.role_names.join(", ")}`);
  }
  if (eventType === "role_changed") {
    const oldRoles = Array.isArray(payload.old_role_names) ? payload.old_role_names.join(", ") : "";
    const newRoles = Array.isArray(payload.new_role_names) ? payload.new_role_names.join(", ") : "";
    if (oldRoles || newRoles) {
      parts.push(`Роли: ${oldRoles || "—"} → ${newRoles || "—"}`);
    }
  }
  if (eventType === "created" && typeof payload.name === "string" && payload.name.trim()) {
    parts.push(`Название: ${payload.name.trim()}`);
  }
  const diff = formatChangesDiff(payload.changes, (field) => GROUP_FIELD_LABELS[field] ?? field);
  if (diff) parts.push(diff);
  return parts.length > 0 ? parts.join(". ") : null;
}

function formatCampaignDescription(
  eventType: HistoryEventType,
  comment: string | null,
  changes: Record<string, unknown>,
): string | null {
  const parts: string[] = [];
  if (comment?.trim()) parts.push(comment.trim());
  if (eventType === "reminded") {
    const reminded = typeof changes.reminded_count === "number" ? changes.reminded_count : null;
    const skipped = typeof changes.skipped_count === "number" ? changes.skipped_count : null;
    if (reminded !== null && skipped !== null) {
      parts.push(`Получателей: ${reminded}, пропущено: ${skipped}`);
    } else if (reminded !== null) {
      parts.push(`Получателей: ${reminded}`);
    }
    return parts.length > 0 ? parts.join(". ") : null;
  }
  const diff = formatChangesDiff(changes, getCampaignTrackedFieldLabel);
  if (diff) parts.push(diff);
  return parts.length > 0 ? parts.join(". ") : null;
}

export function mapRequestHistoryEvents(
  events: readonly VacationRequestHistoryEventResponse[],
): HistoryEvent[] {
  const mapped: HistoryEvent[] = events.map((event) => {
    const type = normalizeEventType(event.event_type);
    return {
      id: `request-${event.id}`,
      scope: "request",
      type,
      title: formatEventTitle("request", type),
      description: formatRequestDescription(type, event.comment, event.payload),
      authorId: event.actor_account_id,
      authorName: event.actor_display_name ?? "Система",
      createdAt: event.created_at,
      source: "api",
      requestId: event.request_id,
    };
  });
  return sortHistoryEvents(mapped);
}

export function mapGroupHistoryEvents(
  events: readonly ControlGroupHistoryEventResponse[],
): HistoryEvent[] {
  const mapped: HistoryEvent[] = events.map((event) => {
    const type = normalizeEventType(event.event_type);
    return {
      id: `group-${event.id}`,
      scope: "group",
      type,
      title: formatEventTitle("group", type),
      description: formatGroupDescription(type, event.payload),
      authorId: event.actor_account_id,
      authorName: event.actor_display_name ?? "Система",
      createdAt: event.created_at,
      source: "api",
      groupId: event.control_group_id,
    };
  });
  return sortHistoryEvents(mapped);
}

export function mapAuditProtocolItems(
  items: readonly AuditProtocolItemResponse[],
): HistoryEvent[] {
  return items.map((item) => {
    const type = normalizeEventType(item.event_type);
    let description: string | null = null;
    if (item.scope === "request") {
      description = formatRequestDescription(type, item.comment, item.payload);
    } else if (item.scope === "group") {
      description = formatGroupDescription(type, item.payload);
    } else {
      description = formatCampaignDescription(type, item.comment, item.payload);
    }
    return {
      id: `${item.scope}-${item.id}`,
      scope: item.scope,
      type,
      title: formatEventTitle(item.scope, type),
      description,
      authorId: item.actor_account_id,
      authorName: item.actor_display_name ?? "Система",
      createdAt: item.created_at,
      source: "api",
      requestId: item.scope === "request" ? item.entity_id : null,
      groupId: item.scope === "group" ? item.entity_id : null,
      campaignId: item.scope === "campaign" ? item.entity_id : null,
    };
  });
}

export function buildCampaignHistoryEvents(
  campaign: CampaignDetailResponse | null,
): HistoryEvent[] {
  if (!campaign) return [];
  const events: HistoryEvent[] = campaign.events.map((event) => {
    const type = normalizeEventType(event.event_type);
    return {
      id: `campaign-${event.id}`,
      scope: "campaign",
      type,
      title: formatEventTitle("campaign", type),
      description: formatCampaignDescription(type, event.comment, event.changes),
      authorId: event.actor_account_id,
      authorName: event.actor_display_name ?? "Система",
      createdAt: event.created_at,
      source: "api",
      campaignId: campaign.id,
    };
  });
  return sortHistoryEvents(events);
}

export function getHistoryAuthorOptions(events: readonly HistoryEvent[]): HistoryAuthorOption[] {
  const byId = new Map<string, string>();
  for (const event of events) {
    if (event.authorId != null) {
      const key = String(event.authorId);
      if (!byId.has(key)) byId.set(key, event.authorName);
    }
  }
  return Array.from(byId.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((left, right) => left.name.localeCompare(right.name, "ru"));
}

export type HistoryProtocol = {
  schema_version: "1.0";
  generated_at: string;
  scope: HistoryScope;
  entity: { id: number | null; title: string };
  filters: {
    type: HistoryEventType | "all";
    author_id: number | null;
    date_from: string;
    date_to: string;
  };
  total: number;
  items: AuditProtocolItemResponse[];
};

export function buildHistoryProtocol(input: {
  generatedAt?: string;
  scope: HistoryScope;
  entity: { id: number | null; title: string };
  filters: HistoryFilters;
  total: number;
  items: readonly AuditProtocolItemResponse[];
}): HistoryProtocol {
  const authorId =
    input.filters.authorId !== "all" && /^\d+$/.test(input.filters.authorId)
      ? Number(input.filters.authorId)
      : null;
  return {
    schema_version: "1.0",
    generated_at: input.generatedAt ?? new Date().toISOString(),
    scope: input.scope,
    entity: input.entity,
    filters: {
      type: input.filters.type,
      author_id: authorId,
      date_from: input.filters.dateFrom,
      date_to: input.filters.dateTo,
    },
    total: input.total,
    items: [...input.items],
  };
}

export function serializeHistoryProtocol(protocol: HistoryProtocol): string {
  return JSON.stringify(protocol, null, 2);
}

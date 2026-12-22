import { describe, expect, it } from "vitest";

import type { AuditEvent } from "@/features/manager-workflow";
import type {
  CampaignDetailResponse,
  ControlGroupListItemResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

import {
  buildCampaignHistoryEvents,
  buildGroupHistoryEvents,
  buildHistoryProtocol,
  buildRequestHistoryEvents,
  filterHistoryEvents,
  getHistoryAuthors,
  serializeHistoryProtocol,
} from "./history";

const request: VacationRequestResponse = {
  id: 101,
  employee_id: 1,
  employee_full_name: "Кузнецова Анна Ивановна",
  planning_year: 2026,
  status: "approved",
  periods: [
    {
      id: 1001,
      start_date: "2026-06-01",
      end_date: "2026-06-14",
      calendar_days: 14,
      vacation_days: 14,
      excluded_holidays: 0,
      unverified_years: [],
      needs_revision: false,
      revision_note: null,
      sort_order: 0,
    },
  ],
  total_calendar_days: 14,
  total_vacation_days: 14,
  total_excluded_holidays: 0,
  unverified_years: [],
  comment: "Прошу согласовать заранее",
  submitted_at: "2026-11-01T08:00:00Z",
  reviewer_id: 2,
  reviewer_full_name: "Ярослав Вотинов",
  reviewed_at: "2026-12-01T10:15:00Z",
  decision_comment: "Согласовано с учётом графика команды",
  created_at: "2026-11-01T08:00:00Z",
  updated_at: "2026-12-01T10:15:00Z",
};

const auditEvents: AuditEvent[] = [
  {
    id: "audit-1",
    requestId: 101,
    groupId: 10,
    type: "returned",
    title: "Заявка возвращена на доработку",
    description: "Причина: Коллизия взаимозаменяемости",
    authorName: "Руководитель",
    createdAt: "2026-11-15T09:00:00Z",
  },
  {
    id: "audit-2",
    requestId: 102,
    groupId: 10,
    type: "approved",
    title: "Заявка согласована",
    description: "Другая заявка",
    authorName: "Руководитель",
    createdAt: "2026-11-20T09:00:00Z",
  },
];

const group: ControlGroupListItemResponse = {
  id: 10,
  name: "Платёжный контур",
  description: null,
  is_active: true,
  active_members_count: 2,
  created_at: "2026-01-10T12:00:00Z",
  updated_at: "2026-02-11T12:00:00Z",
};

const campaign: CampaignDetailResponse = {
  id: 7,
  year: 2026,
  status: "active",
  intake_start_date: "2026-10-01",
  intake_end_date: "2026-10-31",
  approval_start_date: "2026-11-01",
  approval_end_date: "2026-11-15",
  min_continuous_days: 14,
  max_periods: 3,
  responsible_account_id: 2,
  responsible_display_name: "Ярослав Вотинов",
  active_employees_total: 40,
  active_groups_total: 4,
  filled_employees_count: 15,
  progress_percent: 37.5,
  published_at: "2026-10-01T09:00:00Z",
  completed_at: null,
  created_at: "2026-09-20T09:00:00Z",
  updated_at: "2026-10-01T09:00:00Z",
  events: [
    {
      id: 1,
      event_type: "created",
      actor_account_id: 2,
      actor_display_name: "Ярослав Вотинов",
      comment: null,
      changes: {},
      created_at: "2026-09-20T09:00:00Z",
    },
    {
      id: 2,
      event_type: "updated",
      actor_account_id: 2,
      actor_display_name: "Ярослав Вотинов",
      comment: "Уточнили сроки",
      changes: { intake_end_date: { old: "2026-10-20", new: "2026-10-31" } },
      created_at: "2026-09-25T10:00:00Z",
    },
    {
      id: 3,
      event_type: "published",
      actor_account_id: 2,
      actor_display_name: "Ярослав Вотинов",
      comment: null,
      changes: {},
      created_at: "2026-10-01T09:00:00Z",
    },
  ],
};

describe("audit-history model (R7)", () => {
  it("строит историю заявки из реального API и mock-событий с источниками", () => {
    const events = buildRequestHistoryEvents({
      requestId: 101,
      request,
      employeeName: "Кузнецова Анна Ивановна",
      mockEvents: auditEvents,
    });

    expect(events.map((event) => event.type)).toEqual([
      "approved_with_reason",
      "returned",
      "created",
      "submitted",
      "comment",
    ]);
    expect(events.map((event) => event.source)).toEqual([
      "api",
      "mock",
      "api",
      "demo",
      "api",
    ]);
    expect(events.find((event) => event.type === "approved_with_reason")).toMatchObject({
      title: "Согласовано с обоснованием",
      authorName: "Ярослав Вотинов",
      description: "Комментарий: Согласовано с учётом графика команды",
    });
    expect(events.find((event) => event.type === "returned")).toMatchObject({
      source: "mock",
      authorName: "Руководитель",
    });
    expect(events.find((event) => event.type === "submitted")).toMatchObject({
      source: "demo",
      description: expect.stringContaining("submitted_at"),
    });
    expect(events.some((event) => event.requestId === 102)).toBe(false);
  });

  it("строит историю группы и кампании и фильтрует события по типу, автору и дате", () => {
    const groupEvents = buildGroupHistoryEvents({ group, mockEvents: auditEvents });
    expect(groupEvents.map((event) => event.type)).toEqual([
      "approved",
      "returned",
      "group_updated",
      "group_created",
    ]);
    expect(groupEvents.find((event) => event.type === "group_created")?.source).toBe(
      "demo",
    );
    expect(groupEvents.find((event) => event.type === "returned")?.source).toBe("mock");

    const campaignEvents = buildCampaignHistoryEvents(campaign);
    expect(campaignEvents.map((event) => event.type)).toEqual([
      "campaign_published",
      "campaign_updated",
      "campaign_created",
    ]);
    expect(campaignEvents.every((event) => event.source === "api")).toBe(true);
    expect(campaignEvents.find((event) => event.type === "campaign_updated")).toMatchObject({
      authorName: "Ярослав Вотинов",
      description:
        "Уточнили сроки. Окончание приёма пожеланий: 2026-10-20 → 2026-10-31",
    });

    const events = buildRequestHistoryEvents({
      requestId: 101,
      request,
      employeeName: "Кузнецова Анна Ивановна",
      mockEvents: auditEvents,
    });
    expect(getHistoryAuthors(events)).toEqual([
      "Кузнецова Анна Ивановна",
      "Руководитель",
      "Ярослав Вотинов",
    ]);
    expect(
      filterHistoryEvents(events, {
        type: "returned",
        author: "all",
        dateFrom: "",
        dateTo: "",
      }).map((event) => event.id),
    ).toEqual(["audit-1"]);
    expect(
      filterHistoryEvents(events, {
        type: "all",
        author: "Кузнецова Анна Ивановна",
        dateFrom: "",
        dateTo: "",
      }).every((event) => event.authorName === "Кузнецова Анна Ивановна"),
    ).toBe(true);
    expect(
      filterHistoryEvents(events, {
        type: "all",
        author: "all",
        dateFrom: "2026-12-01",
        dateTo: "2026-12-31",
      }).map((event) => event.type),
    ).toEqual(["approved_with_reason"]);
  });

  it("формирует сериализуемый протокол истории", () => {
    const events = buildCampaignHistoryEvents(campaign);
    const protocol = buildHistoryProtocol({
      generatedAt: "2026-12-22T10:00:00.000Z",
      scope: "campaign",
      entity: { id: 7, title: "Кампания 2026" },
      filters: { type: "all", author: "all", dateFrom: "", dateTo: "" },
      events,
    });
    expect(protocol.schema_version).toBe("1.0");
    expect(protocol.events).toHaveLength(3);

    const parsed = JSON.parse(serializeHistoryProtocol(protocol)) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      schema_version: "1.0",
      generated_at: "2026-12-22T10:00:00.000Z",
      scope: "campaign",
      entity: { id: 7, title: "Кампания 2026" },
    });
  });
});

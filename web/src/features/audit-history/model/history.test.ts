import { describe, expect, it } from "vitest";

import type {
  AuditProtocolItemResponse,
  CampaignDetailResponse,
  ControlGroupHistoryEventResponse,
  VacationRequestHistoryEventResponse,
} from "@/shared/api/types";

import {
  buildCampaignHistoryEvents,
  buildHistoryProtocol,
  getHistoryAuthorOptions,
  mapAuditProtocolItems,
  mapGroupHistoryEvents,
  mapRequestHistoryEvents,
  serializeHistoryProtocol,
} from "./history";

const requestEvents: VacationRequestHistoryEventResponse[] = [
  {
    id: 2,
    request_id: 101,
    event_type: "returned",
    actor_account_id: 2,
    actor_display_name: "Ярослав Вотинов",
    comment: "Выберите другие даты",
    payload: { reason: "collision", period_ids: [1001, 1002] },
    is_draft_event: false,
    created_at: "2026-11-15T09:00:00Z",
  },
  {
    id: 1,
    request_id: 101,
    event_type: "created",
    actor_account_id: 5,
    actor_display_name: "Кузнецова Анна Ивановна",
    comment: "Исходный черновик",
    payload: {
      periods: [{ id: 1001, start_date: "2026-06-01", end_date: "2026-06-14", vacation_days: 14 }],
    },
    is_draft_event: true,
    created_at: "2026-11-01T08:00:00Z",
  },
];

const groupEvents: ControlGroupHistoryEventResponse[] = [
  {
    id: 11,
    control_group_id: 10,
    event_type: "role_changed",
    actor_account_id: 1,
    actor_display_name: "Администратор системы",
    payload: {
      employee_id: 5,
      employee_full_name: "Кузнецова Анна Ивановна",
      old_role_names: ["Аналитик"],
      new_role_names: ["Аналитик", "Лид"],
    },
    created_at: "2026-02-11T12:00:00Z",
  },
  {
    id: 10,
    control_group_id: 10,
    event_type: "created",
    actor_account_id: 1,
    actor_display_name: "Администратор системы",
    payload: { name: "Платёжный контур" },
    created_at: "2026-01-10T12:00:00Z",
  },
];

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
    {
      id: 4,
      event_type: "reminded",
      actor_account_id: 2,
      actor_display_name: "Ярослав Вотинов",
      comment: null,
      changes: { reminded_count: 12, skipped_count: 3 },
      created_at: "2026-10-05T10:00:00Z",
    },
  ],
};

const protocolItems: AuditProtocolItemResponse[] = [
  {
    id: 3,
    scope: "campaign",
    entity_id: 7,
    entity_title: "Кампания 2026",
    event_type: "published",
    actor_account_id: 2,
    actor_display_name: "Ярослав Вотинов",
    comment: null,
    payload: {},
    is_draft_event: false,
    created_at: "2026-10-01T09:00:00Z",
  },
  {
    id: 2,
    scope: "request",
    entity_id: 101,
    entity_title: "Кузнецова Анна Ивановна · 2026",
    event_type: "returned",
    actor_account_id: 2,
    actor_display_name: "Ярослав Вотинов",
    comment: "Выберите другие даты",
    payload: { period_ids: [1001, 1002] },
    is_draft_event: false,
    created_at: "2026-11-15T09:00:00Z",
  },
];

describe("audit-history model (R7)", () => {
  it("преобразует серверные события заявки, группы и кампании без mock/demo", () => {
    const mappedRequest = mapRequestHistoryEvents(requestEvents);
    expect(mappedRequest.map((event) => event.type)).toEqual(["returned", "created"]);
    expect(mappedRequest.every((event) => event.source === "api")).toBe(true);
    expect(mappedRequest[0]?.description).toContain("1001, 1002");
    expect(mappedRequest[1]?.description).toContain("1 июня 2026 — 14 июня 2026");

    expect(getHistoryAuthorOptions(mappedRequest)).toEqual([
      { id: "5", name: "Кузнецова Анна Ивановна" },
      { id: "2", name: "Ярослав Вотинов" },
    ]);

    const mappedGroup = mapGroupHistoryEvents(groupEvents);
    expect(mappedGroup.map((event) => event.type)).toEqual(["role_changed", "created"]);
    expect(mappedGroup[0]).toMatchObject({
      title: "Изменены роли участника",
      authorName: "Администратор системы",
      source: "api",
    });
    expect(mappedGroup[0]?.description).toContain("Аналитик → Аналитик, Лид");

    const mappedCampaign = buildCampaignHistoryEvents(campaign);
    expect(mappedCampaign.map((event) => event.type)).toEqual([
      "reminded",
      "published",
      "updated",
      "created",
    ]);
    expect(mappedCampaign[0]?.description).toBe("Получателей: 12, пропущено: 3");
    expect(mappedCampaign[2]?.description).toContain(
      "Окончание приёма пожеланий: 2026-10-20 → 2026-10-31",
    );
  });

  it("преобразует элементы /audit/protocol и формирует JSON-протокол с author_id", () => {
    const mapped = mapAuditProtocolItems(protocolItems);
    expect(mapped.map((item) => item.scope)).toEqual(["campaign", "request"]);
    expect(mapped.map((item) => item.title)).toEqual([
      "Кампания опубликована",
      "Заявка возвращена на доработку",
    ]);

    const protocol = buildHistoryProtocol({
      generatedAt: "2026-12-22T10:00:00.000Z",
      scope: "request",
      entity: { id: 101, title: "Заявка 101" },
      filters: { type: "returned", authorId: "2", dateFrom: "2026-11-01", dateTo: "2026-11-30" },
      total: 1,
      items: [protocolItems[1]],
    });
    const parsed = JSON.parse(serializeHistoryProtocol(protocol)) as Record<string, unknown>;
    expect(parsed).toMatchObject({
      schema_version: "1.0",
      generated_at: "2026-12-22T10:00:00.000Z",
      scope: "request",
      total: 1,
      filters: {
        type: "returned",
        author_id: 2,
        date_from: "2026-11-01",
        date_to: "2026-11-30",
      },
    });
  });
});

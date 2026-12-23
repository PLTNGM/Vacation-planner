import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import type {
  AuditProtocolItemResponse,
  CampaignDetailResponse,
  CampaignResponse,
  ControlGroupHistoryEventResponse,
  ControlGroupListItemResponse,
  VacationRequestHistoryEventResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

import { HistoryPage } from "./HistoryPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const groups: ControlGroupListItemResponse[] = [
  {
    id: 10,
    name: "Платёжный контур",
    description: null,
    is_active: true,
    active_members_count: 2,
    created_at: "2026-01-10T12:00:00Z",
    updated_at: "2026-02-11T12:00:00Z",
  },
];

const requests: VacationRequestResponse[] = [
  {
    id: 101,
    employee_id: 1,
    employee_full_name: "Кузнецова Анна Ивановна",
    planning_year: 2026,
    status: "approved",
    periods: [
      {
        id: 1010,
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
  },
];

const requestHistory: VacationRequestHistoryEventResponse[] = [
  {
    id: 3,
    request_id: 101,
    event_type: "approved_with_reason",
    actor_account_id: 2,
    actor_display_name: "Ярослав Вотинов",
    comment: "Согласовано с учётом графика команды",
    payload: { force: true },
    is_draft_event: false,
    created_at: "2026-12-01T10:15:00Z",
  },
  {
    id: 2,
    request_id: 101,
    event_type: "returned",
    actor_account_id: 2,
    actor_display_name: "Ярослав Вотинов",
    comment: "Выберите другие даты",
    payload: { reason: "collision", period_ids: [1010] },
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
    payload: {},
    is_draft_event: true,
    created_at: "2026-11-01T08:00:00Z",
  },
];

const groupHistory: ControlGroupHistoryEventResponse[] = [
  {
    id: 11,
    control_group_id: 10,
    event_type: "member_added",
    actor_account_id: 1,
    actor_display_name: "Администратор системы",
    payload: {
      employee_id: 1,
      employee_full_name: "Кузнецова Анна Ивановна",
      role_names: ["Аналитик"],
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

const campaignSummary: CampaignResponse = {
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
};

const campaignDetail: CampaignDetailResponse = {
  ...campaignSummary,
  events: [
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
      id: 1,
      event_type: "created",
      actor_account_id: 2,
      actor_display_name: "Ярослав Вотинов",
      comment: null,
      changes: {},
      created_at: "2026-09-20T09:00:00Z",
    },
  ],
};

const protocolDataset: AuditProtocolItemResponse[] = [
  ...requestHistory.map((item) => ({
    id: item.id,
    scope: "request" as const,
    entity_id: item.request_id,
    entity_title: "Кузнецова Анна Ивановна · 2026",
    event_type: item.event_type,
    actor_account_id: item.actor_account_id,
    actor_display_name: item.actor_display_name,
    comment: item.comment,
    payload: item.payload,
    is_draft_event: item.is_draft_event,
    created_at: item.created_at,
  })),
  ...groupHistory.map((item) => ({
    id: item.id,
    scope: "group" as const,
    entity_id: item.control_group_id,
    entity_title: "Платёжный контур",
    event_type: item.event_type,
    actor_account_id: item.actor_account_id,
    actor_display_name: item.actor_display_name,
    comment: null,
    payload: item.payload,
    is_draft_event: false,
    created_at: item.created_at,
  })),
  ...campaignDetail.events.map((item) => ({
    id: item.id,
    scope: "campaign" as const,
    entity_id: 7,
    entity_title: "Кампания 2026",
    event_type: item.event_type,
    actor_account_id: item.actor_account_id,
    actor_display_name: item.actor_display_name,
    comment: item.comment,
    payload: item.changes,
    is_draft_event: false,
    created_at: item.created_at,
  })),
];

function renderHistory(initialEntry = "/admin/history?request_id=101") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={client}>
        <YearProvider defaultYear={2026} enabled={false}>
          <ToastProvider>
            <Routes>
              <Route path="/admin/history" element={<HistoryPage />} />
            </Routes>
          </ToastProvider>
        </YearProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("HistoryPage (R7)", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const createObjectUrlSpy = vi.fn(() => "blob:history-protocol");

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    createObjectUrlSpy.mockClear();

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/control-groups/10/history") {
        return Promise.resolve(jsonResponse(groupHistory));
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({ items: requests, total: requests.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests/101/history") {
        return Promise.resolve(jsonResponse(requestHistory));
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({ items: [campaignSummary], total: 1, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/7") {
        return Promise.resolve(jsonResponse(campaignDetail));
      }
      if (url.pathname === "/api/v1/audit/protocol") {
        const scopeParam = url.searchParams.get("scope");
        const entityParam = url.searchParams.get("entity_id");
        const typeParam = url.searchParams.get("type");
        const authorParam = url.searchParams.get("author_id");
        const dateFrom = url.searchParams.get("date_from");
        const dateTo = url.searchParams.get("date_to");
        const filtered = protocolDataset.filter((item) => {
          if (scopeParam && item.scope !== scopeParam) return false;
          if (entityParam && item.entity_id !== Number(entityParam)) return false;
          if (typeParam && item.event_type !== typeParam) return false;
          if (authorParam && item.actor_account_id !== Number(authorParam)) return false;
          const datePart = item.created_at.slice(0, 10);
          if (dateFrom && datePart < dateFrom) return false;
          if (dateTo && datePart > dateTo) return false;
          return true;
        });
        return Promise.resolve(
          jsonResponse({
            schema_version: "1.0",
            items: filtered,
            total: filtered.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it("загружает историю заявки через серверный API, фильтрует по author_id и выгружает протокол", async () => {
    renderHistory();

    expect(screen.getByRole("heading", { name: "История и аудит" })).toBeInTheDocument();
    const timeline = await screen.findByRole("list", { name: "Таймлайн событий" });

    expect(within(timeline).getByText("Заявка создана")).toBeInTheDocument();
    expect(within(timeline).getByText("Заявка возвращена на доработку")).toBeInTheDocument();
    expect(within(timeline).getByText("Согласовано с обоснованием")).toBeInTheDocument();
    expect(within(timeline).getAllByText("API")).toHaveLength(3);
    expect(screen.queryByRole("note", { name: "Требования к backend для истории" })).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Автор" }), "5");
    await waitFor(() => {
      expect(screen.getByText("Показано событий: 1 из 1")).toBeInTheDocument();
    });
    expect(
      fetchMock.mock.calls.some(([input]) => {
        const url = new URL(String(input), "http://localhost");
        return (
          url.pathname === "/api/v1/audit/protocol" &&
          url.searchParams.get("scope") === "request" &&
          url.searchParams.get("entity_id") === "101" &&
          url.searchParams.get("author_id") === "5"
        );
      }),
    ).toBe(true);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Автор" }), "all");
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "2026-12-01" } });
    await waitFor(() => {
      expect(screen.getByText("Показано событий: 1 из 1")).toBeInTheDocument();
      const filteredTimeline = screen.getByRole("list", { name: "Таймлайн событий" });
      expect(within(filteredTimeline).getByText("Согласовано с обоснованием")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Выгрузить протокол" }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Протокол истории сформирован")).toBeInTheDocument();
  });

  it("загружает историю контрольной группы и кампании через реальные API", async () => {
    renderHistory("/admin/history?group_id=10");

    const groupTimeline = await screen.findByRole("list", { name: "Таймлайн событий" });
    expect(within(groupTimeline).getByText("Контрольная группа создана")).toBeInTheDocument();
    expect(within(groupTimeline).getByText("Добавлен участник")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Кампания" }));
    const campaignTimeline = await screen.findByRole("list", { name: "Таймлайн событий" });
    expect(within(campaignTimeline).getByText("Параметры кампании изменены")).toBeInTheDocument();
    expect(within(campaignTimeline).getByText("Кампания создана")).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import {
  recordReturnForRevision,
  resetMockWorkflowStore,
} from "@/features/manager-workflow";
import type {
  CampaignDetailResponse,
  CampaignResponse,
  ControlGroupListItemResponse,
  EmployeeResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

import { HistoryPage } from "./HistoryPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const employees: EmployeeResponse[] = [
  {
    id: 1,
    last_name: "Кузнецова",
    first_name: "Анна",
    middle_name: "Ивановна",
    full_name: "Кузнецова Анна Ивановна",
    email: "kuznetsova@company.ru",
    tab_number: "T-1",
    department: "ИТ",
    position: "Аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    last_name: "Соколов",
    first_name: "Дмитрий",
    middle_name: null,
    full_name: "Соколов Дмитрий",
    email: "sokolov@company.ru",
    tab_number: "T-2",
    department: "ИТ",
    position: "Программист",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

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
  {
    id: 102,
    employee_id: 2,
    employee_full_name: "Соколов Дмитрий",
    planning_year: 2026,
    status: "pending",
    periods: [
      {
        id: 1020,
        start_date: "2026-07-06",
        end_date: "2026-07-19",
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
    comment: null,
    submitted_at: "2026-11-05T09:00:00Z",
    reviewer_id: null,
    reviewer_full_name: null,
    reviewed_at: null,
    decision_comment: null,
    created_at: "2026-11-05T09:00:00Z",
    updated_at: "2026-11-05T09:00:00Z",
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
    resetMockWorkflowStore();
    recordReturnForRevision({
      requestId: 101,
      groupId: 10,
      reasonLabel: "Коллизия взаимозаменяемости",
      comment: "Выберите другие даты",
      periodLabel: "1 июня 2026 — 14 июня 2026",
      authorName: "Руководитель",
    });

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
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({ items: employees, total: employees.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({ items: requests, total: requests.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: [campaignSummary],
            total: 1,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/7") {
        return Promise.resolve(jsonResponse(campaignDetail));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    fetchMock.mockReset();
  });

  it("показывает историю заявки из API и mock-слоя, фильтрует и выгружает протокол", async () => {
    renderHistory();

    expect(screen.getByRole("heading", { name: "История и аудит" })).toBeInTheDocument();
    let timeline = await screen.findByRole("list", { name: "Таймлайн событий" });

    await waitFor(() => {
      expect(within(timeline).getByText("Заявка создана")).toBeInTheDocument();
    });
    expect(within(timeline).getByText("Заявка отправлена на согласование")).toBeInTheDocument();
    expect(within(timeline).getByText("Комментарий сотрудника")).toBeInTheDocument();
    expect(within(timeline).getByText("Согласовано с обоснованием")).toBeInTheDocument();
    expect(within(timeline).getByText("Заявка возвращена на доработку")).toBeInTheDocument();
    expect(within(timeline).getAllByText("API").length).toBeGreaterThanOrEqual(3);
    expect(within(timeline).getByText("Макет (нужен backend)")).toBeInTheDocument();
    expect(within(timeline).getAllByText("Демо (mock-сессия)").length).toBeGreaterThan(0);

    const note = screen.getByRole("note", { name: "Требования к backend для истории" });
    expect(note).toHaveTextContent("GET /api/v1/vacation-requests/{id}/history");
    expect(note).toHaveTextContent("GET /api/v1/audit/protocol");

    // Фильтр по типу события
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Тип события" }), "returned");
    await waitFor(() => {
      expect(screen.getByText("Показано событий: 1 из 5")).toBeInTheDocument();
    });
    expect(within(timeline).getByText("Заявка возвращена на доработку")).toBeInTheDocument();
    expect(within(timeline).queryByText("Заявка создана")).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Тип события" }), "all");

    // Фильтр по автору
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Автор" }), "Руководитель");
    await waitFor(() => {
      expect(within(timeline).getByText("Заявка возвращена на доработку")).toBeInTheDocument();
    });
    expect(within(timeline).queryByText("Заявка создана")).not.toBeInTheDocument();
    expect(within(timeline).getByText("Возврат на доработку")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Автор" }), "all");

    // Фильтр по дате: 1 декабря 2026 — только согласование из API
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "2026-12-01" } });
    await waitFor(() => {
      expect(within(timeline).getByText("Согласовано с обоснованием")).toBeInTheDocument();
    });
    expect(within(timeline).queryByText("Заявка создана")).not.toBeInTheDocument();

    // Пустое состояние при фильтре без совпадений
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "2030-01-01" } });
    fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "2030-01-02" } });
    expect(await screen.findByText("События не найдены")).toBeInTheDocument();
    expect(
      screen.getByText("Попробуйте изменить фильтры по типу события, автору или дате."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Выгрузить протокол" })).toBeDisabled();

    // Сброс фильтров и выгрузка протокола
    fireEvent.change(screen.getByLabelText("С даты"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("По дату"), { target: { value: "" } });
    timeline = await screen.findByRole("list", { name: "Таймлайн событий" });
    await waitFor(() => {
      expect(within(timeline).getByText("Заявка создана")).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole("button", { name: "Выгрузить протокол" }));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Протокол истории сформирован")).toBeInTheDocument();

    // Переключение заявки: события mock-слоя другой заявки не попадают в таймлайн
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Объект истории" }), "102");
    timeline = await screen.findByRole("list", { name: "Таймлайн событий" });
    await waitFor(() => {
      expect(within(timeline).getByText("Заявка создана")).toBeInTheDocument();
    });
    expect(within(timeline).queryByText("Согласовано с обоснованием")).not.toBeInTheDocument();
    expect(within(timeline).queryByText("Заявка возвращена на доработку")).not.toBeInTheDocument();
  });

  it("показывает историю контрольной группы с макетными и mock-событиями", async () => {
    renderHistory("/admin/history?group_id=10");

    const timeline = await screen.findByRole("list", { name: "Таймлайн событий" });
    await waitFor(() => {
      expect(
        within(timeline).getByText("Контрольная группа «Платёжный контур» создана"),
      ).toBeInTheDocument();
    });
    expect(
      within(timeline).getByText("Контрольная группа «Платёжный контур» обновлена"),
    ).toBeInTheDocument();
    expect(within(timeline).getByText("Заявка возвращена на доработку")).toBeInTheDocument();
    expect(within(timeline).getAllByText("Макет (нужен backend)").length).toBeGreaterThanOrEqual(2);
    expect(within(timeline).getAllByText("Демо (mock-сессия)").length).toBeGreaterThan(0);

    const note = screen.getByRole("note", { name: "Требования к backend для истории" });
    expect(note).toHaveTextContent("GET /api/v1/control-groups/{id}/history");

    const tabs = screen.getByRole("tablist", { name: "Объект истории" });
    expect(within(tabs).getByRole("tab", { name: "Контрольная группа" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("показывает реальные события кампании из API и переключается между объектами", async () => {
    renderHistory("/admin/history?request_id=101");
    await screen.findByRole("list", { name: "Таймлайн событий" });

    await userEvent.click(screen.getByRole("tab", { name: "Кампания" }));
    const timeline = await screen.findByRole("list", { name: "Таймлайн событий" });
    await waitFor(() => {
      expect(within(timeline).getByText("Кампания создана")).toBeInTheDocument();
    });
    expect(within(timeline).getByText("Параметры кампании изменены")).toBeInTheDocument();
    expect(within(timeline).getByText("Кампания опубликована")).toBeInTheDocument();
    expect(
      within(timeline).getByText(
        "Уточнили сроки. Окончание приёма пожеланий: 2026-10-20 → 2026-10-31",
      ),
    ).toBeInTheDocument();
    expect(within(timeline).getAllByText("Автор: Ярослав Вотинов").length).toBe(3);
    expect(within(timeline).queryByText("Демо (mock-сессия)")).not.toBeInTheDocument();

    const note = screen.getByRole("note", { name: "Требования к backend для истории" });
    expect(note).toHaveTextContent("GET /api/v1/campaigns/{id}");
    expect(note).toHaveTextContent("GET /api/v1/audit/protocol");

    // Возврат к вкладке заявки
    await userEvent.click(screen.getByRole("tab", { name: "Заявка" }));
    await waitFor(() => {
      expect(
        within(screen.getByRole("list", { name: "Таймлайн событий" })).getByText(
          "Заявка создана",
        ),
      ).toBeInTheDocument();
    });
  });
});

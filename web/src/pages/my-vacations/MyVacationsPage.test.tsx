import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AuthContext,
  type AuthContextValue,
  type AuthUser,
} from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import type { VacationRequestMessageResponse, VacationRequestResponse } from "@/shared/api/types";

import { MyVacationsPage } from "./MyVacationsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const employeeUser: AuthUser = {
  id: 2,
  employeeId: 10,
  name: "Кузнецова Анна Ивановна",
  email: "employee@vacation.local",
  systemRole: "employee",
};

const campaign = {
  id: 7,
  year: 2026,
  status: "active",
  intake_start_date: "2026-01-01",
  intake_end_date: "2026-12-31",
  approval_start_date: "2026-11-01",
  approval_end_date: "2026-12-31",
  min_continuous_days: 14,
  max_periods: 3,
  responsible_account_id: 1,
  responsible_display_name: "Ярослав Вотинов",
  active_employees_total: 40,
  active_groups_total: 4,
  filled_employees_count: 15,
  progress_percent: 37.5,
  published_at: null,
  completed_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const balance = {
  employee_id: 10,
  employee_full_name: "Кузнецова Анна Ивановна",
  is_active: true,
  annual_vacation_days: 28,
  total_balance: 28,
  reserved_days: 0,
  available_balance: 28,
  used_days: 0,
  accrued_years: [2026],
};

function daysBetween(startDate: string, endDate: string): number {
  return Math.round(
    (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000,
  ) + 1;
}

function calculationResponse(periods: { start_date: string; end_date: string }[]) {
  const juneHoliday = "2026-06-12";
  const results = periods.map((period) => {
    const calendarDays = daysBetween(period.start_date, period.end_date);
    const holiday =
      period.start_date <= juneHoliday && period.end_date >= juneHoliday ? 1 : 0;
    return {
      start_date: period.start_date,
      end_date: period.end_date,
      calendar_days: calendarDays,
      vacation_days: calendarDays - holiday,
      excluded_holidays: holiday,
    };
  });
  return {
    periods: results,
    total: {
      calendar_days: results.reduce((sum, period) => sum + period.calendar_days, 0),
      vacation_days: results.reduce((sum, period) => sum + period.vacation_days, 0),
      excluded_holidays: results.reduce((sum, period) => sum + period.excluded_holidays, 0),
    },
    unverified_years: [],
  };
}

function makeApiRequest(overrides?: Partial<VacationRequestResponse>): VacationRequestResponse {
  return {
    id: 501,
    employee_id: 10,
    employee_full_name: "Кузнецова Анна Ивановна",
    planning_year: 2026,
    status: "pending",
    periods: [
      {
        id: 5010,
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
    comment: null,
    submitted_at: "2026-01-15T10:00:00Z",
    reviewer_id: null,
    reviewer_full_name: null,
    reviewed_at: null,
    decision_comment: null,
    created_at: "2026-01-15T10:00:00Z",
    updated_at: "2026-01-15T10:00:00Z",
    ...overrides,
  };
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const authValue: AuthContextValue = {
    user: employeeUser,
    isLoading: false,
    signIn: vi.fn(async () => employeeUser),
    registerByInvite: vi.fn(async () => employeeUser),
    signOut: vi.fn(async () => undefined),
  };
  return render(
    <MemoryRouter initialEntries={["/my-vacations"]}>
      <AuthContext.Provider value={authValue}>
        <QueryClientProvider client={client}>
          <YearProvider defaultYear={2026} enabled={false}>
            <ToastProvider>
              <Routes>
                <Route path="/my-vacations" element={<MyVacationsPage />} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

type MockOptions = {
  requests?: VacationRequestResponse[];
  messagesByRequest?: Record<number, VacationRequestMessageResponse[]>;
  cancelled?: boolean;
};

function mockApi(options: MockOptions = {}) {
  const requests: VacationRequestResponse[] = (options.requests ?? []).map((req) => ({ ...req }));
  const messagesByRequest: Record<number, VacationRequestMessageResponse[]> = {
    ...(options.messagesByRequest ?? {}),
  };
  let nextId = 700;
  let nextPeriodId = 7000;
  let nextMessageId = 9000;
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    if (url.pathname === "/api/v1/campaigns") {
      return Promise.resolve(
        jsonResponse({ items: [campaign], total: 1, limit: 200, offset: 0 }),
      );
    }
    if (url.pathname === "/api/v1/employees/10/vacation-balance") {
      return Promise.resolve(jsonResponse(balance));
    }
    if (url.pathname === "/api/v1/employees/10/responsible-managers") {
      return Promise.resolve(
        jsonResponse({
          employee_id: 10,
          scope_tier: "groups",
          items: [
            {
              account_id: 3,
              employee_id: 30,
              display_name: "Петрова Мария Сергеевна",
              system_role: "manager",
              responsibility_scope: "groups",
            },
          ],
        }),
      );
    }
    if (url.pathname === "/api/v1/vacation-requests" && method === "GET") {
      if (options.cancelled) {
        return Promise.resolve(
          jsonResponse({
            items: requests.map((request) => ({ ...request, status: "cancelled" })),
            total: requests.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      return Promise.resolve(
        jsonResponse({ items: requests, total: requests.length, limit: 200, offset: 0 }),
      );
    }
    if (url.pathname === "/api/v1/vacation-requests" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        employee_id: number;
        periods: { start_date: string; end_date: string }[];
        comment?: string | null;
      };
      const calc = calculationResponse(body.periods);
      const id = nextId++;
      const created: VacationRequestResponse = {
        id,
        employee_id: body.employee_id,
        employee_full_name: "Кузнецова Анна Ивановна",
        planning_year: Number(body.periods[0]?.start_date.slice(0, 4) ?? 2026),
        status: "draft",
        periods: calc.periods.map((period, index) => ({
          id: nextPeriodId++,
          start_date: period.start_date,
          end_date: period.end_date,
          calendar_days: period.calendar_days,
          vacation_days: period.vacation_days,
          excluded_holidays: period.excluded_holidays,
          unverified_years: [],
          needs_revision: false,
          revision_note: null,
          sort_order: index,
        })),
        total_calendar_days: calc.total.calendar_days,
        total_vacation_days: calc.total.vacation_days,
        total_excluded_holidays: calc.total.excluded_holidays,
        unverified_years: [],
        comment: body.comment ?? null,
        submitted_at: null,
        reviewer_id: null,
        reviewer_full_name: null,
        reviewed_at: null,
        decision_comment: null,
        created_at: "2026-01-15T10:00:00Z",
        updated_at: "2026-01-15T10:00:00Z",
      };
      requests.push(created);
      return Promise.resolve(jsonResponse(created, 201));
    }
    const patchMatch = /^\/api\/v1\/vacation-requests\/(\d+)$/.exec(url.pathname);
    if (patchMatch && method === "PATCH") {
      const requestId = Number(patchMatch[1]);
      const target = requests.find((item) => item.id === requestId);
      if (!target) {
        return Promise.resolve(jsonResponse({ detail: "Not found" }, 404));
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        periods?: { id?: number; start_date: string; end_date: string }[];
        comment?: string | null;
      };
      if (body.periods) {
        const calc = calculationResponse(body.periods);
        target.periods = calc.periods.map((period, index) => ({
          id: body.periods?.[index]?.id ?? nextPeriodId++,
          start_date: period.start_date,
          end_date: period.end_date,
          calendar_days: period.calendar_days,
          vacation_days: period.vacation_days,
          excluded_holidays: period.excluded_holidays,
          unverified_years: [],
          needs_revision: false,
          revision_note: null,
          sort_order: index,
        }));
        target.total_calendar_days = calc.total.calendar_days;
        target.total_vacation_days = calc.total.vacation_days;
        target.total_excluded_holidays = calc.total.excluded_holidays;
      }
      if ("comment" in body) {
        target.comment = body.comment ?? null;
      }
      target.updated_at = "2026-01-15T11:00:00Z";
      return Promise.resolve(jsonResponse(target));
    }
    if (patchMatch && method === "DELETE") {
      const requestId = Number(patchMatch[1]);
      const idx = requests.findIndex((item) => item.id === requestId);
      if (idx >= 0) requests.splice(idx, 1);
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    const submitMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/submit$/.exec(url.pathname);
    if (submitMatch && method === "POST") {
      const requestId = Number(submitMatch[1]);
      const target = requests.find((item) => item.id === requestId);
      if (!target) {
        return Promise.resolve(jsonResponse({ detail: "Not found" }, 404));
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as { comment?: string | null };
      if ("comment" in body) {
        target.comment = body.comment ?? null;
      }
      target.status = "pending";
      target.submitted_at = "2026-01-15T12:00:00Z";
      target.updated_at = "2026-01-15T12:00:00Z";
      return Promise.resolve(jsonResponse(target));
    }
    if (url.pathname === "/api/v1/calendar") {
      return Promise.resolve(
        jsonResponse({
          years: [
            {
              year: 2026,
              xml_date: null,
              lang: "ru",
              country: "ru",
              imported_at: "2026-01-01T00:00:00Z",
            },
          ],
          days: [
            {
              day_date: "2026-06-12",
              day_type: "holiday",
              title: "День России",
              transferred_from: null,
              source: "manual",
              note: null,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ],
        }),
      );
    }
    if (url.pathname === "/api/v1/vacations/calculate" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        periods: { start_date: string; end_date: string }[];
      };
      return Promise.resolve(jsonResponse(calculationResponse(body.periods)));
    }
    if (url.pathname === "/api/v1/vacation-requests/preview-collisions" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        periods: { start_date: string; end_date: string }[];
      };
      const hasCollision = (body.periods ?? []).some(
        (period) => period.start_date <= "2026-06-05" && period.end_date >= "2026-06-01",
      );
      return Promise.resolve(
        jsonResponse({
          would_block_approve: hasCollision,
          collisions: hasCollision
            ? [
                {
                  control_group_id: 1,
                  control_group_name: "Платёжный контур",
                  role_id: 1,
                  role_name: "Аналитик",
                  role_color: "#2D6BFF",
                  kind: "collision",
                  severity: "confirmed",
                  start_date: "2026-06-01",
                  end_date: "2026-06-05",
                  working_days_count: 5,
                  active_role_members_count: 2,
                  participants: [],
                },
              ]
            : [],
          compliance_by_year: [],
        }),
      );
    }
    const withdrawMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/withdraw$/.exec(url.pathname);
    if (withdrawMatch && method === "POST") {
      const requestId = Number(withdrawMatch[1]);
      const target = requests.find((item) => item.id === requestId);
      if (target) {
        target.status = "withdrawn";
        target.updated_at = "2026-01-15T13:00:00Z";
        return Promise.resolve(jsonResponse(target));
      }
      return Promise.resolve(jsonResponse({ ...requests[0], status: "withdrawn" }));
    }
    const historyMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/history$/.exec(url.pathname);
    if (historyMatch && method === "GET") {
      return Promise.resolve(jsonResponse([]));
    }
    const messagesMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/messages$/.exec(url.pathname);
    if (messagesMatch && method === "GET") {
      const requestId = Number(messagesMatch[1]);
      return Promise.resolve(jsonResponse(messagesByRequest[requestId] ?? []));
    }
    if (messagesMatch && method === "POST") {
      const requestId = Number(messagesMatch[1]);
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        text: string;
        period_id?: number | null;
        kind?: "message" | "comment";
      };
      const createdMessage: VacationRequestMessageResponse = {
        id: nextMessageId++,
        request_id: requestId,
        period_id: body.period_id ?? null,
        author_account_id: employeeUser.id,
        author_name: employeeUser.name,
        author_role: "employee",
        kind: body.kind ?? "message",
        reason: null,
        text: body.text,
        created_at: "2026-01-16T12:00:00Z",
      };
      messagesByRequest[requestId] = [...(messagesByRequest[requestId] ?? []), createdMessage];
      return Promise.resolve(jsonResponse(createdMessage, 201));
    }
    throw new Error(`Unexpected request: ${method} ${url.pathname}${url.search}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function fillPeriod(index: number, startDate: string, endDate: string) {
  fireEvent.change(screen.getByLabelText(`Начало периода ${index}`), {
    target: { value: startDate },
  });
  fireEvent.change(screen.getByLabelText(`Окончание периода ${index}`), {
    target: { value: endDate },
  });
}

describe("MyVacationsPage (C2–C4)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("добавляет периоды, рассчитывает через API, сохраняет черновик, отправляет и отзывает", async () => {
    const fetchMock = mockApi();
    renderPage();

    expect(await screen.findByText("Кампания 2026")).toBeInTheDocument();
    expect(await screen.findByText("Доступный остаток")).toBeInTheDocument();
    expect(screen.getByText("Заявка на 2026 год не создана")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Добавить период" }));
    await userEvent.click(await screen.findByRole("button", { name: "Добавить период" }));

    fillPeriod(1, "2026-06-01", "2026-06-15");

    const summary = await screen.findByRole("group", { name: "Итоговый расчёт" });
    await waitFor(() => {
      expect(within(summary).getByText("15")).toBeInTheDocument();
      expect(within(summary).getByText("14")).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /12 июня 2026 — Праздник/ }),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Добавить период" }));
    fillPeriod(2, "2026-07-01", "2026-07-07");
    await waitFor(() => {
      expect(within(summary).getByText("22")).toBeInTheDocument();
      expect(within(summary).getByText("21")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Сохранить черновик" }));
    expect(await screen.findByText("Черновик сохранён")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          new URL(String(input), "http://localhost").pathname === "/api/v1/vacation-requests" &&
          init?.method === "POST",
      ),
    ).toBe(true);
    expect(screen.getAllByText("Черновик").length).toBeGreaterThan(0);

    const submitButton = screen.getByRole("button", { name: "Отправить руководителю" });
    await waitFor(() => expect(submitButton).toBeEnabled());
    await userEvent.click(submitButton);

    const modal = await screen.findByRole("dialog", { name: "Отправить руководителю" });
    expect(within(modal).getByText("Петрова Мария Сергеевна")).toBeInTheDocument();
    expect(within(modal).getByText("1 июня 2026 — 15 июня 2026")).toBeInTheDocument();
    expect(within(modal).getByText("1 июля 2026 — 7 июля 2026")).toBeInTheDocument();
    await userEvent.click(
      within(modal).getByRole("button", { name: "Отправить руководителю" }),
    );

    expect(await screen.findByText("Заявка отправлена руководителю")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          /\/api\/v1\/vacation-requests\/700\/submit$/.test(
            new URL(String(input), "http://localhost").pathname,
          ) && init?.method === "POST",
      ),
    ).toBe(true);
    expect(await screen.findByRole("button", { name: "Отозвать" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Отозвать" }));
    const confirm = await screen.findByRole("dialog", { name: "Отозвать заявку?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Отозвать" }));

    expect(await screen.findByText("Заявка отозвана")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          /\/api\/v1\/vacation-requests\/700\/withdraw$/.test(
            new URL(String(input), "http://localhost").pathname,
          ) && init?.method === "POST",
      ),
    ).toBe(true);
    expect((await screen.findAllByText("Отозвана")).length).toBeGreaterThan(0);

    const calculateCalls = fetchMock.mock.calls.filter(
      ([input]) => new URL(String(input), "http://localhost").pathname === "/api/v1/vacations/calculate",
    );
    expect(calculateCalls.length).toBeGreaterThan(0);
  });

  it("показывает ошибки правил и блокирует отправку короткого периода", async () => {
    mockApi();
    renderPage();
    await screen.findByText("Кампания 2026");

    await userEvent.click(screen.getByRole("button", { name: "Добавить период" }));
    await userEvent.click(await screen.findByRole("button", { name: "Добавить период" }));
    fillPeriod(1, "2026-06-01", "2026-06-14");
    await userEvent.click(screen.getByRole("button", { name: "Добавить период" }));
    fillPeriod(2, "2026-07-01", "2026-07-05");

    await waitFor(() => {
      expect(
        screen.getAllByText(
          "Нужна хотя бы одна непрерывная часть не менее 14 списываемых дней.",
        ).length,
      ).toBeGreaterThan(0);
    });
    expect(screen.getByRole("button", { name: "Отправить руководителю" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Добавить период" }));
    fillPeriod(3, "2026-06-04", "2026-06-20");
    await waitFor(() => {
      expect(screen.getAllByText(/Периоды не должны пересекаться/).length).toBeGreaterThan(0);
    });
    expect(screen.getByRole("button", { name: "Добавить период" })).toBeDisabled();
    expect(
      screen.getByText(
        "Достигнут лимит периодов кампании — 3. Удалите период, чтобы добавить новый.",
      ),
    ).toBeInTheDocument();
  });

  it("показывает замечания руководителя, конфликтный период, ответ и повторную отправку", async () => {
    const fetchMock = mockApi({
      requests: [
        makeApiRequest({
          status: "revision",
          reviewer_id: 1,
          reviewer_full_name: "Ярослав Вотинов",
          reviewed_at: "2026-01-16T10:00:00Z",
          decision_comment: "Выберите другие даты",
          periods: [
            {
              id: 5010,
              start_date: "2026-06-01",
              end_date: "2026-06-14",
              calendar_days: 14,
              vacation_days: 14,
              excluded_holidays: 0,
              unverified_years: [],
              needs_revision: true,
              revision_note: "Выберите другие даты",
              sort_order: 0,
            },
          ],
        }),
      ],
      messagesByRequest: {
        501: [
          {
            id: 1,
            request_id: 501,
            period_id: 5010,
            author_account_id: 1,
            author_name: "Ярослав Вотинов",
            author_role: "manager",
            kind: "revision",
            reason: "collision",
            text: "Коллизия взаимозаменяемости: Выберите другие даты",
            created_at: "2026-01-16T10:00:00Z",
          },
        ],
      },
    });
    renderPage();

    const banner = await screen.findByRole("status", { name: "Замечания руководителя" });
    expect(banner).toHaveTextContent("Заявка возвращена на доработку");
    expect(banner).toHaveTextContent("Выберите другие даты");

    expect(
      (await screen.findAllByText("На эти даты в роли «Аналитик» не остаётся доступных сотрудников."))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByText("Нужно изменить")).toBeInTheDocument();

    const feed = await screen.findByRole("region", { name: "Сообщения по заявке" });
    expect(
      within(feed).getByText("Коллизия взаимозаменяемости: Выберите другие даты"),
    ).toBeInTheDocument();

    await userEvent.type(
      screen.getByPlaceholderText("Например, уточнение по выбранным датам"),
      "Согласна перенести на июль",
    );
    await userEvent.click(screen.getByRole("button", { name: "Отправить комментарий" }));
    await waitFor(() => {
      expect(within(feed).getByText("Согласна перенести на июль")).toBeInTheDocument();
    });
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          /\/api\/v1\/vacation-requests\/501\/messages$/.test(
            new URL(String(input), "http://localhost").pathname,
          ) && init?.method === "POST",
      ),
    ).toBe(true);

    fillPeriod(1, "2026-07-01", "2026-07-14");
    await waitFor(() => {
      expect(
        screen.queryByText("На эти даты в роли «Аналитик» не остаётся доступных сотрудников."),
      ).not.toBeInTheDocument();
    });

    const resubmit = screen.getByRole("button", { name: "Отправить повторно" });
    await waitFor(() => expect(resubmit).toBeEnabled());
    await userEvent.click(resubmit);
    const modal = await screen.findByRole("dialog", { name: "Отправить заявку повторно" });
    await userEvent.click(
      within(modal).getByRole("button", { name: "Отправить повторно" }),
    );

    expect(await screen.findByText("Заявка отправлена повторно")).toBeInTheDocument();
    expect(screen.getAllByText("На проверке").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Отозвать" })).toBeInTheDocument();
  });

  it("удаляет сохранённый черновик через DELETE API", async () => {
    const fetchMock = mockApi({ requests: [makeApiRequest({ status: "draft", submitted_at: null })] });
    renderPage();

    const deleteButton = await screen.findByRole("button", { name: "Удалить черновик" });
    await userEvent.click(deleteButton);

    expect(await screen.findByText("Черновик удалён")).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          /\/api\/v1\/vacation-requests\/501$/.test(
            new URL(String(input), "http://localhost").pathname,
          ) && init?.method === "DELETE",
      ),
    ).toBe(true);
  });

  it("отзывает заявку через POST /withdraw", async () => {
    const fetchMock = mockApi({ requests: [makeApiRequest()] });
    renderPage();

    const withdraw = await screen.findByRole("button", { name: "Отозвать" });
    await userEvent.click(withdraw);
    const confirm = await screen.findByRole("dialog", { name: "Отозвать заявку?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Отозвать" }));

    expect(await screen.findByText("Заявка отозвана")).toBeInTheDocument();
    const withdrawCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        /\/api\/v1\/vacation-requests\/501\/withdraw$/.test(
          new URL(String(input), "http://localhost").pathname,
        ) && init?.method === "POST",
    );
    expect(withdrawCall).toBeDefined();
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AuthContext,
  type AuthContextValue,
  type AuthUser,
} from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import {
  getMockWorkflowSnapshot,
  resetMockWorkflowStore,
} from "@/features/manager-workflow";
import type { VacationRequestResponse, VacationRequestStatus } from "@/shared/api/types";
import type { SystemRole } from "@/shared/config/permissions";

import { ApprovalsPage } from "./ApprovalsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeEmployee(id: number, fullName: string, department: string, position: string) {
  const [lastName = "", firstName = "", middleName = ""] = fullName.split(" ");
  return {
    id,
    last_name: lastName,
    first_name: firstName,
    middle_name: middleName || null,
    full_name: fullName,
    email: `employee${id}@company.ru`,
    tab_number: `T-${id}`,
    department,
    position,
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

function makeCompliance(employeeId: number, fullName: string) {
  return {
    employee_id: employeeId,
    full_name: fullName,
    is_active: true,
    year: 2026,
    annual_vacation_days: 28,
    planned_vacation_days_in_year: 14,
    has_violations: false,
    checks: [
      {
        code: "min_continuous_days",
        status: "ok",
        message: "Минимальная непрерывная часть соблюдена",
      },
    ],
  };
}

const employees = [
  makeEmployee(1, "Кузнецова Анна Ивановна", "ИТ", "Аналитик"),
  makeEmployee(2, "Соколов Дмитрий", "ИТ", "Программист"),
  makeEmployee(3, "Морозова Елена", "Финансы", "Техпис"),
];

const groups = [
  {
    id: 10,
    name: "Платёжный контур",
    description: null,
    is_active: true,
    active_members_count: 2,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 11,
    name: "Финансовый учёт",
    description: null,
    is_active: true,
    active_members_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

function makeRequest(
  id: number,
  employeeId: number,
  employeeName: string,
  startDate: string,
  endDate: string,
  status: VacationRequestStatus,
): VacationRequestResponse {
  return {
    id,
    employee_id: employeeId,
    employee_full_name: employeeName,
    planning_year: Number(startDate.slice(0, 4)),
    status,
    periods: [
      {
        id: id * 10,
        start_date: startDate,
        end_date: endDate,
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
    submitted_at: "2026-02-01T00:00:00Z",
    reviewer_id: null,
    reviewer_full_name: null,
    reviewed_at: null,
    decision_comment: null,
    created_at: "2026-02-01T00:00:00Z",
    updated_at: "2026-02-01T00:00:00Z",
  };
}

const requests = [
  makeRequest(101, 1, "Кузнецова Анна Ивановна", "2026-06-01", "2026-06-14", "pending"),
  makeRequest(102, 2, "Соколов Дмитрий", "2026-07-06", "2026-07-19", "pending"),
  makeRequest(103, 3, "Морозова Елена", "2026-08-03", "2026-08-16", "approved"),
];

const ganttGroup10 = {
  control_group_id: 10,
  control_group_name: "Платёжный контур",
  is_active: true,
  year: 2026,
  statuses: ["approved", "pending"],
  members: [
    {
      employee_id: 1,
      full_name: "Кузнецова Анна Ивановна",
      is_active: true,
      primary_color: "#2D6BFF",
      roles: [{ id: 1, name: "Аналитик", color: "#2D6BFF" }],
      vacations: [
        {
          request_id: 101,
          start_date: "2026-06-01",
          end_date: "2026-06-14",
          display_start_date: "2026-06-01",
          display_end_date: "2026-06-14",
          status: "pending",
          calendar_days: 14,
          vacation_days: 14,
          excluded_holidays: 0,
          working_days: 10,
          unverified_years: [],
        },
      ],
      compliance: makeCompliance(1, "Кузнецова Анна Ивановна"),
    },
    {
      employee_id: 2,
      full_name: "Соколов Дмитрий",
      is_active: true,
      primary_color: "#C9A227",
      roles: [{ id: 2, name: "Программист", color: "#C9A227" }],
      vacations: [
        {
          request_id: 102,
          start_date: "2026-07-06",
          end_date: "2026-07-19",
          display_start_date: "2026-07-06",
          display_end_date: "2026-07-19",
          status: "pending",
          calendar_days: 14,
          vacation_days: 14,
          excluded_holidays: 0,
          working_days: 10,
          unverified_years: [],
        },
      ],
      compliance: makeCompliance(2, "Соколов Дмитрий"),
    },
  ],
  collisions: [
    {
      role_id: 1,
      role_name: "Аналитик",
      kind: "collision",
      severity: "confirmed",
      start_date: "2026-06-01",
      end_date: "2026-06-05",
      working_days_count: 5,
      participants: [
        {
          employee_id: 1,
          full_name: "Кузнецова Анна Ивановна",
          request_id: 101,
          request_status: "pending",
        },
      ],
    },
  ],
};

const ganttGroup11 = {
  control_group_id: 11,
  control_group_name: "Финансовый учёт",
  is_active: true,
  year: 2026,
  statuses: ["approved"],
  members: [
    {
      employee_id: 3,
      full_name: "Морозова Елена",
      is_active: true,
      primary_color: "#8A8478",
      roles: [{ id: 3, name: "Техпис", color: "#8A8478" }],
      vacations: [
        {
          request_id: 103,
          start_date: "2026-08-03",
          end_date: "2026-08-16",
          display_start_date: "2026-08-03",
          display_end_date: "2026-08-16",
          status: "approved",
          calendar_days: 14,
          vacation_days: 14,
          excluded_holidays: 0,
          working_days: 10,
          unverified_years: [],
        },
      ],
      compliance: makeCompliance(3, "Морозова Елена"),
    },
  ],
  collisions: [],
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

function renderPage(options?: { systemRole?: SystemRole }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const user: AuthUser = {
    id: 1,
    employeeId: 100,
    name: options?.systemRole === "admin" ? "Администратор" : "Руководитель",
    email: "manager@vacation.local",
    systemRole: options?.systemRole ?? "manager",
  };
  const authValue: AuthContextValue = {
    user,
    isLoading: false,
    signIn: vi.fn(async () => user),
    registerByInvite: vi.fn(async () => user),
    signOut: vi.fn(async () => undefined),
  };

  return render(
    <MemoryRouter initialEntries={["/admin/approvals"]}>
      <QueryClientProvider client={client}>
        <AuthContext.Provider value={authValue}>
          <YearProvider defaultYear={2026} enabled={false}>
            <ToastProvider>
              <LocationProbe />
              <Routes>
                <Route path="/admin/approvals" element={<ApprovalsPage />} />
                <Route path="/admin/graphics" element={<div>Графики отпусков</div>} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

type ApproveHandler = (requestId: number, body: Record<string, unknown>) => Response | null;

function mockApi(options?: { onApprove?: ApproveHandler }) {
  const mutableRequests = requests.map((item) => ({ ...item }));
  const messagesByRequest: Record<number, Record<string, unknown>[]> = {};
  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";

    if (url.pathname === "/api/v1/employees" && method === "GET") {
      return Promise.resolve(
        jsonResponse({ items: employees, total: employees.length, limit: 200, offset: 0 }),
      );
    }
    if (url.pathname === "/api/v1/control-groups" && method === "GET") {
      return Promise.resolve(
        jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
      );
    }
    if (url.pathname === "/api/v1/vacation-requests" && method === "GET") {
      return Promise.resolve(
        jsonResponse({
          items: mutableRequests,
          total: mutableRequests.length,
          limit: 200,
          offset: 0,
        }),
      );
    }
    if (url.pathname === "/api/v1/control-groups/10/gantt" && method === "GET") {
      return Promise.resolve(jsonResponse(ganttGroup10));
    }
    if (url.pathname === "/api/v1/control-groups/11/gantt" && method === "GET") {
      return Promise.resolve(jsonResponse(ganttGroup11));
    }

    const messagesMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/messages$/.exec(url.pathname);
    if (messagesMatch && method === "GET") {
      const requestId = Number(messagesMatch[1]);
      return Promise.resolve(jsonResponse(messagesByRequest[requestId] ?? []));
    }

    const approveMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/approve$/.exec(url.pathname);
    if (approveMatch && method === "POST") {
      const requestId = Number(approveMatch[1]);
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const custom = options?.onApprove?.(requestId, body);
      if (custom) return Promise.resolve(custom);
      const source = mutableRequests.find((item) => item.id === requestId);
      if (source) source.status = "approved";
      return Promise.resolve(jsonResponse({ ...source, status: "approved" }));
    }

    const returnMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/return$/.exec(url.pathname);
    if (returnMatch && method === "POST") {
      const requestId = Number(returnMatch[1]);
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        reason: string;
        period_ids: number[];
        comment?: string | null;
      };
      const source = mutableRequests.find((item) => item.id === requestId);
      if (source) {
        source.status = "revision";
        source.decision_comment = body.comment ?? body.reason;
      }
      messagesByRequest[requestId] = [
        ...(messagesByRequest[requestId] ?? []),
        {
          id: 1,
          request_id: requestId,
          period_id: body.period_ids.length === 1 ? body.period_ids[0] : null,
          author_account_id: 1,
          author_name: "Ярослав Вотинов",
          author_role: "manager",
          kind: "revision",
          reason: body.reason,
          text: body.comment ?? body.reason,
          created_at: "2026-02-02T10:00:00Z",
        },
      ];
      return Promise.resolve(jsonResponse({ ...source, status: "revision" }));
    }

    const rejectMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/reject$/.exec(url.pathname);
    if (rejectMatch && method === "POST") {
      const requestId = Number(rejectMatch[1]);
      const source = mutableRequests.find((item) => item.id === requestId);
      if (source) source.status = "rejected";
      return Promise.resolve(jsonResponse({ ...source, status: "rejected" }));
    }

    const cancelMatch = /^\/api\/v1\/vacation-requests\/(\d+)\/cancel$/.exec(url.pathname);
    if (cancelMatch && method === "POST") {
      const requestId = Number(cancelMatch[1]);
      const source = mutableRequests.find((item) => item.id === requestId);
      if (source) source.status = "cancelled";
      return Promise.resolve(jsonResponse({ ...source, status: "cancelled" }));
    }

    throw new Error(`Unexpected request: ${method} ${url.pathname}${url.search}`);
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("ApprovalsPage (R4)", () => {
  beforeEach(() => {
    resetMockWorkflowStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("показывает заявки, фильтрует по группе, сотруднику и статусу, открывает карточку и Гант", async () => {
    mockApi();
    renderPage();

    expect(screen.getByRole("heading", { name: "На согласовании" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Список заявок на согласование" });
    await waitFor(() => {
      expect(within(list).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
      expect(within(list).getByText("Соколов Дмитрий")).toBeInTheDocument();
      expect(within(list).queryByText("Морозова Елена")).not.toBeInTheDocument();
    });

    // Фильтр по статусу: показать все статусы
    await userEvent.selectOptions(screen.getByLabelText("Статус"), "all");
    await waitFor(() => {
      expect(within(list).getByText("Морозова Елена")).toBeInTheDocument();
    });

    // Фильтр по контрольной группе
    await userEvent.selectOptions(screen.getByLabelText("Контрольная группа"), "11");
    await waitFor(() => {
      expect(within(list).getByText("Морозова Елена")).toBeInTheDocument();
      expect(within(list).queryByText("Кузнецова Анна Ивановна")).not.toBeInTheDocument();
    });

    await userEvent.selectOptions(screen.getByLabelText("Контрольная группа"), "all");
    await userEvent.selectOptions(screen.getByLabelText("Статус"), "pending");
    await userEvent.type(screen.getByLabelText("Поиск сотрудника"), "Соколов");
    await waitFor(() => {
      expect(within(list).getByText("Соколов Дмитрий")).toBeInTheDocument();
      expect(within(list).queryByText("Кузнецова Анна Ивановна")).not.toBeInTheDocument();
    });
    await userEvent.clear(screen.getByLabelText("Поиск сотрудника"));
    await waitFor(() => {
      expect(within(list).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    // Карточка заявки по умолчанию — первая в списке с коллизией и проверками
    expect(screen.getByRole("heading", { name: "Карточка заявки" })).toBeInTheDocument();
    expect(screen.getAllByText("Подтверждённая коллизия").length).toBeGreaterThan(0);
    expect(screen.getByText("Коллизия взаимозаменяемости · Подтверждена")).toBeInTheDocument();
    expect(screen.getByText("Минимальная непрерывная часть соблюдена")).toBeInTheDocument();

    // Открытие второй заявки без коллизий
    await userEvent.click(within(list).getByRole("button", { name: /Соколов Дмитрий/ }));
    await waitFor(() => {
      expect(screen.getByText("Коллизий по заявке не найдено")).toBeInTheDocument();
    });

    // Выбор чекбоксом и кнопка массового согласования
    const selectSecond = screen.getByRole("checkbox", {
      name: "Выбрать заявку: Соколов Дмитрий, 6 июля 2026 — 19 июля 2026",
    });
    expect(selectSecond).not.toBeDisabled();
    await userEvent.click(selectSecond);
    expect(screen.getByRole("button", { name: "Согласовать (1)" })).toBeEnabled();

    // Переход в Гант
    await userEvent.click(screen.getByRole("button", { name: "Открыть в Ганте" }));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/graphics");
    });
  });

  it("массово согласует заявки через существующий API и фиксирует историю", async () => {
    const fetchMock = mockApi();
    renderPage();

    const list = await screen.findByRole("list", { name: "Список заявок на согласование" });
    await waitFor(() => {
      expect(within(list).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("checkbox", { name: "Выделить всё" }));
    expect(screen.getByRole("button", { name: "Согласовать (2)" })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Согласовать (2)" }));

    const confirmDialog = await screen.findByRole("dialog", {
      name: "Подтвердить согласование",
    });
    expect(within(confirmDialog).getByText(/демо-заглушка/)).toBeInTheDocument();
    await userEvent.click(
      within(confirmDialog).getByRole("button", { name: "Согласовать (2)" }),
    );

    const resultDialog = await screen.findByRole("dialog", { name: "Заявки согласованы" });
    expect(within(resultDialog).getByText("Согласовано: 2 · не удалось: 0")).toBeInTheDocument();
    expect(within(resultDialog).getByText(/демо-заглушка/)).toBeInTheDocument();

    const approveCalls = fetchMock.mock.calls.filter(([input, init]) => {
      const pathname = new URL(String(input), "http://localhost").pathname;
      return /\/approve$/.test(pathname) && init?.method === "POST";
    });
    expect(
      approveCalls.map(([input]) => new URL(String(input), "http://localhost").pathname),
    ).toEqual([
      "/api/v1/vacation-requests/101/approve",
      "/api/v1/vacation-requests/102/approve",
    ]);
    const events = getMockWorkflowSnapshot().auditEvents;
    expect(events.filter((event) => event.type === "approved")).toHaveLength(2);
  });

  it("обрабатывает 409 по коллизии через force=true и показывает остальные ошибки", async () => {
    const forceCalls: Record<string, unknown>[] = [];
    const fetchMock = mockApi({
      onApprove: (requestId, body) => {
        if (requestId === 102) {
          return jsonResponse(
            { detail: "Недостаточно доступных дней отпуска для утверждения заявки" },
            409,
          );
        }
        if (requestId === 101 && !body.force) {
          return jsonResponse(
            {
              detail: {
                message:
                  "Утверждение заявки id=101 создаёт подтверждённую коллизию (передайте force=true)",
                collisions: [{ role_id: 1, kind: "collision", severity: "confirmed" }],
              },
            },
            409,
          );
        }
        forceCalls.push(body);
        return jsonResponse({ ...requests[0], status: "approved" });
      },
    });
    renderPage();

    const list = await screen.findByRole("list", { name: "Список заявок на согласование" });
    await waitFor(() => {
      expect(within(list).getByText("Соколов Дмитрий")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("checkbox", { name: "Выделить всё" }));
    await userEvent.click(screen.getByRole("button", { name: "Согласовать (2)" }));
    const confirmDialog = await screen.findByRole("dialog", {
      name: "Подтвердить согласование",
    });
    await userEvent.click(
      within(confirmDialog).getByRole("button", { name: "Согласовать (2)" }),
    );

    const resultDialog = await screen.findByRole("dialog", {
      name: "Согласование завершено с замечаниями",
    });
    expect(
      within(resultDialog).getByText("Согласовано: 0 · не удалось: 2"),
    ).toBeInTheDocument();
    expect(
      within(resultDialog).getByRole("region", {
        name: "Коллизии, требующие подтверждения",
      }),
    ).toBeInTheDocument();
    expect(
      within(resultDialog).getByText(/Недостаточно доступных дней отпуска/),
    ).toBeInTheDocument();

    await userEvent.click(
      within(resultDialog).getByRole("button", { name: "Согласовать с коллизией (1)" }),
    );

    await waitFor(() => {
      const updatedDialog = screen.getByRole("dialog", {
        name: "Согласование завершено с замечаниями",
      });
      expect(within(updatedDialog).getByText("Согласовано: 1 · не удалось: 1")).toBeInTheDocument();
    });
    expect(forceCalls).toHaveLength(1);
    expect(forceCalls[0]).toMatchObject({ force: true });
    expect(String(forceCalls[0]?.comment)).toContain("подтверждённой коллизией");

    const events = getMockWorkflowSnapshot().auditEvents;
    expect(events.some((event) => event.type === "approved_with_reason")).toBe(true);

    const postCalls = fetchMock.mock.calls.filter(
      ([input, init]) =>
        /\/approve$/.test(new URL(String(input), "http://localhost").pathname) &&
        init?.method === "POST",
    );
    expect(postCalls).toHaveLength(3);
  });

  it("возвращает заявку на доработку, фиксирует причину и показывает статус «На доработке» (R5)", async () => {
    const fetchMock = mockApi();
    renderPage();

    const list = await screen.findByRole("list", { name: "Список заявок на согласование" });
    await waitFor(() => {
      expect(within(list).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Вернуть на доработку" }));
    const modal = await screen.findByRole("dialog", { name: "Вернуть заявку на доработку" });

    // Без причины возврат невозможен
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));
    expect(within(modal).getByText("Укажите причину возврата заявки.")).toBeInTheDocument();

    await userEvent.click(within(modal).getByLabelText(/Коллизия взаимозаменяемости/));
    await userEvent.type(
      within(modal).getByLabelText(/Комментарий/),
      "На эти даты не остаётся аналитиков",
    );
    await userEvent.click(within(modal).getByRole("button", { name: "Отправить" }));

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Вернуть заявку на доработку" }),
      ).not.toBeInTheDocument();
    });

    const returnCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        /\/api\/v1\/vacation-requests\/101\/return$/.test(
          new URL(String(input), "http://localhost").pathname,
        ) && init?.method === "POST",
    );
    expect(returnCall).toBeDefined();
    const payload = JSON.parse(String(returnCall?.[1]?.body ?? "{}")) as Record<string, unknown>;
    expect(payload).toEqual({
      reason: "collision",
      period_ids: [requests[0].periods[0].id],
      comment: "На эти даты не остаётся аналитиков",
    });

    expect(await screen.findByText("Заявка возвращена на доработку")).toBeInTheDocument();

    // В фильтре «На проверке» заявки больше нет
    await waitFor(() => {
      expect(within(list).queryByText("Кузнецова Анна Ивановна")).not.toBeInTheDocument();
    });

    // В фильтре «На доработке» отображается серверный статус и лента сообщений
    await userEvent.selectOptions(screen.getByLabelText("Статус"), "revision");
    await waitFor(() => {
      expect(within(list).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });
    expect(screen.getAllByText("На доработке").length).toBeGreaterThan(0);
    expect(
      await screen.findByText("На эти даты не остаётся аналитиков"),
    ).toBeInTheDocument();

    const snapshot = getMockWorkflowSnapshot();
    expect(
      snapshot.auditEvents.some(
        (event) => event.requestId === 101 && event.type === "returned",
      ),
    ).toBe(true);
  });

  it("показывает отмену согласования только администратору и вызывает cancel API (R5)", async () => {
    const fetchMock = mockApi();
    const managerView = renderPage();
    const managerList = await screen.findByRole("list", {
      name: "Список заявок на согласование",
    });
    await waitFor(() => {
      expect(within(managerList).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.selectOptions(screen.getByLabelText("Статус"), "all");
    await waitFor(() => {
      expect(within(managerList).getByText("Морозова Елена")).toBeInTheDocument();
    });
    await userEvent.click(within(managerList).getByRole("button", { name: /Морозова Елена/ }));
    expect(await screen.findByText("Заявка согласована")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Отменить согласование" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/доступна только администратору/)).toBeInTheDocument();
    managerView.unmount();

    const adminView = renderPage({ systemRole: "admin" });
    const adminList = await screen.findByRole("list", {
      name: "Список заявок на согласование",
    });
    await waitFor(() => {
      expect(within(adminList).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });
    await userEvent.selectOptions(screen.getByLabelText("Статус"), "all");
    await waitFor(() => {
      expect(within(adminList).getByText("Морозова Елена")).toBeInTheDocument();
    });
    await userEvent.click(within(adminList).getByRole("button", { name: /Морозова Елена/ }));
    const cancelButton = await screen.findByRole("button", { name: "Отменить согласование" });
    await userEvent.click(cancelButton);

    const modal = await screen.findByRole("dialog", { name: "Отменить согласование" });
    expect(within(modal).getByText(/доступно администратору/)).toBeInTheDocument();
    await userEvent.click(
      within(modal).getByRole("button", { name: "Отменить согласование" }),
    );
    expect(
      within(modal).getByText("Укажите обоснование отмены согласования."),
    ).toBeInTheDocument();

    await userEvent.type(
      within(modal).getByLabelText(/Обоснование отмены согласования/),
      "Период согласован ошибочно",
    );
    await userEvent.click(
      within(modal).getByRole("button", { name: "Отменить согласование" }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Отменить согласование" }),
      ).not.toBeInTheDocument();
    });

    const cancelCall = fetchMock.mock.calls.find(
      ([input, init]) =>
        /\/api\/v1\/vacation-requests\/103\/cancel$/.test(
          new URL(String(input), "http://localhost").pathname,
        ) && init?.method === "POST",
    );
    expect(cancelCall).toBeDefined();
    const payload = JSON.parse(String(cancelCall?.[1]?.body ?? "{}")) as Record<string, unknown>;
    expect(String(payload.comment)).toContain("Отмена согласования");
    expect(String(payload.comment)).toContain("Период согласован ошибочно");

    expect(await screen.findByText("Согласование отменено")).toBeInTheDocument();
    const snapshot = getMockWorkflowSnapshot();
    expect(
      snapshot.auditEvents.some(
        (event) => event.requestId === 103 && event.type === "approval_cancelled",
      ),
    ).toBe(true);
    adminView.unmount();
  });
});

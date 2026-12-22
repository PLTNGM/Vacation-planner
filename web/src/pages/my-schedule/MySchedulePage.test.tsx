import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AuthContext,
  type AuthContextValue,
  type AuthUser,
} from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import { resetMockWorkflowStore } from "@/features/manager-workflow";

import { MySchedulePage } from "./MySchedulePage";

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

function makeCompliance(employeeId: number, fullName: string) {
  return {
    employee_id: employeeId,
    full_name: fullName,
    is_active: true,
    year: 2026,
    annual_vacation_days: 28,
    planned_vacation_days_in_year: 14,
    has_violations: false,
    checks: [],
  };
}

const ganttGroup10 = {
  control_group_id: 10,
  control_group_name: "Платёжный контур",
  is_active: true,
  year: 2026,
  statuses: ["approved", "pending"],
  members: [
    {
      employee_id: 10,
      full_name: "Кузнецова Анна Ивановна",
      is_active: true,
      primary_color: "#2D6BFF",
      roles: [{ id: 1, name: "Аналитик", color: "#2D6BFF" }],
      vacations: [
        {
          request_id: 501,
          start_date: "2026-06-01",
          end_date: "2026-06-14",
          display_start_date: "2026-06-01",
          display_end_date: "2026-06-14",
          status: "approved",
          calendar_days: 14,
          vacation_days: 14,
          excluded_holidays: 0,
          working_days: 10,
          unverified_years: [],
        },
      ],
      compliance: makeCompliance(10, "Кузнецова Анна Ивановна"),
    },
    {
      employee_id: 20,
      full_name: "Соколов Дмитрий",
      is_active: true,
      primary_color: "#C9A227",
      roles: [{ id: 2, name: "Программист", color: "#C9A227" }],
      vacations: [
        {
          request_id: 601,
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
      compliance: makeCompliance(20, "Соколов Дмитрий"),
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
      participants: [],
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
      employee_id: 99,
      full_name: "Морозова Елена",
      is_active: true,
      primary_color: "#8A8478",
      roles: [{ id: 3, name: "Техпис", color: "#8A8478" }],
      vacations: [],
      compliance: makeCompliance(99, "Морозова Елена"),
    },
  ],
  collisions: [],
};

const ownRejectedRequest = {
  id: 502,
  employee_id: 10,
  employee_full_name: "Кузнецова Анна Ивановна",
  planning_year: 2026,
  status: "rejected",
  periods: [
    {
      id: 5020,
      start_date: "2026-08-01",
      end_date: "2026-08-14",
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
  submitted_at: "2026-01-20T10:00:00Z",
  reviewer_id: 2,
  reviewer_full_name: "Ярослав Вотинов",
  reviewed_at: "2026-02-01T10:00:00Z",
  decision_comment: null,
  created_at: "2026-01-20T10:00:00Z",
  updated_at: "2026-02-01T10:00:00Z",
};

const ownDraftRequest = {
  id: 503,
  employee_id: 10,
  employee_full_name: "Кузнецова Анна Ивановна",
  planning_year: 2026,
  status: "draft",
  periods: [
    {
      id: 5030,
      start_date: "2026-09-01",
      end_date: "2026-09-07",
      calendar_days: 7,
      vacation_days: 7,
      excluded_holidays: 0,
      unverified_years: [],
      needs_revision: false,
      revision_note: null,
      sort_order: 0,
    },
  ],
  total_calendar_days: 7,
  total_vacation_days: 7,
  total_excluded_holidays: 0,
  unverified_years: [],
  comment: null,
  submitted_at: null,
  reviewer_id: null,
  reviewer_full_name: null,
  reviewed_at: null,
  decision_comment: null,
  created_at: "2026-01-21T10:00:00Z",
  updated_at: "2026-01-21T10:00:00Z",
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const authValue: AuthContextValue = {
    user: employeeUser,
    isLoading: false,
    signIn: vi.fn(async () => employeeUser),
    registerByInvite: vi.fn(async () => employeeUser),
    signOut: vi.fn(async () => undefined),
  };
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={authValue}>
        <QueryClientProvider client={client}>
          <YearProvider defaultYear={2026} enabled={false}>
            <ToastProvider>
              <MySchedulePage />
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

function mockApi(options?: { includeCurrentInGroup?: boolean }) {
  const includeCurrent = options?.includeCurrentInGroup ?? true;
  const fetchMock = vi.fn<typeof fetch>((input) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/v1/control-groups") {
      return Promise.resolve(
        jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
      );
    }
    if (url.pathname === "/api/v1/control-groups/10/gantt") {
      const payload = includeCurrent
        ? ganttGroup10
        : {
            ...ganttGroup10,
            members: ganttGroup10.members.filter((member) => member.employee_id !== 10),
            collisions: [],
          };
      return Promise.resolve(jsonResponse(payload));
    }
    if (url.pathname === "/api/v1/control-groups/11/gantt") {
      return Promise.resolve(jsonResponse(ganttGroup11));
    }
    if (url.pathname === "/api/v1/calendar") {
      return Promise.resolve(jsonResponse({ years: [], days: [] }));
    }
    if (url.pathname === "/api/v1/vacation-requests") {
      return Promise.resolve(
        jsonResponse({
          items: [ownRejectedRequest, ownDraftRequest],
          total: 2,
          limit: 200,
          offset: 0,
        }),
      );
    }
    throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("MySchedulePage (C5)", () => {
  beforeEach(() => {
    resetMockWorkflowStore();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("показывает только свои группы, выделяет свою строку и добавляет свои периоды во всех статусах", async () => {
    mockApi();
    renderPage();

    expect(await screen.findByRole("heading", { name: "График отпусков" })).toBeInTheDocument();
    const gantt = await screen.findByRole("region", { name: "Диаграмма Ганта" });

    await waitFor(() => {
      expect(within(gantt).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
      expect(within(gantt).getByText("Соколов Дмитрий")).toBeInTheDocument();
    });
    expect(within(gantt).queryByText("Финансовый учёт")).not.toBeInTheDocument();
    expect(within(gantt).queryByText("Морозова Елена")).not.toBeInTheDocument();
    expect(within(gantt).queryByText("Коллизии:")).not.toBeInTheDocument();

    const currentRow = gantt.querySelector('[data-current-employee="true"]');
    expect(currentRow).not.toBeNull();
    expect(currentRow).toHaveTextContent("Кузнецова Анна Ивановна");
    expect(currentRow).toHaveTextContent("Вы");

    // Свой отклонённый период из /vacation-requests и локальный черновик видны в графике
    expect(
      within(gantt).getByRole("button", {
        name: /Кузнецова Анна Ивановна: 1 августа 2026 — 14 августа 2026 — Отклонено/,
      }),
    ).toBeInTheDocument();
    expect(
      within(gantt).getByRole("button", {
        name: /Кузнецова Анна Ивановна: 1 сентября 2026 — 7 сентября 2026 — Черновик/,
      }),
    ).toBeInTheDocument();

    // Панель периода только для просмотра — без действий руководителя
    await userEvent.click(
      within(gantt).getByRole("button", {
        name: /Кузнецова Анна Ивановна: 1 июня 2026 — 14 июня 2026 — Согласовано/,
      }),
    );
    const details = await screen.findByRole("complementary", { name: "Детали диаграммы" });
    expect(within(details).getByText("Период отпуска")).toBeInTheDocument();
    expect(
      within(details).queryByRole("button", { name: "Запросить изменение" }),
    ).not.toBeInTheDocument();
    expect(
      within(details).queryByRole("button", { name: "Вернуть на доработку" }),
    ).not.toBeInTheDocument();
    expect(
      within(details).queryByRole("button", { name: "Написать сотруднику" }),
    ).not.toBeInTheDocument();

    // Фильтр по месяцам и масштабам доступен сотруднику
    expect(within(gantt).getByRole("combobox", { name: "Месяц" })).toBeInTheDocument();
    expect(within(gantt).getByRole("button", { name: "Квартал" })).toBeInTheDocument();
    expect(within(gantt).getByRole("button", { name: "Месяц" })).toBeInTheDocument();
  });

  it("показывает пустое состояние, если сотрудник не состоит в контрольных группах", async () => {
    mockApi({ includeCurrentInGroup: false });
    renderPage();

    expect(
      await screen.findByText("Вы не состоите ни в одной контрольной группе"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Обратитесь к администратору, чтобы вас добавили в контрольную группу.",
      ),
    ).toBeInTheDocument();
  });
});

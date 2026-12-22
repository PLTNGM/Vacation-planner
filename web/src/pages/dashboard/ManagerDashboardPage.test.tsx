import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";

import { ManagerDashboardPage } from "./ManagerDashboardPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

function renderManagerDashboard(defaultYear = 2026) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <QueryClientProvider client={client}>
        <YearProvider defaultYear={defaultYear} enabled={false}>
          <ToastProvider>
            <LocationProbe />
            <Routes>
              <Route path="/dashboard" element={<ManagerDashboardPage />} />
              <Route path="/admin/groups/:groupId" element={<div>Карточка группы</div>} />
              <Route path="/admin/reports" element={<div>Отчёты и выгрузка</div>} />
            </Routes>
          </ToastProvider>
        </YearProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const employees = [
  {
    id: 1,
    last_name: "Кузнецова",
    first_name: "Анна",
    middle_name: "Ивановна",
    full_name: "Кузнецова Анна Ивановна",
    email: "kuznetsova@company.ru",
    tab_number: "00101",
    department: "Финансы",
    position: "Ведущий аналитик",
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
    tab_number: "00102",
    department: "ИТ",
    position: "Системный аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 3,
    last_name: "Морозова",
    first_name: "Елена",
    middle_name: null,
    full_name: "Морозова Елена",
    email: "morozova@company.ru",
    tab_number: "00103",
    department: "HR",
    position: "HR-специалист",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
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

const activeCampaign = {
  id: 12,
  year: 2026,
  status: "active" as const,
  intake_start_date: "2025-10-05",
  intake_end_date: "2025-10-25",
  approval_start_date: "2025-11-01",
  approval_end_date: "2025-11-20",
  min_continuous_days: 14,
  max_periods: 3,
  responsible_account_id: 1,
  responsible_display_name: "Админ",
  active_employees_total: 3,
  active_groups_total: 2,
  filled_employees_count: 2,
  progress_percent: 66.7,
  published_at: "2025-09-20T10:00:00Z",
  completed_at: null,
  created_at: "2025-09-01T10:00:00Z",
  updated_at: "2025-09-20T10:00:00Z",
};

const requests = [
  {
    id: 101,
    employee_id: 1,
    employee_full_name: "Кузнецова Анна Ивановна",
    planning_year: 2026,
    status: "pending",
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
    comment: null,
    submitted_at: "2026-01-15T10:00:00Z",
    reviewer_id: null,
    reviewer_full_name: null,
    reviewed_at: null,
    decision_comment: null,
    created_at: "2026-01-15T10:00:00Z",
    updated_at: "2026-01-15T10:00:00Z",
  },
  {
    id: 102,
    employee_id: 2,
    employee_full_name: "Соколов Дмитрий",
    planning_year: 2026,
    status: "approved",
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
    submitted_at: "2026-01-16T10:00:00Z",
    reviewer_id: 99,
    reviewer_full_name: "Админ",
    reviewed_at: "2026-02-01T10:00:00Z",
    decision_comment: null,
    created_at: "2026-01-16T10:00:00Z",
    updated_at: "2026-02-01T10:00:00Z",
  },
];

describe("ManagerDashboardPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает кампанию, KPI, свои группы и мониторинг сотрудников", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({ items: employees, total: 3, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(jsonResponse({ items: groups, total: 2, limit: 200, offset: 0 }));
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({ items: [activeCampaign], total: 1, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({ items: requests, total: 2, limit: 200, offset: 0 }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderManagerDashboard(2026);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Дашборд руководителя" })).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(
        screen.getByText(
          "Кампания 2026 · приём пожеланий 05.10.2025 – 25.10.2025 · согласование 01.11.2025 – 20.11.2025",
        ),
      ).toBeInTheDocument();
    });

    const kpiSection = screen.getByRole("region", { name: "Сводные показатели" });
    await waitFor(() => {
      expect(within(kpiSection).getByText("Сотрудники").closest("div")).toHaveTextContent("3");
    });
    expect(within(kpiSection).getByText("Заполнили пожелания").closest("div")).toHaveTextContent(
      "2",
    );
    expect(within(kpiSection).getByText("На проверке").closest("div")).toHaveTextContent("1");
    expect(within(kpiSection).getByText("Не отправили").closest("div")).toHaveTextContent("1");

    const sideCard = screen.getByRole("region", { name: "Кампания и контрольные группы" });
    expect(within(sideCard).getByText("Платёжный контур")).toBeInTheDocument();
    expect(within(sideCard).getByText("2 сотрудника")).toBeInTheDocument();
    expect(within(sideCard).getByText("Финансовый учёт")).toBeInTheDocument();
    expect(within(sideCard).getByText("Активна")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });
    expect(screen.getByText("Соколов Дмитрий")).toBeInTheDocument();
    expect(screen.getByText("Морозова Елена")).toBeInTheDocument();

    await userEvent.click(within(sideCard).getByRole("button", { name: /Платёжный контур/ }));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/groups/10");
    });
  });

  it("показывает предупреждение об отсутствии активной кампании и пустое состояние без групп", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: [{ ...activeCampaign, id: 11, year: 2025, status: "done" }],
            total: 1,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderManagerDashboard(2026);

    await waitFor(() => {
      expect(
        screen.getByText("Активная кампания не запущена — доступен просмотр прошлых периодов."),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Контрольные группы не назначены. Обратитесь к администратору."),
      ).toBeInTheDocument();
      expect(screen.getByText("Нет назначенных контрольных групп")).toBeInTheDocument();
    });
    expect(
      screen.getByText("Обратитесь к администратору, чтобы вам назначили контрольные группы."),
    ).toBeInTheDocument();
  });
});

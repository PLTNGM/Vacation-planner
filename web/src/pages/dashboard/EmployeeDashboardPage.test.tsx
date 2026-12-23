import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";

import { EmployeeDashboardPage } from "./EmployeeDashboardPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderEmployeeDashboard(user: AuthUser) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <QueryClientProvider client={client}>
        <AuthContext.Provider
          value={{
            user,
            isLoading: false,
            signIn: vi.fn(),
            registerByInvite: vi.fn(),
            signOut: vi.fn(),
          }}
        >
          <YearProvider defaultYear={2026} enabled={false}>
            <ToastProvider>
              <Routes>
                <Route path="/dashboard" element={<EmployeeDashboardPage />} />
                <Route path="/my-vacations" element={<div>Страница моих отпусков</div>} />
                <Route path="/my-schedule" element={<div>График отпусков сотрудника</div>} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const employeeUser: AuthUser = {
  id: 2,
  employeeId: 10,
  name: "Кузнецова Анна Ивановна",
  email: "employee@vacation.local",
  systemRole: "employee",
};

describe("EmployeeDashboardPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает кампанию, статус заявки, баланс и уведомление о форме пожеланий", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(
          jsonResponse({
            campaign: {
              id: 7,
              year: 2026,
              status: "active",
              intake_start_date: "2025-10-01",
              intake_end_date: "2025-10-31",
              approval_start_date: "2025-11-01",
              approval_end_date: "2025-11-15",
              min_continuous_days: 14,
              max_periods: 3,
              active_employees_total: 40,
              active_groups_total: 4,
              filled_employees_count: 15,
              progress_percent: 37.5,
            },
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: [
              {
                id: 7,
                year: 2026,
                status: "active",
                intake_start_date: "2025-10-01",
                intake_end_date: "2025-10-31",
                approval_start_date: "2025-11-01",
                approval_end_date: "2025-11-15",
                min_continuous_days: 14,
                max_periods: 3,
                responsible_account_id: 1,
                responsible_display_name: "Админ",
                active_employees_total: 40,
                active_groups_total: 4,
                filled_employees_count: 15,
                progress_percent: 37.5,
                published_at: null,
                completed_at: null,
                created_at: "2025-09-01T00:00:00Z",
                updated_at: "2025-09-01T00:00:00Z",
              },
            ],
            total: 1,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({
            items: [
              {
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
              },
            ],
            total: 1,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/employees/10/vacation-balance") {
        return Promise.resolve(
          jsonResponse({
            employee_id: 10,
            employee_full_name: "Кузнецова Анна Ивановна",
            is_active: true,
            annual_vacation_days: 28,
            total_balance: 28,
            reserved_days: 14,
            available_balance: 14,
            used_days: 0,
            accrued_years: [2026],
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderEmployeeDashboard(employeeUser);

    await waitFor(() => {
      expect(screen.getByText("14 дн.")).toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { name: "Мои отпуска" })).toBeInTheDocument();
    expect(screen.getAllByText("На проверке").length).toBeGreaterThan(0);
    expect(screen.getByText(/Норма 28 дн\./)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Продолжить заполнение" }));
    expect(await screen.findByText("Страница моих отпусков")).toBeInTheDocument();
  });

  it("ведёт сотрудника в отдельный график отпусков", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(
          jsonResponse({
            campaign: {
              id: 7,
              year: 2026,
              status: "active",
              intake_start_date: "2025-10-01",
              intake_end_date: "2025-10-31",
              approval_start_date: "2025-11-01",
              approval_end_date: "2025-11-15",
              min_continuous_days: 14,
              max_periods: 3,
              active_employees_total: 40,
              active_groups_total: 4,
              filled_employees_count: 15,
              progress_percent: 37.5,
            },
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/employees/10/vacation-balance") {
        return Promise.resolve(
          jsonResponse({
            employee_id: 10,
            employee_full_name: "Кузнецова Анна Ивановна",
            is_active: true,
            annual_vacation_days: 28,
            total_balance: 28,
            reserved_days: 0,
            available_balance: 28,
            used_days: 0,
            accrued_years: [2026],
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderEmployeeDashboard(employeeUser);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "График отпусков" })).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole("button", { name: "График отпусков" }));
    expect(await screen.findByText("График отпусков сотрудника")).toBeInTheDocument();
  });

  it("показывает сообщение для учётной записи без привязки к сотруднику", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderEmployeeDashboard({ ...employeeUser, employeeId: null });

    expect(screen.getByText("Учётная запись не привязана к сотруднику")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Обратитесь к администратору, чтобы привязать учётную запись к карточке сотрудника.",
      ),
    ).toBeInTheDocument();
  });
});

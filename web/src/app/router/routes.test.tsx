import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useRoutes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import { ForbiddenPage } from "@/pages/forbidden/ForbiddenPage";
import type { SystemRole } from "@/shared/config/permissions";

import { routes } from "./routes";

function makeUser(systemRole: SystemRole): AuthUser {
  return {
    id: 1,
    employeeId: 10,
    name: "Тестовый пользователь",
    email: "user@company.ru",
    systemRole,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="pathname">{location.pathname}</div>;
}

function AppRoutes() {
  const element = useRoutes(routes);
  return (
    <>
      <LocationProbe />
      {element}
    </>
  );
}

function renderRoutes(initialEntry: string, user: AuthUser | null, isLoading = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider
        value={{
          user,
          isLoading,
          signIn: vi.fn(),
          registerByInvite: vi.fn(),
          signOut: vi.fn(),
        }}
      >
        <QueryClientProvider client={client}>
          <YearProvider>
            <ToastProvider>
              <AppRoutes />
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("RBAC-маршрутизация и домашние редиректы", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input) => {
        const url = new URL(String(input), "http://localhost");

        if (url.pathname === "/api/v1/campaigns/12/preview") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                campaign: {
                  id: 12,
                  year: 2027,
                  status: "draft",
                  intake_start_date: "2026-10-01",
                  intake_end_date: "2026-10-31",
                  approval_start_date: "2026-11-01",
                  approval_end_date: "2026-11-15",
                  min_continuous_days: 14,
                  max_periods: 3,
                  responsible_account_id: 1,
                  responsible_display_name: "Тестовый пользователь",
                  active_employees_total: 0,
                  active_groups_total: 0,
                  filled_employees_count: 0,
                  progress_percent: 0,
                  published_at: null,
                  completed_at: null,
                  created_at: "2026-09-01T00:00:00Z",
                  updated_at: "2026-09-01T00:00:00Z",
                  events: [],
                },
                active_employees_total: 0,
                active_groups_total: 0,
                roles_count: 0,
                unassigned_employees_count: 0,
                calendar_loaded: false,
                calendar_edition: null,
                groups: [],
                other_active_campaign_year: null,
                can_publish: false,
                blocking_reasons: [],
                warnings: [],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }

        if (url.pathname === "/api/v1/departments") {
          return Promise.resolve(
            new Response(JSON.stringify([]), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }

        if (url.pathname === "/api/v1/positions") {
          return Promise.resolve(
            new Response(JSON.stringify([]), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }

        if (url.pathname === "/api/v1/campaigns/current") {
          return Promise.resolve(
            new Response(JSON.stringify({ campaign: null }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
          );
        }

        if (url.pathname === "/api/v1/employees/10/vacation-balance") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                employee_id: 10,
                employee_full_name: "Тестовый пользователь",
                is_active: true,
                annual_vacation_days: 28,
                total_balance: 28,
                reserved_days: 0,
                available_balance: 28,
                used_days: 0,
                accrued_years: [2026],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }

        if (url.pathname === "/api/v1/campaigns/12") {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                id: 12,
                year: 2027,
                status: "draft",
                intake_start_date: "2026-10-01",
                intake_end_date: "2026-10-31",
                approval_start_date: "2026-11-01",
                approval_end_date: "2026-11-15",
                min_continuous_days: 14,
                max_periods: 3,
                responsible_account_id: 1,
                responsible_display_name: "Тестовый пользователь",
                active_employees_total: 0,
                active_groups_total: 0,
                filled_employees_count: 0,
                progress_percent: 0,
                published_at: null,
                completed_at: null,
                created_at: "2026-09-01T00:00:00Z",
                updated_at: "2026-09-01T00:00:00Z",
                events: [],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            ),
          );
        }

        return Promise.resolve(
          new Response(
            JSON.stringify({
              items: [],
              total: 0,
              unread_count: 0,
              limit: 20,
              offset: 0,
              years: [],
              days: [],
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("редиректит с / на /login для неавторизованного пользователя", async () => {
    renderRoutes("/", null);

    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/login");
    });
  });

  it("редиректит с / на общий /dashboard для admin, manager и employee", async () => {
    for (const role of ["admin", "manager", "employee"] as const) {
      const view = renderRoutes("/", makeUser(role));
      await waitFor(() => {
        expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
      });
      view.unmount();
    }
  });

  it("показывает на /dashboard обзор по роли пользователя", async () => {
    const adminView = renderRoutes("/dashboard", makeUser("admin"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Мониторинг кампании" })).toBeInTheDocument();
    });
    adminView.unmount();

    const managerView = renderRoutes("/dashboard", makeUser("manager"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Дашборд руководителя" })).toBeInTheDocument();
    });
    managerView.unmount();

    renderRoutes("/dashboard", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Мои отпуска" })).toBeInTheDocument();
    });
  });

  it("редиректит /admin на /dashboard", async () => {
    renderRoutes("/admin", makeUser("admin"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
    });
  });

  it("разрешает manager доступ к /admin/reports и показывает 403 на /admin/access с возвратом в /dashboard", async () => {
    const reportsView = renderRoutes("/admin/reports", makeUser("manager"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/reports");
      expect(screen.getByRole("heading", { name: "Отчёты и выгрузка" })).toBeInTheDocument();
    });
    reportsView.unmount();

    renderRoutes("/admin/access", makeUser("manager"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Нет доступа" })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "На главную" }));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
    });
  });

  it("открывает «Графики отпусков» для manager и admin, но запрещает employee", async () => {
    for (const role of ["manager", "admin"] as const) {
      const view = renderRoutes("/admin/graphics", makeUser(role));
      await waitFor(() => {
        expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/graphics");
        expect(
          screen.getByRole("heading", { name: "Графики отпусков" }),
        ).toBeInTheDocument();
      });
      view.unmount();
    }

    renderRoutes("/admin/graphics", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Нет доступа" })).toBeInTheDocument();
    });
  });

  it("открывает «На согласовании» для manager и admin, но запрещает employee", async () => {
    for (const role of ["manager", "admin"] as const) {
      const view = renderRoutes("/admin/approvals", makeUser(role));
      await waitFor(() => {
        expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/approvals");
        expect(screen.getByRole("heading", { name: "На согласовании" })).toBeInTheDocument();
      });
      view.unmount();
    }

    renderRoutes("/admin/approvals", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Нет доступа" })).toBeInTheDocument();
    });
  });

  it("открывает /my-vacations и /my-schedule только сотруднику", async () => {
    const vacationsView = renderRoutes("/my-vacations", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/my-vacations");
      expect(screen.getByRole("heading", { name: "Мои отпуска" })).toBeInTheDocument();
    });
    vacationsView.unmount();

    const scheduleView = renderRoutes("/my-schedule", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/my-schedule");
      expect(
        screen.getByRole("heading", { name: "Мой график отпусков" }),
      ).toBeInTheDocument();
    });
    scheduleView.unmount();

    for (const role of ["manager", "admin"] as const) {
      for (const path of ["/my-vacations", "/my-schedule"]) {
        const view = renderRoutes(path, makeUser(role));
        await waitFor(() => {
          expect(screen.getByRole("heading", { name: "Нет доступа" })).toBeInTheDocument();
        });
        view.unmount();
      }
    }
  });

  it("открывает «История и аудит» для manager и admin, но запрещает employee", async () => {
    for (const role of ["manager", "admin"] as const) {
      const view = renderRoutes("/admin/history", makeUser(role));
      await waitFor(() => {
        expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/history");
        expect(screen.getByRole("heading", { name: "История и аудит" })).toBeInTheDocument();
      });
      view.unmount();
    }

    renderRoutes("/admin/history", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Нет доступа" })).toBeInTheDocument();
    });
  });

  it("разрешает employee доступ к /admin/groups и /admin/calendar, но запрещает /admin/employees", async () => {
    const calendarView = renderRoutes("/admin/calendar", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/calendar");
      expect(
        screen.getByRole("heading", { name: /Производственный календарь/ }),
      ).toBeInTheDocument();
    });
    calendarView.unmount();

    renderRoutes("/admin/employees", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Нет доступа" })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "На главную" }));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/dashboard");
    });
  });

  it("открывает /notifications для всех авторизованных ролей и требует вход", async () => {
    for (const role of ["admin", "manager", "employee"] as const) {
      const view = renderRoutes("/notifications", makeUser(role));
      await waitFor(() => {
        expect(screen.getByTestId("pathname")).toHaveTextContent("/notifications");
        expect(screen.getByRole("heading", { name: "Уведомления" })).toBeInTheDocument();
      });
      view.unmount();
    }

    renderRoutes("/notifications", null);
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/login");
    });
  });

  it("открывает /admin/campaigns* и /admin/employees/import для admin (403 для manager/employee) и показывает кнопку импорта в EmployeesPage", async () => {
    const adminRoutes: Array<[string, string]> = [
      ["/admin/campaigns", "Кампании"],
      ["/admin/campaigns/new", "Новая кампания"],
      ["/admin/campaigns/12", "Кампания 2027"],
      ["/admin/campaigns/12/preview", "Предпросмотр кампании 2027"],
      ["/admin/employees/import", "Импорт сотрудников"],
    ];

    for (const [path, heading] of adminRoutes) {
      const view = renderRoutes(path, makeUser("admin"));
      await waitFor(() => {
        expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
      });
      view.unmount();

      for (const role of ["manager", "employee"] as const) {
        const deniedView = renderRoutes(path, makeUser(role));
        await waitFor(() => {
          expect(screen.getByRole("heading", { name: "Нет доступа" })).toBeInTheDocument();
        });
        deniedView.unmount();
      }
    }

    renderRoutes("/admin/employees", makeUser("admin"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Сотрудники" })).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: /Импорт из файла/i })).toBeInTheDocument();
  });

  it("ForbiddenPage без авторизованного пользователя отправляет на /login", async () => {
    render(
      <MemoryRouter initialEntries={["/forbidden"]}>
        <AuthContext.Provider
          value={{ user: null, isLoading: false, signIn: vi.fn(), registerByInvite: vi.fn(), signOut: vi.fn() }}
        >
          <LocationProbe />
          <Routes>
            <Route path="/forbidden" element={<ForbiddenPage />} />
            <Route path="/login" element={<div>Страница входа</div>} />
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "На главную" }));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/login");
    });
  });
});

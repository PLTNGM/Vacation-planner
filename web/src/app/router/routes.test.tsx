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
      vi.fn().mockResolvedValue(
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
      ),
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

  it("редиректит с / по роли: admin -> /admin, manager -> /admin/reports, employee -> /admin/groups", async () => {
    const adminView = renderRoutes("/", makeUser("admin"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin");
    });
    adminView.unmount();

    const managerView = renderRoutes("/", makeUser("manager"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/reports");
    });
    managerView.unmount();

    renderRoutes("/", makeUser("employee"));
    await waitFor(() => {
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/groups");
    });
  });

  it("разрешает manager доступ к /admin/reports и показывает 403 на /admin/access с возвратом в /admin/reports", async () => {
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
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/reports");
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
      expect(screen.getByTestId("pathname")).toHaveTextContent("/admin/groups");
    });
  });

  it("открывает /admin/campaigns* и /admin/employees/import для admin (403 для manager/employee) и показывает кнопку импорта в EmployeesPage", async () => {
    const adminRoutes: Array<[string, string]> = [
      ["/admin/campaigns", "Кампании"],
      ["/admin/campaigns/new", "Новая кампания"],
      ["/admin/campaigns/preview", "Предпросмотр кампании 2027"],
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

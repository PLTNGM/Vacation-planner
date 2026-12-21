import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RequireAuth } from "@/app/router/guards/RequireAuth";
import { RequireRole } from "@/app/router/guards/RequireRole";
import {
  getAccessToken,
  getRefreshToken,
  resetAuthClientState,
} from "@/shared/api/auth-storage";
import { endpoints } from "@/shared/api/endpoints";
import type { AccountResponse, AuthTokenResponse } from "@/shared/api/types";

import { AuthProvider } from "./AuthProvider";
import { useAuth } from "./useAuth";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeAccount(overrides?: Partial<AccountResponse>): AccountResponse {
  return {
    id: 7,
    employee_id: 42,
    employee_full_name: "Петрова Анна Сергеевна",
    email: "petrova@company.ru",
    system_role: "admin",
    is_active: true,
    responsibility_scope: "all",
    scope_department_id: null,
    scope_group_ids: [],
    last_login_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeTokenResponse(overrides?: Partial<AuthTokenResponse>): AuthTokenResponse {
  return {
    access_token: "access-token-1",
    refresh_token: "refresh-token-1",
    token_type: "bearer",
    expires_in: 900,
    account: makeAccount(),
    ...overrides,
  };
}

function AuthConsumer({ rememberMe }: { rememberMe: boolean }) {
  const { user, isLoading, signIn, signOut } = useAuth();
  return (
    <div>
      <span data-testid="loading">{String(isLoading)}</span>
      <span data-testid="user">{user ? `${user.name}|${user.systemRole}|${user.employeeId}` : "none"}</span>
      <button type="button" onClick={() => void signIn("petrova@company.ru", "secret123", rememberMe)}>
        Войти
      </button>
      <button type="button" onClick={() => void signOut()}>
        Выйти
      </button>
    </div>
  );
}

describe("AuthProvider, RequireAuth и RequireRole", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    resetAuthClientState();
  });

  afterEach(() => {
    resetAuthClientState();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("сохраняет refresh_token в localStorage при rememberMe=true и подставляет email при null ФИО", async () => {
    fetchMock.mockImplementation((input) => {
      if (String(input).endsWith(endpoints.auth.login)) {
        return Promise.resolve(
          jsonResponse(
            makeTokenResponse({
              access_token: "mem-access",
              refresh_token: "local-refresh",
              account: makeAccount({
                employee_id: null,
                employee_full_name: null,
                email: "techadmin@company.ru",
                system_role: "admin",
              }),
            }),
          ),
        );
      }
      throw new Error(`Unexpected URL: ${String(input)}`);
    });

    render(
      <AuthProvider>
        <AuthConsumer rememberMe />
      </AuthProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("techadmin@company.ru|admin|null");
    });

    expect(getAccessToken()).toBe("mem-access");
    expect(getRefreshToken()).toBe("local-refresh");
    expect(window.localStorage.getItem("vacation-planner.auth.refresh_token")).toBe("local-refresh");
    expect(window.sessionStorage.getItem("vacation-planner.auth.refresh_token")).toBeNull();
  });

  it("сохраняет refresh_token в sessionStorage при rememberMe=false", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse(
          makeTokenResponse({
            access_token: "mem-access-2",
            refresh_token: "session-refresh",
          }),
        ),
      ),
    );

    render(
      <AuthProvider>
        <AuthConsumer rememberMe={false} />
      </AuthProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("Петрова Анна Сергеевна|admin|42");
    });

    expect(window.sessionStorage.getItem("vacation-planner.auth.refresh_token")).toBe("session-refresh");
    expect(window.localStorage.getItem("vacation-planner.auth.refresh_token")).toBeNull();
  });

  it("восстанавливает сессию на старте без преждевременного редиректа и проверяет systemRole в RequireRole", async () => {
    // Имитируем перезагрузку страницы: access_token в памяти пуст, остался только refresh_token
    window.localStorage.setItem("vacation-planner.auth.refresh_token", "stored-refresh");
    window.localStorage.setItem("vacation-planner.auth.remember_me", "1");

    let resolveRefresh!: (res: Response) => void;
    const refreshDeferred = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith(endpoints.auth.refresh)) {
        return refreshDeferred;
      }
      if (url.endsWith(endpoints.auth.me)) {
        expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer restored-access");
        return Promise.resolve(jsonResponse(makeAccount({ system_role: "admin" })));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<div>Страница входа</div>} />
            <Route
              path="/admin"
              element={
                <RequireAuth>
                  <RequireRole role="admin">
                    <div>Админка</div>
                  </RequireRole>
                </RequireAuth>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    // Пока refresh не завершился, редиректа на /login быть не должно
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("Страница входа")).not.toBeInTheDocument();

    resolveRefresh(
      jsonResponse(
        makeTokenResponse({
          access_token: "restored-access",
          refresh_token: "rotated-refresh",
        }),
      ),
    );

    await waitFor(() => {
      expect(screen.getByText("Админка")).toBeInTheDocument();
    });
    expect(window.localStorage.getItem("vacation-planner.auth.refresh_token")).toBe("rotated-refresh");
  });

  it("редиректит на /login и очищает хранилища, если восстановление сессии не удалось", async () => {
    window.sessionStorage.setItem("vacation-planner.auth.refresh_token", "bad-refresh");
    window.sessionStorage.setItem("vacation-planner.auth.remember_me", "0");

    fetchMock.mockResolvedValue(jsonResponse({ detail: "Invalid refresh token" }, 401));

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<div>Страница входа</div>} />
            <Route
              path="/admin"
              element={
                <RequireAuth>
                  <div>Админка</div>
                </RequireAuth>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Страница входа")).toBeInTheDocument();
    });

    expect(window.sessionStorage.getItem("vacation-planner.auth.refresh_token")).toBeNull();
    expect(window.localStorage.getItem("vacation-planner.auth.refresh_token")).toBeNull();
  });

  it("показывает ForbiddenPage при недостаточной systemRole в RequireRole", async () => {
    window.localStorage.setItem("vacation-planner.auth.refresh_token", "emp-refresh");
    window.localStorage.setItem("vacation-planner.auth.remember_me", "1");

    fetchMock.mockImplementation((input) => {
      if (String(input).endsWith(endpoints.auth.refresh)) {
        return Promise.resolve(
          jsonResponse(
            makeTokenResponse({
              access_token: "emp-access",
              refresh_token: "emp-refresh-2",
              account: makeAccount({ system_role: "employee" }),
            }),
          ),
        );
      }
      return Promise.resolve(jsonResponse(makeAccount({ system_role: "employee" })));
    });

    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<div>Страница входа</div>} />
            <Route
              path="/admin"
              element={
                <RequireAuth>
                  <RequireRole role="admin">
                    <div>Админка</div>
                  </RequireRole>
                </RequireAuth>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Нет доступа")).toBeInTheDocument();
    });
    expect(screen.queryByText("Админка")).not.toBeInTheDocument();
  });

  it("signOut вызывает /auth/logout и очищает токены даже при ошибке сети", async () => {
    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith(endpoints.auth.login)) {
        return Promise.resolve(
          jsonResponse(
            makeTokenResponse({
              access_token: "a1",
              refresh_token: "r1",
            }),
          ),
        );
      }
      if (url.endsWith(endpoints.auth.logout)) {
        expect(JSON.parse(String(init?.body))).toEqual({ refresh_token: "r1" });
        return Promise.reject(new Error("Network failure"));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    render(
      <AuthProvider>
        <AuthConsumer rememberMe />
      </AuthProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => {
      expect(screen.getByTestId("user")).not.toHaveTextContent("none");
    });

    await userEvent.click(screen.getByRole("button", { name: "Выйти" }));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("none");
    });

    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("очищает кэш TanStack Query при signOut и смене сессии", async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.auth.login)) {
        return Promise.resolve(jsonResponse(makeTokenResponse()));
      }
      if (url.endsWith(endpoints.auth.logout)) {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const queryClient = new QueryClient();
    queryClient.setQueryData(["accounts", "list"], { items: [{ id: 1 }] });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AuthConsumer rememberMe />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Войти" }));
    await waitFor(() => {
      expect(screen.getByTestId("user")).not.toHaveTextContent("none");
    });
    expect(queryClient.getQueryData(["accounts", "list"])).toBeUndefined();

    queryClient.setQueryData(["employees", "list"], { items: [{ id: 10 }] });
    await userEvent.click(screen.getByRole("button", { name: "Выйти" }));

    await waitFor(() => {
      expect(screen.getByTestId("user")).toHaveTextContent("none");
    });
    expect(queryClient.getQueryData(["employees", "list"])).toBeUndefined();
  });
});

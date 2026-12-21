import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearAuthTokens,
  getAccessToken,
  getRefreshToken,
  getRememberMe,
  resetAuthClientState,
  setAuthTokens,
  setUnauthorizedHandler,
} from "./auth-storage";
import { api } from "./client";
import { endpoints } from "./endpoints";
import { isApiError } from "./errors";
import type { AuthTokenResponse } from "./types";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeTokenResponse(overrides?: Partial<AuthTokenResponse>): AuthTokenResponse {
  return {
    access_token: "access-new",
    refresh_token: "refresh-new",
    token_type: "bearer",
    expires_in: 900,
    account: {
      id: 1,
      employee_id: 10,
      employee_full_name: "Иванов Иван",
      email: "ivanov@company.ru",
      system_role: "admin",
      is_active: true,
      responsibility_scope: "all",
      scope_department_id: null,
      scope_group_ids: [],
      last_login_at: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    ...overrides,
  };
}

function storageValues(storage: Storage): string[] {
  const values: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null) {
      values.push(storage.getItem(key) ?? "");
    }
  }
  return values;
}

describe("HTTP-клиент и JWT-токены", () => {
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

  it("добавляет Bearer-токен только в защищённые запросы и не хранит access_token в Web Storage", async () => {
    setAuthTokens({
      accessToken: "secret-access-token",
      refreshToken: "refresh-token-1",
      rememberMe: true,
    });

    expect(getAccessToken()).toBe("secret-access-token");
    expect(getRefreshToken()).toBe("refresh-token-1");
    expect(getRememberMe()).toBe(true);
    expect(storageValues(window.localStorage)).not.toContain("secret-access-token");
    expect(storageValues(window.sessionStorage)).not.toContain("secret-access-token");

    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ ok: true })));

    await api.get("/roles");
    await api.post(endpoints.auth.login, { email: "a@b.ru", password: "password123" });
    await api.post(endpoints.auth.refresh, { refresh_token: "r" });
    await api.post(endpoints.auth.logout, { refresh_token: "r" });
    await api.post(endpoints.auth.register, { invite_token: "inv", password: "password123" });
    await api.get(endpoints.auth.me);

    const headersOfCall = (index: number) =>
      new Headers(fetchMock.mock.calls[index]?.[1]?.headers).get("Authorization");

    expect(headersOfCall(0)).toBe("Bearer secret-access-token");
    expect(headersOfCall(1)).toBeNull();
    expect(headersOfCall(2)).toBeNull();
    expect(headersOfCall(3)).toBeNull();
    expect(headersOfCall(4)).toBeNull();
    expect(headersOfCall(5)).toBe("Bearer secret-access-token");
  });

  it("выполняет ровно один /auth/refresh (single-flight) при параллельных 401 и повторяет запросы", async () => {
    setAuthTokens({
      accessToken: "expired-access",
      refreshToken: "refresh-1",
      rememberMe: false,
    });

    let resolveRefresh!: (res: Response) => void;
    const refreshDeferred = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    let rolesAttempts = 0;
    let employeesAttempts = 0;
    let refreshCalls = 0;

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get("Authorization");

      if (url.endsWith(endpoints.auth.refresh)) {
        refreshCalls += 1;
        expect(JSON.parse(String(init?.body))).toEqual({ refresh_token: "refresh-1" });
        return refreshDeferred;
      }

      if (url.endsWith("/roles")) {
        rolesAttempts += 1;
        if (authHeader === "Bearer expired-access") {
          return Promise.resolve(jsonResponse({ detail: "Token expired" }, 401));
        }
        return Promise.resolve(jsonResponse([{ id: 1, name: "Разработчик" }]));
      }

      if (url.endsWith("/employees")) {
        employeesAttempts += 1;
        if (authHeader === "Bearer expired-access") {
          return Promise.resolve(jsonResponse({ detail: "Token expired" }, 401));
        }
        return Promise.resolve(jsonResponse({ items: [], total: 0 }));
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    const p1 = api.get<Array<{ id: number; name: string }>>("/roles");
    const p2 = api.get<{ items: unknown[]; total: number }>("/employees");

    // Дождёмся, пока оба исходных запроса получат 401 и упрутся в single-flight refresh
    await vi.waitFor(() => {
      expect(refreshCalls).toBe(1);
    });

    resolveRefresh(
      jsonResponse(
        makeTokenResponse({
          access_token: "fresh-access",
          refresh_token: "refresh-2",
        }),
      ),
    );

    const [roles, employees] = await Promise.all([p1, p2]);

    expect(refreshCalls).toBe(1);
    expect(rolesAttempts).toBe(2);
    expect(employeesAttempts).toBe(2);
    expect(roles).toEqual([{ id: 1, name: "Разработчик" }]);
    expect(employees).toEqual({ items: [], total: 0 });
    expect(getAccessToken()).toBe("fresh-access");
    expect(getRefreshToken()).toBe("refresh-2");
    expect(window.sessionStorage.getItem("vacation-planner.auth.refresh_token")).toBe("refresh-2");
    expect(window.localStorage.getItem("vacation-planner.auth.refresh_token")).toBeNull();
  });

  it("очищает токены и вызывает onUnauthorized при ошибке refresh", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    setAuthTokens({
      accessToken: "expired-access",
      refreshToken: "revoked-refresh",
      rememberMe: true,
    });

    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.auth.refresh)) {
        return Promise.resolve(jsonResponse({ detail: "Токен отозван" }, 401));
      }
      return Promise.resolve(jsonResponse({ detail: "Unauthorized" }, 401));
    });

    let caught: unknown;
    try {
      await api.get("/roles");
    } catch (error) {
      caught = error;
    }

    expect(isApiError(caught)).toBe(true);
    if (isApiError(caught)) {
      expect(caught.status).toBe(401);
    }
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("не вызывает /auth/refresh при 401, если refresh_token отсутствует, и очищает сессию", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    clearAuthTokens();

    fetchMock.mockResolvedValue(jsonResponse({ detail: "Not authenticated" }, 401));

    await expect(api.get("/roles")).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("не отправляет Authorization на /campaigns/public-current при наличии токена, но отправляет на /campaigns/current", async () => {
    setAuthTokens({
      accessToken: "secret-access-token",
      refreshToken: "refresh-token-1",
      rememberMe: false,
    });

    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ campaign: null })));

    await api.get(endpoints.campaigns.publicCurrent);
    await api.get(endpoints.campaigns.current);

    const headersOfCall = (index: number) =>
      new Headers(fetchMock.mock.calls[index]?.[1]?.headers).get("Authorization");

    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/v1/campaigns/public-current");
    expect(headersOfCall(0)).toBeNull();
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/v1/campaigns/current");
    expect(headersOfCall(1)).toBe("Bearer secret-access-token");
  });
});

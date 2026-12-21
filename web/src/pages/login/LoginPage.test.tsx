import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "@/app/providers/AuthProvider";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { resetAuthClientState } from "@/shared/api/auth-storage";
import { endpoints } from "@/shared/api/endpoints";
import type { AuthTokenResponse, CurrentPublicCampaignResponse } from "@/shared/api/types";

import { LoginPage } from "./LoginPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeTokenResponse(overrides?: Partial<AuthTokenResponse>): AuthTokenResponse {
  return {
    access_token: "access-login",
    refresh_token: "refresh-login",
    token_type: "bearer",
    expires_in: 900,
    account: {
      id: 1,
      employee_id: 11,
      employee_full_name: "Вотинов Ярослав",
      email: "y.votinov@company.ru",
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

function renderLoginPage(initialEntries: Array<string | { pathname: string; state?: unknown }> = ["/login"]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <ToastProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/admin" element={<div>Кабинет администратора — главная</div>} />
              <Route path="/admin/reports" element={<div>Отчёты руководителя</div>} />
              <Route path="/admin/groups" element={<div>Контрольные группы</div>} />
            </Routes>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("LoginPage", () => {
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

  it("выполняет вход с учётом флага «Запомнить меня» и перенаправляет на целевой маршрут", async () => {
    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith(endpoints.campaigns.publicCurrent)) {
        return Promise.resolve(jsonResponse({ campaign: null } satisfies CurrentPublicCampaignResponse));
      }
      if (url.endsWith(endpoints.auth.login)) {
        expect(JSON.parse(String(init?.body))).toEqual({
          email: "y.votinov@company.ru",
          password: "password123",
        });
        return Promise.resolve(jsonResponse(makeTokenResponse()));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderLoginPage([{ pathname: "/login", state: { from: "/admin/groups" } }]);

    const emailInput = screen.getByLabelText("Рабочий e-mail");
    const passwordInput = screen.getByLabelText("Пароль");
    const rememberCheckbox = screen.getByLabelText("Запомнить меня");

    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, "y.votinov@company.ru");
    await userEvent.type(passwordInput, "password123");
    await userEvent.click(rememberCheckbox);
    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByText("Контрольные группы")).toBeInTheDocument();
    });

    expect(window.localStorage.getItem("vacation-planner.auth.refresh_token")).toBe("refresh-login");
    expect(window.sessionStorage.getItem("vacation-planner.auth.refresh_token")).toBeNull();
  });

  it("показывает ошибки сервера 401, 403 и 422 при неудачном входе", async () => {
    let loginAttempt = 0;
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.campaigns.publicCurrent)) {
        return Promise.resolve(jsonResponse({ campaign: null } satisfies CurrentPublicCampaignResponse));
      }
      if (url.endsWith(endpoints.auth.login)) {
        loginAttempt += 1;
        if (loginAttempt === 1) {
          return Promise.resolve(jsonResponse({ detail: "Неверный email или пароль" }, 401));
        }
        if (loginAttempt === 2) {
          return Promise.resolve(jsonResponse({ detail: "Учётная запись заблокирована" }, 403));
        }
        return Promise.resolve(
          jsonResponse(
            {
              detail: [
                {
                  loc: ["body", "email"],
                  msg: "Некорректный адрес электронной почты",
                  type: "value_error",
                },
              ],
            },
            422,
          ),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderLoginPage();

    const emailInput = screen.getByLabelText("Рабочий e-mail");
    const passwordInput = screen.getByLabelText("Пароль");

    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, "user@company.ru");
    await userEvent.type(passwordInput, "wrong-pass");
    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Неверный email или пароль");
    });

    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Учётная запись заблокирована");
    });

    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByText("Некорректный адрес электронной почты")).toBeInTheDocument();
    });
  });

  it("показывает тост при клике на корпоративный SSO и подсказку при клике «Забыли пароль?»", async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.campaigns.publicCurrent)) {
        return Promise.resolve(jsonResponse({ campaign: null } satisfies CurrentPublicCampaignResponse));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderLoginPage();

    await userEvent.click(screen.getByRole("button", { name: "Войти через корпоративный SSO" }));
    expect(screen.getByText("Корпоративный SSO пока не подключён")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Забыли пароль?" }));
    expect(screen.getByText(/обратитесь к администратору/i)).toBeInTheDocument();
  });

  it("перенаправляет уже авторизованного пользователя со страницы входа", async () => {
    window.localStorage.setItem("vacation-planner.auth.refresh_token", "existing-refresh");
    window.localStorage.setItem("vacation-planner.auth.remember_me", "1");

    const tokenRes = makeTokenResponse({
      access_token: "restored-access",
      refresh_token: "rotated-refresh",
    });

    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.auth.refresh)) {
        return Promise.resolve(jsonResponse(tokenRes));
      }
      if (url.endsWith(endpoints.auth.me)) {
        return Promise.resolve(jsonResponse(tokenRes.account));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderLoginPage();

    await waitFor(() => {
      expect(screen.getByText("Кабинет администратора — главная")).toBeInTheDocument();
    });
  });

  it("после входа без state.from перенаправляет manager в /admin/reports и employee в /admin/groups", async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.campaigns.publicCurrent)) {
        return Promise.resolve(jsonResponse({ campaign: null } satisfies CurrentPublicCampaignResponse));
      }
      if (url.endsWith(endpoints.auth.login)) {
        return Promise.resolve(
          jsonResponse(
            makeTokenResponse({
              account: {
                ...makeTokenResponse().account,
                system_role: "manager",
              },
            }),
          ),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const managerView = renderLoginPage();

    await userEvent.type(screen.getByLabelText("Рабочий e-mail"), "manager@company.ru");
    await userEvent.type(screen.getByLabelText("Пароль"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByText("Отчёты руководителя")).toBeInTheDocument();
    });
    managerView.unmount();

    resetAuthClientState();
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.campaigns.publicCurrent)) {
        return Promise.resolve(jsonResponse({ campaign: null } satisfies CurrentPublicCampaignResponse));
      }
      if (url.endsWith(endpoints.auth.login)) {
        return Promise.resolve(
          jsonResponse(
            makeTokenResponse({
              account: {
                ...makeTokenResponse().account,
                system_role: "employee",
              },
            }),
          ),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderLoginPage();

    await userEvent.type(screen.getByLabelText("Рабочий e-mail"), "employee@company.ru");
    await userEvent.type(screen.getByLabelText("Пароль"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByText("Контрольные группы")).toBeInTheDocument();
    });
  });

  it("показывает данные активной кампании из /campaigns/public-current без Authorization заголовка", async () => {
    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith(endpoints.campaigns.publicCurrent)) {
        const headers = new Headers(init?.headers);
        expect(headers.has("Authorization")).toBe(false);
        return Promise.resolve(
          jsonResponse({
            campaign: {
              id: 5,
              year: 2027,
              status: "active",
              intake_start_date: "2026-10-01",
              intake_end_date: "2026-11-10",
              approval_start_date: "2026-11-11",
              approval_end_date: "2026-11-25",
            },
          } satisfies CurrentPublicCampaignResponse),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderLoginPage();

    await waitFor(() => {
      expect(screen.getByText("Кампания 2027 · сбор пожеланий")).toBeInTheDocument();
    });
    expect(screen.getByText("Приём до 10 ноября 2026")).toBeInTheDocument();
  });

  it("скрывает карточку кампании во время загрузки и при campaign === null", async () => {
    let resolveCampaign!: (response: Response) => void;
    const pendingCampaign = new Promise<Response>((resolve) => {
      resolveCampaign = resolve;
    });

    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith(endpoints.campaigns.publicCurrent)) {
        return pendingCampaign;
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderLoginPage();

    expect(screen.queryByText(/сбор пожеланий/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Приём до/i)).not.toBeInTheDocument();

    resolveCampaign(jsonResponse({ campaign: null } satisfies CurrentPublicCampaignResponse));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByText(/сбор пожеланий/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Приём до/i)).not.toBeInTheDocument();
  });
});

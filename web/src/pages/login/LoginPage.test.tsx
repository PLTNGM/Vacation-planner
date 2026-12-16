import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "@/app/providers/AuthProvider";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { resetAuthClientState } from "@/shared/api/auth-storage";
import { endpoints } from "@/shared/api/endpoints";
import type { AuthTokenResponse } from "@/shared/api/types";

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
      last_login_at: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    ...overrides,
  };
}

function renderLoginPage(initialEntries: Array<string | { pathname: string; state?: unknown }> = ["/login"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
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
      if (String(input).endsWith(endpoints.auth.login)) {
        expect(JSON.parse(String(init?.body))).toEqual({
          email: "y.votinov@company.ru",
          password: "password123",
        });
        return Promise.resolve(jsonResponse(makeTokenResponse()));
      }
      throw new Error(`Unexpected URL: ${String(input)}`);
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
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: "Неверный email или пароль" }, 401))
      .mockResolvedValueOnce(jsonResponse({ detail: "Учётная запись заблокирована" }, 403))
      .mockResolvedValueOnce(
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
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        makeTokenResponse({
          account: {
            ...makeTokenResponse().account,
            system_role: "manager",
          },
        }),
      ),
    );

    const managerView = renderLoginPage();

    await userEvent.type(screen.getByLabelText("Рабочий e-mail"), "manager@company.ru");
    await userEvent.type(screen.getByLabelText("Пароль"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByText("Отчёты руководителя")).toBeInTheDocument();
    });
    managerView.unmount();

    resetAuthClientState();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        makeTokenResponse({
          account: {
            ...makeTokenResponse().account,
            system_role: "employee",
          },
        }),
      ),
    );

    renderLoginPage();

    await userEvent.type(screen.getByLabelText("Рабочий e-mail"), "employee@company.ru");
    await userEvent.type(screen.getByLabelText("Пароль"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Войти" }));

    await waitFor(() => {
      expect(screen.getByText("Контрольные группы")).toBeInTheDocument();
    });
  });
});

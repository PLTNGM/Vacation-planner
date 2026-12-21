import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "@/app/providers/AuthProvider";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { resetAuthClientState } from "@/shared/api/auth-storage";
import { endpoints } from "@/shared/api/endpoints";
import type { AuthTokenResponse } from "@/shared/api/types";

import { RegisterPage } from "./RegisterPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeTokenResponse(): AuthTokenResponse {
  return {
    access_token: "access-register",
    refresh_token: "refresh-register",
    token_type: "bearer",
    expires_in: 900,
    account: {
      id: 2,
      employee_id: 12,
      employee_full_name: "Петров Иван",
      email: "petrov@company.ru",
      system_role: "employee",
      is_active: true,
      responsibility_scope: "none",
      scope_department_id: null,
      scope_group_ids: [],
      last_login_at: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  };
}

function renderRegisterPage(entry = "/register?token=invite-token-123") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <ToastProvider>
          <Routes>
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/login" element={<div>Вход в систему</div>} />
            <Route path="/admin/groups" element={<div>График отпусков</div>} />
          </Routes>
        </ToastProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe("RegisterPage", () => {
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

  it("подставляет токен из URL, валидирует пароли и регистрирует сотрудника", async () => {
    fetchMock.mockImplementation((input, init) => {
      if (String(input).endsWith(endpoints.auth.register)) {
        expect(JSON.parse(String(init?.body))).toEqual({
          invite_token: "invite-token-123",
          password: "password123",
        });
        return Promise.resolve(jsonResponse(makeTokenResponse(), 201));
      }
      throw new Error(`Unexpected URL: ${String(input)}`);
    });

    renderRegisterPage();

    const tokenInput = screen.getByLabelText("Токен приглашения");
    expect(tokenInput).toHaveValue("invite-token-123");

    await userEvent.type(screen.getByLabelText("Пароль"), "password123");
    await userEvent.type(screen.getByLabelText("Повторите пароль"), "wrong-password");
    await userEvent.click(screen.getByRole("button", { name: "Зарегистрироваться" }));

    await waitFor(() => {
      expect(screen.getByText("Пароли не совпадают")).toBeInTheDocument();
    });

    await userEvent.clear(screen.getByLabelText("Повторите пароль"));
    await userEvent.type(screen.getByLabelText("Повторите пароль"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Зарегистрироваться" }));

    await waitFor(() => {
      expect(screen.getByText("График отпусков")).toBeInTheDocument();
    });

    expect(window.localStorage.getItem("vacation-planner.auth.refresh_token")).toBe(
      "refresh-register",
    );
  });

  it("показывает серверную ошибку для использованного или просроченного токена", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ detail: "Приглашение уже было использовано" }, 409),
    );

    renderRegisterPage();

    await userEvent.type(screen.getByLabelText("Пароль"), "password123");
    await userEvent.type(screen.getByLabelText("Повторите пароль"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Зарегистрироваться" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Приглашение уже было использовано");
    });
  });
});

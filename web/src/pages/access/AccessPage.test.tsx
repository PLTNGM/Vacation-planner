import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { AccountResponse } from "@/shared/api/types";

import { AccessPage } from "./AccessPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeUser(overrides?: Partial<AuthUser>): AuthUser {
  return {
    id: 1,
    employeeId: 10,
    name: "Администратор Тестов",
    email: "admin@company.ru",
    systemRole: "admin",
    ...overrides,
  };
}

function renderAccessPage(user: AuthUser = makeUser()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={["/admin/access"]}>
      <AuthContext.Provider
        value={{
          user,
          isLoading: false,
          signIn: vi.fn(),
          registerByInvite: vi.fn(),
          signOut: vi.fn(),
        }}
      >
        <QueryClientProvider client={client}>
          <ToastProvider>
            <Routes>
              <Route path="/admin/access" element={<AccessPage />} />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const sampleAccounts: AccountResponse[] = [
  {
    id: 1,
    employee_id: 10,
    employee_full_name: "Администратор Тестов",
    email: "admin@company.ru",
    system_role: "admin",
    is_active: true,
    responsibility_scope: "all",
    scope_department_id: null,
    scope_group_ids: [],
    last_login_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    employee_id: 11,
    employee_full_name: "Иванова Мария Сергеевна",
    email: "ivanova@company.ru",
    system_role: "manager",
    is_active: true,
    responsibility_scope: "department",
    scope_department_id: 1,
    scope_group_ids: [],
    last_login_at: null,
    created_at: "2026-01-02T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
  },
  {
    id: 3,
    employee_id: 12,
    employee_full_name: "Петров Иван Андреевич",
    email: "petrov@company.ru",
    system_role: "employee",
    is_active: true,
    responsibility_scope: "none",
    scope_department_id: null,
    scope_group_ids: [],
    last_login_at: null,
    created_at: "2026-01-03T00:00:00Z",
    updated_at: "2026-01-03T00:00:00Z",
  },
];

const groupsResponse = {
  items: [
    {
      id: 5,
      name: "Команда Альфа",
      description: null,
      is_active: true,
      active_members_count: 2,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ],
  total: 1,
  limit: 200,
  offset: 0,
};

const departmentsResponse = [
  {
    id: 1,
    name: "Разработка",
    parent_id: null,
    is_active: true,
    employees_count: 4,
    children_count: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("AccessPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  function setupFetch(options?: { onPatch?: (accountId: number, body: Record<string, unknown>) => void }) {
    let accounts = sampleAccounts.map((account) => ({ ...account }));

    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : null;

      if (url.pathname === "/api/v1/departments") {
        return jsonResponse(departmentsResponse);
      }
      if (url.pathname === "/api/v1/control-groups") {
        return jsonResponse(groupsResponse);
      }
      if (url.pathname === "/api/v1/accounts" && method === "GET") {
        const q = url.searchParams.get("q")?.toLowerCase() ?? "";
        const filtered = accounts.filter(
          (account) =>
            !q ||
            (account.employee_full_name ?? "").toLowerCase().includes(q) ||
            account.email.toLowerCase().includes(q),
        );
        return jsonResponse({ items: filtered, total: filtered.length, limit: 200, offset: 0 });
      }
      const detailMatch = /^\/api\/v1\/accounts\/(\d+)$/.exec(url.pathname);
      if (detailMatch && method === "PATCH") {
        const accountId = Number(detailMatch[1]);
        options?.onPatch?.(accountId, body ?? {});
        const target = accounts.find((account) => account.id === accountId);
        if (!target) return jsonResponse({ detail: "Учётная запись не найдена" }, 404);
        if (typeof body?.system_role === "string") {
          target.system_role = body.system_role as AccountResponse["system_role"];
        }
        if (typeof body?.is_active === "boolean") {
          target.is_active = body.is_active;
        }
        if (typeof body?.responsibility_scope === "string") {
          target.responsibility_scope =
            body.responsibility_scope as AccountResponse["responsibility_scope"];
        }
        if ("scope_department_id" in (body ?? {})) {
          target.scope_department_id =
            typeof body?.scope_department_id === "number" ? body.scope_department_id : null;
        }
        if (Array.isArray(body?.scope_group_ids)) {
          target.scope_group_ids = body.scope_group_ids as number[];
        }
        accounts = accounts.map((account) => (account.id === target.id ? { ...target } : account));
        return jsonResponse(target);
      }
      const resetMatch = /^\/api\/v1\/accounts\/(\d+)\/reset-password$/.exec(url.pathname);
      if (resetMatch && method === "POST") {
        return new Response(null, { status: 204 });
      }

      return jsonResponse({ detail: `Unhandled: ${method} ${url.pathname}` }, 404);
    });
  }

  it("загружает пользователей, показывает выбранную карточку и ищет по q", async () => {
    setupFetch();
    const user = userEvent.setup();
    renderAccessPage();

    expect(await screen.findByText("Пользователи и доступы")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Карточка доступа" })).toBeInTheDocument();
    expect(await screen.findByText("Администратор Тестов · администратор")).toBeInTheDocument();
    expect(screen.getByText("Учётные записи и системные роли · 3 сотрудника")).toBeInTheDocument();
    expect(screen.getByText("Петров Иван Андреевич")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Поиск по ФИО или e-mail"), "Петров");

    await waitFor(() => {
      expect(screen.queryByText("Иванова Мария Сергеевна")).not.toBeInTheDocument();
      expect(screen.getAllByText("Петров Иван Андреевич").length).toBeGreaterThan(0);
    });
    expect(screen.getByText("Учётные записи и системные роли · 1 сотрудник")).toBeInTheDocument();
  });

  it("не выдаёт роль руководителя без области ответственности и сохраняет изменения", async () => {
    const patches: Array<{ id: number; body: Record<string, unknown> }> = [];
    setupFetch({
      onPatch: (id, body) => {
        patches.push({ id, body });
      },
    });
    const user = userEvent.setup();
    renderAccessPage();

    await user.click(await screen.findByText("Петров Иван Андреевич"));
    await user.click(await screen.findByRole("radio", { name: /Руководитель/ }));
    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    expect(
      await screen.findByText("Нельзя выдать роль «Руководитель» без области ответственности"),
    ).toBeInTheDocument();
    expect(patches).toHaveLength(0);

    await user.click(screen.getByRole("radio", { name: "Все подразделения" }));
    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    await waitFor(() => {
      expect(patches).toEqual([
        {
          id: 3,
          body: {
            system_role: "manager",
            is_active: true,
            responsibility_scope: "all",
            scope_department_id: null,
            scope_group_ids: [],
          },
        },
      ]);
    });
    expect(await screen.findByText("Изменения сохранены")).toBeInTheDocument();
  });

  it("показывает область из API и сохраняет контрольные группы через PATCH без localStorage", async () => {
    const patches: Array<{ id: number; body: Record<string, unknown> }> = [];
    setupFetch({
      onPatch: (id, body) => {
        patches.push({ id, body });
      },
    });
    const user = userEvent.setup();
    renderAccessPage();

    expect(await screen.findByText("Разработка")).toBeInTheDocument();

    await user.click(await screen.findByText("Петров Иван Андреевич"));
    await user.click(await screen.findByRole("radio", { name: "Контрольные группы" }));
    await user.click(await screen.findByRole("checkbox", { name: "Команда Альфа" }));
    await user.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    await waitFor(() => {
      expect(patches).toEqual([
        {
          id: 3,
          body: {
            responsibility_scope: "groups",
            scope_department_id: null,
            scope_group_ids: [5],
          },
        },
      ]);
    });
    await waitFor(() => {
      expect(screen.getAllByText("Команда Альфа").length).toBeGreaterThan(0);
    });
    expect(screen.getByRole("checkbox", { name: "Команда Альфа" })).toBeChecked();
    expect(window.localStorage.getItem("vlp:access-scopes:v1")).toBeNull();
  });

  it("запрещает блокировку последнего администратора и блокирует обычного пользователя", async () => {
    const patches: Array<{ id: number; body: Record<string, unknown> }> = [];
    setupFetch({
      onPatch: (id, body) => {
        patches.push({ id, body });
      },
    });
    const user = userEvent.setup();
    renderAccessPage();

    await screen.findByRole("button", { name: "Действия: Администратор Тестов" });
    await user.click(screen.getByRole("button", { name: "Действия: Администратор Тестов" }));
    await user.click(await screen.findByRole("menuitem", { name: "Заблокировать доступ" }));

    expect(await screen.findByText("Нельзя заблокировать последнего администратора")).toBeInTheDocument();
    expect(patches).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Действия: Петров Иван Андреевич" }));
    await user.click(await screen.findByRole("menuitem", { name: "Заблокировать доступ" }));

    await waitFor(() => {
      expect(patches).toEqual([{ id: 3, body: { is_active: false } }]);
    });
  });

  it("сбрасывает пароль через модальное окно", async () => {
    setupFetch();
    const user = userEvent.setup();
    renderAccessPage();

    await screen.findByText("Администратор Тестов · администратор");
    await user.click(screen.getByRole("button", { name: "Сбросить пароль" }));

    const dialog = await screen.findByRole("dialog");
    await user.type(dialog.querySelector('input[name="new_password"]') as HTMLInputElement, "newPass123");
    await user.type(
      dialog.querySelector('input[name="confirm_password"]') as HTMLInputElement,
      "newPass123",
    );
    await user.click(dialog.querySelector('button[type="submit"]') as HTMLButtonElement);

    await waitFor(() => {
      const resetCall = fetchMock.mock.calls.find(([url]) =>
        String(url).includes("/api/v1/accounts/1/reset-password"),
      );
      expect(resetCall).toBeDefined();
      expect(JSON.parse(String(resetCall?.[1]?.body))).toEqual({ new_password: "newPass123" });
    });
    expect(await screen.findByText("Пароль сброшен")).toBeInTheDocument();
  });
});

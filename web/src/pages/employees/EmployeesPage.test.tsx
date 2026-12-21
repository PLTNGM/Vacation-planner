import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { EmployeeResponse } from "@/shared/api/types";

import { EmployeesPage } from "./EmployeesPage";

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

function renderEmployeesPage(user: AuthUser = makeUser()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={["/admin/employees"]}>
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
              <Route path="/admin/employees" element={<EmployeesPage />} />
              <Route path="/admin/employees/new" element={<div>Создание сотрудника</div>} />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const sampleEmployees: EmployeeResponse[] = [
  {
    id: 101,
    last_name: "Иванов",
    first_name: "Алексей",
    middle_name: "Сергеевич",
    full_name: "Иванов Алексей Сергеевич",
    email: "ivanov@company.ru",
    tab_number: "00124",
    department: "Разработка",
    position: "Ведущий разработчик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 102,
    last_name: "Петрова",
    first_name: "Мария",
    middle_name: null,
    full_name: "Петрова Мария",
    email: "petrova@company.ru",
    tab_number: "00125",
    department: "Аналитика",
    position: "Системный аналитик",
    annual_vacation_days: 31,
    is_active: true,
    created_at: "2026-01-02T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
  },
  {
    id: 103,
    last_name: "Сидоров",
    first_name: "Дмитрий",
    middle_name: "Игоревич",
    full_name: "Сидоров Дмитрий Игоревич",
    email: "sidorov@company.ru",
    tab_number: null,
    department: null,
    position: null,
    annual_vacation_days: 28,
    is_active: false,
    created_at: "2026-01-03T00:00:00Z",
    updated_at: "2026-01-03T00:00:00Z",
  },
];

const sampleAccounts = [
  {
    id: 501,
    employee_id: 101,
    employee_full_name: "Иванов Алексей Сергеевич",
    email: "ivanov@company.ru",
    system_role: "manager",
    is_active: true,
    responsibility_scope: "all",
    scope_department_id: null,
    scope_group_ids: [],
    last_login_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const activePositionsResponse = [
  {
    id: 1,
    name: "Ведущий разработчик",
    is_active: true,
    employees_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    name: "Системный аналитик",
    is_active: true,
    employees_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 3,
    name: "Техлид",
    is_active: true,
    employees_count: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("EmployeesPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает сотрудников и учётные записи для admin, фильтрует по q и статусу", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        const statusParam = url.searchParams.get("status") ?? "all";
        const qParam = url.searchParams.get("q")?.toLowerCase() ?? "";

        const filtered = sampleEmployees.filter((item) => {
          const matchesStatus =
            statusParam === "all" ||
            (statusParam === "active" && item.is_active) ||
            (statusParam === "archived" && !item.is_active);
          const matchesQuery =
            !qParam ||
            item.full_name.toLowerCase().includes(qParam) ||
            (item.tab_number ?? "").toLowerCase().includes(qParam) ||
            item.email.toLowerCase().includes(qParam);
          return matchesStatus && matchesQuery;
        });

        return Promise.resolve(
          jsonResponse({
            items: filtered,
            total: filtered.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/accounts") {
        return Promise.resolve(
          jsonResponse({
            items: sampleAccounts,
            total: sampleAccounts.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/positions") {
        return Promise.resolve(jsonResponse(activePositionsResponse));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderEmployeesPage();

    await waitFor(() => {
      expect(screen.getByText("Иванов Алексей Сергеевич")).toBeInTheDocument();
    });

    expect(screen.getByText("Петрова Мария")).toBeInTheDocument();
    expect(screen.getByText("Сидоров Дмитрий Игоревич")).toBeInTheDocument();
    expect(screen.getByText("Учётная запись")).toBeInTheDocument();
    expect(screen.getByText("Без учётной записи")).toBeInTheDocument();

    const list = screen.getByRole("list");
    expect(within(list).getByText(/Есть/)).toBeInTheDocument();
    expect(within(list).getAllByText("Нет").length).toBeGreaterThanOrEqual(1);

    // Проверка отсутствия мокового пункта меню «Пожелания к отпуску»
    await userEvent.click(
      screen.getByRole("button", { name: "Действия: Иванов Алексей Сергеевич" }),
    );
    expect(screen.queryByRole("menuitem", { name: "Пожелания к отпуску" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    // Фильтр по статусу archived
    const statusSelect = screen.getByLabelText("Статус сотрудников");
    await userEvent.selectOptions(statusSelect, "archived");
    await waitFor(() => {
      expect(screen.queryByText("Иванов Алексей Сергеевич")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Сидоров Дмитрий Игоревич")).toBeInTheDocument();
    // Футер показывает число отфильтрованных записей из общего количества сотрудников
    expect(screen.getByText("Показано 1 из 3 сотрудников")).toBeInTheDocument();

    // Возврат к all и поиск по q
    await userEvent.selectOptions(statusSelect, "all");
    await waitFor(() => {
      expect(screen.getByText("Иванов Алексей Сергеевич")).toBeInTheDocument();
    });
    expect(screen.getByText("Показано 3 из 3 сотрудников")).toBeInTheDocument();

    await userEvent.type(screen.getByPlaceholderText(/Поиск/i), "Петрова");
    await waitFor(() => {
      expect(screen.getByText("Петрова Мария")).toBeInTheDocument();
      expect(screen.queryByText("Иванов Алексей Сергеевич")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Показано 1 из 3 сотрудников")).toBeInTheDocument();
  });

  it("в режиме manager не запрашивает /api/v1/accounts и скрывает колонку, плитку и мутации", async () => {
    const requestedPaths: string[] = [];

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      requestedPaths.push(url.pathname);
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({
            items: sampleEmployees,
            total: sampleEmployees.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/positions") {
        return Promise.resolve(jsonResponse(activePositionsResponse));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderEmployeesPage(
      makeUser({ id: 2, employeeId: 101, name: "Руководитель", systemRole: "manager" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Иванов Алексей Сергеевич")).toBeInTheDocument();
    });

    expect(requestedPaths).not.toContain("/api/v1/accounts");
    expect(screen.queryByText("Учётная запись")).not.toBeInTheDocument();
    expect(screen.queryByText("Без учётной записи")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Новый сотрудник/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Импорт из файла/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Действия:/ })).not.toBeInTheDocument();
  });

  it("для admin редактирует сотрудника (PATCH) с обработкой 409/422 и архивирует/восстанавливает", async () => {
    let employeesState = sampleEmployees.map((item) => ({ ...item }));
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, path: url.pathname, body });

      if (url.pathname === "/api/v1/employees" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            items: employeesState,
            total: employeesState.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/accounts" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            items: sampleAccounts,
            total: sampleAccounts.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/positions" && method === "GET") {
        expect(url.searchParams.get("status")).toBe("active");
        return Promise.resolve(jsonResponse(activePositionsResponse));
      }
      if (url.pathname === "/api/v1/employees/101" && method === "PATCH") {
        const payload = body as Record<string, unknown>;
        if (payload.email === "petrova@company.ru") {
          return Promise.resolve(
            jsonResponse({ detail: "Сотрудник с таким email уже существует" }, 409),
          );
        }
        if (payload.tab_number === "BAD") {
          return Promise.resolve(
            jsonResponse(
              {
                detail: [
                  {
                    loc: ["body", "tab_number"],
                    msg: "Некорректный табельный номер",
                    type: "value_error",
                  },
                ],
              },
              422,
            ),
          );
        }

        employeesState = employeesState.map((item) => {
          if (item.id !== 101) return item;
          const updated = {
            ...item,
            last_name: (payload.last_name as string | undefined) ?? item.last_name,
            first_name: (payload.first_name as string | undefined) ?? item.first_name,
            middle_name:
              "middle_name" in payload
                ? (payload.middle_name as string | null)
                : item.middle_name,
            email: (payload.email as string | undefined) ?? item.email,
            tab_number:
              "tab_number" in payload ? (payload.tab_number as string | null) : item.tab_number,
            department:
              "department" in payload ? (payload.department as string | null) : item.department,
            position: "position" in payload ? (payload.position as string | null) : item.position,
            annual_vacation_days:
              (payload.annual_vacation_days as number | undefined) ?? item.annual_vacation_days,
            is_active: (payload.is_active as boolean | undefined) ?? item.is_active,
          };
          updated.full_name = [updated.last_name, updated.first_name, updated.middle_name]
            .filter(Boolean)
            .join(" ");
          return updated;
        });
        return Promise.resolve(jsonResponse(employeesState.find((item) => item.id === 101)));
      }
      if (url.pathname === "/api/v1/employees/101" && method === "DELETE") {
        employeesState = employeesState.map((item) =>
          item.id === 101 ? { ...item, is_active: false } : item,
        );
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url.pathname === "/api/v1/employees/103" && method === "PATCH") {
        employeesState = employeesState.map((item) =>
          item.id === 103 ? { ...item, is_active: true } : item,
        );
        return Promise.resolve(jsonResponse(employeesState.find((item) => item.id === 103)));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderEmployeesPage();

    await waitFor(() => {
      expect(screen.getByText("Иванов Алексей Сергеевич")).toBeInTheDocument();
    });

    // Открыть редактирование первого сотрудника
    await userEvent.click(
      screen.getByRole("button", { name: "Действия: Иванов Алексей Сергеевич" }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "Редактировать сотрудника" }));

    const dialog = screen.getByRole("dialog");
    const emailInput = within(dialog).getByLabelText(/Рабочий e-mail/i);
    const tabInput = within(dialog).getByLabelText(/Табельный номер/i);

    const positionInput = within(dialog).getByLabelText(/Должность/i);
    const positionList = document.getElementById(positionInput.getAttribute("list") ?? "");
    expect(
      Array.from(positionList?.querySelectorAll("option") ?? []).map((o) =>
        o.getAttribute("value"),
      ),
    ).toEqual(["Ведущий разработчик", "Системный аналитик", "Техлид"]);

    // 409 Conflict
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, "petrova@company.ru");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        "Сотрудник с таким email уже существует",
      );
    });

    // 422 Validation
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, "ivanov.new@company.ru");
    await userEvent.clear(tabInput);
    await userEvent.type(tabInput, "BAD");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(within(dialog).getByText("Некорректный табельный номер")).toBeInTheDocument();
    });

    // Успешное редактирование
    await userEvent.clear(tabInput);
    await userEvent.type(tabInput, "00999");
    const daysInput = within(dialog).getByLabelText(/Ежегодный отпуск/i);
    await userEvent.clear(daysInput);
    await userEvent.type(daysInput, "35");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/employees/101",
      body: {
        last_name: "Иванов",
        first_name: "Алексей",
        middle_name: "Сергеевич",
        email: "ivanov.new@company.ru",
        tab_number: "00999",
        department: "Разработка",
        position: "Ведущий разработчик",
        annual_vacation_days: 35,
      },
    });
    await waitFor(() => {
      expect(screen.getByText("00999")).toBeInTheDocument();
    });

    // Архивировать сотрудника 101 (с подтверждением в модалке)
    await userEvent.click(
      screen.getByRole("button", { name: "Действия: Иванов Алексей Сергеевич" }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "Архивировать" }));

    const archiveConfirmDialog = screen.getByRole("dialog");
    expect(within(archiveConfirmDialog).getByText(/Архивировать сотрудника/)).toBeInTheDocument();
    await userEvent.click(
      within(archiveConfirmDialog).getByRole("button", { name: "Архивировать" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Сотрудник перенесён в архив")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "DELETE",
      path: "/api/v1/employees/101",
      body: undefined,
    });

    // Восстановить сотрудника 103
    await userEvent.click(
      screen.getByRole("button", { name: "Действия: Сидоров Дмитрий Игоревич" }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "Восстановить из архива" }));

    await waitFor(() => {
      expect(screen.getByText("Сотрудник восстановлен")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/employees/103",
      body: { is_active: true },
    });
  });
});

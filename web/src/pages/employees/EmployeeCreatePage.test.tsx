import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";

import { EmployeeCreatePage } from "./EmployeeCreatePage";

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

function renderEmployeeCreatePage(user: AuthUser = makeUser()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={["/admin/employees/new"]}>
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
          <YearProvider defaultYear={2027} enabled={false}>
            <ToastProvider>
              <Routes>
                <Route path="/admin/employees/new" element={<EmployeeCreatePage />} />
                <Route path="/admin/employees" element={<div>Список сотрудников</div>} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const activePositionsResponse = [
  {
    id: 1,
    name: "Аналитик",
    is_active: true,
    employees_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    name: "Инженер",
    is_active: true,
    employees_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 3,
    name: "Тимлид",
    is_active: true,
    employees_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const activeGroupsResponse = {
  items: [
    {
      id: 10,
      name: "Платёжный контур",
      description: null,
      is_active: true,
      active_members_count: 2,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: 20,
      name: "Мобильный банк",
      description: null,
      is_active: true,
      active_members_count: 1,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
  ],
  total: 2,
  limit: 200,
  offset: 0,
};

const rolesResponse = [
  {
    id: 101,
    name: "Программист",
    description: null,
    color: "#151515",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 102,
    name: "Аналитик",
    description: null,
    color: "#FFD000",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("EmployeeCreatePage", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const writeTextMock = vi.fn<(text: string) => Promise<void>>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    writeTextMock.mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    writeTextMock.mockReset();
  });

  it("валидирует поля, подсказывает подразделения и должности в datalist без GET /employees и выполняет полный пайплайн создания с показом invite_token", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];
    const getRequests: string[] = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method === "GET") {
        getRequests.push(`${url.pathname}${url.search}`);
      } else {
        requests.push({ method, path: url.pathname, body });
      }

      if (url.pathname === "/api/v1/control-groups" && method === "GET") {
        return Promise.resolve(jsonResponse(activeGroupsResponse));
      }
      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(rolesResponse));
      }
      if (url.pathname === "/api/v1/positions" && method === "GET") {
        return Promise.resolve(jsonResponse(activePositionsResponse));
      }
      if (url.pathname === "/api/v1/departments" && method === "GET") {
        return Promise.resolve(
          jsonResponse([
            {
              id: 1,
              name: "Аналитика",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 2,
              name: "Разработка",
              parent_id: null,
              is_active: true,
              employees_count: 2,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ]),
        );
      }
      if (url.pathname === "/api/v1/employees" && method === "POST") {
        const payload = body as Record<string, unknown>;
        return Promise.resolve(
          jsonResponse(
            {
              id: 55,
              last_name: payload.last_name,
              first_name: payload.first_name,
              middle_name: payload.middle_name ?? null,
              full_name: [payload.last_name, payload.first_name, payload.middle_name]
                .filter(Boolean)
                .join(" "),
              email: payload.email,
              tab_number: payload.tab_number ?? null,
              department: payload.department ?? null,
              position: payload.position ?? null,
              annual_vacation_days: payload.annual_vacation_days,
              is_active: true,
              created_at: "2026-01-05T00:00:00Z",
              updated_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (url.pathname === "/api/v1/employees/55/vacation-balance/accruals" && method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              id: 1,
              employee_id: 55,
              entry_type: "annual_accrual",
              days_delta: 39,
              accrual_year: 2027,
              vacation_request_id: null,
              comment: null,
              created_by_employee_id: 10,
              created_by_employee_full_name: "Администратор Тестов",
              created_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (
        url.pathname === "/api/v1/employees/55/vacation-balance/adjustments" &&
        method === "POST"
      ) {
        return Promise.resolve(
          jsonResponse(
            {
              id: 2,
              employee_id: 55,
              entry_type: "manual_adjustment",
              days_delta: 4,
              accrual_year: null,
              vacation_request_id: null,
              comment: "Перенесённый остаток при создании сотрудника",
              created_by_employee_id: 10,
              created_by_employee_full_name: "Администратор Тестов",
              created_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (url.pathname === "/api/v1/control-groups/10/members/55/roles" && method === "PUT") {
        return Promise.resolve(
          jsonResponse({
            employee_id: 55,
            last_name: "Козлов",
            first_name: "Максим",
            middle_name: null,
            full_name: "Козлов Максим",
            email: "kozlov@company.ru",
            is_active: true,
            roles: [
              { id: 101, name: "Программист", color: "#151515" },
              { id: 102, name: "Аналитик", color: "#FFD000" },
            ],
          }),
        );
      }
      if (url.pathname === "/api/v1/accounts/invites" && method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              id: 77,
              employee_id: 55,
              employee_full_name: "Козлов Максим",
              employee_email: "kozlov@company.ru",
              system_role: "manager",
              responsibility_scope: "all",
              scope_department_id: null,
              scope_group_ids: [],
              status: "pending",
              created_by_account_id: 1,
              expires_at: "2026-01-12T00:00:00Z",
              used_at: null,
              revoked_at: null,
              created_at: "2026-01-05T00:00:00Z",
              invite_token: "inv_secret_token_12345",
            },
            201,
          ),
        );
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderEmployeeCreatePage();

    // Отсутствуют несуществующие поля managerId и hireDate
    expect(screen.queryByLabelText(/Руководитель/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Дата приёма/i)).not.toBeInTheDocument();

    // Проверка подсказок подразделений и должностей в datalist (дедуплицированных)
    await waitFor(() => {
      const departmentInput = screen.getByLabelText(/Подразделение/i);
      const departmentList = document.getElementById(departmentInput.getAttribute("list") ?? "");
      expect(
        Array.from(departmentList?.querySelectorAll("option") ?? []).map((o) =>
          o.getAttribute("value"),
        ),
      ).toEqual(["Аналитика", "Разработка"]);

      const positionInput = screen.getByLabelText(/Должность/i);
      const positionList = document.getElementById(positionInput.getAttribute("list") ?? "");
      expect(
        Array.from(positionList?.querySelectorAll("option") ?? []).map((o) =>
          o.getAttribute("value"),
        ),
      ).toEqual(["Аналитик", "Инженер", "Тимлид"]);
    });

    // Проверяем отсутствие лишнего GET /api/v1/employees?status=all и запрос /api/v1/positions?status=active
    expect(getRequests).toContain("/api/v1/positions?status=active");
    expect(getRequests.some((path) => path.startsWith("/api/v1/employees"))).toBe(false);

    // Попытка пустой отправки -> ошибки обязательных полей last_name, first_name, email
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(screen.getByText("Укажите фамилию")).toBeInTheDocument();
      expect(screen.getByText("Укажите имя")).toBeInTheDocument();
      expect(screen.getByText("Укажите рабочий e-mail")).toBeInTheDocument();
    });

    // Заполняем основные поля (tab_number и position опциональны — оставим position пустым)
    await userEvent.type(screen.getByLabelText(/Фамилия/i), "Козлов");
    await userEvent.type(screen.getByLabelText(/^Имя/i), "Максим");
    await userEvent.type(screen.getByLabelText(/Рабочий e-mail/i), "kozlov@company.ru");
    await userEvent.type(screen.getByLabelText(/Подразделение/i), "Разработка");

    // Единое поле годовой нормы отпуска вместо разбивки основной/доп/НРД
    expect(screen.queryByLabelText(/Основной, дней/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Дополнительный, дней/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/За НРД, дней/i)).not.toBeInTheDocument();

    // Настраиваем отпуск: годовая норма 39; остаток прошлых лет 4
    const annualInput = screen.getByLabelText(/Годовая норма отпуска/i);
    await userEvent.clear(annualInput);
    await userEvent.type(annualInput, "39");
    const pastInput = screen.getByLabelText(/Остаток прошлых лет/i);
    await userEvent.clear(pastInput);
    await userEvent.type(pastInput, "4");

    // Добавляем две роли в одну группу
    await userEvent.selectOptions(screen.getByLabelText(/Контрольная группа/i), "10");
    await userEvent.selectOptions(screen.getByLabelText(/Роль в команде/i), "101");
    await userEvent.click(
      screen.getByRole("button", { name: "Добавить участие в контрольной группе" }),
    );
    await userEvent.selectOptions(screen.getByLabelText(/Роль в команде/i), "102");
    await userEvent.click(
      screen.getByRole("button", { name: "Добавить участие в контрольной группе" }),
    );

    // Включаем создание учётной записи без выбора системной роли -> ошибка валидации systemRole
    await userEvent.click(screen.getByRole("switch", { name: "Создать учётную запись" }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Выберите системную роль")).toBeInTheDocument();
    });
    expect(requests).toHaveLength(0);

    // Выбираем системную роль руководителя без области ответственности -> сохранение заблокировано
    await userEvent.click(screen.getByRole("radio", { name: /Руководитель/i }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(
        screen.getByText("Нельзя выдать роль «Руководитель» без области ответственности"),
      ).toBeInTheDocument();
    });
    expect(requests).toHaveLength(0);

    // Выбираем область ответственности и сохраняем
    await userEvent.click(screen.getByRole("radio", { name: "Все подразделения" }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    // Должна открыться модалка с одноразовым invite_token
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("inv_secret_token_12345")).toBeInTheDocument();

    // Проверяем точную последовательность запросов
    expect(requests).toEqual([
      {
        method: "POST",
        path: "/api/v1/employees",
        body: {
          last_name: "Козлов",
          first_name: "Максим",
          middle_name: null,
          email: "kozlov@company.ru",
          tab_number: null,
          department: "Разработка",
          position: null,
          annual_vacation_days: 39,
        },
      },
      {
        method: "POST",
        path: "/api/v1/employees/55/vacation-balance/accruals",
        body: { year: 2027 },
      },
      {
        method: "POST",
        path: "/api/v1/employees/55/vacation-balance/adjustments",
        body: {
          days_delta: 4,
          comment: "Перенесённый остаток при создании сотрудника",
        },
      },
      {
        method: "PUT",
        path: "/api/v1/control-groups/10/members/55/roles",
        body: { role_ids: [101, 102] },
      },
      {
        method: "POST",
        path: "/api/v1/accounts/invites",
        body: {
          employee_id: 55,
          system_role: "manager",
          responsibility_scope: "all",
          scope_department_id: null,
          scope_group_ids: [],
        },
      },
    ]);

    // Копирование токена
    await userEvent.click(within(dialog).getByRole("button", { name: /Скопировать токен/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith("inv_secret_token_12345");
    });

    // Завершение -> переход к списку сотрудников
    await userEvent.click(within(dialog).getByRole("button", { name: /К списку сотрудников/i }));
    await waitFor(() => {
      expect(screen.getByText("Список сотрудников")).toBeInTheDocument();
    });
  });

  it("пропускает adjustments при pastDays=0 и invites при выключенном переключателе, обрабатывает 409 на POST /employees", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method !== "GET") {
        requests.push({ method, path: url.pathname, body });
      }

      if (url.pathname === "/api/v1/positions" && method === "GET") {
        return Promise.resolve(jsonResponse(activePositionsResponse));
      }
      if (url.pathname === "/api/v1/control-groups" && method === "GET") {
        return Promise.resolve(jsonResponse(activeGroupsResponse));
      }
      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(rolesResponse));
      }
      if (url.pathname === "/api/v1/departments" && method === "GET") {
        return Promise.resolve(
          jsonResponse([
            {
              id: 1,
              name: "Аналитика",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 2,
              name: "Разработка",
              parent_id: null,
              is_active: true,
              employees_count: 2,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ]),
        );
      }
      if (url.pathname === "/api/v1/employees" && method === "POST") {
        const payload = body as Record<string, unknown>;
        if (payload.email === "abramov@company.ru") {
          return Promise.resolve(
            jsonResponse({ detail: "Сотрудник с таким email уже существует" }, 409),
          );
        }
        return Promise.resolve(
          jsonResponse(
            {
              id: 88,
              last_name: payload.last_name,
              first_name: payload.first_name,
              middle_name: null,
              full_name: `${payload.last_name} ${payload.first_name}`,
              email: payload.email,
              tab_number: null,
              department: null,
              position: null,
              annual_vacation_days: 28,
              is_active: true,
              created_at: "2026-01-05T00:00:00Z",
              updated_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (url.pathname === "/api/v1/employees/88/vacation-balance/accruals" && method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              id: 10,
              employee_id: 88,
              entry_type: "annual_accrual",
              days_delta: 28,
              accrual_year: 2027,
              vacation_request_id: null,
              comment: null,
              created_by_employee_id: 10,
              created_by_employee_full_name: "Администратор Тестов",
              created_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderEmployeeCreatePage();

    await userEvent.type(screen.getByLabelText(/Фамилия/i), "Новиков");
    await userEvent.type(screen.getByLabelText(/^Имя/i), "Денис");
    const emailInput = screen.getByLabelText(/Рабочий e-mail/i);
    await userEvent.type(emailInput, "abramov@company.ru");

    // 409 при создании сотрудника
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Сотрудник с таким email уже существует");
    });

    // Меняем email и отправляем повторно (pastDays=0 и учётная запись выключена)
    await userEvent.clear(emailInput);
    await userEvent.type(emailInput, "novikov@company.ru");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Список сотрудников")).toBeInTheDocument();
    });

    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/v1/employees",
      "POST /api/v1/employees",
      "POST /api/v1/employees/88/vacation-balance/accruals",
    ]);
  });

  it("сохраняет контекст созданного сотрудника при частичном сбое и позволяет повторить только оставшиеся шаги без дубликата", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];
    let shouldFailAdjustment = true;

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;

      if (method !== "GET") {
        requests.push({ method, path: url.pathname, body });
      }

      if (url.pathname === "/api/v1/positions" && method === "GET") {
        return Promise.resolve(jsonResponse(activePositionsResponse));
      }
      if (url.pathname === "/api/v1/control-groups" && method === "GET") {
        return Promise.resolve(jsonResponse(activeGroupsResponse));
      }
      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(rolesResponse));
      }
      if (url.pathname === "/api/v1/departments" && method === "GET") {
        return Promise.resolve(
          jsonResponse([
            {
              id: 1,
              name: "Аналитика",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 2,
              name: "Разработка",
              parent_id: null,
              is_active: true,
              employees_count: 2,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ]),
        );
      }
      if (url.pathname === "/api/v1/employees" && method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              id: 99,
              last_name: "Соколова",
              first_name: "Елена",
              middle_name: null,
              full_name: "Соколова Елена",
              email: "sokolova@company.ru",
              tab_number: null,
              department: null,
              position: null,
              annual_vacation_days: 28,
              is_active: true,
              created_at: "2026-01-05T00:00:00Z",
              updated_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (url.pathname === "/api/v1/employees/99/vacation-balance/accruals" && method === "POST") {
        return Promise.resolve(
          jsonResponse(
            {
              id: 1,
              employee_id: 99,
              entry_type: "annual_accrual",
              days_delta: 28,
              accrual_year: 2027,
              vacation_request_id: null,
              comment: null,
              created_by_employee_id: 10,
              created_by_employee_full_name: "Администратор Тестов",
              created_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (
        url.pathname === "/api/v1/employees/99/vacation-balance/adjustments" &&
        method === "POST"
      ) {
        if (shouldFailAdjustment) {
          shouldFailAdjustment = false;
          return Promise.resolve(
            jsonResponse({ detail: "Недостаточно прав или конфликт баланса" }, 409),
          );
        }
        const payload = body as { days_delta: number; comment: string };
        return Promise.resolve(
          jsonResponse(
            {
              id: 2,
              employee_id: 99,
              entry_type: "manual_adjustment",
              days_delta: payload.days_delta,
              accrual_year: null,
              vacation_request_id: null,
              comment: payload.comment,
              created_by_employee_id: 10,
              created_by_employee_full_name: "Администратор Тестов",
              created_at: "2026-01-05T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (url.pathname === "/api/v1/control-groups/20/members/99/roles" && method === "PUT") {
        return Promise.resolve(
          jsonResponse({
            employee_id: 99,
            last_name: "Соколова",
            first_name: "Елена",
            middle_name: null,
            full_name: "Соколова Елена",
            email: "sokolova@company.ru",
            is_active: true,
            roles: [{ id: 102, name: "Аналитик", color: "#FFD000" }],
          }),
        );
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderEmployeeCreatePage();

    await userEvent.type(screen.getByLabelText(/Фамилия/i), "Соколова");
    await userEvent.type(screen.getByLabelText(/^Имя/i), "Елена");
    await userEvent.type(screen.getByLabelText(/Рабочий e-mail/i), "sokolova@company.ru");

    const pastInput = screen.getByLabelText(/Остаток прошлых лет/i);
    await userEvent.clear(pastInput);
    await userEvent.type(pastInput, "5");

    await userEvent.selectOptions(screen.getByLabelText(/Контрольная группа/i), "20");
    await userEvent.selectOptions(screen.getByLabelText(/Роль в команде/i), "102");
    await userEvent.click(
      screen.getByRole("button", { name: "Добавить участие в контрольной группе" }),
    );

    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    // Должно отобразиться уведомление о частичном сбое с ID и ФИО созданного сотрудника
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Соколова Елена (ID: 99)");
    expect(alert).toHaveTextContent("Корректировка остатка прошлых лет");
    expect(alert).toHaveTextContent("Недостаточно прав или конфликт баланса");

    // Профильные поля уже созданного сотрудника заблокированы,
    // но незавершённые вторичные шаги (pastDays, контрольные группы, учётная запись) остаются редактируемыми
    expect(screen.getByLabelText(/Фамилия/i)).toBeDisabled();
    expect(screen.getByLabelText(/Рабочий e-mail/i)).toBeDisabled();
    expect(screen.getByLabelText(/Годовая норма отпуска/i)).toBeDisabled();
    expect(screen.getByLabelText(/Остаток прошлых лет/i)).not.toBeDisabled();
    expect(screen.getByLabelText(/Контрольная группа/i)).not.toBeDisabled();
    expect(screen.getByRole("switch", { name: "Создать учётную запись" })).not.toBeDisabled();

    // Администратор корректирует остаток прошлых лет с 5 на 3 перед повтором
    await userEvent.clear(pastInput);
    await userEvent.type(pastInput, "3");

    // Повтор оставшихся шагов
    const retryButtons = screen.getAllByRole("button", { name: "Повторить оставшиеся шаги" });
    await userEvent.click(retryButtons[0]);

    await waitFor(() => {
      expect(screen.getByText("Список сотрудников")).toBeInTheDocument();
    });

    // POST /employees и accruals были вызваны ровно 1 раз (не дублировались при retry!),
    // а повторная корректировка ушла с исправленным значением days_delta: 3
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/v1/employees",
      "POST /api/v1/employees/99/vacation-balance/accruals",
      "POST /api/v1/employees/99/vacation-balance/adjustments",
      "POST /api/v1/employees/99/vacation-balance/adjustments",
      "PUT /api/v1/control-groups/20/members/99/roles",
    ]);
    expect(requests[3]?.body).toEqual({
      days_delta: 3,
      comment: "Перенесённый остаток при создании сотрудника",
    });
  });
});

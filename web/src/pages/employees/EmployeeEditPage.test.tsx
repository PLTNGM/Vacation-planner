import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import type {
  AccountInviteResponse,
  AccountResponse,
  EmployeeDetailResponse,
} from "@/shared/api/types";

import { EmployeeEditPage } from "./EmployeeEditPage";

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

function renderEmployeeEditPage(employeeId: number) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={[`/admin/employees/${employeeId}/edit`]}>
      <AuthContext.Provider
        value={{
          user: makeUser(),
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
                <Route path="/admin/employees" element={<div>Список сотрудников</div>} />
                <Route path="/admin/employees/:employeeId/edit" element={<EmployeeEditPage />} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const departmentsResponse = [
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
];

const positionsResponse = [
  {
    id: 1,
    name: "Ведущий разработчик",
    is_active: true,
    employees_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const groupsResponse = {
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

const employee101: EmployeeDetailResponse = {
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
  control_groups: [
    {
      control_group_id: 10,
      control_group_name: "Платёжный контур",
      control_group_is_active: true,
      roles: [{ id: 101, name: "Программист", color: "#151515" }],
    },
    {
      control_group_id: 20,
      control_group_name: "Мобильный банк",
      control_group_is_active: true,
      roles: [{ id: 102, name: "Аналитик", color: "#FFD000" }],
    },
  ],
};

const employee102: EmployeeDetailResponse = {
  id: 102,
  last_name: "Петрова",
  first_name: "Мария",
  middle_name: null,
  full_name: "Петрова Мария",
  email: "petrova@company.ru",
  tab_number: "00125",
  department: "Аналитика",
  position: "Ведущий разработчик",
  annual_vacation_days: 31,
  is_active: true,
  created_at: "2026-01-02T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
  control_groups: [],
};

const account501: AccountResponse = {
  id: 501,
  employee_id: 101,
  employee_full_name: "Иванов Алексей Сергеевич",
  email: "ivanov@company.ru",
  system_role: "employee",
  is_active: true,
  responsibility_scope: "none",
  scope_department_id: null,
  scope_group_ids: [],
  last_login_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const pendingInvite102: AccountInviteResponse = {
  id: 70,
  employee_id: 102,
  employee_full_name: "Петрова Мария",
  employee_email: "petrova@company.ru",
  system_role: "employee",
  responsibility_scope: "none",
  scope_department_id: null,
  scope_group_ids: [],
  status: "pending",
  created_by_account_id: 1,
  expires_at: "2026-01-12T00:00:00Z",
  used_at: null,
  revoked_at: null,
  created_at: "2026-01-05T00:00:00Z",
};

const balance101 = {
  employee_id: 101,
  employee_full_name: "Иванов Алексей Сергеевич",
  is_active: true,
  annual_vacation_days: 28,
  total_balance: 35,
  reserved_days: 5,
  available_balance: 30,
  used_days: 0,
  accrued_years: [2027],
};

type CapturedRequest = { method: string; path: string; body?: unknown };

function baseFetchMock(
  requests: CapturedRequest[],
  options: {
    employee?: EmployeeDetailResponse;
    accounts?: AccountResponse[];
    pendingInvites?: AccountInviteResponse[];
    getRequests?: string[];
    onMutation?: (method: string, path: string, body: unknown) => Response | undefined;
  } = {},
) {
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (method === "GET") {
      options.getRequests?.push(`${url.pathname}${url.search}`);
    } else {
      requests.push({ method, path: url.pathname, body });
      const custom = options.onMutation?.(method, url.pathname, body);
      if (custom) return Promise.resolve(custom);
    }

    if (url.pathname === "/api/v1/departments" && method === "GET") {
      return Promise.resolve(jsonResponse(departmentsResponse));
    }
    if (url.pathname === "/api/v1/positions" && method === "GET") {
      return Promise.resolve(jsonResponse(positionsResponse));
    }
    if (url.pathname === "/api/v1/control-groups" && method === "GET") {
      return Promise.resolve(jsonResponse(groupsResponse));
    }
    if (url.pathname === "/api/v1/roles" && method === "GET") {
      return Promise.resolve(jsonResponse(rolesResponse));
    }
    if (url.pathname === "/api/v1/accounts" && method === "GET") {
      const employeeIdFilter = url.searchParams.get("employee_id");
      const items = (options.accounts ?? []).filter(
        (account) => !employeeIdFilter || account.employee_id === Number(employeeIdFilter),
      );
      return Promise.resolve(
        jsonResponse({
          items,
          total: items.length,
          limit: 200,
          offset: 0,
        }),
      );
    }
    if (url.pathname === "/api/v1/accounts/invites" && method === "GET") {
      const employeeIdFilter = url.searchParams.get("employee_id");
      const items = (options.pendingInvites ?? []).filter(
        (invite) => !employeeIdFilter || invite.employee_id === Number(employeeIdFilter),
      );
      return Promise.resolve(
        jsonResponse({
          items,
          total: items.length,
          limit: 200,
          offset: 0,
        }),
      );
    }
    if (url.pathname === `/api/v1/employees/${options.employee?.id ?? 101}` && method === "GET") {
      return Promise.resolve(jsonResponse(options.employee ?? employee101));
    }
    if (url.pathname === "/api/v1/employees/101/vacation-balance" && method === "GET") {
      return Promise.resolve(jsonResponse(balance101));
    }
    if (url.pathname === "/api/v1/employees/102/vacation-balance" && method === "GET") {
      return Promise.resolve(
        jsonResponse({
          ...balance101,
          employee_id: 102,
          employee_full_name: employee102.full_name,
          annual_vacation_days: 31,
          total_balance: 31,
          reserved_days: 0,
          available_balance: 31,
        }),
      );
    }
    throw new Error(`Unexpected request: ${method} ${url.pathname}`);
  };
}

describe("EmployeeEditPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает единую форму, сохраняет профиль, участия и роль/область руководителя", async () => {
    const requests: CapturedRequest[] = [];
    const getRequests: string[] = [];
    fetchMock.mockImplementation(
      baseFetchMock(requests, {
        employee: employee101,
        accounts: [account501],
        getRequests,
        onMutation: (method, path) => {
          if (method === "PATCH" && path === "/api/v1/employees/101") {
            return jsonResponse({ ...employee101, annual_vacation_days: 35 });
          }
          if (method === "PUT" && path === "/api/v1/control-groups/10/members/101/roles") {
            return jsonResponse({});
          }
          if (method === "DELETE" && path === "/api/v1/control-groups/20/members/101") {
            return jsonResponse({});
          }
          if (method === "PATCH" && path === "/api/v1/accounts/501") {
            return jsonResponse({
              ...account501,
              system_role: "manager",
              responsibility_scope: "all",
            });
          }
          return undefined;
        },
      }),
    );

    renderEmployeeEditPage(101);

    // Единое поле годовой нормы; без старой разбивки и поля остатка
    const annualInput = await screen.findByLabelText(/Годовая норма отпуска/i);
    expect(
      getRequests.some(
        (request) => request.startsWith("/api/v1/accounts?") && request.includes("employee_id=101"),
      ),
    ).toBe(true);
    expect(getRequests.some((request) => request.startsWith("/api/v1/accounts/invites"))).toBe(
      false,
    );
    expect(screen.queryByLabelText(/Основной, дней/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Дополнительный, дней/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/За НРД, дней/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Остаток прошлых лет/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Изменение нормы влияет только на будущие начисления/i),
    ).toBeInTheDocument();
    expect(annualInput).toHaveValue("28");

    // Текущий баланс показан только для чтения
    await waitFor(() => {
      expect(screen.getByText(/30 дней/i)).toBeInTheDocument();
    });
    expect(screen.getByText("Всего дней")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Изменение баланса, дней/i)).not.toBeInTheDocument();

    // Существующая учётная запись: без переключателя создания и без дублирования is_active
    expect(
      screen.queryByRole("switch", { name: "Создать учётную запись" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Учётная запись существует")).toBeInTheDocument();

    // Дожидаемся справочников и участий
    expect(await screen.findByText("Платёжный контур · Программист")).toBeInTheDocument();
    expect(screen.getByText("Мобильный банк · Аналитик")).toBeInTheDocument();

    // Меняем профиль и годовую норму
    await userEvent.clear(screen.getByLabelText(/Фамилия/i));
    await userEvent.type(screen.getByLabelText(/Фамилия/i), "Ивановский");
    await userEvent.clear(annualInput);
    await userEvent.type(annualInput, "35");

    // Удаляем участие из 20-й группы, меняем роль в 10-й группе
    await userEvent.click(
      screen.getByRole("button", { name: "Убрать участие: Мобильный банк · Аналитик" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Убрать участие: Платёжный контур · Программист" }),
    );
    await userEvent.selectOptions(screen.getByLabelText(/Контрольная группа/i), "10");
    await userEvent.selectOptions(screen.getByLabelText(/Роль в команде/i), "102");
    await userEvent.click(
      screen.getByRole("button", { name: "Добавить участие в контрольной группе" }),
    );

    // Меняем роль учётной записи на руководителя без области -> сохранение заблокировано
    await userEvent.click(screen.getByRole("radio", { name: /Руководитель/i }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(
        screen.getByText("Нельзя выдать роль «Руководитель» без области ответственности"),
      ).toBeInTheDocument();
    });
    expect(requests).toHaveLength(0);

    // Выбираем область «Все подразделения» и сохраняем
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: "Область ответственности" })).getByRole(
        "radio",
        { name: "Все подразделения" },
      ),
    );
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Список сотрудников")).toBeInTheDocument();
    });

    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/employees/101",
      body: {
        last_name: "Ивановский",
        first_name: "Алексей",
        middle_name: "Сергеевич",
        email: "ivanov@company.ru",
        tab_number: "00124",
        department: "Разработка",
        position: "Ведущий разработчик",
        annual_vacation_days: 35,
      },
    });
    expect(requests).toContainEqual({
      method: "PUT",
      path: "/api/v1/control-groups/10/members/101/roles",
      body: { role_ids: [102] },
    });
    expect(requests).toContainEqual({
      method: "DELETE",
      path: "/api/v1/control-groups/20/members/101",
      body: undefined,
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/accounts/501",
      body: {
        system_role: "manager",
        responsibility_scope: "all",
        scope_department_id: null,
        scope_group_ids: [],
      },
    });
  });

  it("показывает текущий баланс из API и отправляет явную корректировку с причиной", async () => {
    const requests: CapturedRequest[] = [];
    fetchMock.mockImplementation(
      baseFetchMock(requests, {
        employee: employee101,
        accounts: [account501],
        onMutation: (method, path, body) => {
          if (method === "POST" && path === "/api/v1/employees/101/vacation-balance/adjustments") {
            const payload = body as { days_delta: number; comment: string };
            return jsonResponse(
              {
                id: 2,
                employee_id: 101,
                entry_type: "manual_adjustment",
                days_delta: payload.days_delta,
                accrual_year: null,
                vacation_request_id: null,
                comment: payload.comment,
                created_by_employee_id: 1,
                created_by_employee_full_name: "Администратор Тестов",
                created_at: "2026-01-05T00:00:00Z",
              },
              201,
            );
          }
          return undefined;
        },
      }),
    );

    renderEmployeeEditPage(101);

    await waitFor(() => {
      expect(screen.getByText(/30 дней/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Начислены годы: 2027/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Скорректировать баланс" }));
    await userEvent.click(screen.getByRole("button", { name: "Применить корректировку" }));

    await waitFor(() => {
      expect(screen.getByText("Укажите изменение в днях")).toBeInTheDocument();
      expect(screen.getByText("Укажите причину корректировки")).toBeInTheDocument();
    });
    expect(requests).toHaveLength(0);

    await userEvent.type(screen.getByLabelText("Изменение баланса, дней"), "4");
    await userEvent.type(screen.getByLabelText("Причина корректировки"), "Перенос остатка");
    await userEvent.click(screen.getByRole("button", { name: "Применить корректировку" }));

    await waitFor(() => {
      expect(requests).toContainEqual({
        method: "POST",
        path: "/api/v1/employees/101/vacation-balance/adjustments",
        body: { days_delta: 4, comment: "Перенос остатка" },
      });
    });
  });

  it("для сотрудника без учётной записи показывает pending-приглашение и выпускает приглашение с выбранной областью руководителя", async () => {
    const requests: CapturedRequest[] = [];
    const getRequests: string[] = [];
    fetchMock.mockImplementation(
      baseFetchMock(requests, {
        employee: employee102,
        accounts: [],
        pendingInvites: [pendingInvite102],
        getRequests,
        onMutation: (method, path, body) => {
          if (method === "PATCH" && path === "/api/v1/employees/102") {
            return jsonResponse({ ...employee102, annual_vacation_days: 31 });
          }
          if (method === "POST" && path === "/api/v1/accounts/invites") {
            const payload = body as Record<string, unknown>;
            return jsonResponse(
              {
                id: 77,
                employee_id: 102,
                employee_full_name: "Петрова Мария",
                employee_email: "petrova@company.ru",
                system_role: payload.system_role,
                responsibility_scope: payload.responsibility_scope,
                scope_department_id: payload.scope_department_id ?? null,
                scope_group_ids: payload.scope_group_ids ?? [],
                status: "pending",
                created_by_account_id: 1,
                expires_at: "2026-01-12T00:00:00Z",
                used_at: null,
                revoked_at: null,
                created_at: "2026-01-05T00:00:00Z",
                invite_token: "inv_edit_token_999",
              },
              201,
            );
          }
          return undefined;
        },
      }),
    );

    renderEmployeeEditPage(102);

    await screen.findByLabelText(/Годовая норма отпуска/i);

    // Загружается активное приглашение сотрудника и предупреждение о замене
    expect(
      getRequests.some(
        (request) =>
          request.startsWith("/api/v1/accounts/invites?") &&
          request.includes("employee_id=102") &&
          request.includes("status=pending"),
      ),
    ).toBe(true);
    expect(await screen.findByText("Активные приглашения")).toBeInTheDocument();
    expect(screen.getByText("Область ответственности: Не требуется")).toBeInTheDocument();
    expect(screen.getByText(/Действует до/i)).toBeInTheDocument();
    expect(
      screen.getByText("Повторный выпуск приглашения автоматически отзовёт предыдущее."),
    ).toBeInTheDocument();

    const switchControl = screen.getByRole("switch", { name: "Создать учётную запись" });
    await userEvent.click(switchControl);
    await userEvent.click(screen.getByRole("radio", { name: /Руководитель/i }));

    // Без области ответственности менеджера сохранить нельзя
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(
        screen.getByText("Нельзя выдать роль «Руководитель» без области ответственности"),
      ).toBeInTheDocument();
    });
    expect(requests).toHaveLength(0);

    // Область — контрольные группы
    await userEvent.click(
      within(screen.getByRole("radiogroup", { name: "Область ответственности" })).getByRole(
        "radio",
        { name: "Контрольные группы" },
      ),
    );
    await userEvent.click(await screen.findByRole("checkbox", { name: "Платёжный контур" }));

    // Сначала проверим валидацию выбора группы (без выбора)
    await userEvent.click(screen.getByRole("checkbox", { name: "Платёжный контур" }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(
        screen.getByText(
          "Выберите хотя бы одну контрольную группу для области ответственности руководителя",
        ),
      ).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole("checkbox", { name: "Платёжный контур" }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("inv_edit_token_999")).toBeInTheDocument();

    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/employees/102",
      body: {
        last_name: "Петрова",
        first_name: "Мария",
        middle_name: null,
        email: "petrova@company.ru",
        tab_number: "00125",
        department: "Аналитика",
        position: "Ведущий разработчик",
        annual_vacation_days: 31,
      },
    });
    expect(requests).toContainEqual({
      method: "POST",
      path: "/api/v1/accounts/invites",
      body: {
        employee_id: 102,
        system_role: "manager",
        responsibility_scope: "groups",
        scope_department_id: null,
        scope_group_ids: [10],
      },
    });
    expect(requests.some((request) => request.path.includes("/control-groups"))).toBe(false);
  });

  it("блокирует приглашение и изменение групп для архивного сотрудника до отправки", async () => {
    const archivedEmployee: EmployeeDetailResponse = {
      ...employee102,
      id: 103,
      is_active: false,
      full_name: "Сидоров Дмитрий Игоревич",
      control_groups: employee101.control_groups,
    };
    const requests: CapturedRequest[] = [];
    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      if (method !== "GET") {
        requests.push({ method, path: url.pathname, body });
      }
      if (url.pathname === "/api/v1/employees/103" && method === "GET") {
        return Promise.resolve(jsonResponse(archivedEmployee));
      }
      if (url.pathname === "/api/v1/employees/103" && method === "PATCH") {
        return Promise.resolve(jsonResponse(archivedEmployee));
      }
      if (url.pathname === "/api/v1/accounts" && method === "GET") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      if (url.pathname === "/api/v1/accounts/invites" && method === "GET") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      if (url.pathname === "/api/v1/employees/103/vacation-balance" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            ...balance101,
            employee_id: 103,
            employee_full_name: archivedEmployee.full_name,
            is_active: false,
          }),
        );
      }
      if (url.pathname === "/api/v1/departments" && method === "GET") {
        return Promise.resolve(jsonResponse(departmentsResponse));
      }
      if (url.pathname === "/api/v1/positions" && method === "GET") {
        return Promise.resolve(jsonResponse(positionsResponse));
      }
      if (url.pathname === "/api/v1/control-groups" && method === "GET") {
        return Promise.resolve(jsonResponse(groupsResponse));
      }
      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(rolesResponse));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderEmployeeEditPage(103);

    await screen.findByLabelText(/Годовая норма отпуска/i);

    expect(screen.getByRole("switch", { name: "Создать учётную запись" })).toBeDisabled();
    expect(
      screen.getByText(/Сотрудник в архиве — выпуск приглашения недоступен/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Сотрудник в архиве — изменение участия в контрольных группах недоступно/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Контрольная группа/i)).toBeDisabled();
    expect(screen.getByLabelText(/Роль в команде/i)).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Список сотрудников")).toBeInTheDocument();
    });
    expect(
      requests
        .filter((request) => request.method !== "GET")
        .map((request) => `${request.method} ${request.path}`),
    ).toEqual(["PATCH /api/v1/employees/103"]);
  });

  it("при ошибке контрольных групп явно сообщает, что профиль уже сохранён", async () => {
    const requests: CapturedRequest[] = [];
    fetchMock.mockImplementation(
      baseFetchMock(requests, {
        employee: employee101,
        accounts: [account501],
        onMutation: (method, path) => {
          if (method === "PATCH" && path === "/api/v1/employees/101") {
            return jsonResponse({ ...employee101, annual_vacation_days: 35 });
          }
          if (method === "DELETE" && path === "/api/v1/control-groups/20/members/101") {
            return jsonResponse({ detail: "Сбой сохранения контрольных групп" }, 500);
          }
          return undefined;
        },
      }),
    );

    renderEmployeeEditPage(101);

    await screen.findByLabelText(/Годовая норма отпуска/i);
    expect(await screen.findByText("Мобильный банк · Аналитик")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Убрать участие: Мобильный банк · Аналитик" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Профиль сотрудника уже сохранён, но не удалось сохранить контрольные группы: Сбой сохранения контрольных групп",
      );
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/employees/101",
      body: expect.objectContaining({ annual_vacation_days: 28 }),
    });
    expect(requests).not.toContainEqual(
      expect.objectContaining({ method: "PATCH", path: "/api/v1/accounts/501" }),
    );
  });
});

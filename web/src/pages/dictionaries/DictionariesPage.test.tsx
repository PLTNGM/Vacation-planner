import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { DepartmentResponse, PositionResponse, RoleResponse } from "@/shared/api/types";

import { DictionariesPage } from "./DictionariesPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeAdminUser(overrides?: Partial<AuthUser>): AuthUser {
  return {
    id: 1,
    employeeId: 10,
    name: "Администратор Тестов",
    email: "admin@company.ru",
    systemRole: "admin",
    ...overrides,
  };
}

function renderDictionariesPage(user: AuthUser = makeAdminUser()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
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
          <DictionariesPage />
        </ToastProvider>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
}

const sampleRoles: RoleResponse[] = [
  {
    id: 1,
    name: "Аналитик",
    description: "Бизнес- и системный анализ",
    color: "#FFD000",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    name: "Программист",
    description: "Разработка сервисов",
    color: "#151515",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleDepartments: DepartmentResponse[] = [
  {
    id: 10,
    name: "ИТ",
    parent_id: null,
    is_active: true,
    employees_count: 0,
    children_count: 1,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 11,
    name: "Разработка",
    parent_id: 10,
    is_active: true,
    employees_count: 3,
    children_count: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 12,
    name: "Пустой отдел",
    parent_id: null,
    is_active: true,
    employees_count: 0,
    children_count: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const samplePositions: PositionResponse[] = [
  {
    id: 20,
    name: "Аналитик",
    is_active: true,
    employees_count: 4,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 21,
    name: "Разработчик (архив)",
    is_active: false,
    employees_count: 2,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 22,
    name: "Свободная должность",
    is_active: true,
    employees_count: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("DictionariesPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает список ролей с API, отображает все три вкладки и фильтрует роли по названию и описанию", async () => {
    let resolveRoles!: (value: Response) => void;
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/departments")) {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.includes("/positions")) {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      return new Promise<Response>((resolve) => {
        resolveRoles = resolve;
      });
    });

    renderDictionariesPage();

    expect(screen.getByRole("tab", { name: "Роли в команде" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Подразделения" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Должности" })).toBeInTheDocument();
    expect(screen.getByLabelText("Загрузка списка ролей")).toBeInTheDocument();

    resolveRoles(jsonResponse(sampleRoles));

    await waitFor(() => {
      expect(screen.getByText("Аналитик")).toBeInTheDocument();
    });
    expect(screen.getByText("Бизнес- и системный анализ")).toBeInTheDocument();
    expect(screen.getByText("#FFD000")).toBeInTheDocument();
    expect(screen.getByText("Программист")).toBeInTheDocument();

    const search = screen.getByPlaceholderText("Поиск роли");
    await userEvent.type(search, "сервис");

    expect(screen.queryByText("Аналитик")).not.toBeInTheDocument();
    expect(screen.getByText("Программист")).toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.type(search, "несуществующая");
    expect(screen.getByText("Роли не найдены")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Подразделения" }));
    expect(screen.getByRole("heading", { name: "Подразделения" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Добавить подразделение" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Должности" }));
    expect(screen.getByRole("heading", { name: "Должности" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Добавить должность" })).toBeInTheDocument();
  });

  it("показывает ошибку загрузки и позволяет повторить запрос", async () => {
    let roleCalls = 0;
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/departments")) {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.includes("/positions")) {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      roleCalls += 1;
      if (roleCalls === 1) {
        return Promise.resolve(jsonResponse({ detail: "Сервер временно недоступен" }, 500));
      }
      return Promise.resolve(jsonResponse(sampleRoles));
    });

    renderDictionariesPage();

    await waitFor(() => {
      expect(screen.getByText("Не удалось загрузить роли")).toBeInTheDocument();
    });
    expect(screen.getByText("Сервер временно недоступен")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));

    await waitFor(() => {
      expect(screen.getByText("Аналитик")).toBeInTheDocument();
    });
  });

  it("создаёт новую роль через POST /api/v1/roles и обрабатывает ошибки 409 и 422", async () => {
    const rolesState = [...sampleRoles];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/departments") && method === "GET") {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.includes("/positions") && method === "GET") {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      if (url.endsWith("/roles") && method === "GET") {
        return Promise.resolve(jsonResponse(rolesState));
      }
      if (url.endsWith("/roles") && method === "POST") {
        const body = JSON.parse(String(init?.body)) as {
          name: string;
          description: string | null;
          color: string;
        };
        if (body.name === "Аналитик") {
          return Promise.resolve(
            jsonResponse({ detail: "Роль с названием 'Аналитик' уже существует" }, 409),
          );
        }
        if (body.name === "X") {
          return Promise.resolve(
            jsonResponse(
              {
                detail: [
                  {
                    loc: ["body", "name"],
                    msg: "Название слишком короткое",
                    type: "value_error",
                  },
                ],
              },
              422,
            ),
          );
        }
        const created = {
          id: 3,
          name: body.name,
          description: body.description,
          color: body.color,
          created_at: "2026-01-02T00:00:00Z",
          updated_at: "2026-01-02T00:00:00Z",
        };
        rolesState.push(created);
        return Promise.resolve(jsonResponse(created, 201));
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderDictionariesPage();

    await waitFor(() => {
      expect(screen.getByText("Аналитик")).toBeInTheDocument();
    });

    const nameInput = screen.getByLabelText("Название");
    const descriptionInput = screen.getByLabelText("Описание");

    // 409 Conflict при дубликате названия
    await userEvent.type(nameInput, "Аналитик");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить роль" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Роль с названием 'Аналитик' уже существует",
      );
    });

    // 422 Validation error по полю
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "X");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить роль" }));

    await waitFor(() => {
      expect(screen.getByText("Название слишком короткое")).toBeInTheDocument();
    });

    // Успешное создание
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Тестировщик");
    await userEvent.type(descriptionInput, "Контроль качества релизов");
    await userEvent.click(screen.getByRole("radio", { name: "тёмное золото (#C9A227)" }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить роль" }));

    await waitFor(() => {
      expect(screen.getByText("Роль добавлена")).toBeInTheDocument();
    });

    const rolesList = screen.getByRole("list");
    await waitFor(() => {
      expect(within(rolesList).getByText("Тестировщик")).toBeInTheDocument();
    });
    expect(within(rolesList).getByText("Контроль качества релизов")).toBeInTheDocument();
    expect(within(rolesList).getByText("#C9A227")).toBeInTheDocument();
    expect(nameInput).toHaveValue("");
  });

  it("редактирует существующую роль через PATCH /api/v1/roles/{id}", async () => {
    const rolesState = [...sampleRoles];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/departments") && method === "GET") {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.includes("/positions") && method === "GET") {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      if (url.endsWith("/roles") && method === "GET") {
        return Promise.resolve(jsonResponse(rolesState));
      }
      if (url.endsWith("/roles/1") && method === "PATCH") {
        const body = JSON.parse(String(init?.body)) as {
          name?: string;
          description?: string | null;
          color?: string;
        };
        const updated = {
          ...rolesState[0],
          ...body,
          updated_at: "2026-01-03T00:00:00Z",
        };
        rolesState[0] = updated;
        return Promise.resolve(jsonResponse(updated));
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderDictionariesPage();

    await waitFor(() => {
      expect(screen.getByText("Аналитик")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByText("Аналитик"));

    expect(screen.getByRole("heading", { name: "Редактирование роли" })).toBeInTheDocument();
    const nameInput = screen.getByLabelText("Название");
    const descriptionInput = screen.getByLabelText("Описание");
    expect(nameInput).toHaveValue("Аналитик");
    expect(descriptionInput).toHaveValue("Бизнес- и системный анализ");

    const radioButtons = screen.getAllByRole("radio");
    expect(radioButtons).toHaveLength(9);

    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Ведущий аналитик");
    await userEvent.clear(descriptionInput);
    await userEvent.type(descriptionInput, "Архитектура требований");
    await userEvent.click(screen.getByRole("radio", { name: /\(#8A8478\)/ }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить роль" }));

    await waitFor(() => {
      expect(screen.getByText("Роль обновлена")).toBeInTheDocument();
    });

    const rolesList = screen.getByRole("list");
    await waitFor(() => {
      expect(within(rolesList).getByText("Ведущий аналитик")).toBeInTheDocument();
    });
    expect(within(rolesList).getByText("Архитектура требований")).toBeInTheDocument();
    expect(within(rolesList).getByText("#8A8478")).toBeInTheDocument();
  });

  it("удаляет роль через DELETE /api/v1/roles/{id} и показывает сообщение при 409 Conflict", async () => {
    let rolesState = [...sampleRoles];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/departments") && method === "GET") {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.includes("/positions") && method === "GET") {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      if (url.endsWith("/roles") && method === "GET") {
        return Promise.resolve(jsonResponse(rolesState));
      }
      if (url.endsWith("/roles/1") && method === "DELETE") {
        return Promise.resolve(
          jsonResponse(
            {
              detail:
                "Нельзя удалить роль с id=1: она назначена участникам контрольных групп",
            },
            409,
          ),
        );
      }
      if (url.endsWith("/roles/2") && method === "DELETE") {
        rolesState = rolesState.filter((role) => role.id !== 2);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });

    renderDictionariesPage();

    await waitFor(() => {
      expect(screen.getByText("Аналитик")).toBeInTheDocument();
    });

    // Попытка удалить роль, назначенную в группах -> открывается модалка подтверждения,
    // отмена не вызывает DELETE, подтверждение отправляет DELETE -> 409 Conflict
    await userEvent.click(screen.getByRole("button", { name: "Действия: Аналитик" }));
    expect(screen.queryByRole("menuitem", { name: /архив/i })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить роль" }));

    const cancelDialog = screen.getByRole("dialog");
    expect(within(cancelDialog).getByText(/Удалить роль/)).toBeInTheDocument();
    await userEvent.click(within(cancelDialog).getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Действия: Аналитик" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить роль" }));
    const confirmDialog1 = screen.getByRole("dialog");
    await userEvent.click(within(confirmDialog1).getByRole("button", { name: "Удалить" }));

    await waitFor(() => {
      expect(screen.getByText("Нельзя удалить роль")).toBeInTheDocument();
    });
    expect(
      screen.getByText(
        "Нельзя удалить роль с id=1: она назначена участникам контрольных групп",
      ),
    ).toBeInTheDocument();
    expect(within(screen.getByRole("list")).getByText("Аналитик")).toBeInTheDocument();

    // Удаление свободной роли с подтверждением -> 204 No Content
    await userEvent.click(screen.getByRole("button", { name: "Действия: Программист" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить роль" }));
    const confirmDialog2 = screen.getByRole("dialog");
    await userEvent.click(within(confirmDialog2).getByRole("button", { name: "Удалить" }));

    await waitFor(() => {
      expect(screen.getByText("Роль удалена")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(within(screen.getByRole("list")).queryByText("Программист")).not.toBeInTheDocument();
    });
  });

  it("скрывает форму и кнопки мутаций в режиме только чтения для manager", async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes("/departments")) {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.includes("/positions")) {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      return Promise.resolve(jsonResponse(sampleRoles));
    });

    renderDictionariesPage(
      makeAdminUser({
        id: 2,
        name: "Руководитель Отдела",
        email: "manager@company.ru",
        systemRole: "manager",
      }),
    );

    await waitFor(() => {
      expect(screen.getByText("Аналитик")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Добавить роль" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Новая роль" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Сохранить роль" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Действия:/ })).not.toBeInTheDocument();

    // Клик по строке не открывает форму редактирования
    await userEvent.click(screen.getByText("Аналитик"));
    expect(screen.queryByRole("heading", { name: "Редактирование роли" })).not.toBeInTheDocument();
  });

  it("работает со справочником подразделений через /api/v1/departments (CRUD, архивация, удаление и 409/422)", async () => {
    let deptsState: DepartmentResponse[] = sampleDepartments.map((item) => ({ ...item }));

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";

      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      if (url.pathname === "/api/v1/departments" && method === "GET") {
        return Promise.resolve(jsonResponse(deptsState));
      }
      if (url.pathname === "/api/v1/positions" && method === "GET") {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      if (url.pathname === "/api/v1/departments" && method === "POST") {
        const body = JSON.parse(String(init?.body)) as {
          name: string;
          parent_id: number | null;
          is_active: boolean;
        };
        if (body.name === "ИТ") {
          return Promise.resolve(
            jsonResponse({ detail: "Подразделение с названием 'ИТ' уже существует" }, 409),
          );
        }
        const created: DepartmentResponse = {
          id: 99,
          name: body.name,
          parent_id: body.parent_id,
          is_active: body.is_active,
          employees_count: 0,
          children_count: 0,
          created_at: "2026-01-02T00:00:00Z",
          updated_at: "2026-01-02T00:00:00Z",
        };
        deptsState.push(created);
        return Promise.resolve(jsonResponse(created, 201));
      }
      const patchMatch = /^\/api\/v1\/departments\/(\d+)$/.exec(url.pathname);
      if (patchMatch && method === "PATCH") {
        const id = Number(patchMatch[1]);
        const body = JSON.parse(String(init?.body)) as {
          name?: string;
          parent_id?: number | null;
          is_active?: boolean;
        };
        const current = deptsState.find((d) => d.id === id)!;
        const updated: DepartmentResponse = {
          ...current,
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.parent_id !== undefined ? { parent_id: body.parent_id } : {}),
          ...(body.is_active !== undefined ? { is_active: body.is_active } : {}),
        };
        deptsState = deptsState.map((d) => (d.id === id ? updated : d));
        return Promise.resolve(jsonResponse(updated));
      }
      if (patchMatch && method === "DELETE") {
        const id = Number(patchMatch[1]);
        if (id === 10) {
          return Promise.resolve(
            jsonResponse(
              { detail: "Нельзя удалить подразделение 'ИТ': у него есть дочерние подразделения: 1" },
              409,
            ),
          );
        }
        deptsState = deptsState.filter((d) => d.id !== id);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderDictionariesPage();

    await userEvent.click(screen.getByRole("tab", { name: "Подразделения" }));
    await waitFor(() => {
      expect(within(screen.getByRole("list")).getByText("Разработка")).toBeInTheDocument();
    });

    // 409 при дубле имени
    const nameInput = screen.getByLabelText("Название");
    await userEvent.type(nameInput, "ИТ");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить подразделение" }));
    await waitFor(() => {
      expect(
        screen.getByText("Подразделение с названием 'ИТ' уже существует"),
      ).toBeInTheDocument();
    });

    // Успешное создание
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Финансы");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить подразделение" }));
    await waitFor(() => {
      expect(screen.getByText("Подразделение добавлено")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(within(screen.getByRole("list")).getByText("Финансы")).toBeInTheDocument();
    });

    // Удаление подразделения с сотрудниками -> архивирование (PATCH is_active: false)
    await userEvent.click(screen.getByRole("button", { name: "Действия: Разработка" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));
    await waitFor(() => {
      expect(screen.getByText("Подразделение перенесено в архив")).toBeInTheDocument();
    });

    // Удаление подразделения с дочерним -> ошибка 409
    await userEvent.click(screen.getByRole("button", { name: "Действия: ИТ" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));
    await waitFor(() => {
      expect(screen.getByText("Нельзя удалить подразделение")).toBeInTheDocument();
    });

    // Удаление свободного подразделения -> ConfirmModal + DELETE 204
    await userEvent.click(screen.getByRole("button", { name: "Действия: Пустой отдел" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));
    await waitFor(() => {
      expect(screen.getByText("Подразделение удалено")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(within(screen.getByRole("list")).queryByText("Пустой отдел")).not.toBeInTheDocument();
    });
  });

  it("загружает должности с API (status=all), показывает ошибку с повтором, пустой список и фильтрует по названию", async () => {
    let positionCalls = 0;
    const requestedStatuses: Array<string | null> = [];
    let positionsResponse: PositionResponse[] = samplePositions;

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/roles") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      if (url.pathname === "/api/v1/departments") {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.pathname === "/api/v1/positions") {
        requestedStatuses.push(url.searchParams.get("status"));
        positionCalls += 1;
        if (positionCalls === 1) {
          return Promise.resolve(jsonResponse({ detail: "Ошибка загрузки должностей" }, 500));
        }
        return Promise.resolve(jsonResponse(positionsResponse));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const firstView = renderDictionariesPage();

    await userEvent.click(screen.getByRole("tab", { name: "Должности" }));

    await waitFor(() => {
      expect(screen.getByText("Не удалось загрузить должности")).toBeInTheDocument();
    });
    expect(screen.getByText("Ошибка загрузки должностей")).toBeInTheDocument();
    expect(requestedStatuses[0]).toBe("all");

    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));

    await waitFor(() => {
      expect(within(screen.getByRole("list")).getByText("Аналитик")).toBeInTheDocument();
    });
    expect(within(screen.getByRole("list")).getByText("Разработчик (архив)")).toBeInTheDocument();
    expect(screen.getByText(/Всего 3 должностей · 2 активных/)).toBeInTheDocument();

    const search = screen.getByPlaceholderText("Поиск должности");
    await userEvent.type(search, "архив");
    expect(within(screen.getByRole("list")).queryByText("Аналитик")).not.toBeInTheDocument();
    expect(within(screen.getByRole("list")).getByText("Разработчик (архив)")).toBeInTheDocument();
    // Счётчик активных в футере считается по всему справочнику, а не по отфильтрованному срезу
    expect(screen.getByText(/Всего 3 должностей · 2 активных/)).toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.type(search, "несуществующая");
    expect(screen.getByText("Должности не найдены")).toBeInTheDocument();

    // Проверка пустого списка с сервера в свежем QueryClient
    firstView.unmount();
    positionsResponse = [];
    renderDictionariesPage();
    await userEvent.click(screen.getByRole("tab", { name: "Должности" }));
    await waitFor(() => {
      expect(screen.getByText("Должности не найдены")).toBeInTheDocument();
    });
    expect(screen.getByText(/Всего 0 должностей · 0 активных/)).toBeInTheDocument();
  });

  it("работает со справочником должностей через /api/v1/positions (CRUD, 409/422, архивация без повторного PATCH и удаление)", async () => {
    let positionsState: PositionResponse[] = samplePositions.map((item) => ({ ...item }));
    const patchRequests: Array<{ id: number; body: unknown }> = [];
    const deleteRequests: number[] = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";

      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      if (url.pathname === "/api/v1/departments" && method === "GET") {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.pathname === "/api/v1/positions" && method === "GET") {
        return Promise.resolve(jsonResponse(positionsState));
      }
      if (url.pathname === "/api/v1/positions" && method === "POST") {
        const body = JSON.parse(String(init?.body)) as { name: string; is_active: boolean };
        if (body.name === "Аналитик") {
          return Promise.resolve(
            jsonResponse({ detail: "Должность с названием 'Аналитик' уже существует" }, 409),
          );
        }
        if (body.name === "X") {
          return Promise.resolve(
            jsonResponse(
              {
                detail: [
                  {
                    loc: ["body", "name"],
                    msg: "Название должности слишком короткое",
                    type: "value_error",
                  },
                ],
              },
              422,
            ),
          );
        }
        const created: PositionResponse = {
          id: 99,
          name: body.name,
          is_active: body.is_active,
          employees_count: 0,
          created_at: "2026-01-02T00:00:00Z",
          updated_at: "2026-01-02T00:00:00Z",
        };
        positionsState.push(created);
        return Promise.resolve(jsonResponse(created, 201));
      }
      const patchMatch = /^\/api\/v1\/positions\/(\d+)$/.exec(url.pathname);
      if (patchMatch && method === "PATCH") {
        const id = Number(patchMatch[1]);
        const body = JSON.parse(String(init?.body)) as { name?: string; is_active?: boolean };
        patchRequests.push({ id, body });
        const current = positionsState.find((item) => item.id === id)!;
        const updated: PositionResponse = {
          ...current,
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.is_active !== undefined ? { is_active: body.is_active } : {}),
        };
        positionsState = positionsState.map((item) => (item.id === id ? updated : item));
        return Promise.resolve(jsonResponse(updated));
      }
      if (patchMatch && method === "DELETE") {
        const id = Number(patchMatch[1]);
        deleteRequests.push(id);
        positionsState = positionsState.filter((item) => item.id !== id);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderDictionariesPage();

    await userEvent.click(screen.getByRole("tab", { name: "Должности" }));
    await waitFor(() => {
      expect(within(screen.getByRole("list")).getByText("Аналитик")).toBeInTheDocument();
    });

    const nameInput = screen.getByLabelText("Название");

    // 409 при дубле имени
    await userEvent.type(nameInput, "Аналитик");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить должность" }));
    await waitFor(() => {
      expect(
        screen.getByText("Должность с названием 'Аналитик' уже существует"),
      ).toBeInTheDocument();
    });

    // 422 при ошибке валидации поля
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "X");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить должность" }));
    await waitFor(() => {
      expect(screen.getByText("Название должности слишком короткое")).toBeInTheDocument();
    });

    // Успешное создание
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Техлид");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить должность" }));
    await waitFor(() => {
      expect(screen.getByText("Должность добавлена")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(within(screen.getByRole("list")).getByText("Техлид")).toBeInTheDocument();
    });

    // Редактирование и переименование (PATCH)
    await userEvent.click(within(screen.getByRole("list")).getByText("Техлид"));
    expect(screen.getByRole("heading", { name: "Редактирование должности" })).toBeInTheDocument();
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Ведущий техлид");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить должность" }));
    await waitFor(() => {
      expect(screen.getByText("Должность обновлена")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(within(screen.getByRole("list")).getByText("Ведущий техлид")).toBeInTheDocument();
    });
    expect(patchRequests).toContainEqual({
      id: 99,
      body: { name: "Ведущий техлид", is_active: true },
    });

    // Удаление уже архивной должности с employees_count > 0 -> info-toast БЕЗ повторного PATCH
    const patchCountBeforeArchivedDelete = patchRequests.length;
    await userEvent.click(screen.getByRole("button", { name: "Действия: Разработчик (архив)" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));
    await waitFor(() => {
      expect(screen.getByText("Нельзя удалить должность")).toBeInTheDocument();
    });
    expect(patchRequests).toHaveLength(patchCountBeforeArchivedDelete);

    // Удаление активной должности с employees_count > 0 -> PATCH { is_active: false } + info-toast
    await userEvent.click(screen.getByRole("button", { name: "Действия: Аналитик" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));
    await waitFor(() => {
      expect(screen.getByText("Должность перенесена в архив")).toBeInTheDocument();
    });
    expect(patchRequests).toContainEqual({
      id: 20,
      body: { is_active: false },
    });

    // Удаление свободной должности -> ConfirmModal + отмена не вызывает DELETE + подтверждение DELETE 204
    await userEvent.click(screen.getByRole("button", { name: "Действия: Свободная должность" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));
    const cancelDialog = screen.getByRole("dialog");
    expect(within(cancelDialog).getByText("Удалить должность?")).toBeInTheDocument();
    await userEvent.click(within(cancelDialog).getByRole("button", { name: "Отмена" }));
    expect(deleteRequests).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Действия: Свободная должность" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));
    const confirmDialog = screen.getByRole("dialog");
    await userEvent.click(within(confirmDialog).getByRole("button", { name: "Удалить" }));
    await waitFor(() => {
      expect(screen.getByText("Должность удалена")).toBeInTheDocument();
    });
    expect(deleteRequests).toEqual([22]);
    await waitFor(() => {
      expect(
        within(screen.getByRole("list")).queryByText("Свободная должность"),
      ).not.toBeInTheDocument();
    });
  });

  it("скрывает форму и кнопки мутаций во вкладке должностей в режиме только чтения для manager", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/roles") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      if (url.pathname === "/api/v1/departments") {
        return Promise.resolve(jsonResponse(sampleDepartments));
      }
      if (url.pathname === "/api/v1/positions") {
        return Promise.resolve(jsonResponse(samplePositions));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderDictionariesPage(
      makeAdminUser({
        id: 2,
        name: "Руководитель Отдела",
        email: "manager@company.ru",
        systemRole: "manager",
      }),
    );

    await userEvent.click(screen.getByRole("tab", { name: "Должности" }));
    await waitFor(() => {
      expect(within(screen.getByRole("list")).getByText("Аналитик")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Добавить должность" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Новая должность" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Сохранить должность" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Действия:/ })).not.toBeInTheDocument();

    await userEvent.click(within(screen.getByRole("list")).getByText("Аналитик"));
    expect(
      screen.queryByRole("heading", { name: "Редактирование должности" }),
    ).not.toBeInTheDocument();
  });
});

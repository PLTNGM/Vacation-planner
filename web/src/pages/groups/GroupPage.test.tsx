import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { ControlGroupDetailResponse, EmployeeResponse, RoleResponse } from "@/shared/api/types";

import { GroupPage } from "./GroupPage";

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

function renderGroupPage(groupId = "1", user: AuthUser = makeUser()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={[`/admin/groups/${groupId}`]}>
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
              <Route path="/admin/groups" element={<div>Список контрольных групп</div>} />
              <Route path="/admin/groups/:groupId" element={<GroupPage />} />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const sampleRoles: RoleResponse[] = [
  {
    id: 1,
    name: "Аналитик",
    description: "Бизнес-анализ",
    color: "#FFD000",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    name: "Программист",
    description: "Разработка",
    color: "#151515",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 3,
    name: "Техпис",
    description: "Документация",
    color: "#7A766C",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleEmployees: EmployeeResponse[] = [
  {
    id: 101,
    last_name: "Кузнецова",
    first_name: "Анна",
    middle_name: "Сергеевна",
    full_name: "Кузнецова Анна Сергеевна",
    email: "a.kuznetsova@company.ru",
    tab_number: "ТН-001",
    department: "Разработка",
    position: "Системный аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 102,
    last_name: "Соколов",
    first_name: "Дмитрий",
    middle_name: null,
    full_name: "Соколов Дмитрий",
    email: "d.sokolov@company.ru",
    tab_number: "ТН-002",
    department: "Разработка",
    position: "Backend-разработчик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 103,
    last_name: "Лебедева",
    first_name: "Мария",
    middle_name: "Игоревна",
    full_name: "Лебедева Мария Игоревна",
    email: "m.lebedeva@company.ru",
    tab_number: "ТН-003",
    department: "Документация",
    position: "Технический писатель",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

function makeSampleGroup(overrides?: Partial<ControlGroupDetailResponse>): ControlGroupDetailResponse {
  return {
    id: 1,
    name: "Платёжный контур",
    description: "Эквайринг и межбанковские расчёты",
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    members: [
      {
        employee_id: 101,
        last_name: "Кузнецова",
        first_name: "Анна",
        middle_name: "Сергеевна",
        full_name: "Кузнецова Анна Сергеевна",
        email: "a.kuznetsova@company.ru",
        is_active: true,
        roles: [
          { id: 1, name: "Аналитик", color: "#FFD000" },
          { id: 3, name: "Техпис", color: "#7A766C" },
        ],
      },
      {
        employee_id: 102,
        last_name: "Соколов",
        first_name: "Дмитрий",
        middle_name: null,
        full_name: "Соколов Дмитрий",
        email: "d.sokolov@company.ru",
        is_active: true,
        roles: [{ id: 2, name: "Программист", color: "#151515" }],
      },
    ],
    role_summary: [
      { role: { id: 1, name: "Аналитик", color: "#FFD000" }, active_employees_count: 1 },
      { role: { id: 2, name: "Программист", color: "#151515" }, active_employees_count: 1 },
      { role: { id: 3, name: "Техпис", color: "#7A766C" }, active_employees_count: 1 },
    ],
    ...overrides,
  };
}

describe("GroupPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает карточку группы, отображает сводку, матрицу ролей и все роли каждого участника", async () => {
    const groupData = makeSampleGroup();

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups/1") {
        return Promise.resolve(jsonResponse(groupData));
      }
      if (url.pathname === "/api/v1/roles") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderGroupPage("1");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Группа «Платёжный контур»" })).toBeInTheDocument();
    });

    // Сводка с описанием и годом кампании без несуществующего поля руководителя
    expect(screen.getByText("Эквайринг и межбанковские расчёты")).toBeInTheDocument();
    expect(screen.queryByText(/Ответственный руководитель/)).not.toBeInTheDocument();
    expect(screen.getByText(/Группа активна в кампании/)).toBeInTheDocument();

    // Матрица «Роль → сотрудники»
    const matrixHeading = screen.getByRole("heading", { name: "Роль → сотрудники" });
    const matrixSection = matrixHeading.closest("section")!;
    expect(within(matrixSection).getByText("Аналитик")).toBeInTheDocument();
    expect(within(matrixSection).getByText("Программист")).toBeInTheDocument();
    expect(within(matrixSection).getByText("Техпис")).toBeInTheDocument();

    // Участник с несколькими ролями отображает все бейджи ролей
    const membersHeading = screen.getByRole("heading", { name: "Участники" });
    const membersSection = membersHeading.closest("section")!;
    const annaRow = within(membersSection)
      .getByText("Кузнецова Анна Сергеевна")
      .closest("li")!;
    expect(within(annaRow).getByText("Аналитик")).toBeInTheDocument();
    expect(within(annaRow).getByText("Техпис")).toBeInTheDocument();

    // Меню действий без «Назначить руководителем»
    await userEvent.click(
      within(annaRow).getByRole("button", { name: "Действия: Кузнецова Анна Сергеевна" }),
    );
    expect(screen.queryByRole("menuitem", { name: /руководител/i })).not.toBeInTheDocument();

    // Фильтрация участников по поиску
    await userEvent.keyboard("{Escape}");
    await userEvent.type(within(membersSection).getByPlaceholderText(/Поиск/i), "Соколов");
    expect(within(membersSection).queryByText("Кузнецова Анна Сергеевна")).not.toBeInTheDocument();
    expect(within(membersSection).getByText("Соколов Дмитрий")).toBeInTheDocument();
  });

  it("показывает 404 состояние, если контрольная группа не найдена", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups/999") {
        return Promise.resolve(jsonResponse({ detail: "Контрольная группа с id=999 не найдена" }, 404));
      }
      if (url.pathname === "/api/v1/roles") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderGroupPage("999");

    await waitFor(() => {
      expect(screen.getByText("Контрольная группа не найдена")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "К списку групп" }));
    expect(screen.getByText("Список контрольных групп")).toBeInTheDocument();
  });

  it("позволяет admin редактировать, архивировать и восстанавливать группу", async () => {
    let groupState = makeSampleGroup();
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, path: url.pathname, body });

      if (url.pathname === "/api/v1/control-groups/1" && method === "GET") {
        return Promise.resolve(jsonResponse(groupState));
      }
      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      if (url.pathname === "/api/v1/control-groups/1" && method === "PATCH") {
        const payload = body as { name?: string; description?: string | null; is_active?: boolean };
        if (payload.name === "Дубликат") {
          return Promise.resolve(
            jsonResponse({ detail: "Контрольная группа с названием 'Дубликат' уже существует" }, 409),
          );
        }
        groupState = {
          ...groupState,
          ...(payload.name !== undefined ? { name: payload.name } : {}),
          ...(payload.description !== undefined ? { description: payload.description } : {}),
          ...(payload.is_active !== undefined ? { is_active: payload.is_active } : {}),
          updated_at: "2026-01-05T00:00:00Z",
        };
        return Promise.resolve(jsonResponse(groupState));
      }
      if (url.pathname === "/api/v1/control-groups/1" && method === "DELETE") {
        groupState = { ...groupState, is_active: false, updated_at: "2026-01-06T00:00:00Z" };
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderGroupPage("1");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Группа «Платёжный контур»" })).toBeInTheDocument();
    });

    // Редактирование: сначала 409 Conflict, затем успешное сохранение
    await userEvent.click(screen.getByRole("button", { name: "Редактировать" }));
    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText(/Название/);
    const descriptionInput = within(dialog).getByLabelText("Описание");

    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Дубликат");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        "Контрольная группа с названием 'Дубликат' уже существует",
      );
    });

    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Новый платёжный контур");
    await userEvent.clear(descriptionInput);
    await userEvent.type(descriptionInput, "Обновлённое описание");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Группа «Новый платёжный контур»" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText("Обновлённое описание")).toBeInTheDocument();

    // Архивация (DELETE) с подтверждением в модалке
    await userEvent.click(screen.getByRole("button", { name: "Архивировать" }));
    const archiveDialog = screen.getByRole("dialog");
    expect(within(archiveDialog).getByText(/Архивировать группу/)).toBeInTheDocument();
    await userEvent.click(within(archiveDialog).getByRole("button", { name: "Архивировать" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Вернуть из архива" })).toBeInTheDocument();
    });
    expect(screen.getByText("Архив")).toBeInTheDocument();

    // Восстановление (PATCH { is_active: true })
    await userEvent.click(screen.getByRole("button", { name: "Вернуть из архива" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Архивировать" })).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/control-groups/1",
      body: { is_active: true },
    });
  });

  it("добавляет участника с несколькими role_ids, обновляет его роли и удаляет участника", async () => {
    let groupState = makeSampleGroup();
    const requests: Array<{ method: string; path: string; query?: string; body?: unknown }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, path: url.pathname, query: url.search, body });

      if (url.pathname === "/api/v1/control-groups/1" && method === "GET") {
        return Promise.resolve(jsonResponse(groupState));
      }
      if (url.pathname === "/api/v1/roles" && method === "GET") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      if (url.pathname === "/api/v1/employees" && method === "GET") {
        return Promise.resolve(
          jsonResponse({
            items: sampleEmployees,
            total: sampleEmployees.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (
        url.pathname === "/api/v1/control-groups/1/members/103/roles" &&
        method === "PUT"
      ) {
        const { role_ids } = body as { role_ids: number[] };
        const assignedRoles = sampleRoles
          .filter((r) => role_ids.includes(r.id))
          .map(({ id, name, color }) => ({ id, name, color }));
        const newMember = {
          employee_id: 103,
          last_name: "Лебедева",
          first_name: "Мария",
          middle_name: "Игоревна",
          full_name: "Лебедева Мария Игоревна",
          email: "m.lebedeva@company.ru",
          is_active: true,
          roles: assignedRoles,
        };
        groupState = {
          ...groupState,
          members: [...groupState.members, newMember],
        };
        return Promise.resolve(jsonResponse(newMember));
      }
      if (
        url.pathname === "/api/v1/control-groups/1/members/101/roles" &&
        method === "PUT"
      ) {
        const { role_ids } = body as { role_ids: number[] };
        const assignedRoles = sampleRoles
          .filter((r) => role_ids.includes(r.id))
          .map(({ id, name, color }) => ({ id, name, color }));
        groupState = {
          ...groupState,
          members: groupState.members.map((m) =>
            m.employee_id === 101 ? { ...m, roles: assignedRoles } : m,
          ),
        };
        return Promise.resolve(
          jsonResponse(groupState.members.find((m) => m.employee_id === 101)),
        );
      }
      if (
        url.pathname === "/api/v1/control-groups/1/members/102" &&
        method === "DELETE"
      ) {
        groupState = {
          ...groupState,
          members: groupState.members.filter((m) => m.employee_id !== 102),
        };
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderGroupPage("1");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Группа «Платёжный контур»" })).toBeInTheDocument();
    });

    // 1. Добавление участника с двумя ролями
    await userEvent.click(screen.getByRole("button", { name: "Добавить участника" }));
    const addDialog = screen.getByRole("dialog");

    const employeeInput = within(addDialog).getByLabelText(/Сотрудник/);
    await userEvent.click(employeeInput);

    await waitFor(() => {
      expect(within(addDialog).getByText("Лебедева Мария Игоревна")).toBeInTheDocument();
    });
    expect(requests).toContainEqual(
      expect.objectContaining({
        method: "GET",
        path: "/api/v1/employees",
        query: "?status=active&limit=200&offset=0",
      }),
    );

    await userEvent.click(within(addDialog).getByText("Лебедева Мария Игоревна"));

    // Проверка обязательности >= 1 роли
    await userEvent.click(within(addDialog).getByRole("button", { name: "Добавить" }));
    expect(within(addDialog).getByRole("alert")).toHaveTextContent(
      "Выберите хотя бы одну роль в группе",
    );

    await userEvent.click(within(addDialog).getByRole("checkbox", { name: /Аналитик/ }));
    await userEvent.click(within(addDialog).getByRole("checkbox", { name: /Программист/ }));
    await userEvent.click(within(addDialog).getByRole("button", { name: "Добавить" }));

    const membersSection = screen.getByRole("heading", { name: "Участники" }).closest("section")!;
    await waitFor(() => {
      expect(within(membersSection).getByText("Лебедева Мария Игоревна")).toBeInTheDocument();
    });
    const mariaRow = within(membersSection)
      .getByText("Лебедева Мария Игоревна")
      .closest("li")!;
    expect(within(mariaRow).getByText("Аналитик")).toBeInTheDocument();
    expect(within(mariaRow).getByText("Программист")).toBeInTheDocument();
    expect(requests).toContainEqual({
      method: "PUT",
      path: "/api/v1/control-groups/1/members/103/roles",
      query: "",
      body: { role_ids: [1, 2] },
    });

    // 2. Редактирование ролей существующего участника (Анна: снять Техпис, оставить Аналитик + Программист)
    await userEvent.click(
      screen.getByRole("button", { name: "Действия: Кузнецова Анна Сергеевна" }),
    );
    await userEvent.click(screen.getByRole("menuitem", { name: "Изменить роли в группе" }));

    const editDialog = screen.getByRole("dialog");
    expect(within(editDialog).getByLabelText(/Аналитик/)).toBeChecked();
    expect(within(editDialog).getByLabelText(/Техпис/)).toBeChecked();

    await userEvent.click(within(editDialog).getByRole("checkbox", { name: /Техпис/ }));
    await userEvent.click(within(editDialog).getByRole("checkbox", { name: /Программист/ }));
    await userEvent.click(within(editDialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(requests).toContainEqual({
        method: "PUT",
        path: "/api/v1/control-groups/1/members/101/roles",
        query: "",
        body: { role_ids: [1, 2] },
      });
    });

    // 3. Удаление участника с подтверждением в модалке
    await userEvent.click(screen.getByRole("button", { name: "Действия: Соколов Дмитрий" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Убрать из группы" }));

    const removeDialog = screen.getByRole("dialog");
    expect(within(removeDialog).getByText(/Убрать участника из группы/)).toBeInTheDocument();
    await userEvent.click(within(removeDialog).getByRole("button", { name: "Убрать" }));

    await waitFor(() => {
      expect(within(membersSection).queryByText("Соколов Дмитрий")).not.toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "DELETE",
      path: "/api/v1/control-groups/1/members/102",
      query: "",
      body: undefined,
    });
  });

  it("скрывает все кнопки редактирования и управления участниками для employee и manager", async () => {
    const groupData = makeSampleGroup();

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups/1") {
        return Promise.resolve(jsonResponse(groupData));
      }
      if (url.pathname === "/api/v1/roles") {
        return Promise.resolve(jsonResponse(sampleRoles));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const { unmount } = renderGroupPage(
      "1",
      makeUser({ id: 2, name: "Сотрудник", email: "emp@company.ru", systemRole: "employee" }),
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Группа «Платёжный контур»" })).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Редактировать" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Архивировать" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Вернуть из архива" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Добавить участника" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Действия:/ })).not.toBeInTheDocument();

    unmount();

    renderGroupPage(
      "1",
      makeUser({ id: 3, name: "Руководитель", email: "mgr@company.ru", systemRole: "manager" }),
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Группа «Платёжный контур»" })).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Редактировать" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Архивировать" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Добавить участника" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Действия:/ })).not.toBeInTheDocument();
  });
});

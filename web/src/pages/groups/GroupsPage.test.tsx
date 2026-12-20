import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";

import { GroupsPage } from "./GroupsPage";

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

function renderGroupsPage(user: AuthUser = makeUser()) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={["/admin/groups"]}>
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
              <Route path="/admin/groups" element={<GroupsPage />} />
              <Route path="/admin/groups/:groupId" element={<div>Карточка группы</div>} />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const sampleGroupsResponse = {
  items: [
    {
      id: 1,
      name: "Платёжный контур",
      description: "Команда эквайринга и расчётов",
      is_active: true,
      active_members_count: 6,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    {
      id: 2,
      name: "Мобильный банк",
      description: null,
      is_active: false,
      active_members_count: 2,
      created_at: "2026-01-02T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
    },
  ],
  total: 2,
  limit: 200,
  offset: 0,
};

describe("GroupsPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает группы с API, показывает реальные столбцы и фильтрует по статусу и поиску", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/control-groups") {
        const statusParam = url.searchParams.get("status") ?? "all";
        const qParam = url.searchParams.get("q")?.toLowerCase() ?? "";

        const filtered = sampleGroupsResponse.items.filter((item) => {
          const matchesStatus =
            statusParam === "all" ||
            (statusParam === "active" && item.is_active) ||
            (statusParam === "archived" && !item.is_active);
          const matchesQuery = !qParam || item.name.toLowerCase().includes(qParam);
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
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderGroupsPage();

    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    });

    expect(screen.getByText("Команда эквайринга и расчётов")).toBeInTheDocument();
    expect(screen.getByText("Мобильный банк")).toBeInTheDocument();

    // Отсутствуют несуществующие в API поля макета
    expect(screen.queryByText("Руководитель")).not.toBeInTheDocument();
    expect(screen.queryByText("Без руководителя")).not.toBeInTheDocument();
    expect(screen.queryByText("В кампании")).not.toBeInTheDocument();

    const list = screen.getByRole("list");
    expect(within(list).getByText("6")).toBeInTheDocument();
    expect(within(list).getByText("2")).toBeInTheDocument();
    expect(within(list).getByText("Активна")).toBeInTheDocument();
    expect(within(list).getByText("Архив")).toBeInTheDocument();

    // Фильтрация по статусу
    const statusSelect = screen.getByLabelText("Статус групп");
    await userEvent.selectOptions(statusSelect, "archived");

    await waitFor(() => {
      expect(screen.queryByText("Платёжный контур")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Мобильный банк")).toBeInTheDocument();

    // Возврат к всем статусам и поиск по q
    await userEvent.selectOptions(statusSelect, "all");
    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    });

    await userEvent.type(screen.getByPlaceholderText("Поиск группы"), "Платёж");
    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
      expect(screen.queryByText("Мобильный банк")).not.toBeInTheDocument();
    });
  });

  it("показывает ошибку загрузки и позволяет повторить запрос", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: "Ошибка сервера" }, 500))
      .mockResolvedValueOnce(jsonResponse(sampleGroupsResponse));

    renderGroupsPage();

    await waitFor(() => {
      expect(screen.getByText("Не удалось загрузить группы")).toBeInTheDocument();
    });
    expect(screen.getByText("Ошибка сервера")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));

    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    });
  });

  it("создаёт активную и архивную группы, обрабатывая ошибки 409 и 422", async () => {
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, path: url.pathname, body });

      if (url.pathname === "/api/v1/control-groups" && method === "GET") {
        return Promise.resolve(jsonResponse(sampleGroupsResponse));
      }
      if (url.pathname === "/api/v1/control-groups" && method === "POST") {
        const payload = body as { name: string; description: string | null };
        if (payload.name === "Платёжный контур") {
          return Promise.resolve(
            jsonResponse({ detail: "Контрольная группа с названием 'Платёжный контур' уже существует" }, 409),
          );
        }
        if (payload.name === "X") {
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
        return Promise.resolve(
          jsonResponse(
            {
              id: 15,
              name: payload.name,
              description: payload.description,
              is_active: true,
              created_at: "2026-01-03T00:00:00Z",
              updated_at: "2026-01-03T00:00:00Z",
            },
            201,
          ),
        );
      }
      if (url.pathname === "/api/v1/control-groups/15" && method === "DELETE") {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderGroupsPage();

    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Создать группу" }));

    const dialog = screen.getByRole("dialog");
    const nameInput = within(dialog).getByLabelText(/Название/);
    const descriptionInput = within(dialog).getByLabelText("Описание");

    // 409 Conflict
    await userEvent.type(nameInput, "Платёжный контур");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        "Контрольная группа с названием 'Платёжный контур' уже существует",
      );
    });

    // 422 Validation
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "X");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(within(dialog).getByText("Название слишком короткое")).toBeInTheDocument();
    });

    // Успешное создание архивной группы: POST + DELETE
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Резервный контур");
    await userEvent.type(descriptionInput, "Временный архив");
    await userEvent.click(within(dialog).getByRole("radio", { name: /Архив/i }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Карточка группы")).toBeInTheDocument();
    });

    expect(requests).toContainEqual({
      method: "POST",
      path: "/api/v1/control-groups",
      body: { name: "Резервный контур", description: "Временный архив" },
    });
    expect(requests).toContainEqual({
      method: "DELETE",
      path: "/api/v1/control-groups/15",
      body: undefined,
    });
  });

  it("скрывает создание и действия архивации/восстановления для employee и manager", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(sampleGroupsResponse)));

    const { unmount } = renderGroupsPage(
      makeUser({ id: 2, name: "Сотрудник", email: "emp@company.ru", systemRole: "employee" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Создать группу" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Действия:/ })).not.toBeInTheDocument();

    unmount();

    renderGroupsPage(
      makeUser({ id: 3, name: "Руководитель", email: "mgr@company.ru", systemRole: "manager" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: "Создать группу" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Действия:/ })).not.toBeInTheDocument();
  });

  it("создаёт активную группу без DELETE и архивирует/восстанавливает группу из меню строки", async () => {
    let groupsState = sampleGroupsResponse.items.map((item) => ({ ...item }));
    const requests: Array<{ method: string; path: string; body?: unknown }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method, path: url.pathname, body });

      if (url.pathname === "/api/v1/control-groups" && method === "GET") {
        return Promise.resolve(
          jsonResponse({ items: groupsState, total: groupsState.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/control-groups/1" && method === "DELETE") {
        groupsState = groupsState.map((item) =>
          item.id === 1 ? { ...item, is_active: false } : item,
        );
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (url.pathname === "/api/v1/control-groups/2" && method === "PATCH") {
        groupsState = groupsState.map((item) =>
          item.id === 2 ? { ...item, is_active: true } : item,
        );
        return Promise.resolve(jsonResponse(groupsState[1]));
      }
      if (url.pathname === "/api/v1/control-groups" && method === "POST") {
        const payload = body as { name: string; description: string | null };
        return Promise.resolve(
          jsonResponse(
            {
              id: 20,
              name: payload.name,
              description: payload.description,
              is_active: true,
              created_at: "2026-01-03T00:00:00Z",
              updated_at: "2026-01-03T00:00:00Z",
            },
            201,
          ),
        );
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderGroupsPage();

    await waitFor(() => {
      expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    });

    // Архивировать первую группу (с подтверждением в модалке)
    await userEvent.click(screen.getByRole("button", { name: "Действия: Платёжный контур" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Архивировать" }));

    const archiveDialog = screen.getByRole("dialog");
    expect(within(archiveDialog).getByText(/Архивировать группу/)).toBeInTheDocument();
    await userEvent.click(within(archiveDialog).getByRole("button", { name: "Архивировать" }));

    await waitFor(() => {
      expect(screen.getByText("Группа перенесена в архив")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "DELETE",
      path: "/api/v1/control-groups/1",
      body: undefined,
    });

    // Восстановить вторую группу
    await userEvent.click(screen.getByRole("button", { name: "Действия: Мобильный банк" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Восстановить из архива" }));

    await waitFor(() => {
      expect(screen.getByText("Группа восстановлена")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({
      method: "PATCH",
      path: "/api/v1/control-groups/2",
      body: { is_active: true },
    });

    // Создать активную группу (только POST, без DELETE)
    await userEvent.click(screen.getByRole("button", { name: "Создать группу" }));
    const dialog = screen.getByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/Название/), "Новый контур");
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Карточка группы")).toBeInTheDocument();
    });
    expect(requests.some((req) => req.method === "DELETE" && req.path === "/api/v1/control-groups/20")).toBe(false);
  });
});

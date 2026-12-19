import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { RoleResponse } from "@/shared/api/types";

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

describe("DictionariesPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает список ролей с API, показывает все три вкладки справочника и фильтрует по названию и описанию", async () => {
    let resolveRoles!: (value: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveRoles = resolve;
        }),
    );

    renderDictionariesPage();

    expect(screen.getByRole("tab", { name: "Подразделения" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Должности" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Роли в команде" })).toBeInTheDocument();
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
  });

  it("показывает ошибку загрузки и позволяет повторить запрос", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ detail: "Сервер временно недоступен" }, 500))
      .mockResolvedValueOnce(jsonResponse(sampleRoles));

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
    fetchMock.mockResolvedValueOnce(jsonResponse(sampleRoles));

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

  it("работает со справочниками подразделений и должностей на моках", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(sampleRoles));

    renderDictionariesPage();

    await waitFor(() => {
      expect(screen.getByText("Аналитик")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("tab", { name: "Подразделения" }));
    expect(screen.getAllByText("Финансы").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Новое подразделение" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Добавить подразделение" }));
    await userEvent.type(screen.getByLabelText("Название"), "Логистика");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить подразделение" }));
    expect(screen.getAllByText("Логистика").length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole("tab", { name: "Должности" }));
    expect(screen.getByText("Ведущий аналитик")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Новая должность" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Добавить должность" }));
    await userEvent.type(screen.getByLabelText("Название"), "Логист");
    await userEvent.click(screen.getByRole("button", { name: "Сохранить должность" }));
    expect(screen.getAllByText("Логист").length).toBeGreaterThan(0);
  });
});

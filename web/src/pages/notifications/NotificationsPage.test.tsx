import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AuthContext,
  type AuthContextValue,
  type AuthUser,
} from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import { endpoints } from "@/shared/api/endpoints";
import type {
  WorkflowNotificationListResponse,
  WorkflowNotificationResponse,
} from "@/shared/api/types";

import { NotificationsPage } from "./NotificationsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeFeedItem(
  overrides?: Partial<WorkflowNotificationResponse>,
): WorkflowNotificationResponse {
  return {
    id: "col:101",
    source: "collision",
    entity_id: 101,
    type: "collision",
    title: "Платформа · Разработчик",
    text: "Пересечение отпусков в группе «Платформа» по роли «Разработчик»",
    link: "/admin/graphics?group_id=3",
    is_read: false,
    created_at: "2026-06-15T10:30:00Z",
    actor: "Иванов Иван",
    ...overrides,
  };
}

function makeUser(overrides?: Partial<AuthUser>): AuthUser {
  return {
    id: 1,
    employeeId: 42,
    name: "Петрова Анна",
    email: "petrova@company.ru",
    systemRole: "employee",
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderPage(user: AuthUser = makeUser()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const authValue: AuthContextValue = {
    user,
    isLoading: false,
    signIn: vi.fn(async () => user),
    registerByInvite: vi.fn(async () => user),
    signOut: vi.fn(async () => undefined),
  };
  return render(
    <MemoryRouter initialEntries={["/notifications"]}>
      <AuthContext.Provider value={authValue}>
        <QueryClientProvider client={client}>
          <YearProvider defaultYear={2026} enabled={false}>
            <ToastProvider>
              <LocationProbe />
              <Routes>
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/my-schedule" element={<div>График отпусков сотрудника</div>} />
                <Route path="/my-vacations" element={<div>Мои отпуска</div>} />
                <Route path="/admin/graphics" element={<div>Графики отпусков</div>} />
                <Route path="/admin/campaigns" element={<div>Кампании</div>} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("NotificationsPage (#107, #89)", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("читает единую ленту /notifications/feed (col: и wf:), отмечает прочитанным и ведёт по ссылке роли", async () => {
    let items: WorkflowNotificationResponse[] = [
      makeFeedItem({ id: "col:101", entity_id: 101, is_read: false }),
      makeFeedItem({
        id: "wf:101",
        source: "workflow",
        entity_id: 101,
        type: "request_approved",
        title: "Заявка согласована",
        text: "Ваша заявка на июль согласована",
        link: "/my-vacations?request_id=5",
        is_read: false,
        actor: "Руководитель",
      }),
    ];
    let readAllCalled = 0;

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes(endpoints.notifications.feedRead("col:101")) && init?.method === "POST") {
        items = items.map((item) => (item.id === "col:101" ? { ...item, is_read: true } : item));
        return Promise.resolve(jsonResponse(items[0]));
      }
      if (url.includes(endpoints.notifications.feedReadAll) && init?.method === "POST") {
        readAllCalled += 1;
        items = items.map((item) => ({ ...item, is_read: true }));
        return Promise.resolve(
          jsonResponse({ updated_count: 1, collision_updated_count: 0, workflow_updated_count: 1 }),
        );
      }
      if (url.includes(endpoints.notifications.feed)) {
        expect(url).not.toContain("recipient_account_id=");
        const response: WorkflowNotificationListResponse = {
          items,
          total: items.length,
          unread_count: items.filter((item) => !item.is_read).length,
          limit: 50,
          offset: 0,
        };
        return Promise.resolve(jsonResponse(response));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderPage();

    expect(screen.getByRole("heading", { name: "Уведомления" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Список уведомлений" });
    await waitFor(() => {
      expect(
        within(list).getByText(
          "Пересечение отпусков в группе «Платформа» по роли «Разработчик»",
        ),
      ).toBeInTheDocument();
    });
    expect(within(list).getByText("Ваша заявка на июль согласована")).toBeInTheDocument();
    expect(screen.getByText(/Всего: 2 · непрочитанных: 2/)).toBeInTheDocument();
    // Заглушка контракта удалена.
    expect(
      screen.queryByRole("note", { name: "Контракт workflow-уведомлений" }),
    ).not.toBeInTheDocument();

    // Фильтр «Непрочитанные»
    await userEvent.click(screen.getByRole("tab", { name: "Непрочитанные" }));
    await userEvent.click(
      within(list).getByRole("button", { name: "Отметить прочитанным: Платформа · Разработчик" }),
    );
    await waitFor(() => {
      expect(
        within(list).queryByText(
          "Пересечение отпусков в группе «Платформа» по роли «Разработчик»",
        ),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Всего: 2 · непрочитанных: 1/)).toBeInTheDocument();
    expect(within(list).getByText("Ваша заявка на июль согласована")).toBeInTheDocument();

    // Отметить все прочитанными (обе таблицы)
    await userEvent.click(screen.getByRole("tab", { name: "Все" }));
    await userEvent.click(screen.getByRole("button", { name: "Отметить все прочитанными" }));
    expect(readAllCalled).toBe(1);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Отметить все прочитанными" })).toBeDisabled();
    });
    expect(screen.getByText(/Всего: 2 · непрочитанных: 0/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Непрочитанные" }));
    expect(await screen.findByText("Непрочитанных уведомлений нет")).toBeInTheDocument();
    expect(screen.getByText("Все уведомления прочитаны.")).toBeInTheDocument();

    // Клик по workflow-уведомлению ведёт на /my-vacations?request_id=5
    await userEvent.click(screen.getByRole("tab", { name: "Все" }));
    await userEvent.click(screen.getByRole("button", { name: /Ваша заявка на июль согласована/ }));
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/my-vacations?request_id=5");
    });
  });

  it("показывает пустое состояние и ошибку загрузки с повтором", async () => {
    let shouldFail = true;
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes(endpoints.notifications.feed)) {
        if (shouldFail) {
          return Promise.resolve(jsonResponse({ detail: "Сервис уведомлений недоступен" }, 500));
        }
        return Promise.resolve(
          jsonResponse({
            items: [],
            total: 0,
            unread_count: 0,
            limit: 50,
            offset: 0,
          } satisfies WorkflowNotificationListResponse),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderPage();
    expect(await screen.findByText("Сервис уведомлений недоступен")).toBeInTheDocument();

    shouldFail = false;
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Новых уведомлений нет")).toBeInTheDocument();
  });

  it("показывает ленту и массовую отметку для технического администратора без employeeId", async () => {
    let items: WorkflowNotificationResponse[] = [
      makeFeedItem({
        id: "wf:201",
        source: "workflow",
        entity_id: 201,
        type: "campaign_completed",
        title: "Кампания завершена",
        text: "Кампания за 2027 год завершена",
        link: "/admin/campaigns",
        is_read: false,
      }),
    ];
    let readAllCalled = 0;

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes(endpoints.notifications.feedReadAll) && init?.method === "POST") {
        readAllCalled += 1;
        items = items.map((item) => ({ ...item, is_read: true }));
        return Promise.resolve(
          jsonResponse({ updated_count: 1, collision_updated_count: 0, workflow_updated_count: 1 }),
        );
      }
      if (url.includes(endpoints.notifications.feed)) {
        return Promise.resolve(
          jsonResponse({
            items,
            total: items.length,
            unread_count: items.filter((item) => !item.is_read).length,
            limit: 50,
            offset: 0,
          } satisfies WorkflowNotificationListResponse),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderPage(makeUser({ employeeId: null, systemRole: "admin", name: "admin@company.ru" }));

    expect(await screen.findByRole("list", { name: "Список уведомлений" })).toBeInTheDocument();
    const readAllButton = screen.getByRole("button", { name: "Отметить все прочитанными" });
    expect(readAllButton).toBeEnabled();
    await userEvent.click(readAllButton);
    expect(readAllCalled).toBe(1);
    await waitFor(() => {
      expect(readAllButton).toBeDisabled();
    });
  });
});

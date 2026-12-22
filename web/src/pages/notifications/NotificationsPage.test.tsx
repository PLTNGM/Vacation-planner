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
  CollisionNotificationListResponse,
  CollisionNotificationResponse,
} from "@/shared/api/types";

import { NotificationsPage } from "./NotificationsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeNotification(
  overrides?: Partial<CollisionNotificationResponse>,
): CollisionNotificationResponse {
  return {
    id: 101,
    recipient_employee_id: 42,
    recipient_full_name: "Петрова Анна Сергеевна",
    sender_employee_id: 7,
    sender_full_name: "Иванов Иван",
    control_group_id: 3,
    control_group_name: "Платформа",
    role_id: 2,
    role_name: "Разработчик",
    role_color: "#2563EB",
    collision_start_date: "2026-07-01",
    collision_end_date: "2026-07-14",
    severity: "confirmed",
    status: "active",
    message: "Пересечение отпусков в группе «Платформа» по роли «Разработчик»",
    is_read: false,
    read_at: null,
    resolved_at: null,
    created_at: "2026-06-15T10:30:00Z",
    updated_at: "2026-06-15T10:30:00Z",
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
                <Route path="/admin/graphics" element={<div>Графики отпусков</div>} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("NotificationsPage (#89)", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает реальные уведомления о коллизиях, фильтрует, отмечает прочитанными и ведёт по ссылке", async () => {
    let items: CollisionNotificationResponse[] = [
      makeNotification({ id: 101, is_read: false }),
      makeNotification({
        id: 102,
        is_read: false,
        control_group_name: "Аналитика",
        role_name: "Аналитик",
        message: "Потенциальное пересечение в группе «Аналитика»",
      }),
    ];
    const readAllPayloads: unknown[] = [];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes(endpoints.notifications.read(101)) && init?.method === "POST") {
        items = items.map((item) => (item.id === 101 ? { ...item, is_read: true } : item));
        return Promise.resolve(jsonResponse(items[0]));
      }
      if (url.includes(endpoints.notifications.readAll) && init?.method === "POST") {
        readAllPayloads.push(JSON.parse(String(init.body)));
        items = items.map((item) => ({ ...item, is_read: true }));
        return Promise.resolve(
          jsonResponse({ recipient_employee_id: 42, control_group_id: null, updated_count: 1 }),
        );
      }
      if (url.includes(endpoints.notifications.list)) {
        expect(url).toContain("recipient_employee_id=42");
        const response: CollisionNotificationListResponse = {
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
    expect(
      within(list).getByText("Потенциальное пересечение в группе «Аналитика»"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Всего: 2 · непрочитанных: 2/)).toBeInTheDocument();

    const contractNote = screen.getByRole("note", { name: "Контракт workflow-уведомлений" });
    expect(contractNote).toHaveTextContent("GET /api/v1/notifications/feed");
    expect(contractNote).toHaveTextContent("recipient_account_id");
    expect(contractNote).toHaveTextContent("request_approved");
    expect(contractNote).toHaveTextContent("campaign_completed");

    // Фильтр «Непрочитанные»
    await userEvent.click(screen.getByRole("tab", { name: "Непрочитанные" }));
    expect(screen.getByText(/Всего: 2 · непрочитанных: 2/)).toBeInTheDocument();
    expect(
      within(list).getByText("Потенциальное пересечение в группе «Аналитика»"),
    ).toBeInTheDocument();

    // Отметить одно прочитанным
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

    // Отметить все прочитанными
    await userEvent.click(screen.getByRole("tab", { name: "Все" }));
    await userEvent.click(screen.getByRole("button", { name: "Отметить все прочитанными" }));
    expect(readAllPayloads).toEqual([{ recipient_employee_id: 42 }]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Отметить все прочитанными" })).toBeDisabled();
    });
    expect(screen.getByText(/Всего: 2 · непрочитанных: 0/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Непрочитанные" }));
    expect(await screen.findByText("Непрочитанных уведомлений нет")).toBeInTheDocument();
    expect(screen.getByText("Все уведомления прочитаны.")).toBeInTheDocument();

    // Клик по уведомлению ведёт по ссылке в Гант
    await userEvent.click(screen.getByRole("tab", { name: "Все" }));
    await userEvent.click(
      screen.getByRole("button", { name: /Потенциальное пересечение в группе «Аналитика»/ }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/my-schedule");
    });
  });

  it("показывает пустое состояние и ошибку загрузки с повтором", async () => {
    let shouldFail = true;
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes(endpoints.notifications.list)) {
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
          } satisfies CollisionNotificationListResponse),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderPage();
    expect(await screen.findByText("Сервис уведомлений недоступен")).toBeInTheDocument();

    shouldFail = false;
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Новых уведомлений нет")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Когда появятся уведомления о коллизиях или событиях кампании, они отобразятся здесь.",
      ),
    ).toBeInTheDocument();
  });

  it("скрывает массовую отметку для технического администратора без employeeId", async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes(endpoints.notifications.list)) {
        return Promise.resolve(
          jsonResponse({
            items: [makeNotification({ id: 201, recipient_employee_id: 99 })],
            total: 1,
            unread_count: 1,
            limit: 50,
            offset: 0,
          } satisfies CollisionNotificationListResponse),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderPage(makeUser({ employeeId: null, systemRole: "admin", name: "admin@company.ru" }));

    expect(await screen.findByRole("list", { name: "Список уведомлений" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Отметить все прочитанными" }),
    ).not.toBeInTheDocument();
  });
});

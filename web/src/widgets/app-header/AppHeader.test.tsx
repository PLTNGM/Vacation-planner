import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthUser } from "@/app/providers/auth-context";
import { endpoints } from "@/shared/api/endpoints";
import type {
  CalendarResponse,
  WorkflowNotificationListResponse,
  WorkflowNotificationResponse,
} from "@/shared/api/types";
import { renderWithProviders } from "@/testing/renderWithProviders";

import { AppHeader } from "./AppHeader";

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
    id: "col:1",
    source: "collision",
    entity_id: 1,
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
    systemRole: "admin",
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

describe("AppHeader", () => {
  const currentYear = new Date().getFullYear();
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает динамический заголовок кабинета в зависимости от systemRole", () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        years: [],
        days: [],
        items: [],
        total: 0,
        unread_count: 0,
        limit: 20,
        offset: 0,
      }),
    );

    const managerView = renderWithProviders(<AppHeader />, {
      user: makeUser({ systemRole: "manager" }),
      initialEntries: ["/dashboard"],
    });
    expect(screen.getByText("Кабинет руководителя")).toBeInTheDocument();
    managerView.unmount();

    renderWithProviders(<AppHeader />, {
      user: makeUser({ systemRole: "employee" }),
      initialEntries: ["/dashboard"],
    });
    expect(screen.getByText("Кабинет сотрудника")).toBeInTheDocument();
  });

  it("позволяет переключать год из выпадающего списка годов календаря", async () => {
    const calendarPayload: CalendarResponse = {
      years: [
        {
          year: currentYear - 1,
          xml_date: null,
          lang: "ru",
          country: "ru",
          imported_at: "2025-01-01T00:00:00Z",
          last_import_created: null,
          last_import_updated: null,
          last_import_deleted: null,
          last_import_skipped_manual: null,
        },
        {
          year: currentYear,
          xml_date: null,
          lang: "ru",
          country: "ru",
          imported_at: "2026-01-01T00:00:00Z",
          last_import_created: null,
          last_import_updated: null,
          last_import_deleted: null,
          last_import_skipped_manual: null,
        },
      ],
      days: [],
    };

    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes(endpoints.calendar.list)) {
        return Promise.resolve(jsonResponse(calendarPayload));
      }
      if (url.includes(endpoints.campaigns.current)) {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      if (url.includes(endpoints.campaigns.list)) {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      return Promise.resolve(
        jsonResponse({ items: [], total: 0, unread_count: 0, limit: 20, offset: 0 }),
      );
    });

    renderWithProviders(<AppHeader />, {
      user: makeUser(),
      initialEntries: ["/dashboard"],
    });

    const yearButton = screen.getByRole("button", { name: new RegExp(`Год.*${currentYear}`) });
    await userEvent.click(yearButton);

    await waitFor(() => {
      expect(
        screen.getByRole("menuitemradio", { name: String(currentYear - 1) }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("menuitemradio", { name: String(currentYear + 1) }),
    ).not.toBeInTheDocument();
    const yearItems = screen
      .getAllByRole("menuitemradio")
      .map((item) => Number(item.textContent?.trim()));
    expect(yearItems).toEqual([currentYear, currentYear - 1]);

    await userEvent.click(screen.getByRole("menuitemradio", { name: String(currentYear - 1) }));

    expect(
      screen.getByRole("button", { name: new RegExp(`Год.*${currentYear - 1}`) }),
    ).toBeInTheDocument();
  });

  it("отображает единую ленту /notifications/feed, отмечает отдельное уведомление прочитанным и вызывает feed/read-all", async () => {
    let items: WorkflowNotificationResponse[] = [
      makeFeedItem({ id: "col:101", entity_id: 101, is_read: false }),
      makeFeedItem({
        id: "wf:101",
        source: "workflow",
        entity_id: 101,
        type: "request_submitted",
        title: "Новая заявка на отпуск",
        text: "Потенциальное пересечение в группе «Аналитика»",
        link: "/admin/approvals?request_id=5",
        is_read: false,
      }),
    ];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes(endpoints.calendar.list)) {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.includes(endpoints.campaigns.current)) {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      if (url.includes(endpoints.campaigns.list)) {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      if (url.includes(endpoints.notifications.feedRead("col:101")) && init?.method === "POST") {
        items = items.map((item) => (item.id === "col:101" ? { ...item, is_read: true } : item));
        return Promise.resolve(jsonResponse(items[0]));
      }
      if (url.includes(endpoints.notifications.feedReadAll) && init?.method === "POST") {
        items = items.map((item) => ({ ...item, is_read: true }));
        return Promise.resolve(
          jsonResponse({ updated_count: 1, collision_updated_count: 0, workflow_updated_count: 1 }),
        );
      }
      if (url.includes(endpoints.notifications.feed)) {
        expect(url).not.toContain("recipient_employee_id=");
        expect(url).not.toContain("recipient_account_id=");
        const listRes: WorkflowNotificationListResponse = {
          items,
          total: items.length,
          unread_count: items.filter((item) => !item.is_read).length,
          limit: 20,
          offset: 0,
        };
        return Promise.resolve(jsonResponse(listRes));
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderWithProviders(<AppHeader />, {
      user: makeUser({ employeeId: 42 }),
      initialEntries: ["/dashboard"],
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления, 2 новых" })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Уведомления, 2 новых" }));

    expect(
      screen.getByText("Пересечение отпусков в группе «Платформа» по роли «Разработчик»"),
    ).toBeInTheDocument();

    const readAllButton = screen.getByRole("button", { name: "Прочитать все" });
    expect(readAllButton).toBeEnabled();

    await userEvent.click(
      screen.getByRole("button", {
        name: /Пересечение отпусков в группе «Платформа» по роли «Разработчик»/,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления, 1 новых" })).toBeInTheDocument();
    });

    // После перехода по уведомлению панель закрылась — открываем заново
    await userEvent.click(screen.getByRole("button", { name: "Уведомления, 1 новых" }));
    await userEvent.click(screen.getByRole("button", { name: "Прочитать все" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления" })).toBeInTheDocument();
    });
  });

  it("показывает кнопку «Прочитать все» и отмечает ленту для технического администратора (employeeId === null)", async () => {
    let items: WorkflowNotificationResponse[] = [
      makeFeedItem({
        id: "wf:201",
        source: "workflow",
        entity_id: 201,
        type: "campaign_completed",
        title: "Кампания завершена",
        text: "Кампания 2027 завершена",
        link: "/admin/campaigns",
        is_read: false,
      }),
    ];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes(endpoints.calendar.list)) {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.includes(endpoints.campaigns.current)) {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      if (url.includes(endpoints.campaigns.list)) {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      if (url.includes(endpoints.notifications.feedReadAll) && init?.method === "POST") {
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
            limit: 20,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderWithProviders(<AppHeader />, {
      user: makeUser({ employeeId: null, systemRole: "admin", name: "admin@company.ru" }),
      initialEntries: ["/dashboard"],
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления, 1 новых" })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Уведомления, 1 новых" }));
    const readAllButton = screen.getByRole("button", { name: "Прочитать все" });
    expect(readAllButton).toBeEnabled();
    await userEvent.click(readAllButton);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления" })).toBeInTheDocument();
    });
  });

  it("фильтрует уведомления в колокольчике, ведёт по ссылке и открывает центр уведомлений", async () => {
    let items: WorkflowNotificationResponse[] = [
      makeFeedItem({
        id: "col:301",
        entity_id: 301,
        is_read: true,
        text: "Прочитанное уведомление",
      }),
      makeFeedItem({
        id: "col:302",
        entity_id: 302,
        is_read: false,
        title: "Аналитика · Аналитик",
        link: "/admin/graphics?group_id=7",
        text: "Непрочитанное уведомление о коллизии",
      }),
    ];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes(endpoints.calendar.list)) {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.includes(endpoints.campaigns.current)) {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      if (url.includes(endpoints.campaigns.list)) {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      if (url.includes(endpoints.notifications.feedRead("col:302")) && init?.method === "POST") {
        items = items.map((item) => (item.id === "col:302" ? { ...item, is_read: true } : item));
        return Promise.resolve(jsonResponse(items[1]));
      }
      if (url.includes(endpoints.notifications.feed)) {
        return Promise.resolve(
          jsonResponse({
            items,
            total: items.length,
            unread_count: items.filter((item) => !item.is_read).length,
            limit: 20,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    renderWithProviders(
      <>
        <AppHeader />
        <LocationProbe />
      </>,
      { user: makeUser({ employeeId: 42 }), initialEntries: ["/dashboard"] },
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления, 1 новых" })).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole("button", { name: "Уведомления, 1 новых" }));

    expect(screen.getByText("Прочитанное уведомление")).toBeInTheDocument();
    expect(screen.getByText("Непрочитанное уведомление о коллизии")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Непрочитанные" }));
    expect(screen.queryByText("Прочитанное уведомление")).not.toBeInTheDocument();
    expect(screen.getByText("Непрочитанное уведомление о коллизии")).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: /Непрочитанное уведомление о коллизии/ }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/admin/graphics?group_id=7");
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления" })).toBeInTheDocument();
    });

    // Переход в центр уведомлений из колокольчика
    await userEvent.click(screen.getByRole("button", { name: "Уведомления" }));
    await userEvent.click(screen.getByRole("link", { name: "Открыть центр уведомлений" }));
    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent("/notifications");
    });
  });

  it("запрашивает подтверждение перед выходом из профиля", async () => {
    fetchMock.mockImplementation((input) => {
      const url = String(input);
      if (url.includes(endpoints.calendar.list)) {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.includes(endpoints.campaigns.current)) {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      if (url.includes(endpoints.campaigns.list)) {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      return Promise.resolve(
        jsonResponse({ items: [], total: 0, unread_count: 0, limit: 20, offset: 0 }),
      );
    });
    const signOut = vi.fn(async () => {});

    renderWithProviders(<AppHeader />, {
      user: makeUser(),
      initialEntries: ["/dashboard"],
      authOverrides: { signOut },
    });

    await userEvent.click(screen.getByRole("button", { name: "Выйти" }));
    const dialog = screen.getByRole("dialog", { name: "Выйти из профиля?" });
    expect(
      within(dialog).getByText(
        "Вы уверены, что хотите выйти? Для продолжения работы потребуется снова войти в систему.",
      ),
    ).toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Остаться" }));
    expect(screen.queryByRole("dialog", { name: "Выйти из профиля?" })).not.toBeInTheDocument();
    expect(signOut).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Выйти" }));
    const reopened = screen.getByRole("dialog", { name: "Выйти из профиля?" });
    await userEvent.click(within(reopened).getByRole("button", { name: "Выйти" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

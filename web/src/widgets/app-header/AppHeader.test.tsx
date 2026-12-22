import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthUser } from "@/app/providers/auth-context";
import { endpoints } from "@/shared/api/endpoints";
import type {
  CalendarResponse,
  CollisionNotificationListResponse,
  CollisionNotificationResponse,
} from "@/shared/api/types";
import { renderWithProviders } from "@/testing/renderWithProviders";

import { AppHeader } from "./AppHeader";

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
    id: 1,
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
        { year: currentYear - 1, xml_date: null, lang: "ru", country: "ru", imported_at: "2025-01-01T00:00:00Z" },
        { year: currentYear, xml_date: null, lang: "ru", country: "ru", imported_at: "2026-01-01T00:00:00Z" },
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
      expect(screen.getByRole("menuitemradio", { name: String(currentYear - 1) })).toBeInTheDocument();
    });
    expect(screen.getByRole("menuitemradio", { name: String(currentYear + 1) })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("menuitemradio", { name: String(currentYear + 1) }));

    expect(
      screen.getByRole("button", { name: new RegExp(`Год.*${currentYear + 1}`) }),
    ).toBeInTheDocument();
  });

  it("отображает уведомления из API, отмечает отдельное уведомление прочитанным и вызывает read-all при employeeId != null", async () => {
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
      if (url.includes(endpoints.notifications.read(101)) && init?.method === "POST") {
        items = items.map((item) => (item.id === 101 ? { ...item, is_read: true } : item));
        return Promise.resolve(jsonResponse(items[0]));
      }
      if (url.includes(endpoints.notifications.readAll) && init?.method === "POST") {
        expect(JSON.parse(String(init.body))).toEqual({ recipient_employee_id: 42 });
        items = items.map((item) => ({ ...item, is_read: true }));
        return Promise.resolve(
          jsonResponse({ recipient_employee_id: 42, control_group_id: null, updated_count: 1 }),
        );
      }
      if (url.includes(endpoints.notifications.list)) {
        expect(url).toContain("recipient_employee_id=42");
        const unreadCount = items.filter((item) => !item.is_read).length;
        const listRes: CollisionNotificationListResponse = {
          items,
          total: items.length,
          unread_count: unreadCount,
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

  it("скрывает кнопку «Прочитать все» для технического администратора (employeeId === null)", async () => {
    let items: CollisionNotificationResponse[] = [
      makeNotification({ id: 201, recipient_employee_id: 99, is_read: false }),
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
      if (url.includes(endpoints.notifications.read(201)) && init?.method === "POST") {
        items = items.map((item) => (item.id === 201 ? { ...item, is_read: true } : item));
        return Promise.resolve(jsonResponse(items[0]));
      }
      if (url.includes(endpoints.notifications.list)) {
        expect(url).not.toContain("recipient_employee_id=");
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

    expect(screen.queryByRole("button", { name: "Прочитать все" })).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", {
        name: /Пересечение отпусков в группе «Платформа» по роли «Разработчик»/,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Уведомления" })).toBeInTheDocument();
    });
  });

  it("фильтрует уведомления в колокольчике, ведёт по ссылке и открывает центр уведомлений", async () => {
    let items: CollisionNotificationResponse[] = [
      makeNotification({
        id: 301,
        is_read: true,
        control_group_name: "Платформа",
        message: "Прочитанное уведомление",
      }),
      makeNotification({
        id: 302,
        is_read: false,
        control_group_name: "Аналитика",
        role_name: "Аналитик",
        control_group_id: 7,
        message: "Непрочитанное уведомление о коллизии",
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
      if (url.includes(endpoints.notifications.read(302)) && init?.method === "POST") {
        items = items.map((item) => (item.id === 302 ? { ...item, is_read: true } : item));
        return Promise.resolve(jsonResponse(items[1]));
      }
      if (url.includes(endpoints.notifications.list)) {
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
});

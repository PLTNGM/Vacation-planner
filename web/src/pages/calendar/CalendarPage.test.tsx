import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import type { CalendarDayResponse, CalendarResponse } from "@/shared/api/types";

import { CalendarPage } from "./CalendarPage";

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

function makeDay(
  dayDate: string,
  dayType: CalendarDayResponse["day_type"],
  title?: string,
  note?: string,
): CalendarDayResponse {
  return {
    day_date: dayDate,
    day_type: dayType,
    title: title ?? null,
    transferred_from: null,
    source: "manual",
    note: note ?? null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

function makeCalendarDays(): CalendarDayResponse[] {
  return [
    makeDay("2026-01-01", "holiday", "Новый год"),
    makeDay("2026-01-02", "day_off", undefined, "Перенос выходного"),
    makeDay("2026-02-23", "holiday", "День защитника Отечества"),
    makeDay("2026-03-08", "holiday", "Международный женский день"),
    makeDay("2026-05-01", "holiday", "Праздник Весны и Труда"),
    makeDay("2026-05-09", "holiday", "День Победы"),
    makeDay("2026-06-12", "holiday", "День России"),
    makeDay("2026-11-04", "holiday", "День народного единства"),
  ];
}

function makeCalendarResponse(
  year = 2026,
  days?: CalendarDayResponse[],
): CalendarResponse {
  const base = makeCalendarResponseBase(year);
  return days ? { ...base, days } : base;
}

function makeCalendarResponseBase(year = 2026): CalendarResponse {
  return {
    years:
      year === 2026
        ? [
            {
              year: 2026,
              xml_date: "2026-11-12",
              lang: "ru",
              country: "RU",
              imported_at: "2026-11-12T14:32:00Z",
              last_import_created: 5,
              last_import_updated: 3,
              last_import_deleted: 1,
              last_import_skipped_manual: 8,
            },
          ]
        : [],
    days: year === 2026 ? makeCalendarDays() : [],
  };
}

function renderCalendarPage(user: AuthUser = makeAdminUser()) {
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
        <YearProvider defaultYear={2026}>
          <ToastProvider>
            <CalendarPage />
          </ToastProvider>
        </YearProvider>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
}

function createFetchMock(options?: { days?: CalendarDayResponse[] }) {
  const state = {
    days: options?.days ? [...options.days] : makeCalendarDays(),
  };
  const requests: Array<{ method: string; url: string; body?: string }> = [];

  const fetchMock = vi.fn<typeof fetch>((input, init) => {
    const url = String(input);
    const pathname = new URL(url, "http://localhost").pathname;
    const method = init?.method ?? "GET";
    requests.push({
      method,
      url,
      body: typeof init?.body === "string" ? init.body : undefined,
    });

    if (pathname === "/api/v1/campaigns/current" && method === "GET") {
      return Promise.resolve(jsonResponse({ campaign: null }));
    }
    if (pathname === "/api/v1/campaigns" && method === "GET") {
      return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
    }

    if (url.includes("/calendar/import") && method === "POST") {
      return Promise.resolve(
        jsonResponse({
          year: 2026,
          xml_date: "2027-01-01",
          imported_at: "2027-01-01T10:00:00Z",
          overwrite_manual: false,
          created: 10,
          updated: 4,
          deleted: 1,
          skipped_manual: 2,
          skipped_manual_dates: ["2026-01-02", "2026-05-09"],
        }),
      );
    }
    if (url.includes("/calendar/days/") && method === "PATCH") {
      const date = url.split("/calendar/days/")[1]?.split("?")[0] ?? "";
      const body = JSON.parse(String(init?.body)) as Partial<CalendarDayResponse>;
      const updated: CalendarDayResponse = {
        ...makeDay(date, body.day_type ?? "shortened"),
        ...body,
        day_date: date,
        source: "manual",
      };
      state.days = [...state.days.filter((day) => day.day_date !== date), updated];
      return Promise.resolve(jsonResponse(updated));
    }
    if (url.includes("/calendar/days/") && method === "DELETE") {
      const date = url.split("/calendar/days/")[1]?.split("?")[0] ?? "";
      state.days = state.days.filter((day) => day.day_date !== date);
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (url.includes("/calendar/days") && method === "POST") {
      const body = JSON.parse(String(init?.body)) as {
        day_date: string;
        day_type: CalendarDayResponse["day_type"];
        title?: string | null;
      };
      const created: CalendarDayResponse = makeDay(
        body.day_date,
        body.day_type,
        body.day_type === "holiday" ? (body.title ?? undefined) : undefined,
      );
      state.days.push(created);
      return Promise.resolve(jsonResponse(created, 201));
    }
    if (url.includes("/calendar") && method === "GET") {
      const yearMatch = /year=(\d{4})/.exec(url);
      const year = yearMatch ? Number(yearMatch[1]) : 2026;
      return Promise.resolve(
        jsonResponse(
          makeCalendarResponse(year, year === 2026 ? state.days : undefined),
        ),
      );
    }
    throw new Error(`Unexpected request: ${method} ${url}`);
  });

  return { fetchMock, requests, state };
}

describe("CalendarPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("рендерит A6: заголовок, сводку, таблицу первых 6 дней и сетку 12 месяцев", async () => {
    const { fetchMock } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage();

    expect(
      screen.getByRole("heading", { name: "Производственный календарь 2026" }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    expect(screen.queryByRole("tab", { name: "Праздники" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Скачать XML/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Загрузить XML/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Все дни года" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Добавить исключение/ })).toBeInTheDocument();
    expect(
      screen.getByText("Выберите месяц, чтобы изменить дни-исключения"),
    ).toBeInTheDocument();
    const tableHeader = screen.getByText("Дата").parentElement;
    expect(tableHeader?.className).toContain("grid-cols-[minmax(0,");
    expect(tableHeader?.className).toContain("gap-x-4");
    expect(tableHeader?.className).not.toContain("166px");

    // На карточке только первые 6 строк из 8
    expect(screen.getByText("09.05.2026")).toBeInTheDocument();
    expect(screen.queryByText("04.11.2026")).not.toBeInTheDocument();

    // Все 12 месяцев
    for (const month of [
      "Январь",
      "Февраль",
      "Март",
      "Апрель",
      "Май",
      "Июнь",
      "Июль",
      "Август",
      "Сентябрь",
      "Октябрь",
      "Ноябрь",
      "Декабрь",
    ]) {
      expect(screen.getByRole("button", { name: new RegExp(`^${month} 2026:`) })).toBeInTheDocument();
    }

    // Панель импорта XML: статистика последнего импорта читается из meta года
    const importRegion = screen.getByRole("region", { name: "Загрузка XML" });
    expect(importRegion).toBeInTheDocument();
    expect(within(importRegion).getByText("Создано")).toBeInTheDocument();
    expect(within(importRegion).getByText("5")).toBeInTheDocument();
    expect(within(importRegion).getByText("3")).toBeInTheDocument();
    expect(within(importRegion).getByText("1")).toBeInTheDocument();
    expect(within(importRegion).getByText("8")).toBeInTheDocument();
    expect(within(importRegion).queryByText("Изменений не было")).not.toBeInTheDocument();
    expect(within(importRegion).queryByText("—")).not.toBeInTheDocument();
  });

  it("открывает модалку «Все дни года» со всеми 8 строками и переходит к дню месяца", async () => {
    const { fetchMock } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage();

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Все дни года" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Все дни года")).toBeInTheDocument();
    expect(within(dialog).getByText("04.11.2026")).toBeInTheDocument();
    expect(within(dialog).getByText("12.06.2026")).toBeInTheDocument();

    // Клик по строке открывает месяц и панель дня
    await userEvent.click(within(dialog).getByText("12.06.2026"));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "Июнь 2026" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("region", { name: "День 12 июня 2026" })).toBeInTheDocument();
  });

  it("открывает A7 по клику на месяц, сохраняет и удаляет исключение", async () => {
    const { fetchMock, requests } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage();

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /^Январь 2026:/ }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: "Январь 2026" })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Добавить исключение/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "День 1 января 2026" })).toBeInTheDocument();

    // «Добавить исключение» из шапки A7 тоже открывает модалку 5799
    await userEvent.click(screen.getByRole("button", { name: /Добавить исключение/ }));
    const addDialog = await screen.findByRole("dialog", { name: "Новое исключение" });
    expect(within(addDialog).getByLabelText("Дата")).toHaveValue("01.01.2026");
    await userEvent.click(within(addDialog).getByRole("button", { name: "Отмена" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Новое исключение" })).not.toBeInTheDocument();
    });

    // Выбираем будний день 15 января 2026 (четверг) — без исключения
    await userEvent.click(screen.getByRole("button", { name: "15 января 2026, Рабочий" }));
    await waitFor(() => {
      expect(screen.getByRole("region", { name: "День 15 января 2026" })).toBeInTheDocument();
    });

    // Тип «Рабочий» в будний день недопустим — показываем ошибку без запроса
    await userEvent.click(screen.getByRole("button", { name: "Рабочий", pressed: false }));
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/Рабочий день запрещён/i);
    });
    expect(
      requests.some((request) => request.method === "POST" && request.url.includes("/calendar/days")),
    ).toBe(false);

    // Сокращённый рабочий день — создаём исключение
    await userEvent.click(screen.getByRole("button", { name: "Сокращённый" }));
    await userEvent.type(
      screen.getByPlaceholderText("Перенос выходного дня с 31.12.2026"),
      "Предпраздничный день",
    );
    await userEvent.click(screen.getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      const post = requests.find(
        (request) => request.method === "POST" && request.url.includes("/calendar/days"),
      );
      expect(post).toBeTruthy();
      expect(JSON.parse(post?.body ?? "{}")).toMatchObject({
        day_date: "2026-01-15",
        day_type: "shortened",
        note: "Предпраздничный день",
      });
    });

    await waitFor(() => {
      expect(screen.getByText("Исключение добавлено")).toBeInTheDocument();
    });

    // Удаляем исключение с подтверждением
    const deleteButton = await screen.findByRole("button", { name: /Удалить исключение/ });
    await userEvent.click(deleteButton);
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Удалить" }));

    await waitFor(() => {
      expect(
        requests.some(
          (request) =>
            request.method === "DELETE" &&
            request.url.includes("/calendar/days/2026-01-15"),
        ),
      ).toBe(true);
    });
  });

  it("импортирует XML из карточки и показывает итоги импорта", async () => {
    const { fetchMock, requests } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage();

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    const fileInput = screen.getByLabelText("Файл XML");
    const importButton = screen.getByRole("button", { name: "Импортировать" });
    expect(importButton).toBeDisabled();

    // Кнопка «Загрузить XML» в шапке открывает диалог выбора файла
    const fileClickSpy = vi.spyOn(HTMLInputElement.prototype, "click");
    await userEvent.click(screen.getByRole("button", { name: /Загрузить XML/ }));
    expect(fileClickSpy).toHaveBeenCalledTimes(1);
    fileClickSpy.mockRestore();

    await userEvent.click(importButton);
    expect(screen.queryByText("Сначала выберите XML-файл")).not.toBeInTheDocument();

    const file = new File(["<calendar/>"], "calendar.xml", { type: "text/xml" });
    await userEvent.upload(fileInput, file);

    await waitFor(() => {
      expect(screen.getByText("calendar.xml")).toBeInTheDocument();
    });
    expect(importButton).toBeEnabled();

    await userEvent.click(importButton);

    await waitFor(() => {
      expect(screen.getByText("Календарь импортирован")).toBeInTheDocument();
    });
    expect(
      requests.some(
        (request) =>
          request.method === "POST" &&
          request.url.includes("/calendar/import") &&
          request.url.includes("expected_year=2026"),
      ),
    ).toBe(true);
    expect(screen.getByText("Пропущено ручных правок")).toBeInTheDocument();
    expect(screen.getByText("Показать правки")).toBeInTheDocument();
    const importRegionAfter = screen.getByRole("region", { name: "Загрузка XML" });
    expect(within(importRegionAfter).getByText("10")).toBeInTheDocument();
    expect(within(importRegionAfter).getByText("4")).toBeInTheDocument();
  });

  it("по кнопке «Добавить исключение» открывает модалку 5799 с маской даты и четырьмя типами", async () => {
    const { fetchMock, requests } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage();

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: /Добавить исключение/ }));
    const dialog = await screen.findByRole("dialog", { name: "Новое исключение" });

    // Все четыре типа дня из сценария A7
    for (const label of ["Праздник", "Выходной", "Сокращённый", "Рабочий"]) {
      expect(within(dialog).getByRole("button", { name: label })).toBeInTheDocument();
    }

    // Название праздника вводится напрямую, без отдельного справочника
    const holidayInput = within(dialog).getByRole("textbox", { name: "Праздник" });
    await userEvent.type(holidayInput, "День Победы");
    expect(holidayInput).toHaveValue("День Победы");

    // Маска даты: точки после дня и месяца, максимум 10 символов
    const dateInput = within(dialog).getByLabelText("Дата");
    await userEvent.clear(dateInput);
    await userEvent.type(dateInput, "2210202615");
    expect(dateInput).toHaveValue("22.10.2026");

    const transferredInput = within(dialog).getByLabelText("Дата переноса");
    await userEvent.type(transferredInput, "05112026");
    expect(transferredInput).toHaveValue("05.11.2026");

    // «Рабочий» в будний день (22.10.2026 — четверг) запрещён
    await userEvent.click(within(dialog).getByRole("button", { name: "Рабочий" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    await waitFor(() => {
      expect(within(dialog).getByRole("alert")).toHaveTextContent(
        /Рабочий день запрещён для понедельника–пятницы/,
      );
    });
    expect(
      requests.some((request) => request.method === "POST" && request.url.includes("/calendar/days")),
    ).toBe(false);

    await userEvent.click(within(dialog).getByRole("button", { name: "Сокращённый" }));
    await userEvent.type(
      within(dialog).getByLabelText("Комментарий"),
      "Сокращённый день",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => {
      expect(screen.getByText("Исключение добавлено")).toBeInTheDocument();
    });
    const post = requests.find(
      (request) => request.method === "POST" && request.url.includes("/calendar/days"),
    );
    expect(post).toBeTruthy();
    expect(JSON.parse(post?.body ?? "{}")).toMatchObject({
      day_date: "2026-10-22",
      day_type: "shortened",
      transferred_from: "2026-11-05",
      note: "Сокращённый день",
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Новое исключение" })).not.toBeInTheDocument();
    });
  });

  it("март и другие месяцы с 6 строками имеют те же 42 ячейки 132×101 и не ломают карточку", async () => {
    const { fetchMock } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage();

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    for (const monthName of ["Январь", "Март", "Август", "Ноябрь"]) {
      await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${monthName} 2026:`) }));
      await waitFor(() => {
        expect(
          screen.getByRole("heading", { level: 1, name: `${monthName} 2026` }),
        ).toBeInTheDocument();
      });

      const monthSection = screen.getByRole("region", {
        name: `Календарь месяца ${monthName} 2026`,
      });
      expect(monthSection.className).toContain("h-full");
      expect(monthSection.className).toContain("min-h-0");
      const dayButtons = within(monthSection)
        .getAllByRole("button")
        .filter((button) => button.hasAttribute("aria-pressed"));
      expect(dayButtons).toHaveLength(42);
      for (const button of dayButtons) {
        expect(button.className).toContain("h-full");
      }
      for (const legend of ["Рабочий", "Выходной", "Праздник", "Сокращённый"]) {
        expect(within(monthSection).getAllByText(legend).length).toBeGreaterThan(0);
      }

      await userEvent.click(within(monthSection).getByRole("button", { name: "Все месяцы" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /^Январь 2026:/ })).toBeInTheDocument();
      });
    }
  });

  it("для не-администратора скрывает редактирование календаря", async () => {
    const { fetchMock } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage(makeAdminUser({ systemRole: "employee", name: "Сотрудник" }));

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /Загрузить XML/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Загрузка XML" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Добавить исключение/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Скачать XML/ })).toBeInTheDocument();
    expect(
      screen.getByText("Выберите месяц, чтобы посмотреть календарь"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Выберите месяц, чтобы изменить дни-исключения"),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^Январь 2026:/ }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 1, name: "Январь 2026" })).toBeInTheDocument();
    });

    expect(screen.queryByRole("button", { name: /Добавить исключение/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Сохранить" })).not.toBeInTheDocument();
    expect(screen.getByText(/Только просмотр/)).toBeInTheDocument();
    const monthSection = screen.getByRole("region", {
      name: "Календарь месяца Январь 2026",
    });
    expect(monthSection.className).not.toContain("max-w-[1010px]");
  });

  it("для не-администратора годовая карточка занимает всю доступную ширину", async () => {
    const { fetchMock } = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    renderCalendarPage(makeAdminUser({ systemRole: "manager", name: "Руководитель" }));

    await waitFor(() => {
      expect(screen.getByText("01.01.2026")).toBeInTheDocument();
    });

    const card = screen.getByRole("region", { name: "Производственный календарь 2026" });
    expect(card.className).not.toContain("max-w-[1010px]");
    expect(screen.queryByRole("tab", { name: "Праздники" })).not.toBeInTheDocument();
  });
});

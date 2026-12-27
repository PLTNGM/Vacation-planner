import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { YearProvider } from "@/app/providers/YearProvider";

import { AdminDashboardPage } from "./AdminDashboardPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function YearSwitcherHarness() {
  const { selectedYear, setSelectedYear } = useSelectedYear();
  return (
    <div>
      <span data-testid="selected-year">{selectedYear}</span>
      <button type="button" onClick={() => setSelectedYear(2027)}>
        Переключить на 2027
      </button>
    </div>
  );
}

function renderDashboard(defaultYear = 2026) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={["/admin"]}>
      <QueryClientProvider client={client}>
        <YearProvider defaultYear={defaultYear} enabled={false}>
          <ToastProvider>
            <YearSwitcherHarness />
            <Routes>
              <Route path="/admin" element={<AdminDashboardPage />} />
              <Route path="/admin/reports" element={<div>Отчёты и выгрузка</div>} />
            </Routes>
          </ToastProvider>
        </YearProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const sampleEmployees = [
  {
    id: 1,
    last_name: "Кузнецова",
    first_name: "Анна",
    middle_name: "Ивановна",
    full_name: "Кузнецова Анна Ивановна",
    email: "kuznetsova@company.ru",
    tab_number: "00101",
    department: "Финансы",
    position: "Ведущий аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    last_name: "Соколов",
    first_name: "Дмитрий",
    middle_name: null,
    full_name: "Соколов Дмитрий",
    email: "sokolov@company.ru",
    tab_number: "00102",
    department: "ИТ",
    position: "Системный аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 3,
    last_name: "Морозова",
    first_name: "Елена",
    middle_name: null,
    full_name: "Морозова Елена",
    email: "morozova@company.ru",
    tab_number: "00103",
    department: "HR",
    position: "HR-специалист",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 4,
    last_name: "Волков",
    first_name: "Павел",
    middle_name: null,
    full_name: "Волков Павел",
    email: "volkov@company.ru",
    tab_number: "00104",
    department: "Разработка",
    position: "Разработчик",
    annual_vacation_days: 31,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const sampleGroups = [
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
    id: 11,
    name: "Финансовый учёт",
    description: null,
    is_active: true,
    active_members_count: 2,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

function makeRequest(input: {
  id: number;
  employee_id: number;
  employee_full_name: string;
  planning_year: number;
  start_date: string;
  end_date: string;
  status: string;
  days: number;
  reviewer_id?: number | null;
  reviewer_full_name?: string | null;
  reviewed_at?: string | null;
  decision_comment?: string | null;
  created_at: string;
  updated_at: string;
}) {
  return {
    id: input.id,
    employee_id: input.employee_id,
    employee_full_name: input.employee_full_name,
    planning_year: input.planning_year,
    status: input.status,
    periods: [
      {
        id: input.id * 10,
        start_date: input.start_date,
        end_date: input.end_date,
        calendar_days: input.days,
        vacation_days: input.days,
        excluded_holidays: 0,
        unverified_years: [],
        needs_revision: false,
        revision_note: null,
        sort_order: 0,
      },
    ],
    total_calendar_days: input.days,
    total_vacation_days: input.days,
    total_excluded_holidays: 0,
    unverified_years: [],
    comment: null,
    submitted_at: input.created_at,
    reviewer_id: input.reviewer_id ?? null,
    reviewer_full_name: input.reviewer_full_name ?? null,
    reviewed_at: input.reviewed_at ?? null,
    decision_comment: input.decision_comment ?? null,
    created_at: input.created_at,
    updated_at: input.updated_at,
  };
}

const requests2026 = [
  makeRequest({
    id: 101,
    employee_id: 1,
    employee_full_name: "Кузнецова Анна Ивановна",
    planning_year: 2026,
    start_date: "2026-06-01",
    end_date: "2026-06-14",
    status: "approved",
    days: 14,
    reviewer_id: 99,
    reviewer_full_name: "Админ",
    reviewed_at: "2026-02-01T10:00:00Z",
    created_at: "2026-01-15T10:00:00Z",
    updated_at: "2026-02-01T10:00:00Z",
  }),
  makeRequest({
    id: 102,
    employee_id: 1,
    employee_full_name: "Кузнецова Анна Ивановна",
    planning_year: 2026,
    start_date: "2026-09-01",
    end_date: "2026-09-07",
    status: "approved",
    days: 7,
    reviewer_id: 99,
    reviewer_full_name: "Админ",
    reviewed_at: "2026-02-02T10:00:00Z",
    created_at: "2026-01-16T10:00:00Z",
    updated_at: "2026-02-02T10:00:00Z",
  }),
  makeRequest({
    id: 103,
    employee_id: 2,
    employee_full_name: "Соколов Дмитрий",
    planning_year: 2026,
    start_date: "2026-07-06",
    end_date: "2026-07-19",
    status: "pending",
    days: 14,
    created_at: "2026-01-20T10:00:00Z",
    updated_at: "2026-01-20T10:00:00Z",
  }),
  makeRequest({
    id: 104,
    employee_id: 3,
    employee_full_name: "Морозова Елена",
    planning_year: 2026,
    start_date: "2026-08-03",
    end_date: "2026-08-16",
    status: "rejected",
    days: 14,
    reviewer_id: 99,
    reviewer_full_name: "Админ",
    reviewed_at: "2026-02-05T10:00:00Z",
    decision_comment: "Пересечение",
    created_at: "2026-01-25T10:00:00Z",
    updated_at: "2026-02-05T10:00:00Z",
  }),
  makeRequest({
    id: 105,
    employee_id: 4,
    employee_full_name: "Волков Павел",
    planning_year: 2026,
    start_date: "2026-10-05",
    end_date: "2026-10-14",
    status: "cancelled",
    days: 10,
    created_at: "2026-01-26T10:00:00Z",
    updated_at: "2026-02-06T10:00:00Z",
  }),
];

const requests2027 = [
  makeRequest({
    id: 201,
    employee_id: 4,
    employee_full_name: "Волков Павел",
    planning_year: 2027,
    start_date: "2027-05-10",
    end_date: "2027-05-23",
    status: "pending",
    days: 14,
    created_at: "2026-10-01T10:00:00Z",
    updated_at: "2026-10-01T10:00:00Z",
  }),
];

const requests2025 = [
  makeRequest({
    id: 301,
    employee_id: 1,
    employee_full_name: "Кузнецова Анна Ивановна",
    planning_year: 2025,
    start_date: "2025-07-01",
    end_date: "2025-07-14",
    status: "approved",
    days: 14,
    reviewer_id: 99,
    reviewer_full_name: "Админ",
    reviewed_at: "2025-02-01T10:00:00Z",
    created_at: "2025-01-15T10:00:00Z",
    updated_at: "2025-02-01T10:00:00Z",
  }),
];

const sampleCampaigns = [
  {
    id: 12,
    year: 2026,
    status: "active" as const,
    intake_start_date: "2025-10-05",
    intake_end_date: "2025-10-25",
    approval_start_date: "2025-11-01",
    approval_end_date: "2025-11-20",
    min_continuous_days: 14,
    max_periods: 3,
    responsible_account_id: 1,
    responsible_display_name: "Админ",
    active_employees_total: 4,
    active_groups_total: 2,
    filled_employees_count: 2,
    progress_percent: 42.6,
    published_at: "2025-09-20T10:00:00Z",
    completed_at: null,
    created_at: "2025-09-01T10:00:00Z",
    updated_at: "2025-09-20T10:00:00Z",
  },
  {
    id: 11,
    year: 2025,
    status: "done" as const,
    intake_start_date: "2024-10-01",
    intake_end_date: "2024-10-20",
    approval_start_date: "2024-11-02",
    approval_end_date: "2024-11-18",
    min_continuous_days: 14,
    max_periods: 3,
    responsible_account_id: 1,
    responsible_display_name: "Админ",
    active_employees_total: 4,
    active_groups_total: 2,
    filled_employees_count: 4,
    progress_percent: 100,
    published_at: "2024-09-20T10:00:00Z",
    completed_at: "2024-11-25T10:00:00Z",
    created_at: "2024-09-01T10:00:00Z",
    updated_at: "2024-11-25T10:00:00Z",
  },
];

describe("AdminDashboardPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает реальные агрегаты за выбранный год, считает KPI, отображает CampaignsSideCard на реальных данных и перезапрашивает заявки при смене года", async () => {
    const requestedUrls: string[] = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      requestedUrls.push(`${url.pathname}${url.search}`);

      if (url.pathname === "/api/v1/campaigns/12/reminders" && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            campaign_id: 12,
            reminded_count: 2,
            skipped_count: 0,
            last_reminder_at: "2026-12-27T10:00:00Z",
            next_reminder_at: "2099-01-01T00:00:00Z",
          }),
        );
      }

      if (url.pathname === "/api/v1/employees") {
        expect(url.searchParams.get("status")).toBe("active");
        expect(url.searchParams.get("limit")).toBe("200");
        return Promise.resolve(
          jsonResponse({ items: sampleEmployees, total: 4, limit: 200, offset: 0 }),
        );
      }

      if (url.pathname === "/api/v1/control-groups") {
        expect(url.searchParams.get("status")).toBe("active");
        expect(url.searchParams.get("limit")).toBe("200");
        return Promise.resolve(
          jsonResponse({ items: sampleGroups, total: 2, limit: 200, offset: 0 }),
        );
      }

      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: sampleCampaigns,
            total: sampleCampaigns.length,
            limit: 200,
            offset: 0,
          }),
        );
      }

      if (url.pathname === "/api/v1/vacation-requests") {
        const dateFrom = url.searchParams.get("date_from");
        const dateTo = url.searchParams.get("date_to");
        expect(url.searchParams.get("limit")).toBe("200");

        if (dateFrom === "2025-01-01" && dateTo === "2025-12-31") {
          return Promise.resolve(
            jsonResponse({
              items: requests2025,
              total: requests2025.length,
              limit: 200,
              offset: 0,
            }),
          );
        }
        if (dateFrom === "2026-01-01" && dateTo === "2026-12-31") {
          return Promise.resolve(
            jsonResponse({
              items: requests2026,
              total: requests2026.length,
              limit: 200,
              offset: 0,
            }),
          );
        }
        if (dateFrom === "2027-01-01" && dateTo === "2027-12-31") {
          return Promise.resolve(
            jsonResponse({
              items: requests2027,
              total: requests2027.length,
              limit: 200,
              offset: 0,
            }),
          );
        }
      }

      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderDashboard(2026);

    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    // Подзаголовок шапки и карточка кампаний опираются на реальные данные из /api/v1/campaigns
    expect(
      screen.getByText(
        "Кампания 2026 · приём пожеланий 05.10.2025 – 25.10.2025 · согласование 01.11.2025 – 20.11.2025",
      ),
    ).toBeInTheDocument();
    // Диаграмма Ганта вынесена в отдельный раздел «Графики отпусков»
    expect(screen.queryByRole("tab", { name: "Диаграмма" })).not.toBeInTheDocument();

    const campaignsCard = screen.getByRole("region", { name: "Кампании" });
    expect(within(campaignsCard).getByText("Текущая кампания")).toBeInTheDocument();
    expect(within(campaignsCard).getByText("Сроки кампании")).toBeInTheDocument();
    expect(
      within(campaignsCard).getByRole("button", { name: /2026.*Активна.*50%/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      within(campaignsCard).getByRole("button", { name: /2025.*Завершена.*100%/ }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(within(campaignsCard).getByText("05.10.2025 – 25.10.2025")).toBeInTheDocument();
    expect(within(campaignsCard).getByText("01.11.2025 – 20.11.2025")).toBeInTheDocument();
    expect(within(campaignsCard).getAllByText("50%")).toHaveLength(2);
    expect(within(campaignsCard).queryByText("43%")).not.toBeInTheDocument();

    const remindButton = within(campaignsCard).getByRole("button", {
      name: /Напомнить 2 сотрудникам/,
    });
    expect(remindButton).toBeInTheDocument();
    await userEvent.click(remindButton);
    const remindDialog = await screen.findByRole("dialog", {
      name: "Отправить напоминания?",
    });
    expect(remindDialog).toHaveTextContent(
      "Напоминание получат 2 сотрудника без активной заявки на 2026 год",
    );
    await userEvent.click(
      within(remindDialog).getByRole("button", { name: "Отправить напоминание" }),
    );
    await waitFor(() => {
      expect(screen.getByText("Напоминания отправлены")).toBeInTheDocument();
    });
    expect(
      requestedUrls.some((url) => url.includes("/api/v1/campaigns/12/reminders")),
    ).toBe(true);
    await waitFor(() => {
      expect(within(campaignsCard).getByText(/Повторить можно через/)).toBeInTheDocument();
    });
    expect(remindButton).toBeDisabled();

    // Проверка KPI-плиток за 2026 год
    const kpiSection = screen.getByRole("region", { name: "Сводные показатели" });

    const activeEmployeesTile = within(kpiSection).getByText("Активные сотрудники").closest("div");
    expect(activeEmployeesTile).toHaveTextContent("4");

    const groupsTile = within(kpiSection).getByText("Контрольные группы").closest("div");
    expect(groupsTile).toHaveTextContent("2");

    const pendingTile = within(kpiSection).getByText("На согласовании").closest("div");
    expect(pendingTile).toHaveTextContent("1");
    expect(pendingTile).toHaveTextContent("1 заявка");

    const approvedTile = within(kpiSection).getByText("Согласовано").closest("div");
    expect(approvedTile).toHaveTextContent("1");
    expect(approvedTile).toHaveTextContent("2 заявки");

    const withoutRequestsTile = within(kpiSection).getByText("Без заявок").closest("div");
    expect(withoutRequestsTile).toHaveTextContent("2");

    // Смена года на 2027 вызывает новый запрос /vacation-requests?date_from=2027-01-01&date_to=2027-12-31
    await userEvent.click(screen.getByRole("button", { name: "Переключить на 2027" }));

    await waitFor(() => {
      expect(
        requestedUrls.some((item) =>
          item.includes("/api/v1/vacation-requests?date_from=2027-01-01&date_to=2027-12-31"),
        ),
      ).toBe(true);
    });

    await waitFor(() => {
      const updatedApprovedTile = within(kpiSection).getByText("Согласовано").closest("div");
      expect(updatedApprovedTile).toHaveTextContent("0");
    });

    const updatedWithoutTile = within(kpiSection).getByText("Без заявок").closest("div");
    expect(updatedWithoutTile).toHaveTextContent("3");
  });

  it("фильтрует таблицу мониторинга по поиску, подразделению и чипам статусов с учётом дней отпуска", async () => {
    const employeesWithNullDept = [
      ...sampleEmployees,
      {
        id: 5,
        last_name: "Новиков",
        first_name: "Игорь",
        middle_name: null,
        full_name: "Новиков Игорь",
        email: "novikov@company.ru",
        tab_number: null,
        department: null,
        position: null,
        annual_vacation_days: 28,
        is_active: true,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ];

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({ items: employeesWithNullDept, total: 5, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/departments") {
        return Promise.resolve(
          jsonResponse([
            {
              id: 1,
              name: "HR",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 2,
              name: "ИТ",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 3,
              name: "Разработка",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 4,
              name: "Финансы",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ]),
        );
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: sampleGroups, total: 2, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: sampleCampaigns,
            total: sampleCampaigns.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({ items: requests2026, total: requests2026.length, limit: 200, offset: 0 }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderDashboard(2026);

    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    // Дни отпуска: Кузнецова (14+7=21/28), Соколов (14/28), Морозова (0/28, rejected), Волков (0/31, cancelled игнорируется)
    const list = screen.getByRole("list");
    expect(within(list).getByText("Кузнецова Анна Ивановна").closest("li")).toHaveTextContent(
      "21/28 дн.",
    );
    expect(within(list).getByText("Соколов Дмитрий").closest("li")).toHaveTextContent("14/28 дн.");
    expect(within(list).getByText("Морозова Елена").closest("li")).toHaveTextContent("0/28 дн.");
    expect(within(list).getByText("Волков Павел").closest("li")).toHaveTextContent("0/31 дн.");

    // Динамический список подразделений без null/пустых значений
    const departmentSelect = screen.getByLabelText("Подразделение");
    await waitFor(() => {
      const options = within(departmentSelect)
        .getAllByRole("option")
        .map((opt) => opt.textContent);
      expect(options).toEqual(["Все подразделения", "ИТ", "Разработка", "Финансы", "HR"]);
    });

    // Фильтрация по чипам статусов и проверка счётчиков
    const chipApproved = screen.getByRole("button", { name: /Согласовано/ });
    expect(chipApproved).toHaveTextContent("1");
    await userEvent.click(chipApproved);
    expect(within(list).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    expect(within(list).queryByText("Соколов Дмитрий")).not.toBeInTheDocument();

    const chipRejected = screen.getByRole("button", { name: /Отклонено/ });
    expect(chipRejected).toHaveTextContent("1");
    await userEvent.click(chipRejected);
    expect(within(list).getByText("Морозова Елена")).toBeInTheDocument();
    expect(within(list).queryByText("Кузнецова Анна Ивановна")).not.toBeInTheDocument();

    const chipEmpty = screen.getByRole("button", { name: /Без заявок/ });
    expect(chipEmpty).toHaveTextContent("2");
    await userEvent.click(chipEmpty);
    expect(within(list).getByText("Волков Павел")).toBeInTheDocument();
    expect(within(list).getByText("Новиков Игорь")).toBeInTheDocument();

    const chipAll = screen.getByRole("button", { name: /Все/ });
    expect(chipAll).toHaveTextContent("5");
    await userEvent.click(chipAll);

    // Фильтр по подразделению
    await userEvent.selectOptions(departmentSelect, "ИТ");
    expect(within(list).getByText("Соколов Дмитрий")).toBeInTheDocument();
    expect(within(list).queryByText("Кузнецова Анна Ивановна")).not.toBeInTheDocument();

    await userEvent.selectOptions(departmentSelect, "all");

    // Поиск по email
    const searchInput = screen.getByPlaceholderText("Поиск сотрудника");
    await userEvent.type(searchInput, "kuznetsova@");
    expect(within(list).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    expect(within(list).queryByText("Соколов Дмитрий")).not.toBeInTheDocument();
  });

  it("показывает скелетон загрузки, обрабатывает ошибку API с повтором и переходит в отчёты по Excel", async () => {
    let shouldFail = true;

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (shouldFail) {
        return Promise.resolve(jsonResponse({ detail: "Сбой базы данных" }, 500));
      }
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({ items: sampleEmployees, total: 4, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/departments") {
        return Promise.resolve(
          jsonResponse([
            {
              id: 1,
              name: "HR",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 2,
              name: "ИТ",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 3,
              name: "Разработка",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 4,
              name: "Финансы",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ]),
        );
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: sampleGroups, total: 2, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: sampleCampaigns,
            total: sampleCampaigns.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({ items: requests2026, total: requests2026.length, limit: 200, offset: 0 }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderDashboard(2026);

    expect(screen.getByLabelText("Загрузка мониторинга сотрудников")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Не удалось загрузить данные мониторинга")).toBeInTheDocument();
    });
    expect(screen.getByText("Сбой базы данных")).toBeInTheDocument();

    shouldFail = false;
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));

    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Excel" }));
    await waitFor(() => {
      expect(screen.getByText("Отчёты и выгрузка")).toBeInTheDocument();
    });
  });

  it("догружает все страницы при total > 200 и согласованно считает «Без заявок»", async () => {
    const manyEmployees = Array.from({ length: 205 }, (_, idx) => ({
      id: idx + 1,
      last_name: `Сотрудник${idx + 1}`,
      first_name: "Тест",
      middle_name: null,
      full_name: `Сотрудник${idx + 1} Тест`,
      email: `emp${idx + 1}@company.ru`,
      tab_number: null,
      department: "ИТ",
      position: "Инженер",
      annual_vacation_days: 28,
      is_active: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    }));

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        const offset = Number(url.searchParams.get("offset") ?? "0");
        const limit = Number(url.searchParams.get("limit") ?? "200");
        return Promise.resolve(
          jsonResponse({
            items: manyEmployees.slice(offset, offset + limit),
            total: manyEmployees.length,
            limit,
            offset,
          }),
        );
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: sampleGroups, total: 2, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: sampleCampaigns,
            total: sampleCampaigns.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({
            items: [
              {
                ...requests2026[0],
                employee_id: 205,
                employee_full_name: "Сотрудник205 Тест",
                status: "approved",
              },
            ],
            total: 1,
            limit: 200,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderDashboard(2026);

    const kpiSection = screen.getByRole("region", { name: "Сводные показатели" });
    await waitFor(() => {
      const approvedTile = within(kpiSection).getByText("Согласовано").closest("div");
      expect(approvedTile).toHaveTextContent("1");
    });

    const activeTile = within(kpiSection).getByText("Активные сотрудники").closest("div");
    expect(activeTile).toHaveTextContent("205");
    const withoutTile = within(kpiSection).getByText("Без заявок").closest("div");
    expect(withoutTile).toHaveTextContent("204");
  });

  it("переключает selectedYear по клику на кампанию в CampaignsSideCard и показывает заглушку при отсутствии кампании на год", async () => {
    const requestedYears: string[] = [];

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({ items: sampleEmployees, total: 4, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/departments") {
        return Promise.resolve(
          jsonResponse([
            {
              id: 1,
              name: "HR",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 2,
              name: "ИТ",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 3,
              name: "Разработка",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 4,
              name: "Финансы",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ]),
        );
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: sampleGroups, total: 2, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: sampleCampaigns,
            total: sampleCampaigns.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        const dateFrom = url.searchParams.get("date_from") ?? "";
        requestedYears.push(dateFrom.slice(0, 4));
        if (dateFrom === "2025-01-01") {
          return Promise.resolve(
            jsonResponse({
              items: requests2025,
              total: requests2025.length,
              limit: 200,
              offset: 0,
            }),
          );
        }
        if (dateFrom === "2027-01-01") {
          return Promise.resolve(
            jsonResponse({
              items: requests2027,
              total: requests2027.length,
              limit: 200,
              offset: 0,
            }),
          );
        }
        return Promise.resolve(
          jsonResponse({ items: requests2026, total: requests2026.length, limit: 200, offset: 0 }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderDashboard(2026);

    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    // Переключение на год без кампании (2027)
    await userEvent.click(screen.getByRole("button", { name: "Переключить на 2027" }));

    const campaignsCard = screen.getByRole("region", { name: "Кампании" });
    await waitFor(() => {
      expect(
        within(campaignsCard).getByText("Кампания на 2027 год не создана"),
      ).toBeInTheDocument();
    });
    expect(within(campaignsCard).getAllByText("—")).toHaveLength(2);
    expect(screen.getAllByText("Кампания на 2027 год не создана")).toHaveLength(2);
    expect(within(campaignsCard).queryByText("Текущая кампания")).not.toBeInTheDocument();
    expect(
      within(campaignsCard).queryByRole("button", { name: /Напомнить/ }),
    ).not.toBeInTheDocument();

    // Клик по кампании 2025 в CampaignsSideCard переключает selectedYear на 2025
    await userEvent.click(
      within(campaignsCard).getByRole("button", { name: /2025.*Завершена.*100%/ }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("selected-year")).toHaveTextContent("2025");
    });
    await waitFor(() => {
      expect(requestedYears).toContain("2025");
    });

    expect(
      within(campaignsCard).getByRole("button", { name: /2025.*Завершена.*25%/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(within(campaignsCard).getByText("01.10.2024 – 20.10.2024")).toBeInTheDocument();
    expect(within(campaignsCard).getByText("02.11.2024 – 18.11.2024")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Кампания 2025 · приём пожеланий 01.10.2024 – 20.10.2024 · согласование 02.11.2024 – 18.11.2024",
      ),
    ).toBeInTheDocument();
  });
});

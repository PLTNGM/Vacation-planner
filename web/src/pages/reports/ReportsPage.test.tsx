import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import { YearProvider } from "@/app/providers/YearProvider";
import type {
  ControlGroupListItemResponse,
  EmployeeResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

import { ExportPreviewPage } from "./ExportPreviewPage";
import { ReportsPage } from "./ReportsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeManager(): AuthUser {
  return {
    id: 2,
    employeeId: 2,
    name: "Ярослав Вотинов",
    email: "manager@vacation.ru",
    systemRole: "manager",
  };
}

const employees: EmployeeResponse[] = [
  {
    id: 1,
    last_name: "Кузнецова",
    first_name: "Анна",
    middle_name: "Ивановна",
    full_name: "Кузнецова Анна Ивановна",
    email: "kuznetsova@vacation.ru",
    tab_number: "004217",
    department: "Финансы",
    position: "Ведущий аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 2,
    last_name: "Петров",
    first_name: "Иван",
    middle_name: "Алексеевич",
    full_name: "Петров Иван Алексеевич",
    email: "petrov@vacation.ru",
    tab_number: "004218",
    department: "ИТ",
    position: "Системный аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: 3,
    last_name: "Соколов",
    first_name: "Дмитрий",
    middle_name: "Олегович",
    full_name: "Соколов Дмитрий Олегович",
    email: "sokolov@vacation.ru",
    tab_number: "004219",
    department: "ИТ",
    position: "Программист",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const groups: ControlGroupListItemResponse[] = [
  {
    id: 10,
    name: "Платёжный контур",
    description: null,
    is_active: true,
    active_members_count: 2,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

function makeRequest(
  id: number,
  employeeId: number,
  employeeName: string,
  startDate: string,
  endDate: string,
  status: VacationRequestResponse["status"],
  comment?: string,
): VacationRequestResponse {
  return {
    id,
    employee_id: employeeId,
    employee_full_name: employeeName,
    planning_year: Number(startDate.slice(0, 4)),
    status,
    periods: [
      {
        id: id * 10,
        start_date: startDate,
        end_date: endDate,
        calendar_days: 28,
        vacation_days: 26,
        excluded_holidays: 2,
        unverified_years: [],
        needs_revision: false,
        revision_note: null,
        sort_order: 0,
      },
    ],
    total_calendar_days: 28,
    total_vacation_days: 26,
    total_excluded_holidays: 2,
    unverified_years: [],
    comment: comment ?? null,
    submitted_at: "2026-11-01T10:00:00Z",
    reviewer_id: status === "pending" ? null : 2,
    reviewer_full_name: status === "pending" ? null : "Ярослав Вотинов",
    reviewed_at: status === "pending" ? null : "2026-12-01T10:00:00Z",
    decision_comment: null,
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  };
}

const requests: VacationRequestResponse[] = [
  makeRequest(1, 1, "Кузнецова Анна Ивановна", "2026-06-01", "2026-06-28", "approved"),
  makeRequest(2, 3, "Соколов Дмитрий Олегович", "2026-05-03", "2026-05-30", "approved", "перенесён"),
  makeRequest(3, 2, "Петров Иван Алексеевич", "2026-07-12", "2026-08-08", "pending"),
  makeRequest(4, 1, "Кузнецова Анна Ивановна", "2027-03-01", "2027-03-14", "approved"),
];

const controlGroupDetail = {
  ...groups[0],
  members: [
    {
      employee_id: 1,
      last_name: "Кузнецова",
      first_name: "Анна",
      middle_name: "Ивановна",
      full_name: "Кузнецова Анна Ивановна",
      is_active: true,
      roles: [{ id: 1, name: "Аналитик", color: "#6B768F" }],
    },
    {
      employee_id: 3,
      last_name: "Соколов",
      first_name: "Дмитрий",
      middle_name: "Олегович",
      full_name: "Соколов Дмитрий Олегович",
      is_active: true,
      roles: [{ id: 2, name: "Программист", color: "#2D6BFF" }],
    },
  ],
  role_summary: [],
};

function renderReports(initialEntry = "/admin/reports") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider
        value={{ user: makeManager(), isLoading: false, signIn: vi.fn(), registerByInvite: vi.fn(), signOut: vi.fn() }}
      >
        <QueryClientProvider client={client}>
          <YearProvider defaultYear={2026} enabled={false}>
            <ToastProvider>
              <Routes>
                <Route path="/admin/reports" element={<ReportsPage />} />
                <Route path="/admin/reports/export/preview" element={<ExportPreviewPage />} />
              </Routes>
            </ToastProvider>
          </YearProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("ReportsPage / ExportPreviewPage (A10)", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const exportRequests: string[] = [];
  const formatCheckRequests: string[] = [];
  const journalPostRequests: string[] = [];
  let serverJournalItems: Record<string, unknown>[] = [];
  let employeesData: EmployeeResponse[] = employees;
  let requestsData: VacationRequestResponse[] = requests;
  let journalHandler:
    | ((url: URL, init?: RequestInit) => Promise<Response> | Response)
    | null = null;
  let formatCheckHandler:
    | ((url: URL, init?: RequestInit) => Promise<Response> | Response)
    | null = null;

  function makeFormatCheckResponse(overrides?: Record<string, unknown>) {
    return {
      columns_count: 14,
      sheets: ["График отпусков", "Сводка"],
      rows_count: 2,
      issues_count: 0,
      is_ok: true,
      issues: [],
      checks: [
        {
          id: "structure",
          label: "Структура и заголовки",
          status: "ok",
          detail: "Лист «График отпусков»: 14 колонок в порядке шаблона · лист «Сводка»",
        },
        {
          id: "hr",
          label: "Кадровые поля",
          status: "ok",
          detail: "Табельный номер, подразделение и должность заполнены у всех строк",
        },
        {
          id: "periods",
          label: "Периоды и дни",
          status: "ok",
          detail: "Даты в формате ДД.ММ.ГГГГ, дни — целые числа",
        },
        {
          id: "statuses",
          label: "Статусы и вид отпуска",
          status: "ok",
          detail: "Вид отпуска «Ежегодный оплачиваемый» · статусы переводятся в подписи 1С",
        },
      ],
      ...overrides,
    };
  }

  function makeServerJournalEntry(overrides?: Record<string, unknown>) {
    return {
      id: 501,
      created_at: "2026-12-01T12:30:00Z",
      user_account_id: 2,
      user_name: "Ярослав Вотинов",
      year: 2026,
      department: "ИТ",
      control_group_id: 10,
      control_group_name: "Платёжный контур",
      status_filter: "approved",
      template: "1С: ЗУП 3.1",
      file_name: "server-schedule-2026.xlsx",
      file_size: 2048,
      download_url: "/api/v1/reports/vacation-schedule.xlsx?year=2026&control_group_id=10&department=%D0%98%D0%A2&status=approved",
      ...overrides,
    };
  }

  beforeEach(() => {
    exportRequests.length = 0;
    formatCheckRequests.length = 0;
    journalPostRequests.length = 0;
    serverJournalItems = [];
    employeesData = employees;
    requestsData = requests;
    journalHandler = null;
    formatCheckHandler = null;
    window.localStorage.clear();
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:vacation-schedule"),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({
            items: employeesData,
            total: employeesData.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/departments") {
        return Promise.resolve(
          jsonResponse([
            {
              id: 1,
              name: "ИТ",
              parent_id: null,
              is_active: true,
              employees_count: 1,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
            {
              id: 2,
              name: "Финансы",
              parent_id: null,
              is_active: true,
              employees_count: 2,
              children_count: 0,
              created_at: "2026-01-01T00:00:00Z",
              updated_at: "2026-01-01T00:00:00Z",
            },
          ]),
        );
      }
      if (url.pathname === "/api/v1/control-groups/10") {
        return Promise.resolve(jsonResponse(controlGroupDetail));
      }
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({
            items: requestsData,
            total: requestsData.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      if (url.pathname === "/api/v1/reports/vacation-schedule/format-check") {
        formatCheckRequests.push(url.search);
        if (formatCheckHandler) {
          return Promise.resolve(formatCheckHandler(url, init));
        }
        return Promise.resolve(jsonResponse(makeFormatCheckResponse()));
      }
      if (url.pathname === "/api/v1/reports/vacation-schedule.xlsx") {
        exportRequests.push(url.search);
        const yearParam = Number(url.searchParams.get("year") ?? "2026");
        const deptParam = url.searchParams.get("department");
        const groupParam = url.searchParams.get("control_group_id");
        const statuses = url.searchParams.getAll("status");
        const template = url.searchParams.get("template");
        const templateLabel =
          template === "t-7" ? "Унифицированная форма № Т-7" : "1С: ЗУП 3.1";
        const fileName =
          template === "t-7"
            ? `vacation-schedule-t7-${yearParam}.xlsx`
            : `vacation-schedule-${yearParam}.xlsx`;
        serverJournalItems = [
          makeServerJournalEntry({
            id: 700 + exportRequests.length,
            created_at: "2026-12-02T09:00:00Z",
            year: yearParam,
            department: deptParam,
            control_group_id: groupParam ? Number(groupParam) : null,
            control_group_name: groupParam ? "Платёжный контур" : null,
            status_filter:
              statuses.length === 2 && statuses.includes("approved") && statuses.includes("pending")
                ? "approved_pending"
                : statuses.join(",") || "approved",
            template: templateLabel,
            file_name: fileName,
            file_size: 10,
            download_url: `${url.pathname}${url.search}`,
          }),
          ...serverJournalItems,
        ];
        const blob = new Blob(["xlsx-bytes"], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        return Promise.resolve(
          new Response(blob, {
            status: 200,
            headers: {
              "Content-Type":
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              "Content-Disposition": `attachment; filename="${fileName}"`,
            },
          }),
        );
      }
      if (url.pathname === "/api/v1/reports/export-journal") {
        const method = init?.method ?? "GET";
        if (method !== "GET") {
          journalPostRequests.push(`${method} ${url.pathname}`);
          return Promise.resolve(jsonResponse({ detail: "Method Not Allowed" }, 405));
        }
        if (journalHandler) {
          return Promise.resolve(journalHandler(url, init));
        }
        return Promise.resolve(
          jsonResponse({
            items: serverJournalItems,
            total: serverJournalItems.length,
            limit: 50,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает параметры, предупреждение о несогласованных заявках и предпросмотр списка", async () => {
    renderReports();

    expect(screen.getByRole("heading", { name: "Отчёты и выгрузка" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    expect(screen.getByText("Соколов Дмитрий Олегович")).toBeInTheDocument();
    const warning = screen.getByRole("status");
    expect(warning).toHaveTextContent("1 заявка ещё не согласована");
    expect(warning).toHaveTextContent("в файл попадут только согласованные периоды");

    await userEvent.click(within(warning).getByRole("button", { name: "Показать" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Несогласованные заявки")).toBeInTheDocument();
    expect(within(dialog).getByText("Петров Иван Алексеевич")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Понятно" }));

    const countBox = screen.getByText("К выгрузке").closest("div");
    expect(countBox).toHaveTextContent("2 строки");
  });

  it("переходит к предпросмотру 1С: ЗУП 3.1, формирует Excel и сохраняет запись в журнале", async () => {
    renderReports();
    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Предпросмотр" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Предпросмотр выгрузки" }),
      ).toBeInTheDocument();
    });

    const previewTable = await screen.findByRole("region", {
      name: "График отпусков 1С: ЗУП 3.1",
    });
    await waitFor(() => {
      expect(within(previewTable).getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });
    expect(within(previewTable).getByText("Соколов Дмитрий Олегович")).toBeInTheDocument();
    expect(within(previewTable).getByText("Контрольные группы (роли)")).toBeInTheDocument();
    expect(within(previewTable).getAllByText("Ежегодный оплачиваемый")).toHaveLength(2);
    expect(within(previewTable).getByText("Платёжный контур (Аналитик)")).toBeInTheDocument();
    expect(within(previewTable).getAllByText("Согласована")).toHaveLength(2);
    expect(screen.getByText("1 заявка ещё не согласована")).toBeInTheDocument();
    const formatCheck = await screen.findByRole("region", {
      name: "Сверка формата 1С: ЗУП 3.1",
    });
    await waitFor(() => {
      expect(formatCheck).toHaveTextContent("Формат соответствует шаблону");
    });
    expect(formatCheck).toHaveTextContent("14 колонок");
    expect(formatCheck).toHaveTextContent("Табельный номер, подразделение и должность заполнены");
    expect(formatCheckRequests).toHaveLength(1);
    expect(formatCheckRequests[0]).toContain("year=2026");
    expect(formatCheckRequests[0]).toContain("status=approved");
    expect(formatCheckRequests[0]).toContain("template=1c-zup-3.1");
    const paramsCard = screen.getByRole("region", { name: "Параметры выгрузки" });
    expect(paramsCard).toHaveTextContent("1С: ЗУП 3.1");
    expect(paramsCard).toHaveTextContent("Плоский график и лист «Сводка»");

    await userEvent.click(screen.getByRole("button", { name: "Сформировать Excel" }));

    await waitFor(() => {
      expect(screen.getByText("Excel сформирован")).toBeInTheDocument();
    });
    expect(exportRequests).toHaveLength(1);
    expect(exportRequests[0]).toContain("year=2026");
    expect(exportRequests[0]).toContain("status=approved");
    expect(exportRequests[0]).toContain("template=1c-zup-3.1");
    expect(journalPostRequests).toEqual([]);
    expect(window.localStorage.getItem("vacation-planner:reports:export-journal")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Назад к параметрам" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Отчёты и выгрузка" })).toBeInTheDocument();
    });
    const lastCard = screen.getByRole("region", { name: "Последняя выгрузка" });
    await waitFor(() => {
      expect(lastCard).toHaveTextContent("vacation-schedule-2026.xlsx");
    });
    expect(lastCard).toHaveTextContent("Ярослав Вотинов");
    expect(lastCard).toHaveTextContent("Серверный журнал");

    await userEvent.click(within(lastCard).getByRole("button", { name: "Журнал выгрузок" }));
    const journalDialog = await screen.findByRole("dialog");
    expect(within(journalDialog).getByText("Журнал выгрузок")).toBeInTheDocument();
    expect(within(journalDialog).getByText(/vacation-schedule-2026.xlsx/)).toBeInTheDocument();
  });

  it("показывает сводку «согласовано / не согласовано» и серверный журнал выгрузок (R6)", async () => {
    journalHandler = (url, init) => {
      if ((init?.method ?? "GET") === "GET") {
        return jsonResponse({
          items: [makeServerJournalEntry()],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      throw new Error(`Unexpected journal request: ${url.pathname}`);
    };

    renderReports();
    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    const subtitle = screen.getByText(/Excel для 1С · 2026/);
    expect(subtitle).toBeInTheDocument();
    const summary = screen.getByRole("region", { name: "Сводка выгрузки" });
    expect(summary).toHaveTextContent("Согласовано: 2");
    expect(summary).toHaveTextContent("Не согласовано: 1");
    expect(summary).toHaveTextContent("Попадёт в Excel: 2");

    await waitFor(() => {
      const lastCard = screen.getByRole("region", { name: "Последняя выгрузка" });
      expect(lastCard).toHaveTextContent("server-schedule-2026.xlsx");
      expect(lastCard).toHaveTextContent("Серверный журнал");
    });

    await userEvent.click(screen.getByRole("button", { name: "Журнал выгрузок" }));
    const dialog = await screen.findByRole("dialog", { name: "Журнал выгрузок" });
    expect(dialog).toHaveTextContent("Серверный журнал сформированных Excel-файлов");
    expect(within(dialog).getByText("server-schedule-2026.xlsx")).toBeInTheDocument();
    expect(within(dialog).getByText("Сервер")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Серверный журнал ещё не подключён/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/POST \/api\/v1\/reports\/export-journal/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Локально/)).not.toBeInTheDocument();
  });

  it("показывает загрузку и пустое состояние серверного журнала (R6)", async () => {
    const journalDeferred: { resolve?: (response: Response) => void } = {};
    journalHandler = () =>
      new Promise<Response>((resolve) => {
        journalDeferred.resolve = resolve;
      });

    renderReports();
    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Журнал выгрузок" }));
    const loadingDialog = await screen.findByRole("dialog", { name: "Журнал выгрузок" });
    expect(
      within(loadingDialog).getByLabelText("Загрузка журнала выгрузок"),
    ).toBeInTheDocument();

    journalDeferred.resolve?.(
      jsonResponse({ items: [], total: 0, limit: 50, offset: 0 }),
    );
    await waitFor(() => {
      expect(within(loadingDialog).getByText("Журнал пока пуст")).toBeInTheDocument();
    });
    expect(
      within(loadingDialog).getByText("Сформируйте Excel-файл, и запись появится здесь."),
    ).toBeInTheDocument();
    const closeButtons = within(loadingDialog).getAllByRole("button", { name: "Закрыть" });
    await userEvent.click(closeButtons[closeButtons.length - 1] as HTMLElement);
  });

  it("показывает ошибку серверного журнала и повторяет загрузку (R6)", async () => {
    let shouldFail = true;
    journalHandler = (url, init) => {
      if ((init?.method ?? "GET") === "GET") {
        if (shouldFail) {
          return jsonResponse({ detail: "Сервис журнала временно недоступен" }, 500);
        }
        return jsonResponse({
          items: [makeServerJournalEntry({ file_name: "retry-schedule-2026.xlsx" })],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      throw new Error(`Unexpected journal request: ${url.pathname}`);
    };

    renderReports();
    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Журнал выгрузок" }));
    const dialog = await screen.findByRole("dialog", { name: "Журнал выгрузок" });
    expect(dialog).toHaveTextContent("Не удалось загрузить журнал выгрузок");
    expect(dialog).toHaveTextContent("Сервис журнала временно недоступен");

    shouldFail = false;
    await userEvent.click(within(dialog).getByRole("button", { name: "Повторить" }));
    await waitFor(() => {
      expect(within(dialog).getByText("retry-schedule-2026.xlsx")).toBeInTheDocument();
    });
    expect(within(dialog).queryByText("Не удалось загрузить журнал выгрузок")).not.toBeInTheDocument();
  });

  it("обновляет серверный журнал после формирования Excel без POST и localStorage (R6)", async () => {
    renderReports();
    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("button", { name: "Сформировать Excel" }));
    await waitFor(() => {
      expect(screen.getByText("Excel сформирован")).toBeInTheDocument();
    });
    expect(journalPostRequests).toEqual([]);
    expect(window.localStorage.getItem("vacation-planner:reports:export-journal")).toBeNull();

    await waitFor(() => {
      const lastCard = screen.getByRole("region", { name: "Последняя выгрузка" });
      expect(lastCard).toHaveTextContent("Серверный журнал");
      expect(lastCard).toHaveTextContent("vacation-schedule-2026.xlsx");
    });

    await userEvent.click(screen.getByRole("button", { name: "Журнал выгрузок" }));
    const dialog = await screen.findByRole("dialog", { name: "Журнал выгрузок" });
    await waitFor(() => {
      expect(within(dialog).getByText("vacation-schedule-2026.xlsx")).toBeInTheDocument();
    });
  });

  it("позволяет выбрать печатную форму Т-7 и передаёт шаблон в API, имя файла и журнал (#119)", async () => {
    renderReports();
    await waitFor(() => {
      expect(screen.getByText("Кузнецова Анна Ивановна")).toBeInTheDocument();
    });

    const templateSelect = screen.getByRole("combobox", {
      name: "Шаблон выгрузки",
    });
    expect(
      within(templateSelect).getByRole("option", { name: "1С: ЗУП 3.1" }),
    ).toBeInTheDocument();
    expect(
      within(templateSelect).getByRole("option", {
        name: "Унифицированная форма № Т-7",
      }),
    ).toBeInTheDocument();

    await userEvent.selectOptions(templateSelect, "t-7");
    await userEvent.click(screen.getByRole("button", { name: "Предпросмотр" }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Предпросмотр выгрузки" }),
      ).toBeInTheDocument();
    });
    const paramsCard = screen.getByRole("region", { name: "Параметры выгрузки" });
    expect(paramsCard).toHaveTextContent("Унифицированная форма № Т-7");
    expect(paramsCard).toHaveTextContent("Печатная форма «График отпусков»");
    const t7Table = await screen.findByRole("region", { name: "График отпусков" });
    await waitFor(() => {
      expect(within(t7Table).getByText("Кузнецова А.И.")).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("region", { name: "Сверка формата 1С: ЗУП 3.1" }),
    ).not.toBeInTheDocument();
    expect(formatCheckRequests).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Сформировать Excel" }));
    await waitFor(() => {
      expect(screen.getByText("Excel сформирован")).toBeInTheDocument();
    });
    expect(exportRequests).toHaveLength(1);
    expect(exportRequests[0]).toContain("template=t-7");

    await userEvent.click(screen.getByRole("button", { name: "Назад к параметрам" }));
    const lastCard = await screen.findByRole("region", {
      name: "Последняя выгрузка",
    });
    await waitFor(() => {
      expect(lastCard).toHaveTextContent("vacation-schedule-t7-2026.xlsx");
    });

    await userEvent.click(within(lastCard).getByRole("button", { name: "Скачать" }));
    await waitFor(() => {
      expect(exportRequests).toHaveLength(2);
    });
    // Повторное скачивание из журнала (там шаблон хранится подписью) также шлёт код t-7.
    expect(exportRequests[1]).toContain("template=t-7");

    await userEvent.click(within(lastCard).getByRole("button", { name: "Журнал выгрузок" }));
    const journalDialog = await screen.findByRole("dialog", { name: "Журнал выгрузок" });
    expect(journalDialog).toHaveTextContent("Унифицированная форма № Т-7");
  });

  it("сверяет формат 1С: ЗУП 3.1 через серверный API, передаёт фильтры и показывает пропуски (#111, #120)", async () => {
    formatCheckHandler = () =>
      jsonResponse(
        makeFormatCheckResponse({
          rows_count: 3,
          issues_count: 2,
          is_ok: false,
          issues: [
            {
              row_key: "5-50",
              employee_name: "Иванов Пётр Сергеевич",
              field: "tab_number",
              field_label: "табельный номер",
            },
            {
              row_key: "5-50",
              employee_name: "Иванов Пётр Сергеевич",
              field: "position",
              field_label: "должность",
            },
          ],
          checks: [
            {
              id: "structure",
              label: "Структура и заголовки",
              status: "ok",
              detail: "Лист «График отпусков»: 14 колонок в порядке шаблона · лист «Сводка»",
            },
            {
              id: "hr",
              label: "Кадровые поля",
              status: "warning",
              detail: "Не заполнено: табельный номер — 1, должность — 1",
            },
            {
              id: "periods",
              label: "Периоды и дни",
              status: "ok",
              detail: "Даты в формате ДД.ММ.ГГГГ, дни — целые числа",
            },
            {
              id: "statuses",
              label: "Статусы и вид отпуска",
              status: "ok",
              detail: "Вид отпуска «Ежегодный оплачиваемый» · статусы переводятся в подписи 1С",
            },
          ],
        }),
      );

    renderReports(
      "/admin/reports/export/preview?year=2026&department=%D0%98%D0%A2&control_group_id=10&status=approved_pending&template=1c-zup-3.1",
    );

    const formatCheck = await screen.findByRole("region", {
      name: "Сверка формата 1С: ЗУП 3.1",
    });
    await waitFor(() => {
      expect(formatCheck).toHaveTextContent("Замечаний: 2");
    });
    expect(formatCheck).toHaveTextContent("строк к выгрузке: 3");
    expect(formatCheck).toHaveTextContent("Не заполнено: табельный номер — 1, должность — 1");
    expect(formatCheck).toHaveTextContent("Иванов Пётр Сергеевич — не заполнено: табельный номер, должность");
    expect(formatCheck).toHaveTextContent("Заполните кадровые поля в карточках сотрудников");

    expect(formatCheckRequests).toHaveLength(1);
    const params = new URLSearchParams(formatCheckRequests[0]);
    expect(params.get("year")).toBe("2026");
    expect(params.get("department")).toBe("ИТ");
    expect(params.get("control_group_id")).toBe("10");
    expect(params.getAll("status")).toEqual(["approved", "pending"]);
    expect(params.get("template")).toBe("1c-zup-3.1");
  });

  it("показывает loading и ошибку серверной сверки формата 1С с повтором запроса (#111, #120)", async () => {
    const deferred: { resolve?: (response: Response) => void } = {};
    let attempt = 0;
    formatCheckHandler = () => {
      attempt += 1;
      if (attempt === 1) {
        return new Promise<Response>((resolve) => {
          deferred.resolve = resolve;
        });
      }
      return jsonResponse(makeFormatCheckResponse({ rows_count: 2 }));
    };

    renderReports("/admin/reports/export/preview?year=2026&template=1c-zup-3.1");

    const formatCheck = await screen.findByRole("region", {
      name: "Сверка формата 1С: ЗУП 3.1",
    });
    expect(
      within(formatCheck).getByLabelText("Загрузка сверки формата 1С"),
    ).toBeInTheDocument();

    deferred.resolve?.(
      jsonResponse({ detail: "Сервис сверки временно недоступен" }, 500),
    );
    await waitFor(() => {
      expect(formatCheck).toHaveTextContent("Не удалось выполнить сверку формата 1С");
    });
    expect(formatCheck).toHaveTextContent("Сервис сверки временно недоступен");

    await userEvent.click(within(formatCheck).getByRole("button", { name: "Повторить" }));
    await waitFor(() => {
      expect(formatCheck).toHaveTextContent("Формат соответствует шаблону");
    });
    expect(formatCheckRequests).toHaveLength(2);
  });
});

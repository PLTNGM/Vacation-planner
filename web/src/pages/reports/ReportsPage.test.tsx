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
    start_date: startDate,
    end_date: endDate,
    status,
    calendar_days: 28,
    vacation_days: 26,
    excluded_holidays: 2,
    unverified_years: [],
    comment: comment ?? null,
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

  beforeEach(() => {
    exportRequests.length = 0;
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
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/employees") {
        return Promise.resolve(
          jsonResponse({ items: employees, total: employees.length, limit: 200, offset: 0 }),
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
      if (url.pathname === "/api/v1/control-groups") {
        return Promise.resolve(
          jsonResponse({ items: groups, total: groups.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/vacation-requests") {
        return Promise.resolve(
          jsonResponse({ items: requests, total: requests.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/reports/vacation-schedule.xlsx") {
        exportRequests.push(url.search);
        const blob = new Blob(["xlsx-bytes"], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });
        return Promise.resolve(
          new Response(blob, {
            status: 200,
            headers: {
              "Content-Type":
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              "Content-Disposition": 'attachment; filename="vacation-schedule-2026.xlsx"',
            },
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

  it("переходит к предпросмотру Т-7, формирует Excel и сохраняет запись в журнале", async () => {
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

    await waitFor(() => {
      expect(screen.getByText("Кузнецова А.И.")).toBeInTheDocument();
    });
    expect(screen.getByText("Соколов Д.О.")).toBeInTheDocument();
    expect(screen.getByText("1 заявка ещё не согласована")).toBeInTheDocument();
    const paramsCard = screen.getByRole("region", { name: "Параметры выгрузки" });
    expect(paramsCard).toHaveTextContent("1С: ЗУП 3.1");
    expect(paramsCard).toHaveTextContent("Унифицированная форма № Т-7");

    await userEvent.click(screen.getByRole("button", { name: "Сформировать Excel" }));

    await waitFor(() => {
      expect(screen.getByText("Excel сформирован")).toBeInTheDocument();
    });
    expect(exportRequests).toHaveLength(1);
    expect(exportRequests[0]).toContain("year=2026");
    expect(exportRequests[0]).toContain("status=approved");
    const journalRaw = window.localStorage.getItem("vacation-planner:reports:export-journal");
    expect(journalRaw).toContain("vacation-schedule-2026.xlsx");

    await userEvent.click(screen.getByRole("button", { name: "Назад к параметрам" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Отчёты и выгрузка" })).toBeInTheDocument();
    });
    const lastCard = screen.getByRole("region", { name: "Последняя выгрузка" });
    expect(lastCard).toHaveTextContent("vacation-schedule-2026.xlsx");
    expect(lastCard).toHaveTextContent("Ярослав Вотинов");

    await userEvent.click(within(lastCard).getByRole("button", { name: "Журнал выгрузок" }));
    const journalDialog = await screen.findByRole("dialog");
    expect(within(journalDialog).getByText("Журнал выгрузок")).toBeInTheDocument();
    expect(within(journalDialog).getByText(/vacation-schedule-2026.xlsx/)).toBeInTheDocument();
  });
});

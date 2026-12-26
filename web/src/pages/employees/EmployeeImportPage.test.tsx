import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@/app/providers/ToastProvider";
import type {
  EmployeeImportConfirmResponse,
  EmployeeImportDetailResponse,
  EmployeeImportPreviewResponse,
} from "@/shared/api/types";

import { EmployeeImportPage } from "./EmployeeImportPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const previewResponse: EmployeeImportPreviewResponse = {
  import_id: 42,
  status: "preview",
  file_name: "employees.xlsx",
  file_size: 1280,
  total_rows: 248,
  new_rows: 21,
  existing_rows: 218,
  error_rows: 9,
  mode_stats: {
    add: { create: 21, update: 0, unchanged: 0, skip_by_mode: 218, error: 9 },
    update: { create: 0, update: 200, unchanged: 18, skip_by_mode: 21, error: 9 },
    merge: { create: 21, update: 200, unchanged: 18, skip_by_mode: 0, error: 9 },
  },
  ignored_columns: ["Служебная колонка"],
  new_departments: ["Новый отдел"],
  new_positions: ["Новая должность"],
  errors: [
    {
      row: 12,
      full_name: "Иванов Пётр",
      tab_number: "004213",
      problem: "Дубль табельного номера",
    },
    {
      row: 27,
      full_name: "Смирнова Ольга",
      tab_number: null,
      problem: "E-mail уже используется",
    },
  ],
  errors_truncated: true,
  created_at: "2026-12-26T10:00:00Z",
  expires_at: "2026-12-27T10:00:00Z",
};

const confirmResponse: EmployeeImportConfirmResponse = {
  import_id: 42,
  status: "completed",
  mode: "merge",
  total_rows: 248,
  created: 21,
  updated: 200,
  unchanged: 18,
  skipped_by_mode: 0,
  error_rows: 9,
  created_departments: ["Новый отдел"],
  created_positions: ["Новая должность"],
  confirmed_at: "2026-12-26T10:05:00Z",
  protocol_url: "/api/v1/employees/import/42/protocol",
};

const completedDetail: EmployeeImportDetailResponse = {
  id: 42,
  status: "completed",
  mode: "merge",
  file_name: "employees.xlsx",
  file_size: 1280,
  total_rows: 248,
  created_count: 21,
  updated_count: 200,
  unchanged_count: 18,
  skipped_count: 0,
  error_count: 9,
  error_message: null,
  created_by_account_id: 1,
  created_by_name: "Администратор",
  confirmed_by_account_id: 1,
  confirmed_by_name: "Администратор",
  created_at: "2026-12-26T10:00:00Z",
  expires_at: "2026-12-27T10:00:00Z",
  confirmed_at: "2026-12-26T10:05:00Z",
  protocol_url: "/api/v1/employees/import/42/protocol",
  ignored_columns: [],
  created_departments: ["Новый отдел"],
  created_positions: [],
  errors: [],
  errors_truncated: false,
};

function renderImportPage(initialEntry = "/admin/employees/import") {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <Routes>
            <Route path="/admin/employees/import" element={<EmployeeImportPage />} />
            <Route path="/admin/employees" element={<div>Список сотрудников</div>} />
          </Routes>
        </ToastProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("EmployeeImportPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("начинает с первого шага без файла и не показывает предпросмотр", () => {
    renderImportPage();

    expect(screen.getByRole("heading", { name: "Импорт сотрудников" })).toBeInTheDocument();
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 1 из 3")).toBeInTheDocument();

    const steps = screen.getByRole("list", { name: "Шаги импорта" });
    const stepItems = within(steps).getAllByRole("listitem");
    expect(stepItems).toHaveLength(3);
    expect(stepItems[0]).toHaveAttribute("aria-current", "step");
    expect(stepItems[1]).not.toHaveAttribute("aria-current");

    expect(screen.getByText("Файл ещё не выбран")).toBeInTheDocument();
    expect(screen.getByText("Ожидает выбора файла")).toBeInTheDocument();
    expect(
      screen.getByText("Поддерживаются .xlsx и .csv · до 5 МБ"),
    ).toBeInTheDocument();
    expect(screen.getByText("Итоги появятся после выбора файла")).toBeInTheDocument();
    expect(screen.queryByText("Строки с ошибками")).not.toBeInTheDocument();

    const importButton = screen.getByRole("button", { name: "Импортировать" });
    expect(importButton).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("загружает файл на предпросмотр, пересчитывает режимы без повторной загрузки и подтверждает импорт", async () => {
    const requests: Array<{ method: string; path: string; body: unknown }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      const body = init?.body;
      requests.push({ method, path: url.pathname, body });

      if (url.pathname === "/api/v1/employees/import/preview" && method === "POST") {
        return Promise.resolve(jsonResponse(previewResponse));
      }
      if (url.pathname === "/api/v1/employees/import/confirm" && method === "POST") {
        return Promise.resolve(jsonResponse(confirmResponse));
      }
      if (url.pathname === "/api/v1/employees/import/42/protocol" && method === "GET") {
        return Promise.resolve(
          new Response("Строка;Статус\r\n12;error\r\n", {
            status: 200,
            headers: {
              "Content-Type": "text/csv; charset=utf-8",
              "Content-Disposition": 'attachment; filename="employee-import-protocol-42.csv"',
            },
          }),
        );
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderImportPage();

    const input = screen.getByLabelText("Файл для импорта");
    const file = new File([new Uint8Array(1280)], "employees.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    await userEvent.upload(input, file);

    await waitFor(() => {
      expect(screen.getByText("Файл проверен")).toBeInTheDocument();
    });
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 2 из 3")).toBeInTheDocument();
    const steps = screen.getByRole("list", { name: "Шаги импорта" });
    expect(within(steps).getAllByRole("listitem")[1]).toHaveAttribute("aria-current", "step");

    expect(screen.getAllByText("employees.xlsx").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Строки с ошибками")).toBeInTheDocument();
    expect(screen.getByText("Иванов Пётр")).toBeInTheDocument();
    expect(screen.getByText("Показаны первые 2 из 9 ошибок. Полный список — в CSV-протоколе после импорта.")).toBeInTheDocument();
    expect(screen.getByText("Новый отдел")).toBeInTheDocument();
    expect(screen.getByText("Новая должность")).toBeInTheDocument();
    expect(screen.getByText("Служебная колонка")).toBeInTheDocument();

    const previewRequest = requests.find((item) => item.path === "/api/v1/employees/import/preview");
    expect(previewRequest?.method).toBe("POST");
    expect(previewRequest?.body).toBeInstanceOf(FormData);
    const sentFile = (previewRequest?.body as FormData).get("file");
    expect(sentFile).toBeInstanceOf(File);
    expect((sentFile as File).name).toBe("employees.xlsx");

    expect(screen.getByRole("button", { name: "Импортировать 239" })).toBeEnabled();

    await userEvent.click(screen.getByRole("radio", { name: "Добавить новых" }));
    expect(screen.getByRole("button", { name: "Импортировать 21" })).toBeInTheDocument();
    expect(screen.getByText("Пропущено по режиму")).toBeInTheDocument();
    expect(
      requests.filter((item) => item.path === "/api/v1/employees/import/preview"),
    ).toHaveLength(1);

    await userEvent.click(screen.getByRole("radio", { name: "Добавить и обновить" }));
    const importButton = screen.getByRole("button", { name: "Импортировать 239" });
    expect(importButton).toBeEnabled();

    await userEvent.click(importButton);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Импорт завершён" })).toBeInTheDocument();
    });
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 3 из 3")).toBeInTheDocument();
    expect(screen.getByText(/Обработано 239 из 248 строк/)).toBeInTheDocument();
    expect(screen.getByText("Созданы подразделения:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "К списку сотрудников" })).toBeInTheDocument();

    const confirmRequest = requests.find((item) => item.path === "/api/v1/employees/import/confirm");
    expect(confirmRequest?.method).toBe("POST");
    expect(JSON.parse(String(confirmRequest?.body))).toEqual({ import_id: 42, mode: "merge" });

    await userEvent.click(screen.getByRole("button", { name: "Скачать протокол (.csv)" }));
    await waitFor(() => {
      expect(screen.getByText("Протокол скачан")).toBeInTheDocument();
    });
    expect(
      requests.some(
        (item) => item.method === "GET" && item.path === "/api/v1/employees/import/42/protocol",
      ),
    ).toBe(true);
  });

  it("скачивает серверный шаблон .xlsx", async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([80, 75, 3, 4]), {
        status: 200,
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": 'attachment; filename="employees-import-template.xlsx"',
        },
      }),
    );

    renderImportPage();
    await userEvent.click(screen.getByRole("button", { name: "Скачать шаблон" }));

    await waitFor(() => {
      expect(screen.getByText("Шаблон скачан")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/v1/employees/import/template"),
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("отклоняет файл неподдерживаемого формата и остаётся на первом шаге", async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderImportPage();

    const input = screen.getByLabelText("Файл для импорта");
    await user.upload(input, new File(["data"], "employees.txt", { type: "text/plain" }));

    await waitFor(() => {
      expect(screen.getByText("Неподдерживаемый формат файла")).toBeInTheDocument();
    });
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 1 из 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Импортировать" })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("показывает ошибку сервера 422 при предпросмотре и не включает импорт", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ detail: "Файл не содержит обязательных колонок: Фамилия" }, 422),
    );

    renderImportPage();

    const input = screen.getByLabelText("Файл для импорта");
    await userEvent.upload(
      input,
      new File([new Uint8Array(1280)], "employees.xlsx", {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );

    await waitFor(() => {
      expect(
        screen.getAllByText("Файл не содержит обязательных колонок: Фамилия").length,
      ).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 1 из 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Импортировать" })).toBeDisabled();
  });

  it("открывает итог импорта по ссылке из уведомления (?import_id)", async () => {
    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      if (url.pathname === "/api/v1/employees/import/42" && method === "GET") {
        return Promise.resolve(jsonResponse(completedDetail));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderImportPage("/admin/employees/import?import_id=42");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Импорт завершён" })).toBeInTheDocument();
    });
    expect(screen.getByText("Сотрудники · загрузка из Excel/CSV · шаг 3 из 3")).toBeInTheDocument();
    expect(screen.getAllByText("employees.xlsx").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Созданы подразделения:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Скачать протокол (.csv)" })).toBeEnabled();
  });
});

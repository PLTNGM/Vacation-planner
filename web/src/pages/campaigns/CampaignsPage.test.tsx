import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { CampaignResponse } from "@/shared/api/types";

import { CampaignsPage } from "./CampaignsPage";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeAdminUser(): AuthUser {
  return {
    id: 1,
    employeeId: 10,
    name: "Администратор Тестов",
    email: "admin@company.ru",
    systemRole: "admin",
  };
}

function renderCampaignsPage() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={["/admin/campaigns"]}>
      <AuthContext.Provider
        value={{
          user: makeAdminUser(),
          isLoading: false,
          signIn: vi.fn(),
          registerByInvite: vi.fn(),
          signOut: vi.fn(),
        }}
      >
        <QueryClientProvider client={client}>
          <ToastProvider>
            <Routes>
              <Route path="/admin/campaigns" element={<CampaignsPage />} />
              <Route path="/admin/campaigns/new" element={<div>Создание кампании</div>} />
              <Route path="/admin/campaigns/:campaignId" element={<div>Карточка кампании</div>} />
              <Route
                path="/admin/campaigns/:campaignId/preview"
                element={<div>Предпросмотр кампании</div>}
              />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const sampleCampaigns: CampaignResponse[] = [
  {
    id: 30,
    year: 2028,
    status: "draft",
    intake_start_date: "2027-10-01",
    intake_end_date: "2027-10-31",
    approval_start_date: "2027-11-01",
    approval_end_date: "2027-11-15",
    min_continuous_days: 14,
    max_periods: 3,
    responsible_account_id: 1,
    responsible_display_name: "Администратор Тестов",
    active_employees_total: 42,
    active_groups_total: 5,
    filled_employees_count: 0,
    progress_percent: 0,
    published_at: null,
    completed_at: null,
    created_at: "2027-08-20T09:30:00Z",
    updated_at: "2027-08-20T09:30:00Z",
  },
  {
    id: 20,
    year: 2026,
    status: "active",
    intake_start_date: "2025-10-01",
    intake_end_date: "2025-10-31",
    approval_start_date: "2025-11-01",
    approval_end_date: "2025-11-15",
    min_continuous_days: 14,
    max_periods: 3,
    responsible_account_id: 1,
    responsible_display_name: "Администратор Тестов",
    active_employees_total: 42,
    active_groups_total: 5,
    filled_employees_count: 18,
    progress_percent: 42.9,
    published_at: "2025-09-25T10:00:00Z",
    completed_at: null,
    created_at: "2025-09-10T10:00:00Z",
    updated_at: "2025-09-25T10:00:00Z",
  },
  {
    id: 10,
    year: 2025,
    status: "done",
    intake_start_date: "2024-10-01",
    intake_end_date: "2024-10-31",
    approval_start_date: "2024-11-01",
    approval_end_date: "2024-11-15",
    min_continuous_days: 14,
    max_periods: 3,
    responsible_account_id: 1,
    responsible_display_name: "Администратор Тестов",
    active_employees_total: 42,
    active_groups_total: 5,
    filled_employees_count: 42,
    progress_percent: 100,
    published_at: "2024-09-20T10:00:00Z",
    completed_at: "2024-11-20T18:00:00Z",
    created_at: "2024-09-01T10:00:00Z",
    updated_at: "2024-11-20T18:00:00Z",
  },
];

describe("CampaignsPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("загружает реальные кампании, считает KPI-плитки, фильтрует по статусу и году и открывает любую кампанию по клику", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns") {
        const statusParam = url.searchParams.get("status");
        const qParam = url.searchParams.get("q")?.trim() ?? "";

        const filtered = sampleCampaigns.filter((item) => {
          const matchesStatus = !statusParam || item.status === statusParam;
          const matchesQuery = !qParam || String(item.year).includes(qParam);
          return matchesStatus && matchesQuery;
        });

        return Promise.resolve(
          jsonResponse({
            items: filtered,
            total: filtered.length,
            limit: 200,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderCampaignsPage();

    await waitFor(() => {
      expect(screen.getByText("2028")).toBeInTheDocument();
    });

    // Нет хардкода из старого макета
    expect(screen.queryByText(/15\.09\.2026/)).not.toBeInTheDocument();
    expect(screen.queryByText(/в кампании 2027/)).not.toBeInTheDocument();

    // KPI-плитки на реальных данных
    expect(screen.getByText("2028 · создана 20.08.2027")).toBeInTheDocument();
    expect(screen.getByText("в кампании 2026").parentElement).toHaveTextContent("42");
    expect(screen.getByText("в кампании 2026")).toBeInTheDocument();

    // Строки таблицы со статусами из CAMPAIGN_STATUS_META
    const list = screen.getByRole("list");
    expect(within(list).getByText("Черновик")).toBeInTheDocument();
    expect(within(list).getByText("Активна")).toBeInTheDocument();
    expect(within(list).getByText("Завершена")).toBeInTheDocument();
    expect(within(list).getByText("Создана 20.08.2027")).toBeInTheDocument();
    expect(within(list).getByText("Опубликована 25.09.2025")).toBeInTheDocument();
    expect(within(list).getByText("Завершена 20.11.2024")).toBeInTheDocument();

    // Фильтрация по статусу
    const statusSelect = screen.getByLabelText("Статус кампаний");
    await userEvent.selectOptions(statusSelect, "active");

    await waitFor(() => {
      const currentList = screen.getByRole("list");
      expect(within(currentList).queryByText("2028")).not.toBeInTheDocument();
      expect(within(currentList).getByText("2026")).toBeInTheDocument();
    });

    // Возврат к всем и поиск по году
    await userEvent.selectOptions(statusSelect, "all");
    await waitFor(() => {
      const currentList = screen.getByRole("list");
      expect(within(currentList).getByText("2028")).toBeInTheDocument();
    });

    await userEvent.type(screen.getByPlaceholderText("Поиск по году"), "2025");
    await waitFor(() => {
      const currentList = screen.getByRole("list");
      expect(within(currentList).getByText("2025")).toBeInTheDocument();
      expect(within(currentList).queryByText("2028")).not.toBeInTheDocument();
    });

    // Клик по завершённой кампании открывает её страницу /admin/campaigns/:id
    await userEvent.click(within(screen.getByRole("list")).getByText("2025"));
    await waitFor(() => {
      expect(screen.getByText("Карточка кампании")).toBeInTheDocument();
    });
  });

  it("показывает скелетон загрузки, ошибку с повтором и пустое состояние при отсутствии кампаний", async () => {
    let fail = true;

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns") {
        if (fail) {
          return Promise.resolve(jsonResponse({ detail: "Сервис недоступен" }, 500));
        }
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderCampaignsPage();

    expect(screen.getByLabelText("Загрузка списка кампаний")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Не удалось загрузить кампании")).toBeInTheDocument();
    });
    expect(screen.getByText("Сервис недоступен")).toBeInTheDocument();

    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));

    await waitFor(() => {
      expect(screen.getByText("Кампании не найдены")).toBeInTheDocument();
    });
    expect(screen.getByText("нет черновиков")).toBeInTheDocument();
    expect(screen.getByText("нет кампаний")).toBeInTheDocument();
  });

  it("выполняет публикацию, завершение и удаление черновика через меню строки с подтверждением и обработкой 409", async () => {
    let state = sampleCampaigns.map((item) => ({ ...item }));
    let failNextPublish = true;
    const requests: Array<{ method: string; path: string }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      requests.push({ method, path: url.pathname });

      if (url.pathname === "/api/v1/campaigns" && method === "GET") {
        return Promise.resolve(
          jsonResponse({ items: state, total: state.length, limit: 200, offset: 0 }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/30/publish" && method === "POST") {
        if (failNextPublish) {
          failNextPublish = false;
          return Promise.resolve(
            jsonResponse(
              { detail: "Уже существует активная кампания за 2026 год. Завершите её перед публикацией новой" },
              409,
            ),
          );
        }
        state = state.map((item) =>
          item.id === 30
            ? { ...item, status: "active", published_at: "2027-09-01T10:00:00Z" }
            : item,
        );
        return Promise.resolve(jsonResponse(state[0]));
      }
      if (url.pathname === "/api/v1/campaigns/20/complete" && method === "POST") {
        state = state.map((item) =>
          item.id === 20
            ? { ...item, status: "done", completed_at: "2026-12-01T10:00:00Z" }
            : item,
        );
        return Promise.resolve(jsonResponse(state[1]));
      }
      if (url.pathname === "/api/v1/campaigns/30" && method === "DELETE") {
        state = state.filter((item) => item.id !== 30);
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    renderCampaignsPage();

    await waitFor(() => {
      expect(screen.getByText("2028")).toBeInTheDocument();
    });

    // Завершённая кампания 2025: в меню только Открыть и Предпросмотр
    await userEvent.click(screen.getByRole("button", { name: "Действия: кампания 2025" }));
    const doneMenu = screen.getByRole("menu");
    expect(within(doneMenu).getByRole("menuitem", { name: "Открыть" })).toBeInTheDocument();
    expect(within(doneMenu).getByRole("menuitem", { name: "Предпросмотр" })).toBeInTheDocument();
    expect(within(doneMenu).queryByRole("menuitem", { name: "Опубликовать" })).not.toBeInTheDocument();
    expect(within(doneMenu).queryByRole("menuitem", { name: "Удалить" })).not.toBeInTheDocument();
    expect(within(doneMenu).queryByRole("menuitem", { name: "Завершить" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");

    // Попытка опубликовать 2028 при активной 2026 -> 409 тост
    await userEvent.click(screen.getByRole("button", { name: "Действия: кампания 2028" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Опубликовать" }));

    const publishDialog = screen.getByRole("dialog");
    expect(within(publishDialog).getByText("Опубликовать кампанию 2028?")).toBeInTheDocument();
    await userEvent.click(within(publishDialog).getByRole("button", { name: "Опубликовать" }));

    await waitFor(() => {
      expect(screen.getByText("Не удалось опубликовать кампанию")).toBeInTheDocument();
    });
    expect(
      screen.getByText(
        "Уже существует активная кампания за 2026 год. Завершите её перед публикацией новой",
      ),
    ).toBeInTheDocument();

    // Закрываем модалку публикации, завершаем активную 2026
    await userEvent.click(within(publishDialog).getByRole("button", { name: "Отмена" }));
    await userEvent.click(screen.getByRole("button", { name: "Действия: кампания 2026" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Завершить" }));

    const completeDialog = screen.getByRole("dialog");
    expect(within(completeDialog).getByText("Завершить кампанию 2026?")).toBeInTheDocument();
    await userEvent.click(within(completeDialog).getByRole("button", { name: "Завершить" }));

    await waitFor(() => {
      expect(screen.getByText("Кампания 2026 завершена")).toBeInTheDocument();
    });

    // Теперь удаляем черновик 2028 через ConfirmModal
    await userEvent.click(screen.getByRole("button", { name: "Действия: кампания 2028" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Удалить" }));

    const deleteDialog = screen.getByRole("dialog");
    expect(within(deleteDialog).getByText("Удалить черновик кампании 2028?")).toBeInTheDocument();
    await userEvent.click(within(deleteDialog).getByRole("button", { name: "Удалить" }));

    await waitFor(() => {
      expect(screen.getByText("Черновик 2028 удалён")).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByText("2028")).not.toBeInTheDocument();
    });

    expect(requests).toContainEqual({ method: "POST", path: "/api/v1/campaigns/30/publish" });
    expect(requests).toContainEqual({ method: "POST", path: "/api/v1/campaigns/20/complete" });
    expect(requests).toContainEqual({ method: "DELETE", path: "/api/v1/campaigns/30" });

    // Кнопка «Создать кампанию» ведёт на /admin/campaigns/new
    await userEvent.click(screen.getByRole("button", { name: "Создать кампанию" }));
    await waitFor(() => {
      expect(screen.getByText("Создание кампании")).toBeInTheDocument();
    });
  });
});

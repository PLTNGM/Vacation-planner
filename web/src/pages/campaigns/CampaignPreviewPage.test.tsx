import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import { ToastProvider } from "@/app/providers/ToastProvider";
import type { CampaignPreviewResponse } from "@/shared/api/types";

import { CampaignPreviewPage } from "./CampaignPreviewPage";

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

function renderPreviewPage(initialEntry: string) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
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
              <Route path="/admin/campaigns" element={<div>Список кампаний</div>} />
              <Route path="/admin/campaigns/:campaignId" element={<div>Настройки кампании</div>} />
              <Route
                path="/admin/campaigns/:campaignId/preview"
                element={<CampaignPreviewPage />}
              />
            </Routes>
          </ToastProvider>
        </QueryClientProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const baseCampaign = {
  id: 12,
  year: 2028,
  status: "draft" as const,
  intake_start_date: "2027-10-01",
  intake_end_date: "2027-10-31",
  approval_start_date: "2027-11-01",
  approval_end_date: "2027-11-15",
  min_continuous_days: 14,
  max_periods: 3,
  responsible_account_id: 1,
  responsible_display_name: "Вотинов Ярослав",
  active_employees_total: 18,
  active_groups_total: 2,
  filled_employees_count: 0,
  progress_percent: 0,
  published_at: null,
  completed_at: null,
  created_at: "2027-09-01T10:00:00Z",
  updated_at: "2027-09-01T10:00:00Z",
  events: [],
};

const readyPreview: CampaignPreviewResponse = {
  campaign: baseCampaign,
  active_employees_total: 18,
  active_groups_total: 2,
  roles_count: 5,
  unassigned_employees_count: 2,
  calendar_loaded: false,
  calendar_edition: null,
  groups: [
    { id: 101, name: "Платёжный контур", active_members_count: 10, roles_count: 3 },
    { id: 102, name: "Аналитика", active_members_count: 6, roles_count: 2 },
  ],
  other_active_campaign_year: null,
  can_publish: true,
  blocking_reasons: [],
  warnings: [
    {
      code: "calendar_not_loaded",
      message: "Производственный календарь за 2028 год ещё не загружен",
      count: null,
    },
    {
      code: "unassigned_employees",
      message: "Не назначены в активные контрольные группы: 2 активных сотрудников",
      count: 2,
    },
  ],
};

const blockedPreview: CampaignPreviewResponse = {
  ...readyPreview,
  active_groups_total: 0,
  groups: [],
  other_active_campaign_year: 2027,
  can_publish: false,
  blocking_reasons: [
    "Уже существует активная кампания за 2027 год. Завершите её перед публикацией новой",
    "В системе нет ни одной активной контрольной группы",
  ],
};

describe("CampaignPreviewPage", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("сохраняет все 5 колонок с «—» в Руководителе, показывает warnings, возвращается к настройкам и публикует при can_publish=true", async () => {
    const requests: Array<{ method: string; path: string }> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = new URL(String(input), "http://localhost");
      const method = init?.method ?? "GET";
      requests.push({ method, path: url.pathname });

      if (url.pathname === "/api/v1/campaigns/12/preview" && method === "GET") {
        return Promise.resolve(jsonResponse(readyPreview));
      }
      if (url.pathname === "/api/v1/campaigns/12/publish" && method === "POST") {
        return Promise.resolve(jsonResponse({ ...baseCampaign, status: "active" }));
      }
      throw new Error(`Unexpected request: ${method} ${url.pathname}`);
    });

    const { unmount } = renderPreviewPage("/admin/campaigns/12/preview");

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Предпросмотр кампании 2028" })).toBeInTheDocument();
    });

    // Все 5 колонок сохранены, в Руководителе отображается «—»
    expect(screen.getByText("Группа")).toBeInTheDocument();
    expect(screen.getByText("Сотрудников")).toBeInTheDocument();
    expect(screen.getByText("Руководитель")).toBeInTheDocument();
    expect(screen.getByText("Ролей")).toBeInTheDocument();
    expect(screen.getByText("Статус")).toBeInTheDocument();

    expect(screen.getByText("Платёжный контур")).toBeInTheDocument();
    expect(screen.getByText("Аналитика")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Ответственный · Вотинов Ярослав")).toBeInTheDocument();

    // Реальные предупреждения (warnings)
    expect(
      screen.getByText(/Производственный календарь за 2028 год ещё не загружен/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Не назначены в активные контрольные группы: 2 активных сотрудников/),
    ).toBeInTheDocument();

    // Публикация доступна при can_publish=true
    const publishBtn = screen.getByRole("button", { name: "Опубликовать кампанию" });
    expect(publishBtn).toBeEnabled();
    await userEvent.click(publishBtn);

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Опубликовать кампанию 2028?")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Опубликовать" }));

    await waitFor(() => {
      expect(screen.getByText("Список кампаний")).toBeInTheDocument();
    });
    expect(requests).toContainEqual({ method: "POST", path: "/api/v1/campaigns/12/publish" });

    unmount();

    // Проверка «Назад к настройкам» -> /admin/campaigns/12
    renderPreviewPage("/admin/campaigns/12/preview");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Назад к настройкам" })).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole("button", { name: "Назад к настройкам" }));
    await waitFor(() => {
      expect(screen.getByText("Настройки кампании")).toBeInTheDocument();
    });
  });

  it("блокирует кнопку публикации при can_publish=false, отображает blocking_reasons и обрабатывает 404/ошибку", async () => {
    let mode: "blocked" | "error" | "404" = "blocked";

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/12/preview") {
        if (mode === "error") {
          return Promise.resolve(jsonResponse({ detail: "Временная ошибка" }, 500));
        }
        if (mode === "404") {
          return Promise.resolve(jsonResponse({ detail: "Не найдена" }, 404));
        }
        return Promise.resolve(jsonResponse(blockedPreview));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const { unmount } = renderPreviewPage("/admin/campaigns/12/preview");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Опубликовать кампанию" })).toBeDisabled();
    });
    const blockingFooter = screen.getByText(
      "Уже существует активная кампания за 2027 год. Завершите её перед публикацией новой",
      { selector: "p" },
    );
    expect(blockingFooter).toHaveClass("text-danger");
    expect(blockingFooter).not.toHaveClass("text-faint");
    expect(screen.getByText("Создайте хотя бы одну активную группу")).toHaveClass("text-muted");
    expect(
      screen.getByText(/В системе нет ни одной активной контрольной группы/),
    ).toBeInTheDocument();

    unmount();

    // Ошибка + повтор
    mode = "error";
    renderPreviewPage("/admin/campaigns/12/preview");
    await waitFor(() => {
      expect(screen.getByText("Не удалось загрузить предпросмотр")).toBeInTheDocument();
    });
    mode = "blocked";
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Предпросмотр кампании 2028" })).toBeInTheDocument();
    });

    // Некорректный ID
    renderPreviewPage("/admin/campaigns/invalid/preview");
    expect(screen.getByText("Кампания не найдена")).toBeInTheDocument();
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import type { CurrentCampaignResponse } from "@/shared/api/types";
import type { SystemRole } from "@/shared/config/permissions";

import { AdminSidebar } from "./AdminSidebar";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderSidebar(systemRole: SystemRole | null) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const user: AuthUser | null = systemRole
    ? {
        id: 1,
        employeeId: 10,
        name: "Тестовый пользователь",
        email: "user@company.ru",
        systemRole,
      }
    : null;

  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AuthContext.Provider
          value={{
            user,
            isLoading: false,
            signIn: vi.fn(),
            registerByInvite: vi.fn(),
            signOut: vi.fn(),
          }}
        >
          <AdminSidebar />
        </AuthContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe("AdminSidebar", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(jsonResponse({ campaign: null } satisfies CurrentCampaignResponse));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("показывает администратору все разделы, включая «Кампании»", () => {
    renderSidebar("admin");

    expect(screen.getByRole("link", { name: "Обзор" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "На согласовании" })).toHaveAttribute(
      "href",
      "/admin/approvals",
    );
    expect(screen.getByRole("link", { name: "Графики отпусков" })).toHaveAttribute(
      "href",
      "/admin/graphics",
    );
    expect(screen.getByRole("link", { name: "Кампании" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Сотрудники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Контрольные группы" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Производственный календарь" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Справочники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Отчёты" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "История и аудит" })).toHaveAttribute(
      "href",
      "/admin/history",
    );
    expect(screen.getByRole("link", { name: "Пользователи и доступы" })).toBeInTheDocument();
    expect(screen.getByText(/Текущая кампания/i)).toBeInTheDocument();

    // «На согласовании» и «Графики отпусков» идут сразу после «Обзора»
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    const links = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent?.trim());
    expect(links.slice(0, 5)).toEqual([
      "Обзор",
      "На согласовании",
      "Графики отпусков",
      "Справочники",
      "Кампании",
    ]);
  });

  it("показывает руководителю только доступные разделы", () => {
    renderSidebar("manager");

    expect(screen.getByRole("link", { name: "Обзор" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: "На согласовании" })).toHaveAttribute(
      "href",
      "/admin/approvals",
    );
    expect(screen.getByRole("link", { name: "Графики отпусков" })).toHaveAttribute(
      "href",
      "/admin/graphics",
    );
    expect(screen.getByRole("link", { name: "Сотрудники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Контрольные группы" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Производственный календарь" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Справочники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Отчёты" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "История и аудит" })).toHaveAttribute(
      "href",
      "/admin/history",
    );

    expect(screen.queryByRole("link", { name: "Кампании" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Пользователи и доступы" })).not.toBeInTheDocument();
  });

  it("показывает сотруднику обзор, группы и производственный календарь", () => {
    renderSidebar("employee");

    expect(screen.getByRole("link", { name: "Обзор" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: "Контрольные группы" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Производственный календарь" })).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Мои отпуска" })).toHaveAttribute(
      "href",
      "/my-vacations",
    );
    expect(screen.getByRole("link", { name: "График отпусков" })).toHaveAttribute(
      "href",
      "/my-schedule",
    );

    expect(screen.queryByRole("link", { name: "Кампании" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "На согласовании" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Графики отпусков" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Сотрудники" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Справочники" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Отчёты" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "История и аудит" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Пользователи и доступы" })).not.toBeInTheDocument();
  });

  it("отображает данные активной кампании из /api/v1/campaigns/current и корректный календарный дедлайн", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 20, 0, 15, 0));

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(
          jsonResponse({
            campaign: {
              id: 7,
              year: 2027,
              status: "active",
              intake_start_date: "2026-10-01",
              intake_end_date: "2026-10-31",
              approval_start_date: "2026-11-01",
              approval_end_date: "2026-11-15",
              min_continuous_days: 14,
              max_periods: 3,
              active_employees_total: 40,
              active_groups_total: 4,
              filled_employees_count: 15,
              progress_percent: 37.5,
            },
          } satisfies CurrentCampaignResponse),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const view = renderSidebar("admin");

    await waitFor(() => {
      expect(screen.getByText("2027")).toBeInTheDocument();
    });
    expect(screen.getByText("Активна")).toBeInTheDocument();
    expect(screen.getByText("Приём пожеланий до 31 октября 2026")).toBeInTheDocument();
    expect(screen.getByText("15 из 40 заполнили")).toBeInTheDocument();
    expect(screen.getByText("37,5%")).toBeInTheDocument();
    expect(screen.getByText("Дедлайн через 11 дней")).toBeInTheDocument();

    const progressBar = document.querySelector(".bg-accent[style]");
    expect(progressBar).toHaveStyle({ width: "37.5%" });
    view.unmount();

    // Дедлайн сегодня
    vi.setSystemTime(new Date(2026, 9, 31, 23, 50, 0));
    const todayView = renderSidebar("employee");
    await waitFor(() => {
      expect(screen.getByText("Дедлайн сегодня")).toBeInTheDocument();
    });
    todayView.unmount();

    // Приём пожеланий завершён
    vi.setSystemTime(new Date(2026, 10, 1, 0, 5, 0));
    renderSidebar("manager");
    await waitFor(() => {
      expect(screen.getByText("Приём пожеланий завершён")).toBeInTheDocument();
    });
  });

  it("при campaign === null показывает нейтральное состояние и ссылку на /admin/campaigns только для admin", async () => {
    const adminView = renderSidebar("admin");

    await waitFor(() => {
      expect(screen.getByText("Активная кампания не запущена")).toBeInTheDocument();
    });

    const campaignLink = screen.getByRole("link", { name: "Перейти к кампаниям" });
    expect(campaignLink).toHaveAttribute("href", "/admin/campaigns");
    adminView.unmount();

    const managerView = renderSidebar("manager");
    await waitFor(() => {
      expect(screen.getByText("Активная кампания не запущена")).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: "Перейти к кампаниям" })).not.toBeInTheDocument();
    managerView.unmount();

    const employeeView = renderSidebar("employee");
    await waitFor(() => {
      expect(screen.getByText("Активная кампания не запущена")).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: "Перейти к кампаниям" })).not.toBeInTheDocument();
    employeeView.unmount();

    fetchMock.mockClear();
    renderSidebar(null);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

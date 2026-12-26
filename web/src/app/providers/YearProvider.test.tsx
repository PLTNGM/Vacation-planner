import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "./auth-context";
import { YearProvider } from "./YearProvider";
import { useSelectedYear } from "./useSelectedYear";

function YearConsumer() {
  const { selectedYear, availableYears, setSelectedYear, isLoading } = useSelectedYear();

  return (
    <div>
      <span data-testid="selected">{selectedYear}</span>
      <span data-testid="available">{availableYears.join(",")}</span>
      <span data-testid="loading">{String(isLoading)}</span>
      {availableYears.map((year) => (
        <button key={year} type="button" onClick={() => setSelectedYear(year)}>
          Выбрать {year}
        </button>
      ))}
    </div>
  );
}

function renderWithYearProvider(
  user: AuthUser | null,
  options?: { defaultYear?: number; enabled?: boolean },
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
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
        <YearProvider defaultYear={options?.defaultYear} enabled={options?.enabled}>
          <YearConsumer />
        </YearProvider>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeCampaign(year: number, status: "draft" | "active" | "done" = "active") {
  return {
    id: year,
    year,
    status,
    intake_start_date: `${year - 1}-10-01`,
    intake_end_date: `${year - 1}-10-31`,
    approval_start_date: `${year - 1}-11-01`,
    approval_end_date: `${year - 1}-11-15`,
    min_continuous_days: 14,
    max_periods: 3,
    responsible_account_id: 1,
    responsible_display_name: "Админ",
    active_employees_total: 10,
    active_groups_total: 2,
    filled_employees_count: 5,
    progress_percent: 50,
    published_at: status === "draft" ? null : `${year - 1}-09-25T10:00:00Z`,
    completed_at: status === "done" ? `${year - 1}-11-20T10:00:00Z` : null,
    created_at: `${year - 1}-09-01T10:00:00Z`,
    updated_at: `${year - 1}-09-25T10:00:00Z`,
  };
}

describe("YearProvider и useSelectedYear", () => {
  const currentYear = new Date().getFullYear();
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("объединяет годы календаря и кампаний, а при наличии активной кампании устанавливает её год по умолчанию", async () => {
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/calendar") {
        expect(url.searchParams.get("year")).toBe(String(currentYear));
        return Promise.resolve(
          jsonResponse({
            years: [
              { year: currentYear + 1, xml_date: null, lang: "ru", country: "ru", imported_at: "2026-01-01T00:00:00Z" },
              { year: currentYear - 1, xml_date: null, lang: "ru", country: "ru", imported_at: "2025-01-01T00:00:00Z" },
              { year: currentYear, xml_date: null, lang: "ru", country: "ru", imported_at: "2026-01-01T00:00:00Z" },
            ],
            days: [],
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(
          jsonResponse({
            campaign: {
              id: 2,
              year: currentYear + 1,
              status: "active",
              intake_start_date: `${currentYear}-10-01`,
              intake_end_date: `${currentYear}-10-31`,
              approval_start_date: `${currentYear}-11-01`,
              approval_end_date: `${currentYear}-11-15`,
              min_continuous_days: 14,
              max_periods: 3,
              active_employees_total: 10,
              active_groups_total: 2,
              filled_employees_count: 5,
              progress_percent: 50,
            },
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: [
              makeCampaign(currentYear + 2, "draft"),
              makeCampaign(currentYear + 1, "active"),
              makeCampaign(currentYear - 2, "done"),
            ],
            total: 3,
            limit: 200,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}${url.search}`);
    });

    renderWithYearProvider({
      id: 1,
      employeeId: 10,
      name: "Админ",
      email: "admin@company.ru",
      systemRole: "admin",
    });

    await waitFor(() => {
      expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear + 1));
    });

    await waitFor(() => {
      expect(screen.getByTestId("available")).toHaveTextContent(
        `${currentYear + 2},${currentYear + 1},${currentYear},${currentYear - 1},${currentYear - 2}`,
      );
    });
    expect(screen.getByTestId("loading")).toHaveTextContent("false");

    await userEvent.click(screen.getByRole("button", { name: `Выбрать ${currentYear}` }));
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear));
  });

  it("сохраняет ручной выбор года при отложенной загрузке активной кампании и использует currentYear при campaign === null", async () => {
    let resolveCurrentCampaign!: (value: Response) => void;
    const deferredCurrentCampaign = new Promise<Response>((resolve) => {
      resolveCurrentCampaign = resolve;
    });

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(
          jsonResponse({
            years: [
              {
                year: currentYear + 1,
                xml_date: null,
                lang: "ru",
                country: "ru",
                imported_at: "2026-01-01T00:00:00Z",
              },
            ],
            days: [],
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns/current") {
        return deferredCurrentCampaign;
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    const user: AuthUser = {
      id: 1,
      employeeId: 10,
      name: "Админ",
      email: "admin@company.ru",
      systemRole: "admin",
    };

    const view = renderWithYearProvider(user);
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: `Выбрать ${currentYear + 1}` }),
      ).toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole("button", { name: `Выбрать ${currentYear + 1}` }));
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear + 1));

    resolveCurrentCampaign(
      jsonResponse({
        campaign: {
          id: 9,
          year: currentYear - 1,
          status: "active",
          intake_start_date: `${currentYear - 2}-10-01`,
          intake_end_date: `${currentYear - 2}-10-31`,
          approval_start_date: `${currentYear - 2}-11-01`,
          approval_end_date: `${currentYear - 2}-11-15`,
          min_continuous_days: 14,
          max_periods: 3,
          active_employees_total: 10,
          active_groups_total: 2,
          filled_employees_count: 5,
          progress_percent: 50,
        },
      }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear + 1));
    view.unmount();

    // При campaign === null остаётся currentYear
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(jsonResponse({ items: [], total: 0, limit: 200, offset: 0 }));
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderWithYearProvider(user);
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear));
  });

  it("учитывает defaultYear приоритетнее активной кампании и включает selectedYear в availableYears", async () => {
    const customDefaultYear = currentYear - 3;

    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/calendar") {
        return Promise.resolve(jsonResponse({ years: [], days: [] }));
      }
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(
          jsonResponse({
            campaign: {
              id: 4,
              year: currentYear + 2,
              status: "active",
              intake_start_date: `${currentYear + 1}-10-01`,
              intake_end_date: `${currentYear + 1}-10-31`,
              approval_start_date: `${currentYear + 1}-11-01`,
              approval_end_date: `${currentYear + 1}-11-15`,
              min_continuous_days: 14,
              max_periods: 3,
              active_employees_total: 10,
              active_groups_total: 2,
              filled_employees_count: 5,
              progress_percent: 50,
            },
          }),
        );
      }
      if (url.pathname === "/api/v1/campaigns") {
        return Promise.resolve(
          jsonResponse({
            items: [makeCampaign(currentYear + 2, "active")],
            total: 1,
            limit: 200,
            offset: 0,
          }),
        );
      }
      throw new Error(`Unexpected request: ${url.pathname}`);
    });

    renderWithYearProvider(
      {
        id: 1,
        employeeId: 10,
        name: "Админ",
        email: "admin@company.ru",
        systemRole: "admin",
      },
      { defaultYear: customDefaultYear },
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("false");
    });

    expect(screen.getByTestId("selected")).toHaveTextContent(String(customDefaultYear));
    expect(screen.getByTestId("available")).toHaveTextContent(
      `${currentYear + 2},${customDefaultYear}`,
    );
  });

  it("не запрашивает календарь и кампании без авторизации и отдаёт годы по умолчанию", () => {
    renderWithYearProvider(null);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear));
    expect(screen.getByTestId("available")).toHaveTextContent(String(currentYear));
  });
});

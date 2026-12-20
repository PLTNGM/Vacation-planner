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

function renderWithYearProvider(user: AuthUser | null) {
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
        <YearProvider>
          <YearConsumer />
        </YearProvider>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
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

  it("загружает доступные годы из /api/v1/calendar?year=<currentYear>, объединяет с [currentYear, currentYear+1] и позволяет сменить год", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          years: [
            { year: currentYear + 1, xml_date: null, lang: "ru", country: "ru", imported_at: "2026-01-01T00:00:00Z" },
            { year: currentYear - 1, xml_date: null, lang: "ru", country: "ru", imported_at: "2025-01-01T00:00:00Z" },
            { year: currentYear, xml_date: null, lang: "ru", country: "ru", imported_at: "2026-01-01T00:00:00Z" },
          ],
          days: [],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderWithYearProvider({
      id: 1,
      employeeId: 10,
      name: "Админ",
      email: "admin@company.ru",
      systemRole: "admin",
    });

    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear));

    await waitFor(() => {
      expect(screen.getByTestId("available")).toHaveTextContent(
        `${currentYear - 1},${currentYear},${currentYear + 1}`,
      );
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(`/api/v1/calendar?year=${currentYear}`);

    await userEvent.click(screen.getByRole("button", { name: `Выбрать ${currentYear + 1}` }));
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear + 1));
  });

  it("не запрашивает календарь без авторизации и отдаёт годы по умолчанию", () => {
    renderWithYearProvider(null);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("selected")).toHaveTextContent(String(currentYear));
    expect(screen.getByTestId("available")).toHaveTextContent(
      `${currentYear},${currentYear + 1}`,
    );
  });
});

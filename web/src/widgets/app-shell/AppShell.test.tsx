import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthUser } from "@/app/providers/auth-context";
import { renderWithProviders } from "@/testing/renderWithProviders";

import { AppShell } from "./AppShell";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const adminUser: AuthUser = {
  id: 1,
  employeeId: 10,
  name: "Тестовый Администратор",
  email: "admin@company.ru",
  systemRole: "admin",
};

function renderShell() {
  return renderWithProviders(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/dashboard" element={<div>Страница обзора</div>} />
        <Route path="/admin/approvals" element={<div>Страница согласования</div>} />
      </Route>
    </Routes>,
    {
      initialEntries: ["/dashboard"],
      user: adminUser,
      yearEnabled: false,
    },
  );
}

describe("AppShell", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation((input) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/v1/campaigns/current") {
        return Promise.resolve(jsonResponse({ campaign: null }));
      }
      return Promise.resolve(jsonResponse({ items: [], unread_count: 0 }));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("открывает выдвижное меню по бургеру и закрывает по Escape с возвратом фокуса", async () => {
    const user = userEvent.setup();
    renderShell();

    expect(screen.queryByRole("dialog", { name: "Навигация" })).not.toBeInTheDocument();

    const burger = screen.getByRole("button", { name: "Открыть меню" });
    expect(burger).toHaveAttribute("aria-expanded", "false");

    await user.click(burger);

    const dialog = screen.getByRole("dialog", { name: "Навигация" });
    expect(dialog).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "На согласовании" }),
    ).toHaveAttribute("href", "/admin/approvals");
    expect(screen.getByRole("button", { name: "Закрыть меню" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Навигация" })).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Открыть меню" })).toHaveFocus();
    });
  });

  it("закрывает меню при клике по оверлею и по пункту навигации", async () => {
    const user = userEvent.setup();
    const { container } = renderShell();

    await user.click(screen.getByRole("button", { name: "Открыть меню" }));
    const dialog = screen.getByRole("dialog", { name: "Навигация" });

    const overlay = dialog.parentElement?.querySelector("[aria-hidden]");
    expect(overlay).not.toBeNull();
    await user.click(overlay as Element);

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Навигация" })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Открыть меню" }));
    const reopened = screen.getByRole("dialog", { name: "Навигация" });
    await user.click(within(reopened).getByRole("link", { name: "На согласовании" }));

    await waitFor(() => {
      expect(screen.getByText("Страница согласования")).toBeInTheDocument();
    });
    expect(screen.queryByRole("dialog", { name: "Навигация" })).not.toBeInTheDocument();
    expect(container.querySelector("main")).toHaveTextContent("Страница согласования");
  });
});

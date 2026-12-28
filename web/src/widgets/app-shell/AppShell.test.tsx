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

function renderShell(signOut?: () => Promise<void>) {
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
      authOverrides: signOut ? { signOut } : undefined,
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
    expect(within(dialog).getByRole("link", { name: "На согласовании" })).toHaveAttribute(
      "href",
      "/admin/approvals",
    );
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

  it("запрашивает подтверждение выхода из профиля в меню", async () => {
    const signOut = vi.fn(async () => {});
    const user = userEvent.setup();
    renderShell(signOut);

    await user.click(screen.getByRole("button", { name: "Открыть меню" }));
    const navDialog = screen.getByRole("dialog", { name: "Навигация" });
    await user.click(within(navDialog).getByRole("button", { name: "Выйти" }));

    const confirmDialog = screen.getByRole("dialog", { name: "Выйти из профиля?" });
    expect(signOut).not.toHaveBeenCalled();

    await user.click(within(confirmDialog).getByRole("button", { name: "Остаться" }));
    expect(signOut).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Выйти из профиля?" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Навигация" })).toBeInTheDocument();

    await user.click(
      within(screen.getByRole("dialog", { name: "Навигация" })).getByRole("button", {
        name: "Выйти",
      }),
    );
    const reopened = screen.getByRole("dialog", { name: "Выйти из профиля?" });
    await user.click(within(reopened).getByRole("button", { name: "Выйти" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthUser } from "@/app/providers/auth-context";
import type { SystemRole } from "@/shared/config/permissions";

import { AdminSidebar } from "./AdminSidebar";

function renderSidebar(systemRole: SystemRole | null) {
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
    </MemoryRouter>,
  );
}

describe("AdminSidebar", () => {
  it("показывает администратору все разделы, включая «Кампании»", () => {
    renderSidebar("admin");

    expect(screen.getByRole("link", { name: "Обзор" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Кампании" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Сотрудники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Контрольные группы" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Производственный календарь" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Справочники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Отчёты" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Пользователи и доступы" })).toBeInTheDocument();
    expect(screen.getByText(/Текущая кампания/i)).toBeInTheDocument();

    // «Справочники» идут сразу после «Обзора»
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    const links = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent?.trim());
    expect(links.slice(0, 3)).toEqual(["Обзор", "Справочники", "Кампании"]);
  });

  it("показывает руководителю только доступные разделы", () => {
    renderSidebar("manager");

    expect(screen.getByRole("link", { name: "Сотрудники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Контрольные группы" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Производственный календарь" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Справочники" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Отчёты" })).toBeInTheDocument();

    expect(screen.queryByRole("link", { name: "Обзор" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Кампании" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Пользователи и доступы" })).not.toBeInTheDocument();
  });

  it("показывает сотруднику только группы и производственный календарь", () => {
    renderSidebar("employee");

    expect(screen.getByRole("link", { name: "Контрольные группы" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Производственный календарь" })).toBeInTheDocument();

    expect(screen.queryByRole("link", { name: "Обзор" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Кампании" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Сотрудники" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Справочники" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Отчёты" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Пользователи и доступы" })).not.toBeInTheDocument();
  });
});

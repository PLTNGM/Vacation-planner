import { describe, expect, it } from "vitest";

import { adminNavigation } from "./navigation";
import {
  getHomeRouteForRole,
  getWorkspaceTitleForRole,
  hasExactRole,
  hasRole,
} from "./permissions";

describe("RBAC permissions & navigation matrix", () => {
  it("возвращает домашний маршрут для каждой системной роли", () => {
    expect(getHomeRouteForRole("admin")).toBe("/dashboard");
    expect(getHomeRouteForRole("manager")).toBe("/dashboard");
    expect(getHomeRouteForRole("employee")).toBe("/dashboard");
  });

  it("возвращает заголовок кабинета для каждой системной роли", () => {
    expect(getWorkspaceTitleForRole("admin")).toBe("Кабинет администратора");
    expect(getWorkspaceTitleForRole("manager")).toBe("Кабинет руководителя");
    expect(getWorkspaceTitleForRole("employee")).toBe("Кабинет сотрудника");
    expect(getWorkspaceTitleForRole(null)).toBe("Планирование отпусков");
  });

  it("фильтрует пункты навигации по иерархии ролей (включая /admin/campaigns для admin)", () => {
    const paths = adminNavigation.map((item) => item.to);
    expect(paths).toContain("/admin/campaigns");

    const employeePaths = adminNavigation
      .filter((item) =>
        item.roles ? hasExactRole("employee", item.roles) : hasRole("employee", item.role),
      )
      .map((item) => item.to);
    expect(employeePaths).toEqual([
      "/dashboard",
      "/my-vacations",
      "/my-schedule",
      "/admin/groups",
      "/admin/calendar",
    ]);

    const managerPaths = adminNavigation
      .filter((item) =>
        item.roles ? hasExactRole("manager", item.roles) : hasRole("manager", item.role),
      )
      .map((item) => item.to);
    expect(managerPaths).toEqual([
      "/dashboard",
      "/admin/approvals",
      "/admin/graphics",
      "/admin/dictionaries",
      "/admin/employees",
      "/admin/groups",
      "/admin/calendar",
      "/admin/reports",
      "/admin/history",
    ]);

    const adminPaths = adminNavigation
      .filter((item) =>
        item.roles ? hasExactRole("admin", item.roles) : hasRole("admin", item.role),
      )
      .map((item) => item.to);
    expect(adminPaths).toEqual([
      "/dashboard",
      "/admin/approvals",
      "/admin/graphics",
      "/admin/dictionaries",
      "/admin/campaigns",
      "/admin/employees",
      "/admin/groups",
      "/admin/calendar",
      "/admin/reports",
      "/admin/history",
      "/admin/access",
    ]);
  });
});

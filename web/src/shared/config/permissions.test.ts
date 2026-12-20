import { describe, expect, it } from "vitest";

import { adminNavigation } from "./navigation";
import {
  getHomeRouteForRole,
  getWorkspaceTitleForRole,
  hasRole,
} from "./permissions";

describe("RBAC permissions & navigation matrix", () => {
  it("возвращает домашний маршрут для каждой системной роли", () => {
    expect(getHomeRouteForRole("admin")).toBe("/admin");
    expect(getHomeRouteForRole("manager")).toBe("/admin/reports");
    expect(getHomeRouteForRole("employee")).toBe("/admin/groups");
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
      .filter((item) => hasRole("employee", item.role))
      .map((item) => item.to);
    expect(employeePaths).toEqual(["/admin/groups", "/admin/calendar"]);

    const managerPaths = adminNavigation
      .filter((item) => hasRole("manager", item.role))
      .map((item) => item.to);
    expect(managerPaths).toEqual([
      "/admin/dictionaries",
      "/admin/employees",
      "/admin/groups",
      "/admin/calendar",
      "/admin/reports",
    ]);

    const adminPaths = adminNavigation
      .filter((item) => hasRole("admin", item.role))
      .map((item) => item.to);
    expect(adminPaths).toEqual([
      "/admin",
      "/admin/dictionaries",
      "/admin/campaigns",
      "/admin/employees",
      "/admin/groups",
      "/admin/calendar",
      "/admin/reports",
      "/admin/access",
    ]);
  });
});

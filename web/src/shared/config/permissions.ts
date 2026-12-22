/**
 * Системные роли вложены: администратор ⊃ руководитель ⊃ сотрудник
 * (сценарии A1/C1/R1, structure.md 5.1).
 */
export const roles = ["employee", "manager", "admin"] as const;

export type Role = (typeof roles)[number];
export type SystemRole = Role;

export const roleLabels: Record<Role, string> = {
  employee: "Сотрудник",
  manager: "Руководитель",
  admin: "Администратор",
};

export const roleWorkspaceTitles: Record<Role, string> = {
  employee: "Кабинет сотрудника",
  manager: "Кабинет руководителя",
  admin: "Кабинет администратора",
};

const roleHomeRoutes: Record<Role, string> = {
  employee: "/dashboard",
  manager: "/dashboard",
  admin: "/dashboard",
};

const roleLevel: Record<Role, number> = {
  employee: 0,
  manager: 1,
  admin: 2,
};

/** Достаточно ли роли пользователя для действия, требующего `required`. */
export function hasRole(actual: Role | null | undefined, required: Role): boolean {
  return actual ? roleLevel[actual] >= roleLevel[required] : false;
}

/** Точное совпадение системной роли со списком допустимых (без иерархии). */
export function hasExactRole(
  actual: Role | null | undefined,
  allowed: readonly Role[],
): boolean {
  return actual != null && allowed.includes(actual);
}

/** Домашний маршрут рабочего пространства для системной роли. */
export function getHomeRouteForRole(role: SystemRole): string {
  return roleHomeRoutes[role];
}

/** Заголовок рабочего пространства в шапке для системной роли. */
export function getWorkspaceTitleForRole(role: SystemRole | null | undefined): string {
  return role ? roleWorkspaceTitles[role] : "Планирование отпусков";
}

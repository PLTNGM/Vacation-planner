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

const roleLevel: Record<Role, number> = {
  employee: 0,
  manager: 1,
  admin: 2,
};

/** Достаточно ли роли пользователя для действия, требующего `required`. */
export function hasRole(actual: Role | null | undefined, required: Role): boolean {
  return actual ? roleLevel[actual] >= roleLevel[required] : false;
}

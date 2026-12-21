import type { SystemRole } from "@/shared/config/permissions";

export type ResponsibilityScopeKind = "none" | "all" | "department" | "groups";

export type ResponsibilityScope = {
  kind: ResponsibilityScopeKind;
  departmentId: number | null;
  groupIds: number[];
};

export const ROLE_DESCRIPTIONS: Record<SystemRole, string> = {
  employee: "Вносит пожелания и следит за статусом",
  manager: "Согласует заявки своей группы",
  admin: "Полный доступ к настройкам",
};

export const ROLE_ORDER: SystemRole[] = ["employee", "manager", "admin"];

export const AVATAR_PALETTE = [
  { background: "bg-avatar-1", text: "text-accent-ink" },
  { background: "bg-avatar-3", text: "text-[#6B6555]" },
  { background: "bg-avatar-2", text: "text-accent-ink" },
  { background: "bg-avatar-4", text: "text-[#6B6555]" },
] as const;

const SCOPE_STORAGE_KEY = "vlp:access-scopes:v1";

export const EMPTY_SCOPE: ResponsibilityScope = {
  kind: "none",
  departmentId: null,
  groupIds: [],
};

/** Значение области ответственности по умолчанию для роли. */
export function defaultScopeForRole(role: SystemRole): ResponsibilityScope {
  return role === "admin"
    ? { kind: "all", departmentId: null, groupIds: [] }
    : { ...EMPTY_SCOPE, groupIds: [] };
}

function readScopeMap(): Record<string, ResponsibilityScope> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(SCOPE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, ResponsibilityScope>;
  } catch {
    return {};
  }
}

/** Загружает сохранённую область ответственности учётной записи (локально до появления API-поля). */
export function readAccountScope(accountId: number, role: SystemRole): ResponsibilityScope {
  const stored = readScopeMap()[String(accountId)];
  if (!stored || typeof stored !== "object") {
    return defaultScopeForRole(role);
  }
  const kind: ResponsibilityScopeKind =
    stored.kind === "all" ||
    stored.kind === "department" ||
    stored.kind === "groups" ||
    stored.kind === "none"
      ? stored.kind
      : "none";
  return {
    kind,
    departmentId: typeof stored.departmentId === "number" ? stored.departmentId : null,
    groupIds: Array.isArray(stored.groupIds)
      ? stored.groupIds.filter((value): value is number => typeof value === "number")
      : [],
  };
}

/** Сохраняет область ответственности учётной записи в локальном хранилище браузера. */
export function writeAccountScope(accountId: number, scope: ResponsibilityScope): void {
  if (typeof window === "undefined") return;
  try {
    const map = readScopeMap();
    map[String(accountId)] = scope;
    window.localStorage.setItem(SCOPE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Хранилище недоступно (приватный режим) — состояние останется только в памяти формы.
  }
}

export function getInitials(value: string): string {
  const source = value.trim();
  if (!source) return "??";
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase();
  }
  const single = words[0] ?? "";
  return single.slice(0, 2).toUpperCase();
}

export function getAccountDisplayName(account: {
  employee_full_name: string | null;
  email: string;
}): string {
  return account.employee_full_name?.trim() || account.email;
}

export type ScopeLabelContext = {
  departments: Array<{ id: number; name: string }>;
  groups: Array<{ id: number; name: string }>;
};

/** Текстовая подпись области ответственности для колонки «Область». */
export function formatScopeLabel(
  scope: ResponsibilityScope,
  context: ScopeLabelContext,
): string {
  if (scope.kind === "all") return "Все подразделения";
  if (scope.kind === "department") {
    const department = context.departments.find((item) => item.id === scope.departmentId);
    return department ? department.name : "—";
  }
  if (scope.kind === "groups") {
    const names = context.groups
      .filter((group) => scope.groupIds.includes(group.id))
      .map((group) => group.name);
    if (names.length === 0) return "—";
    return names.length <= 2 ? names.join(", ") : `Контрольные группы (${names.length})`;
  }
  return "—";
}

/** Проверяет область ответственности перед сохранением; возвращает текст ошибки или null. */
export function validateScope(role: SystemRole, scope: ResponsibilityScope): string | null {
  if (role !== "manager") return null;
  if (scope.kind === "all") return null;
  if (scope.kind === "department") {
    return scope.departmentId === null
      ? "Выберите подразделение для области ответственности руководителя"
      : null;
  }
  if (scope.kind === "groups") {
    return scope.groupIds.length === 0
      ? "Выберите хотя бы одну контрольную группу для области ответственности руководителя"
      : null;
  }
  return "Нельзя выдать роль «Руководитель» без области ответственности";
}

export function scopesEqual(a: ResponsibilityScope, b: ResponsibilityScope): boolean {
  return (
    a.kind === b.kind &&
    a.departmentId === b.departmentId &&
    a.groupIds.length === b.groupIds.length &&
    a.groupIds.every((id) => b.groupIds.includes(id))
  );
}

/**
 * Справочные данные для форм администратора (A2, A4, A5).
 * Живут в моках, пока backend не отдаёт справочники; контракт повторяет scenario.md.
 */
export type DictionaryOption = {
  id: string;
  name: string;
};

export type DictionaryStatus = "active" | "archived";

/** Цвет роли для диаграммы Ганта: токен Tailwind + подпись для палитры формы. */
export type RoleColor = {
  key: string;
  hex: string;
  label: string;
  swatchClass: string;
  barClass: string;
};

export const mockRolePalette: RoleColor[] = [
  {
    key: "accent",
    hex: "#FFD000",
    label: "основной акцент",
    swatchClass: "bg-accent",
    barClass: "bg-accent",
  },
  {
    key: "ink",
    hex: "#151515",
    label: "графит",
    swatchClass: "bg-ink",
    barClass: "bg-ink",
  },
  {
    key: "muted",
    hex: "#7A766C",
    label: "серо-коричневый",
    swatchClass: "bg-muted",
    barClass: "bg-muted",
  },
  {
    key: "gold",
    hex: "#C9A227",
    label: "тёмное золото",
    swatchClass: "bg-accent-pressed",
    barClass: "bg-accent-pressed",
  },
  {
    key: "ink-soft",
    hex: "#4A4740",
    label: "тёмный песочный",
    swatchClass: "bg-ink-soft",
    barClass: "bg-ink-soft",
  },
  {
    key: "accent-hover",
    hex: "#E7C94A",
    label: "светлое золото",
    swatchClass: "bg-accent-hover",
    barClass: "bg-accent-hover",
  },
];

export type RoleRecord = {
  id: string;
  name: string;
  colorKey: string;
  groups: number;
  status: DictionaryStatus;
};

export const mockRoles: RoleRecord[] = [
  { id: "role-analyst", name: "Аналитик", colorKey: "accent", groups: 9, status: "active" },
  { id: "role-developer", name: "Программист", colorKey: "ink", groups: 12, status: "active" },
  { id: "role-techwriter", name: "Техпис", colorKey: "muted", groups: 5, status: "active" },
  { id: "role-qa", name: "Тестировщик", colorKey: "gold", groups: 6, status: "active" },
  {
    id: "role-pm",
    name: "Руководитель проекта",
    colorKey: "ink-soft",
    groups: 3,
    status: "active",
  },
  { id: "role-devops", name: "DevOps", colorKey: "accent-hover", groups: 4, status: "active" },
  {
    id: "role-sysanalyst",
    name: "Системный аналитик",
    colorKey: "accent",
    groups: 3,
    status: "active",
  },
  { id: "role-ux", name: "UX-дизайнер", colorKey: "muted", groups: 2, status: "archived" },
  { id: "role-support", name: "Поддержка", colorKey: "ink", groups: 2, status: "archived" },
];

export type DepartmentRecord = {
  id: string;
  name: string;
  parentId: string | null;
  employees: number;
  status: DictionaryStatus;
};

export const mockDepartmentRecords: DepartmentRecord[] = [
  { id: "d-finance", name: "Финансы", parentId: null, employees: 48, status: "active" },
  { id: "d-it", name: "ИТ", parentId: null, employees: 86, status: "active" },
  {
    id: "d-reporting",
    name: "Отчётность",
    parentId: "d-finance",
    employees: 32,
    status: "active",
  },
  { id: "d-hr", name: "HR", parentId: null, employees: 14, status: "active" },
  { id: "d-support", name: "Поддержка", parentId: "d-it", employees: 34, status: "active" },
  {
    id: "d-old-analytics",
    name: "Аналитика (архив)",
    parentId: null,
    employees: 0,
    status: "archived",
  },
];

export type PositionRecord = {
  id: string;
  name: string;
  employees: number;
  status: DictionaryStatus;
};

export const mockPositions: PositionRecord[] = [
  { id: "p-lead-analyst", name: "Ведущий аналитик", employees: 12, status: "active" },
  { id: "p-analyst", name: "Аналитик", employees: 28, status: "active" },
  { id: "p-head", name: "Руководитель отдела", employees: 9, status: "active" },
  { id: "p-dev", name: "Программист", employees: 54, status: "active" },
  { id: "p-techwriter", name: "Технический писатель", employees: 11, status: "active" },
  { id: "p-economist", name: "Экономист", employees: 18, status: "active" },
  { id: "p-accountant", name: "Главный бухгалтер", employees: 4, status: "active" },
  { id: "p-qa", name: "Тестировщик", employees: 16, status: "active" },
  { id: "p-devops", name: "DevOps-инженер", employees: 8, status: "active" },
  { id: "p-support", name: "Специалист поддержки", employees: 22, status: "active" },
];

export const mockDepartments: DictionaryOption[] = [
  { id: "d-finance", name: "Финансы" },
  { id: "d-it", name: "ИТ" },
  { id: "d-reporting", name: "Отчётность" },
  { id: "d-hr", name: "HR" },
  { id: "d-support", name: "Поддержка" },
];

export const mockManagers: DictionaryOption[] = [
  { id: "e-morozova", name: "Морозова Елена Павловна" },
  { id: "e-kuznetsova", name: "Кузнецова Анна Сергеевна" },
  { id: "e-sokolov", name: "Соколов Дмитрий Сергеевич" },
  { id: "e-volkov", name: "Волков Павел Игоревич" },
];

export const mockTeamRoles: DictionaryOption[] = mockRoles
  .filter((role) => role.status === "active")
  .map((role) => ({ id: role.id, name: role.name }));

/** Нормы дополнительного отпуска — справочник A4, допускается только 8 / 16 / 24. */
export const mockExtraDaysOptions = ["8", "16", "24"] as const;

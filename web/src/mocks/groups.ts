/**
 * Демо-данные карточки контрольной группы (A5): состав, роли и матрица
 * «Роль → сотрудники». Повторяют макет FigCraft, пока backend не готов.
 */
import { mockRolePalette } from "@/mocks/dictionaries";
import { employeeEmail, mockEmployees } from "@/mocks/employees";

export type GroupRole = {
  id: string;
  name: string;
  colorKey: string;
};

export type GroupMember = {
  id: string;
  /** Ссылка на сотрудника из справочника (mocks/employees), если есть. */
  employeeId: string | null;
  fullName: string;
  email: string;
  initials: string;
  avatarClass: string;
  roleId: string;
};

export const mockGroupRoles: GroupRole[] = [
  { id: "role-analyst", name: "Аналитик", colorKey: "accent" },
  { id: "role-developer", name: "Программист", colorKey: "ink" },
  { id: "role-techwriter", name: "Техпис", colorKey: "muted" },
  { id: "role-qa", name: "Тестировщик", colorKey: "gold" },
  { id: "role-pm", name: "Руководитель проекта", colorKey: "ink-soft" },
  { id: "role-devops", name: "DevOps", colorKey: "accent-hover" },
];

const AVATAR_CLASSES = ["bg-avatar-1", "bg-avatar-3", "bg-avatar-2", "bg-avatar-4"] as const;

export function roleSwatchClass(colorKey: string): string {
  return (
    mockRolePalette.find((color) => color.key === colorKey)?.swatchClass ?? "bg-accent"
  );
}

export function roleName(roleId: string): string {
  return mockGroupRoles.find((role) => role.id === roleId)?.name ?? "Без роли";
}

export function initialsOf(fullName: string): string {
  const [last = "", first = ""] = fullName.split(" ");
  return `${(first[0] ?? last[0] ?? "").toUpperCase()}${(last[0] ?? "").toUpperCase()}`;
}

export function shortName(fullName: string): string {
  const [last = "", first = ""] = fullName.trim().split(/\s+/);
  return first ? `${first} ${last}` : last;
}

export function avatarClassFor(index: number): string {
  return AVATAR_CLASSES[index % AVATAR_CLASSES.length];
}

/** Состав группы «Платёжный контур» из макета A5 (9 участников). */
export const mockGroupMembers: GroupMember[] = [
  {
    id: "m-1",
    employeeId: "e-kuznetsova",
    fullName: "Анна Кузнецова",
    email: "a.kuznetsova@company.ru",
    initials: "АК",
    avatarClass: "bg-avatar-1",
    roleId: "role-analyst",
  },
  {
    id: "m-2",
    employeeId: "e-sokolov",
    fullName: "Дмитрий Соколов",
    email: "d.sokolov@company.ru",
    initials: "ДС",
    avatarClass: "bg-avatar-3",
    roleId: "role-developer",
  },
  {
    id: "m-3",
    employeeId: "e-lebedeva",
    fullName: "Мария Лебедева",
    email: "m.lebedeva@company.ru",
    initials: "МЛ",
    avatarClass: "bg-avatar-2",
    roleId: "role-techwriter",
  },
  {
    id: "m-4",
    employeeId: null,
    fullName: "Игорь Новиков",
    email: "i.novikov@company.ru",
    initials: "ИН",
    avatarClass: "bg-avatar-4",
    roleId: "role-developer",
  },
  {
    id: "m-5",
    employeeId: "e-krylov",
    fullName: "Сергей Крылов",
    email: "s.krylov@company.ru",
    initials: "СК",
    avatarClass: "bg-avatar-1",
    roleId: "role-developer",
  },
  {
    id: "m-6",
    employeeId: "e-zaytseva",
    fullName: "Ольга Зайцева",
    email: "o.zaytseva@company.ru",
    initials: "ОЗ",
    avatarClass: "bg-avatar-3",
    roleId: "role-qa",
  },
  {
    id: "m-7",
    employeeId: "e-volkov",
    fullName: "Павел Волков",
    email: "p.volkov@company.ru",
    initials: "ПВ",
    avatarClass: "bg-avatar-2",
    roleId: "role-developer",
  },
  {
    id: "m-8",
    employeeId: "e-morozova",
    fullName: "Елена Морозова",
    email: "e.morozova@company.ru",
    initials: "ЕМ",
    avatarClass: "bg-avatar-4",
    roleId: "role-qa",
  },
  {
    id: "m-9",
    employeeId: "e-ivanov",
    fullName: "Пётр Иванов",
    email: "p.ivanov@company.ru",
    initials: "ПИ",
    avatarClass: "bg-avatar-1",
    roleId: "role-analyst",
  },
];

/** Состав группы «Контур отчётности» (26 участников, 5 ролей). */
const GROUP_2_ROLE_IDS = [
  "role-analyst",
  "role-developer",
  "role-techwriter",
  "role-qa",
  "role-pm",
];

const mockGroup2Members: GroupMember[] = Array.from({ length: 26 }, (_, index) => {
  const employee = mockEmployees[index % mockEmployees.length];
  const roleId = GROUP_2_ROLE_IDS[index % GROUP_2_ROLE_IDS.length];
  return {
    id: `g2-m-${index + 1}`,
    employeeId: employee.id,
    fullName: shortName(employee.fullName),
    email: employeeEmail(employee.id),
    initials: initialsOf(employee.fullName),
    avatarClass: avatarClassFor(index),
    roleId,
  };
});

/** Составы по группам: подробности есть только у первых двух групп. */
export const mockGroupMembersByGroup: Record<string, GroupMember[]> = {
  "g-1": mockGroupMembers,
  "g-2": mockGroup2Members,
};

/** Краткая сводка карточки для группы «Платёжный контур». */
export const mockGroupSummary = {
  id: "g-1",
  name: "Платёжный контур",
  managerName: "Анна Кузнецова",
  managerInitials: "АК",
  status: "active" as const,
  campaignYear: 2027,
  inCampaign: true,
};

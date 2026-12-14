/**
 * Демонстрационные данные каркаса. Позже заменяются MSW-моками (src/mocks)
 * и реальными запросами `entities/<entity>/model/queries.ts`.
 */
export type MockGroupStatus = "active" | "archived";

export type MockGroup = {
  id: string;
  name: string;
  members: number;
  roles: number;
  manager: string | null;
  inCampaign: boolean;
  status: MockGroupStatus;
};

export const mockCampaign = {
  year: 2027,
  intakeUntil: "31 октября",
  deadlineInDays: 12,
  filled: 166,
  total: 214,
  percent: 77.6,
} as const;

export const mockGroups: MockGroup[] = [
  {
    id: "g-1",
    name: "Платёжный контур",
    members: 9,
    roles: 4,
    manager: "Анна Кузнецова",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-2",
    name: "Контур отчётности",
    members: 26,
    roles: 5,
    manager: "Ольга Зайцева",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-3",
    name: "Мобильный контур",
    members: 18,
    roles: 3,
    manager: "Павел Волков",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-4",
    name: "Интеграционный контур",
    members: 22,
    roles: 3,
    manager: "Анна Кузнецова",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-5",
    name: "Разработка",
    members: 42,
    roles: 6,
    manager: "Дмитрий Соколов",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-6",
    name: "Аналитика",
    members: 37,
    roles: 3,
    manager: "Анна Кузнецова",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-7",
    name: "Поддержка",
    members: 24,
    roles: 2,
    manager: "Ольга Зайцева",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-8",
    name: "DevOps",
    members: 12,
    roles: 2,
    manager: "Сергей Крылов",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-9",
    name: "Техписы",
    members: 6,
    roles: 1,
    manager: "Мария Лебедева",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-10",
    name: "HR-контур",
    members: 18,
    roles: 2,
    manager: "Елена Морозова",
    inCampaign: true,
    status: "active",
  },
  {
    id: "g-11",
    name: "Архив 2025",
    members: 0,
    roles: 0,
    manager: "Анна Кузнецова",
    inCampaign: false,
    status: "archived",
  },
  {
    id: "g-12",
    name: "Пилот «Отчётность»",
    members: 0,
    roles: 0,
    manager: null,
    inCampaign: false,
    status: "archived",
  },
];

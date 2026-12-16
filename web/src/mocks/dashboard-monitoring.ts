/**
 * Демо-данные дашборда A9 «Мониторинг кампании» (фрейм 7583):
 * показатели, левая карточка кампаний и таблица заполнения пожеланий.
 */

export type WishStatus = "draft" | "empty";

export type RoleProgressTone = "ink" | "accent" | "faint" | "disabled";

export type MonitoringEmployee = {
  id: string;
  fullName: string;
  initials: string;
  avatarClass: string;
  department: string;
  position: string;
  filledDays: number;
  normDays: number;
  tone: RoleProgressTone;
  status: WishStatus;
};

export const mockMonitoringSummary = {
  year: 2027,
  intakeUntil: "31 октября",
  approvalUntil: "15 ноября",
  total: 214,
  filled: 166,
  percent: 77.6,
  deltaWeek: 12,
  review: 0,
  rework: 0,
  approved: 0,
  missing: 48,
  groups: 3,
  asOf: "19 октября 2026",
  deadlineShort: "31 октября",
  deadlineInDays: 12,
  intakeRange: "01–31 октября",
  approvalRange: "01–15 ноября",
} as const;

export const mockStatusChips: {
  value: string;
  label: string;
  count: number;
  tone: "active" | "neutral" | "warning";
}[] = [
  { value: "all", label: "Все", count: 214, tone: "active" },
  { value: "filled", label: "Заполнили", count: 166, tone: "neutral" },
  { value: "review", label: "На проверке", count: 0, tone: "neutral" },
  { value: "rework", label: "На доработке", count: 0, tone: "neutral" },
  { value: "approved", label: "Согласовано", count: 0, tone: "neutral" },
  { value: "missing", label: "Не заполнили", count: 48, tone: "warning" },
];

export const mockDepartmentsFilter = [
  "Финансы",
  "ИТ",
  "Отчётность",
  "HR",
  "Разработка",
];

export const mockDashboardCampaigns = [
  { id: "g-2027", year: 2027, stage: "Сбор пожеланий", percent: 78, active: true },
  { id: "g-2026", year: 2026, stage: "Завершена", percent: 100, active: false },
  { id: "g-2025", year: 2025, stage: "Завершена", percent: 100, active: false },
];

export const mockMonitoringEmployees: MonitoringEmployee[] = [
  {
    id: "e-kuznetsova",
    fullName: "Анна Кузнецова",
    initials: "АК",
    avatarClass: "bg-avatar-1 text-accent-ink",
    department: "Финансы",
    position: "Ведущий аналитик",
    filledDays: 22,
    normDays: 28,
    tone: "ink",
    status: "draft",
  },
  {
    id: "e-sokolov",
    fullName: "Дмитрий Соколов",
    initials: "ДС",
    avatarClass: "bg-avatar-3 text-ink-soft",
    department: "ИТ",
    position: "Системный аналитик",
    filledDays: 18,
    normDays: 28,
    tone: "accent",
    status: "draft",
  },
  {
    id: "e-lebedeva",
    fullName: "Мария Лебедева",
    initials: "МЛ",
    avatarClass: "bg-avatar-2 text-accent-ink",
    department: "Отчётность",
    position: "Технический писатель",
    filledDays: 28,
    normDays: 28,
    tone: "ink",
    status: "draft",
  },
  {
    id: "ext-novikov",
    fullName: "Игорь Новиков",
    initials: "ИН",
    avatarClass: "bg-avatar-4 text-ink-soft",
    department: "ИТ",
    position: "Программист",
    filledDays: 6,
    normDays: 28,
    tone: "faint",
    status: "draft",
  },
  {
    id: "e-morozova",
    fullName: "Елена Морозова",
    initials: "ЕМ",
    avatarClass: "bg-surface-muted text-muted",
    department: "HR",
    position: "HR-специалист",
    filledDays: 0,
    normDays: 28,
    tone: "disabled",
    status: "empty",
  },
  {
    id: "e-volkov",
    fullName: "Павел Волков",
    initials: "ПВ",
    avatarClass: "bg-avatar-1 text-accent-ink",
    department: "Разработка",
    position: "Разработчик",
    filledDays: 21,
    normDays: 28,
    tone: "disabled",
    status: "draft",
  },
  {
    id: "e-zaytseva",
    fullName: "Ольга Зайцева",
    initials: "ОЗ",
    avatarClass: "bg-avatar-3 text-ink-soft",
    department: "Отчётность",
    position: "Аналитик",
    filledDays: 28,
    normDays: 28,
    tone: "ink",
    status: "draft",
  },
  {
    id: "e-krylov",
    fullName: "Сергей Крылов",
    initials: "СК",
    avatarClass: "bg-avatar-2 text-accent-ink",
    department: "ИТ",
    position: "Ведущий программист",
    filledDays: 14,
    normDays: 28,
    tone: "accent",
    status: "draft",
  },
];

export const monitoringToneClass: Record<RoleProgressTone, string> = {
  ink: "bg-ink",
  accent: "bg-accent",
  faint: "bg-faint",
  disabled: "bg-disabled",
};

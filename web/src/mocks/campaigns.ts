/**
 * Демо-данные раздела «Кампании» (A8): список кампаний, черновик и предпросмотр.
 * Значения повторяют макет FigCraft (фреймы 6553, 3593, 6709).
 */

export type CampaignStatus = "draft" | "active" | "done";

export type CampaignRecord = {
  id: string;
  year: number;
  note: string;
  intake: string;
  approval: string;
  employees: number;
  groups: number;
  status: CampaignStatus;
};

export const mockCampaigns: CampaignRecord[] = [
  {
    id: "c-2027",
    year: 2027,
    note: "Создана 15.09.2026",
    intake: "01.10 — 31.10.2026",
    approval: "01.11 — 15.11.2026",
    employees: 214,
    groups: 3,
    status: "draft",
  },
  {
    id: "c-2026",
    year: 2026,
    note: "Завершена 30.11.2025",
    intake: "06.10 — 31.10.2025",
    approval: "01.11 — 30.11.2025",
    employees: 206,
    groups: 3,
    status: "done",
  },
  {
    id: "c-2025",
    year: 2025,
    note: "Завершена 30.11.2024",
    intake: "07.10 — 31.10.2024",
    approval: "01.11 — 30.11.2024",
    employees: 198,
    groups: 3,
    status: "done",
  },
  {
    id: "c-2024",
    year: 2024,
    note: "Завершена 30.11.2023",
    intake: "09.10 — 31.10.2023",
    approval: "01.11 — 30.11.2023",
    employees: 190,
    groups: 2,
    status: "done",
  },
  {
    id: "c-2023",
    year: 2023,
    note: "Завершена 30.11.2022",
    intake: "10.10 — 31.10.2022",
    approval: "01.11 — 30.11.2022",
    employees: 184,
    groups: 2,
    status: "done",
  },
  {
    id: "c-2022",
    year: 2022,
    note: "Завершена 30.11.2021",
    intake: "11.10 — 31.10.2021",
    approval: "01.11 — 30.11.2021",
    employees: 176,
    groups: 2,
    status: "done",
  },
  {
    id: "c-2021",
    year: 2021,
    note: "Завершена 30.11.2020",
    intake: "12.10 — 31.10.2020",
    approval: "01.11 — 30.11.2020",
    employees: 168,
    groups: 2,
    status: "done",
  },
];

export type CampaignDraft = {
  year: string;
  wishFrom: string;
  wishTo: string;
  approveFrom: string;
  approveTo: string;
  minContinuous: string;
  maxPeriods: string;
  adminName: string;
  adminInitials: string;
};

export const mockCampaignDraft: CampaignDraft = {
  year: "2027",
  wishFrom: "01.10.2026",
  wishTo: "31.10.2026",
  approveFrom: "01.11.2026",
  approveTo: "15.11.2026",
  minContinuous: "14",
  maxPeriods: "3",
  adminName: "Ярослав Вотинов",
  adminInitials: "ЯВ",
};

export type CampaignPreviewGroup = {
  id: string;
  name: string;
  employees: number;
  manager: string;
  roles: number;
};

export const mockCampaignPreviewGroups: CampaignPreviewGroup[] = [
  { id: "g-1", name: "Платёжный контур", employees: 76, manager: "Анна Кузнецова", roles: 4 },
  { id: "g-5", name: "Разработка", employees: 92, manager: "Дмитрий Соколов", roles: 6 },
  { id: "g-6", name: "Аналитика", employees: 46, manager: "Анна Кузнецова", roles: 3 },
];

export const mockCampaignPreview = {
  employees: 214,
  groups: 3,
  roles: 9,
  calendarEdition: "Редакция 12.11.2026 · 365 дней",
  adminName: "Ярослав Вотинов",
};

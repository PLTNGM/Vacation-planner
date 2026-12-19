export type DictionaryStatus = "active" | "archived";

export type DepartmentRecord = {
  id: string;
  name: string;
  parentId: string | null;
  employees: number;
  status: DictionaryStatus;
};

export const defaultDepartmentRecords: DepartmentRecord[] = [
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

export const defaultPositions: PositionRecord[] = [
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

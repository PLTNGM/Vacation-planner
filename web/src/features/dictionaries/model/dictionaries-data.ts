export type DictionaryStatus = "active" | "archived";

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

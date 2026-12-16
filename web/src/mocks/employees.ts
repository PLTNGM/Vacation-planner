/**
 * Список сотрудников (A2, шаг 1). Демонстрационные данные: backend
 * справочника ещё нет, состав и цифры согласованы с моками дашборда.
 */

export type EmployeeStatus = "active" | "dismissed";

export type MockEmployee = {
  id: string;
  fullName: string;
  personnelNumber: string;
  department: string;
  position: string;
  groups: number;
  hasAccount: boolean;
  status: EmployeeStatus;
};

/** Рабочие e-mail сотрудников для карточек и групп (демо). */
export const mockEmployeeEmails: Record<string, string> = {
  "e-kuznetsova": "a.kuznetsova@company.ru",
  "e-sokolov": "d.sokolov@company.ru",
  "e-morozova": "e.morozova@company.ru",
  "e-volkov": "p.volkov@company.ru",
  "e-zaytseva": "o.zaytseva@company.ru",
  "e-ivanov": "p.ivanov@company.ru",
  "e-smirnova": "o.smirnova@company.ru",
  "e-kuznetsov": "i.kuznetsov@company.ru",
  "e-petrova": "a.petrova@company.ru",
  "e-fedorova": "m.fedorova@company.ru",
  "e-krylov": "s.krylov@company.ru",
  "e-lebedeva": "m.lebedeva@company.ru",
};

export function employeeEmail(employeeId: string): string {
  return mockEmployeeEmails[employeeId] ?? `${employeeId}@company.ru`;
}

export const mockEmployees: MockEmployee[] = [
  {
    id: "e-kuznetsova",
    fullName: "Кузнецова Анна Сергеевна",
    personnelNumber: "004217",
    department: "Финансы",
    position: "Ведущий аналитик",
    groups: 3,
    hasAccount: true,
    status: "active",
  },
  {
    id: "e-sokolov",
    fullName: "Соколов Дмитрий Сергеевич",
    personnelNumber: "004102",
    department: "ИТ",
    position: "Руководитель разработки",
    groups: 2,
    hasAccount: true,
    status: "active",
  },
  {
    id: "e-morozova",
    fullName: "Морозова Елена Павловна",
    personnelNumber: "003988",
    department: "HR",
    position: "Руководитель отдела",
    groups: 1,
    hasAccount: true,
    status: "active",
  },
  {
    id: "e-volkov",
    fullName: "Волков Павел Игоревич",
    personnelNumber: "004155",
    department: "ИТ",
    position: "Программист",
    groups: 2,
    hasAccount: true,
    status: "active",
  },
  {
    id: "e-zaytseva",
    fullName: "Зайцева Ольга Викторовна",
    personnelNumber: "004203",
    department: "Отчётность",
    position: "Главный бухгалтер",
    groups: 1,
    hasAccount: true,
    status: "active",
  },
  {
    id: "e-ivanov",
    fullName: "Иванов Пётр Алексеевич",
    personnelNumber: "004213",
    department: "Финансы",
    position: "Аналитик",
    groups: 1,
    hasAccount: false,
    status: "active",
  },
  {
    id: "e-smirnova",
    fullName: "Смирнова Ольга Дмитриевна",
    personnelNumber: "004251",
    department: "Поддержка",
    position: "Специалист поддержки",
    groups: 2,
    hasAccount: true,
    status: "active",
  },
  {
    id: "e-kuznetsov",
    fullName: "Кузнецов Илья Андреевич",
    personnelNumber: "004266",
    department: "ИТ",
    position: "Тестировщик",
    groups: 1,
    hasAccount: false,
    status: "active",
  },
  {
    id: "e-petrova",
    fullName: "Петрова Анна Максимовна",
    personnelNumber: "004218",
    department: "Отчётность",
    position: "Технический писатель",
    groups: 1,
    hasAccount: true,
    status: "active",
  },
  {
    id: "e-fedorova",
    fullName: "Фёдорова Мария Сергеевна",
    personnelNumber: "004239",
    department: "Финансы",
    position: "Экономист",
    groups: 0,
    hasAccount: false,
    status: "active",
  },
  {
    id: "e-krylov",
    fullName: "Крылов Сергей Николаевич",
    personnelNumber: "004077",
    department: "ИТ",
    position: "DevOps-инженер",
    groups: 2,
    hasAccount: true,
    status: "dismissed",
  },
  {
    id: "e-lebedeva",
    fullName: "Лебедева Мария Олеговна",
    personnelNumber: "003912",
    department: "Отчётность",
    position: "Технический писатель",
    groups: 1,
    hasAccount: true,
    status: "dismissed",
  },
];

/** Сводка по справочнику — плитки над таблицей. */
export const mockEmployeesSummary = {
  total: 214,
  inCampaign: 166,
  withoutAccount: 12,
  dismissed: 9,
} as const;

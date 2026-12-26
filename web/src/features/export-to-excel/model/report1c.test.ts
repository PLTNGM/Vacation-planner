import { describe, expect, it } from "vitest";

import type {
  EmployeeResponse,
  VacationRequestResponse,
  VacationRequestStatus,
} from "@/shared/api/types";

import {
  REPORT_1C_COLUMNS,
  buildReport1cFormatCheck,
  buildReport1cRows,
  serializeReport1cGroups,
  type Report1cGroupMembership,
  type ReportRow,
} from "./report";

function makeEmployee(overrides: Partial<EmployeeResponse> = {}): EmployeeResponse {
  return {
    id: 1,
    last_name: "Кузнецова",
    first_name: "Анна",
    middle_name: "Ивановна",
    full_name: "Кузнецова Анна Ивановна",
    email: "kuznetsova@vacation.ru",
    tab_number: "004217",
    department: "Финансы",
    position: "Ведущий аналитик",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeReportRow(
  employeeOverrides: Partial<EmployeeResponse> = {},
  status: VacationRequestStatus = "approved",
  comment: string | null = "перенесён",
): ReportRow {
  const employee = makeEmployee(employeeOverrides);
  const request: VacationRequestResponse = {
    id: 10,
    employee_id: employee.id,
    employee_full_name: employee.full_name,
    planning_year: 2026,
    status,
    periods: [
      {
        id: 100,
        start_date: "2026-06-01",
        end_date: "2026-06-28",
        calendar_days: 28,
        vacation_days: 26,
        excluded_holidays: 2,
        unverified_years: [],
        needs_revision: false,
        revision_note: null,
        sort_order: 0,
      },
    ],
    total_calendar_days: 28,
    total_vacation_days: 26,
    total_excluded_holidays: 2,
    unverified_years: [],
    comment,
    submitted_at: "2026-11-01T10:00:00Z",
    reviewer_id: 2,
    reviewer_full_name: "Ярослав Вотинов",
    reviewed_at: "2026-12-01T10:00:00Z",
    decision_comment: null,
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  };
  return { request, period: request.periods[0] as ReportRow["period"], employee };
}

describe("формат выгрузки 1С: ЗУП 3.1 (#120)", () => {
  it("содержит 14 колонок в эталонном порядке и заголовках", () => {
    expect(REPORT_1C_COLUMNS).toHaveLength(14);
    expect(REPORT_1C_COLUMNS.map((column) => column.label)).toEqual([
      "Табельный номер",
      "ФИО",
      "Подразделение",
      "Должность",
      "Контрольные группы (роли)",
      "Вид отпуска",
      "Дата начала",
      "Дата окончания",
      "Календарных дней",
      "Списываемых дней",
      "Исключено праздников",
      "Статус заявки",
      "Статус сотрудника",
      "Комментарий",
    ]);
  });

  it("сериализует контрольные группы и роли в формат 1С", () => {
    const memberships: Report1cGroupMembership[] = [
      { name: "Платёжный контур", roles: ["Программист", "Аналитик"] },
      { name: "Архитектурный комитет", roles: ["Техпис"] },
    ];
    expect(serializeReport1cGroups(memberships)).toBe(
      "Архитектурный комитет (Техпис); Платёжный контур (Аналитик, Программист)",
    );
    expect(serializeReport1cGroups([])).toBe("");
  });

  it("строит строку формата 1С с датами ДД.ММ.ГГГГ, статусами и видом отпуска", () => {
    const rows = buildReport1cRows(
      [
        makeReportRow(),
        makeReportRow({ id: 2, tab_number: "004218", is_active: false }, "pending", null),
      ],
      new Map([
        [
          1,
          [{ name: "Платёжный контур", roles: ["Аналитик"] }],
        ],
      ]),
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      tabNumber: "004217",
      fullName: "Кузнецова Анна Ивановна",
      department: "Финансы",
      position: "Ведущий аналитик",
      controlGroups: "Платёжный контур (Аналитик)",
      vacationType: "Ежегодный оплачиваемый",
      startDate: "01.06.2026",
      endDate: "28.06.2026",
      calendarDays: 28,
      vacationDays: 26,
      excludedHolidays: 2,
      requestStatus: "Согласована",
      employeeStatus: "Активен",
      comment: "перенесён",
    });
    expect(rows[1]).toMatchObject({
      controlGroups: "",
      requestStatus: "На согласовании",
      employeeStatus: "В архиве",
      comment: "",
    });
  });

  it("отмечает незаполненные кадровые поля и неизвестные статусы в сверке", () => {
    const cleanCheck = buildReport1cFormatCheck(buildReport1cRows([makeReportRow()]));
    expect(cleanCheck.isOk).toBe(true);
    expect(cleanCheck.issues).toEqual([]);
    expect(cleanCheck.issuesCount).toBe(0);
    expect(cleanCheck.columnsCount).toBe(14);
    expect(cleanCheck.sheets).toEqual(["График отпусков", "Сводка"]);
    expect(cleanCheck.checks.every((item) => item.status === "ok")).toBe(true);

    const gapRows = buildReport1cRows([
      makeReportRow({ tab_number: null, position: null }),
    ]);
    const gapCheck = buildReport1cFormatCheck(gapRows);
    expect(gapCheck.isOk).toBe(false);
    expect(gapCheck.issuesCount).toBe(2);
    expect(gapCheck.issues.map((issue) => issue.field)).toEqual([
      "tabNumber",
      "position",
    ]);
    expect(gapCheck.issues.map((issue) => issue.fieldLabel)).toEqual([
      "табельный номер",
      "должность",
    ]);
    const hrCheck = gapCheck.checks.find((item) => item.id === "hr");
    expect(hrCheck?.status).toBe("warning");
    expect(hrCheck?.detail).toContain("табельный номер — 1");
    expect(hrCheck?.detail).toContain("должность — 1");
  });
});

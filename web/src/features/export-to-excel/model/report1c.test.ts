import { describe, expect, it } from "vitest";

import type {
  EmployeeResponse,
  VacationRequestResponse,
  VacationRequestStatus,
} from "@/shared/api/types";

import {
  REPORT_1C_COLUMNS,
  buildReport1cRows,
  mapServerFormatCheck,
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

  it("маппит ответ серверной сверки формата 1С и snake_case поля (#111, #120)", () => {
    const cleanCheck = mapServerFormatCheck({
      columns_count: 14,
      sheets: ["График отпусков", "Сводка"],
      rows_count: 1,
      issues_count: 0,
      is_ok: true,
      issues: [],
      checks: [
        {
          id: "structure",
          label: "Структура и заголовки",
          status: "ok",
          detail: "Лист «График отпусков»: 14 колонок в порядке шаблона · лист «Сводка»",
        },
        {
          id: "hr",
          label: "Кадровые поля",
          status: "ok",
          detail: "Табельный номер, подразделение и должность заполнены у всех строк",
        },
        {
          id: "periods",
          label: "Периоды и дни",
          status: "ok",
          detail: "Даты в формате ДД.ММ.ГГГГ, дни — целые числа",
        },
        {
          id: "statuses",
          label: "Статусы и вид отпуска",
          status: "ok",
          detail: "Вид отпуска «Ежегодный оплачиваемый» · статусы переводятся в подписи 1С",
        },
      ],
    });
    expect(cleanCheck.isOk).toBe(true);
    expect(cleanCheck.issues).toEqual([]);
    expect(cleanCheck.issuesCount).toBe(0);
    expect(cleanCheck.columnsCount).toBe(14);
    expect(cleanCheck.rowsCount).toBe(1);
    expect(cleanCheck.sheets).toEqual(["График отпусков", "Сводка"]);
    expect(cleanCheck.checks.every((item) => item.status === "ok")).toBe(true);

    const gapCheck = mapServerFormatCheck({
      columns_count: 14,
      sheets: ["График отпусков", "Сводка"],
      rows_count: 1,
      issues_count: 3,
      is_ok: false,
      issues: [
        {
          row_key: "10-100",
          employee_name: "Кузнецова Анна Ивановна",
          field: "tab_number",
          field_label: "табельный номер",
        },
        {
          row_key: "10-100",
          employee_name: "Кузнецова Анна Ивановна",
          field: "department",
          field_label: "подразделение",
        },
        {
          row_key: "10-100",
          employee_name: "Кузнецова Анна Ивановна",
          field: "position",
          field_label: "должность",
        },
      ],
      checks: [
        {
          id: "hr",
          label: "Кадровые поля",
          status: "warning",
          detail: "Не заполнено: табельный номер — 1, подразделение — 1, должность — 1",
        },
      ],
    });
    expect(gapCheck.isOk).toBe(false);
    expect(gapCheck.issuesCount).toBe(3);
    expect(gapCheck.issues).toEqual([
      {
        rowKey: "10-100",
        employeeName: "Кузнецова Анна Ивановна",
        field: "tabNumber",
        fieldLabel: "табельный номер",
      },
      {
        rowKey: "10-100",
        employeeName: "Кузнецова Анна Ивановна",
        field: "department",
        fieldLabel: "подразделение",
      },
      {
        rowKey: "10-100",
        employeeName: "Кузнецова Анна Ивановна",
        field: "position",
        fieldLabel: "должность",
      },
    ]);
    const hrCheck = gapCheck.checks.find((item) => item.id === "hr");
    expect(hrCheck?.status).toBe("warning");
    expect(hrCheck?.detail).toContain("табельный номер — 1");
    expect(hrCheck?.detail).toContain("подразделение — 1");
    expect(hrCheck?.detail).toContain("должность — 1");
  });
});

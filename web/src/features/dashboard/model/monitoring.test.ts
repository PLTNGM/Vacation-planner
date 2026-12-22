import { describe, expect, it } from "vitest";

import type { EmployeeResponse, VacationRequestResponse } from "@/shared/api/types";

import { buildMonitoringData } from "./monitoring";

function makeEmployee(id: number, overrides: Partial<EmployeeResponse> = {}): EmployeeResponse {
  return {
    id,
    last_name: `Фамилия${id}`,
    first_name: "Имя",
    middle_name: null,
    full_name: `Фамилия${id} Имя`,
    email: `emp${id}@company.ru`,
    tab_number: null,
    department: "ИТ",
    position: "Инженер",
    annual_vacation_days: 28,
    is_active: true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeRequest(
  id: number,
  employeeId: number,
  status: VacationRequestResponse["status"],
  vacationDays = 7,
): VacationRequestResponse {
  return {
    id,
    employee_id: employeeId,
    employee_full_name: `Фамилия${employeeId} Имя`,
    planning_year: 2026,
    status,
    periods: [
      {
        id: id * 10,
        start_date: "2026-06-01",
        end_date: "2026-06-07",
        calendar_days: vacationDays,
        vacation_days: vacationDays,
        excluded_holidays: 0,
        unverified_years: [],
        needs_revision: false,
        revision_note: null,
        sort_order: 0,
      },
    ],
    total_calendar_days: vacationDays,
    total_vacation_days: vacationDays,
    total_excluded_holidays: 0,
    unverified_years: [],
    comment: null,
    submitted_at: "2026-01-01T00:00:00Z",
    reviewer_id: null,
    reviewer_full_name: null,
    reviewed_at: null,
    decision_comment: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

describe("buildMonitoringData", () => {
  it("согласует число заявок в подписи KPI с числом сотрудников в соответствующей плитке", () => {
    const employees = [makeEmployee(1), makeEmployee(2), makeEmployee(3)];
    const requests = [
      // Сотрудник 1 имеет и pending, и approved -> его статус в мониторинге "pending",
      // поэтому он не должен давать 0 в плитке "Согласовано" с ненулевым числом заявок.
      makeRequest(10, 1, "pending", 7),
      makeRequest(11, 1, "approved", 14),
      makeRequest(12, 1, "approved", 7),
      // Заявки архивного сотрудника (не в списке активных) не должны искажать агрегаты.
      makeRequest(13, 999, "pending", 14),
      makeRequest(14, 999, "approved", 14),
    ];

    const result = buildMonitoringData(employees, employees.length, 1, requests);

    expect(result.summary.pendingEmployeesCount).toBe(1);
    expect(result.summary.pendingRequestsCount).toBe(1);
    expect(result.summary.approvedEmployeesCount).toBe(0);
    expect(result.summary.approvedRequestsCount).toBe(0);
    expect(result.summary.withoutActiveRequestsCount).toBe(2);
    expect(
      result.summary.pendingEmployeesCount +
        result.summary.approvedEmployeesCount +
        result.summary.withoutActiveRequestsCount,
    ).toBe(result.summary.activeEmployeesTotal);
  });

  it("считает все согласованные заявки для сотрудников со статусом approved", () => {
    const employees = [makeEmployee(1), makeEmployee(2)];
    const requests = [
      makeRequest(1, 1, "approved", 14),
      makeRequest(2, 1, "approved", 7),
      makeRequest(3, 2, "pending", 7),
      makeRequest(4, 2, "approved", 7),
    ];

    const result = buildMonitoringData(employees, employees.length, 1, requests);

    expect(result.summary.pendingEmployeesCount).toBe(1);
    expect(result.summary.pendingRequestsCount).toBe(1);
    expect(result.summary.approvedEmployeesCount).toBe(1);
    expect(result.summary.approvedRequestsCount).toBe(2);
  });
});

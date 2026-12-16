import type { EmployeeResponse, VacationRequestResponse } from "@/shared/api/types";
import { avatarClassFor, avatarTextClassFor, initialsOf } from "@/shared/lib/avatar";

export type MonitoringStatus = "pending" | "approved" | "rejected" | "empty";
export type MonitoringStatusFilter = "all" | MonitoringStatus;

export type MonitoringEmployeeRow = {
  employee: EmployeeResponse;
  initials: string;
  avatarClass: string;
  plannedDays: number;
  requestsCount: number;
  status: MonitoringStatus;
};

export type MonitoringSummary = {
  activeEmployeesTotal: number;
  activeGroupsTotal: number;
  pendingEmployeesCount: number;
  pendingRequestsCount: number;
  approvedEmployeesCount: number;
  approvedRequestsCount: number;
  rejectedEmployeesCount: number;
  emptyEmployeesCount: number;
  withoutActiveRequestsCount: number;
  withoutActiveRequestsPercent: number;
};

export type MonitoringData = {
  rows: MonitoringEmployeeRow[];
  departments: string[];
  summary: MonitoringSummary;
};

/** Классифицирует активных сотрудников и вычисляет агрегаты дашборда за выбранный год. */
export function buildMonitoringData(
  employees: EmployeeResponse[],
  totalEmployees: number,
  totalGroups: number,
  requests: VacationRequestResponse[],
): MonitoringData {
  const requestsByEmployee = new Map<number, VacationRequestResponse[]>();
  let pendingRequestsCount = 0;
  let approvedRequestsCount = 0;

  for (const request of requests) {
    if (request.status === "pending") {
      pendingRequestsCount += 1;
    } else if (request.status === "approved") {
      approvedRequestsCount += 1;
    }
    const bucket = requestsByEmployee.get(request.employee_id);
    if (bucket) {
      bucket.push(request);
    } else {
      requestsByEmployee.set(request.employee_id, [request]);
    }
  }

  let pendingEmployeesCount = 0;
  let approvedEmployeesCount = 0;
  let rejectedEmployeesCount = 0;
  let emptyEmployeesCount = 0;
  const departmentsSet = new Set<string>();

  const rows: MonitoringEmployeeRow[] = employees.map((employee, index) => {
    const department = employee.department?.trim();
    if (department) {
      departmentsSet.add(department);
    }

    const employeeRequests = requestsByEmployee.get(employee.id) ?? [];
    let hasPending = false;
    let hasApproved = false;
    let hasRejected = false;
    let plannedDays = 0;
    let activeRequestsCount = 0;

    for (const request of employeeRequests) {
      if (request.status === "pending") {
        hasPending = true;
        plannedDays += request.vacation_days;
        activeRequestsCount += 1;
      } else if (request.status === "approved") {
        hasApproved = true;
        plannedDays += request.vacation_days;
        activeRequestsCount += 1;
      } else if (request.status === "rejected") {
        hasRejected = true;
      }
    }

    let status: MonitoringStatus;
    if (hasPending) {
      status = "pending";
      pendingEmployeesCount += 1;
    } else if (hasApproved) {
      status = "approved";
      approvedEmployeesCount += 1;
    } else if (hasRejected) {
      status = "rejected";
      rejectedEmployeesCount += 1;
    } else {
      status = "empty";
      emptyEmployeesCount += 1;
    }

    const bgClass = avatarClassFor(index);

    return {
      employee,
      initials: initialsOf(employee.last_name, employee.first_name, employee.full_name),
      avatarClass: `${bgClass} ${avatarTextClassFor(bgClass)}`,
      plannedDays,
      requestsCount: activeRequestsCount,
      status,
    };
  });

  const withoutActiveRequestsCount = Math.max(
    0,
    totalEmployees - pendingEmployeesCount - approvedEmployeesCount,
  );
  const withoutActiveRequestsPercent =
    totalEmployees > 0
      ? Math.round((withoutActiveRequestsCount / totalEmployees) * 1000) / 10
      : 0;

  return {
    rows,
    departments: Array.from(departmentsSet).sort((a, b) => a.localeCompare(b, "ru")),
    summary: {
      activeEmployeesTotal: totalEmployees,
      activeGroupsTotal: totalGroups,
      pendingEmployeesCount,
      pendingRequestsCount,
      approvedEmployeesCount,
      approvedRequestsCount,
      rejectedEmployeesCount,
      emptyEmployeesCount,
      withoutActiveRequestsCount,
      withoutActiveRequestsPercent,
    },
  };
}

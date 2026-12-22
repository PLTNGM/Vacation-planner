import type {
  CollisionIntervalResponse,
  ControlGroupGanttResponse,
  EmployeeComplianceResponse,
  EmployeeResponse,
  GanttMemberResponse,
  VacationRequestResponse,
  VacationRequestStatus,
} from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";

export type ApprovalCollision = {
  key: string;
  groupId: number;
  groupName: string;
  collision: CollisionIntervalResponse;
};

export type ApprovalDisplayStatus = VacationRequestStatus;

export type ApprovalStatusFilter = "all" | ApprovalDisplayStatus;

export type ApprovalRequestItem = {
  request: VacationRequestResponse;
  effectiveStatus: ApprovalDisplayStatus;
  employee: EmployeeResponse | null;
  groups: { id: number; name: string }[];
  member: GanttMemberResponse | null;
  compliance: EmployeeComplianceResponse | null;
  workingDays: number | null;
  collisions: ApprovalCollision[];
  hasConfirmedCollision: boolean;
  hasComplianceViolation: boolean;
};

export function formatApprovalPeriod(startDate: string, endDate: string): string {
  return startDate === endDate
    ? formatDateRu(startDate)
    : `${formatDateRu(startDate)} — ${formatDateRu(endDate)}`;
}

export function formatRequestPeriodsSummary(
  request: Pick<VacationRequestResponse, "periods">,
): string {
  if (request.periods.length === 0) return "Периоды не указаны";
  return request.periods
    .map((period) => formatApprovalPeriod(period.start_date, period.end_date))
    .join("; ");
}

function datesOverlap(
  leftStart: string,
  leftEnd: string,
  rightStart: string,
  rightEnd: string,
): boolean {
  return leftStart <= rightEnd && rightStart <= leftEnd;
}

/**
 * Собирает карточки заявок для раздела «На согласовании» (R4):
 * сотрудник, контрольные группы, рабочие дни из Ганта, проверки и коллизии.
 */
export function buildApprovalItems(
  requests: readonly VacationRequestResponse[],
  employees: readonly EmployeeResponse[],
  gantts: readonly ControlGroupGanttResponse[],
  statusOverrides: Partial<Record<number, ApprovalDisplayStatus>> = {},
): ApprovalRequestItem[] {
  const employeesById = new Map<number, EmployeeResponse>();
  for (const employee of employees) {
    employeesById.set(employee.id, employee);
  }

  const membershipsByEmployee = new Map<
    number,
    { group: ControlGroupGanttResponse; member: GanttMemberResponse }[]
  >();
  for (const group of gantts) {
    for (const member of group.members) {
      const bucket = membershipsByEmployee.get(member.employee_id) ?? [];
      bucket.push({ group, member });
      membershipsByEmployee.set(member.employee_id, bucket);
    }
  }

  return requests.map((request) => {
    const memberships = membershipsByEmployee.get(request.employee_id) ?? [];
    const linkedMemberships = memberships.filter(({ member }) =>
      member.vacations.some((vacation) => vacation.request_id === request.id),
    );
    const effectiveMemberships = linkedMemberships.length > 0 ? linkedMemberships : memberships;
    const member = effectiveMemberships[0]?.member ?? null;
    const matchingVacations =
      member?.vacations.filter((item) => item.request_id === request.id) ?? [];
    const workingDays =
      matchingVacations.length > 0
        ? matchingVacations.reduce((sum, item) => sum + item.working_days, 0)
        : null;

    const groupsMap = new Map<number, string>();
    for (const { group } of effectiveMemberships) {
      groupsMap.set(group.control_group_id, group.control_group_name);
    }
    const groups = Array.from(groupsMap, ([id, name]) => ({ id, name }));

    const collisionsByKey = new Map<string, ApprovalCollision>();
    for (const group of gantts) {
      for (const collision of group.collisions) {
        const hasRequestParticipant = collision.participants.some(
          (participant) =>
            participant.request_id === request.id ||
            (participant.employee_id === request.employee_id &&
              request.periods.some((period) =>
                datesOverlap(
                  collision.start_date,
                  collision.end_date,
                  period.start_date,
                  period.end_date,
                ),
              )),
        );
        if (!hasRequestParticipant) continue;
        const key = [
          group.control_group_id,
          collision.role_id,
          collision.kind,
          collision.severity,
          collision.start_date,
          collision.end_date,
        ].join("-");
        if (!collisionsByKey.has(key)) {
          collisionsByKey.set(key, {
            key,
            groupId: group.control_group_id,
            groupName: group.control_group_name,
            collision,
          });
        }
      }
    }

    const compliance = member?.compliance ?? null;
    const collisions = Array.from(collisionsByKey.values());

    return {
      request,
      effectiveStatus: statusOverrides[request.id] ?? request.status,
      employee: employeesById.get(request.employee_id) ?? null,
      groups,
      member,
      compliance,
      workingDays,
      collisions,
      hasConfirmedCollision: collisions.some(
        (entry) => entry.collision.kind === "collision" && entry.collision.severity === "confirmed",
      ),
      hasComplianceViolation:
        Boolean(compliance?.has_violations) || request.unverified_years.length > 0,
    };
  });
}

/** Фильтрует заявки по контрольной группе, статусу и поиску по сотруднику. */
export function filterApprovalItems(
  items: readonly ApprovalRequestItem[],
  filters: {
    groupId: number | "all";
    status: ApprovalStatusFilter;
    employeeSearch: string;
  },
): ApprovalRequestItem[] {
  const query = filters.employeeSearch.trim().toLowerCase();
  return items.filter((item) => {
    if (filters.groupId !== "all" && !item.groups.some((group) => group.id === filters.groupId)) {
      return false;
    }
    if (filters.status !== "all" && item.effectiveStatus !== filters.status) {
      return false;
    }
    if (!query) return true;
    const employeeName = item.employee?.full_name ?? item.request.employee_full_name;
    const department = item.employee?.department ?? "";
    const position = item.employee?.position ?? "";
    return `${employeeName} ${department} ${position}`.toLowerCase().includes(query);
  });
}

/** Заявки, доступные для массового согласования (только в статусе «На проверке»). */
export function getApprovableItems(items: readonly ApprovalRequestItem[]): ApprovalRequestItem[] {
  return items.filter((item) => item.effectiveStatus === "pending");
}

export type ApprovalFailure = {
  requestId: number;
  employeeName: string;
  periodLabel: string;
  message: string;
  canForce: boolean;
};

export type ApprovalRunReport = {
  approved: { requestId: number; employeeName: string; periodLabel: string }[];
  failed: ApprovalFailure[];
};

/** Признак 409 по подтверждённой коллизии, которую можно обойти через force=true. */
export function isForceableCollisionError(error: unknown): boolean {
  if (!(error instanceof Error) || !("status" in error) || error.status !== 409) {
    return false;
  }
  const payload = (error as { payload?: unknown }).payload;
  const detail =
    payload && typeof payload === "object" && "detail" in payload
      ? (payload as { detail?: unknown }).detail
      : undefined;
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const collisions = (detail as { collisions?: unknown }).collisions;
    if (Array.isArray(collisions) && collisions.length > 0) return true;
  }
  const message = error.message.toLowerCase();
  return message.includes("коллизи") || message.includes("force=true");
}

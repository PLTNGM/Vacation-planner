import { useQuery } from "@tanstack/react-query";

import { previewVacationCollisions } from "@/entities/vacation-request";

import type { EmployeePeriodDraft } from "./employee-store";
import {
  getRevisionConflictMessages,
  type PeriodConflictInfo,
} from "./vacations";

function hasSelfOverlaps(periods: readonly EmployeePeriodDraft[]): boolean {
  const sorted = [...periods]
    .filter((period) => period.startDate && period.endDate && period.startDate <= period.endDate)
    .sort((left, right) => left.startDate.localeCompare(right.startDate));
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const current = sorted[index];
    const next = sorted[index + 1];
    if (current && next && next.startDate <= current.endDate) return true;
  }
  return false;
}

/** Выполняет единый multi-period dry-run preview-collisions для всех периодов заявки. */
export function usePeriodConflicts(input: {
  employeeId: number | null | undefined;
  periods: readonly EmployeePeriodDraft[];
  excludeRequestId?: number | null;
  enabled: boolean;
}): Record<string, PeriodConflictInfo> {
  const employeeId = input.employeeId ?? null;
  const validPeriods = input.periods.filter(
    (period) => Boolean(period.startDate && period.endDate && period.startDate <= period.endDate),
  );
  const canQuery =
    input.enabled &&
    employeeId != null &&
    validPeriods.length > 0 &&
    !hasSelfOverlaps(validPeriods);

  const payloadPeriods = validPeriods.map((period) => ({
    start_date: period.startDate,
    end_date: period.endDate,
  }));

  const query = useQuery({
    queryKey: [
      "employee-period-conflicts",
      employeeId,
      payloadPeriods,
      input.excludeRequestId ?? null,
    ],
    queryFn: () =>
      previewVacationCollisions({
        employee_id: employeeId as number,
        periods: payloadPeriods,
        exclude_request_id: input.excludeRequestId ?? null,
      }),
    enabled: canQuery,
    retry: false,
  });

  const conflicts: Record<string, PeriodConflictInfo> = {};
  if (!query.data) return conflicts;

  for (const period of validPeriods) {
    const matchingCollisions = query.data.collisions.filter(
      (collision) =>
        collision.start_date <= period.endDate && collision.end_date >= period.startDate,
    );
    const info = getRevisionConflictMessages(period.id, {
      ...query.data,
      collisions: matchingCollisions,
    });
    if (info.messages.length > 0 || info.hasBlocking) {
      conflicts[period.id] = info;
    }
  }
  return conflicts;
}

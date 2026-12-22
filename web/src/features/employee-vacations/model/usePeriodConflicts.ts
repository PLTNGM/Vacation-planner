import { useQueries } from "@tanstack/react-query";

import { previewVacationCollisions } from "@/entities/vacation-request";

import type { EmployeePeriodDraft } from "./employee-store";
import {
  getRevisionConflictMessages,
  type PeriodConflictInfo,
} from "./vacations";

/** Проверяет каждый период заявки через существующий preview-collisions. */
export function usePeriodConflicts(input: {
  employeeId: number | null | undefined;
  periods: readonly EmployeePeriodDraft[];
  excludeRequestId?: number | null;
  enabled: boolean;
}): Record<string, PeriodConflictInfo> {
  const employeeId = input.employeeId ?? null;
  const queries =
    employeeId == null
      ? []
      : input.periods.map((period) => ({
          queryKey: [
            "employee-period-conflicts",
            employeeId,
            period.id,
            period.startDate,
            period.endDate,
            input.excludeRequestId ?? null,
          ],
          queryFn: () =>
            previewVacationCollisions({
              employee_id: employeeId,
              start_date: period.startDate,
              end_date: period.endDate,
              exclude_request_id: input.excludeRequestId ?? null,
            }),
          enabled:
            input.enabled &&
            Boolean(
              period.startDate &&
                period.endDate &&
                period.startDate <= period.endDate,
            ),
          retry: false,
        }));

  const results = useQueries({ queries });
  const conflicts: Record<string, PeriodConflictInfo> = {};
  input.periods.forEach((period, index) => {
    if (employeeId == null) return;
    const result = results[index];
    if (result?.data) {
      conflicts[period.id] = getRevisionConflictMessages(period.id, result.data);
    }
  });
  return conflicts;
}

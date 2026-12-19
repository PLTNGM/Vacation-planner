import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  ControlGroupGanttResponse,
  VacationRequestStatus,
} from "@/shared/api/types";

export type ControlGroupGanttParams = {
  year: number;
  statuses?: VacationRequestStatus[];
};

/** Сводка диаграммы Ганта контрольной группы за год. */
export function fetchControlGroupGantt(
  groupId: number,
  params: ControlGroupGanttParams,
  signal?: AbortSignal,
): Promise<ControlGroupGanttResponse> {
  const query = new URLSearchParams();
  query.set("year", String(params.year));
  for (const status of params.statuses ?? []) {
    query.append("status", status);
  }
  return api.get<ControlGroupGanttResponse>(
    `${endpoints.controlGroups.gantt(groupId)}?${query.toString()}`,
    { signal },
  );
}

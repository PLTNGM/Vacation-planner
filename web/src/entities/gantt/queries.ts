import { useQueries } from "@tanstack/react-query";

import type { ControlGroupGanttResponse } from "@/shared/api/types";

import {
  fetchControlGroupGantt,
  type ControlGroupGanttParams,
} from "./api";

export const ganttKeys = {
  all: ["gantt"] as const,
  detail: (groupId: number, params: ControlGroupGanttParams) =>
    [...ganttKeys.all, groupId, params] as const,
};

/** Параллельная загрузка диаграммы Ганта по выбранным контрольным группам. */
export function useControlGroupGanttQueries(
  groupIds: readonly number[],
  params: ControlGroupGanttParams,
  options?: { enabled?: boolean },
) {
  return useQueries({
    queries: groupIds.map((groupId) => ({
      queryKey: ganttKeys.detail(groupId, params),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchControlGroupGantt(groupId, params, signal),
      enabled: options?.enabled ?? true,
    })),
    combine: (results) => ({
      data: results
        .map((result) => result.data)
        .filter((item): item is ControlGroupGanttResponse => Boolean(item)),
      isPending: results.some((result) => result.isPending),
      isError: results.some((result) => result.isError),
      error: results.find((result) => result.error)?.error ?? null,
      refetch: () => Promise.all(results.map((result) => result.refetch())),
    }),
  });
}

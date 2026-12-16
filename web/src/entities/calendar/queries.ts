import { useQuery } from "@tanstack/react-query";

import type { CalendarQueryParams, CalendarResponse } from "@/shared/api/types";

import { fetchCalendar } from "./api";

export const calendarKeys = {
  all: ["calendar"] as const,
  list: (params: CalendarQueryParams) => [...calendarKeys.all, "list", params] as const,
};

/** TanStack Query хук для загрузки производственного календаря. */
export function useCalendarQuery(
  params: CalendarQueryParams,
  options?: { enabled?: boolean },
) {
  return useQuery<CalendarResponse>({
    queryKey: calendarKeys.list(params),
    queryFn: ({ signal }) => fetchCalendar(params, signal),
    enabled: options?.enabled ?? true,
  });
}

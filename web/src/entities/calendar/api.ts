import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type { CalendarQueryParams, CalendarResponse } from "@/shared/api/types";

/** Загружает метаданные годов и дни производственного календаря за год или диапазон дат. */
export function fetchCalendar(params: CalendarQueryParams, signal?: AbortSignal): Promise<CalendarResponse> {
  return api.get<CalendarResponse>(withQueryString(endpoints.calendar.list, params), { signal });
}

import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type { CalendarQueryParams, CalendarResponse } from "@/shared/api/types";

function buildCalendarQueryString(params: CalendarQueryParams): string {
  const search = new URLSearchParams();
  if ("year" in params) {
    search.set("year", String(params.year));
  } else {
    search.set("date_from", params.date_from);
    search.set("date_to", params.date_to);
  }
  if (params.day_type) {
    search.set("day_type", params.day_type);
  }
  if (params.source) {
    search.set("source", params.source);
  }
  return search.toString();
}

/** Загружает метаданные годов и дни производственного календаря за год или диапазон дат. */
export function fetchCalendar(params: CalendarQueryParams, signal?: AbortSignal): Promise<CalendarResponse> {
  const query = buildCalendarQueryString(params);
  return api.get<CalendarResponse>(`${endpoints.calendar.list}?${query}`, { signal });
}

import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type {
  CalendarDayCreate,
  CalendarDayResponse,
  CalendarDayUpdate,
  CalendarHolidayBriefResponse,
  CalendarHolidayCreate,
  CalendarHolidayUpdate,
  CalendarImportResponse,
  CalendarQueryParams,
  CalendarResponse,
} from "@/shared/api/types";

/** Загружает метаданные годов и дни производственного календаря за год или диапазон дат. */
export function fetchCalendar(
  params: CalendarQueryParams,
  signal?: AbortSignal,
): Promise<CalendarResponse> {
  return api.get<CalendarResponse>(withQueryString(endpoints.calendar.list, params), {
    signal,
  });
}

export type ImportCalendarParams = {
  file: File;
  expectedYear?: number;
  overwriteManual?: boolean;
};

/** Импортирует XML производственного календаря (multipart/form-data). */
export function importCalendar({
  file,
  expectedYear,
  overwriteManual = false,
}: ImportCalendarParams): Promise<CalendarImportResponse> {
  const formData = new FormData();
  formData.append("file", file);

  const path = withQueryString(endpoints.calendar.import, {
    overwrite_manual: overwriteManual,
    expected_year: expectedYear,
  });
  return api.post<CalendarImportResponse>(path, formData);
}

/** Создаёт ручное исключение производственного календаря. */
export function createCalendarDay(payload: CalendarDayCreate): Promise<CalendarDayResponse> {
  return api.post<CalendarDayResponse>(endpoints.calendar.days, payload);
}

/** Частично обновляет день-исключение (источник становится manual). */
export function updateCalendarDay(
  dayDate: string,
  payload: CalendarDayUpdate,
): Promise<CalendarDayResponse> {
  return api.patch<CalendarDayResponse>(endpoints.calendar.day(dayDate), payload);
}

/** Удаляет исключение — дата возвращается к базовой пятидневке. */
export function deleteCalendarDay(dayDate: string): Promise<void> {
  return api.delete<void>(endpoints.calendar.day(dayDate));
}

/** Полностью очищает ревизию и дни календаря за год. */
export function deleteCalendarYear(year: number | string): Promise<void> {
  return api.delete<void>(endpoints.calendar.year(year));
}

/** Возвращает справочник праздников, отсортированный по названию. */
export function fetchHolidays(): Promise<CalendarHolidayBriefResponse[]> {
  return api.get<CalendarHolidayBriefResponse[]>(endpoints.calendar.holidays);
}

/** Создаёт праздник в справочнике. */
export function createHoliday(
  payload: CalendarHolidayCreate,
): Promise<CalendarHolidayBriefResponse> {
  return api.post<CalendarHolidayBriefResponse>(endpoints.calendar.holidays, payload);
}

/** Переименовывает праздник в справочнике. */
export function updateHoliday(
  holidayId: number,
  payload: CalendarHolidayUpdate,
): Promise<CalendarHolidayBriefResponse> {
  return api.patch<CalendarHolidayBriefResponse>(
    endpoints.calendar.holiday(holidayId),
    payload,
  );
}

/** Удаляет неиспользуемый праздник из справочника. */
export function deleteHoliday(holidayId: number): Promise<void> {
  return api.delete<void>(endpoints.calendar.holiday(holidayId));
}

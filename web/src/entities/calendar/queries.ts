import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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

import {
  createCalendarDay,
  createHoliday,
  deleteCalendarDay,
  deleteCalendarYear,
  deleteHoliday,
  fetchCalendar,
  fetchHolidays,
  importCalendar,
  updateCalendarDay,
  updateHoliday,
  type ImportCalendarParams,
} from "./api";

export const calendarKeys = {
  all: ["calendar"] as const,
  list: (params: CalendarQueryParams) => [...calendarKeys.all, "list", params] as const,
  holidays: () => [...calendarKeys.all, "holidays"] as const,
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

function useInvalidateCalendar() {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      queryKey: calendarKeys.all,
    });
}

/** Импорт XML производственного календаря. */
export function useImportCalendarMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<CalendarImportResponse, Error, ImportCalendarParams>({
    mutationFn: importCalendar,
    onSuccess: () => invalidate(),
  });
}

/** Ручное создание дня-исключения. */
export function useCreateCalendarDayMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<CalendarDayResponse, Error, CalendarDayCreate>({
    mutationFn: createCalendarDay,
    onSuccess: () => invalidate(),
  });
}

/** Обновление дня-исключения. */
export function useUpdateCalendarDayMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<
    CalendarDayResponse,
    Error,
    { dayDate: string; payload: CalendarDayUpdate }
  >({
    mutationFn: ({ dayDate, payload }) => updateCalendarDay(dayDate, payload),
    onSuccess: () => invalidate(),
  });
}

/** Удаление дня-исключения. */
export function useDeleteCalendarDayMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<void, Error, string>({
    mutationFn: deleteCalendarDay,
    onSuccess: () => invalidate(),
  });
}

/** Полная очистка года производственного календаря. */
export function useDeleteCalendarYearMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<void, Error, number>({
    mutationFn: deleteCalendarYear,
    onSuccess: () => invalidate(),
  });
}

/** Справочник праздников. */
export function useHolidaysQuery(options?: { enabled?: boolean }) {
  return useQuery<CalendarHolidayBriefResponse[]>({
    queryKey: calendarKeys.holidays(),
    queryFn: fetchHolidays,
    enabled: options?.enabled ?? true,
  });
}

/** Создание праздника в справочнике. */
export function useCreateHolidayMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<CalendarHolidayBriefResponse, Error, CalendarHolidayCreate>({
    mutationFn: createHoliday,
    onSuccess: () => invalidate(),
  });
}

/** Переименование праздника. */
export function useUpdateHolidayMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<
    CalendarHolidayBriefResponse,
    Error,
    { holidayId: number; payload: CalendarHolidayUpdate }
  >({
    mutationFn: ({ holidayId, payload }) => updateHoliday(holidayId, payload),
    onSuccess: () => invalidate(),
  });
}

/** Удаление праздника из справочника. */
export function useDeleteHolidayMutation() {
  const invalidate = useInvalidateCalendar();

  return useMutation<void, Error, number>({
    mutationFn: deleteHoliday,
    onSuccess: () => invalidate(),
  });
}

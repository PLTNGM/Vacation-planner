import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  CalendarDayCreate,
  CalendarDayResponse,
  CalendarDayUpdate,
  CalendarImportResponse,
  CalendarQueryParams,
  CalendarResponse,
} from "@/shared/api/types";

import {
  createCalendarDay,
  deleteCalendarDay,
  deleteCalendarYear,
  fetchCalendar,
  importCalendar,
  updateCalendarDay,
  type ImportCalendarParams,
} from "./api";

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

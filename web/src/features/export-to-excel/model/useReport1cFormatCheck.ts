import { useMemo } from "react";

import { useVacationScheduleFormatCheckQuery } from "@/entities/report";
import { isApiError } from "@/shared/api/errors";

import {
  mapServerFormatCheck,
  statusesForFilter,
  type Report1cFormatCheck,
  type ReportFilters,
} from "./report";

export type Report1cFormatCheckState = {
  check: Report1cFormatCheck | null;
  isLoading: boolean;
  isError: boolean;
  errorMessage: string | null;
  retry: () => void;
};

/** Серверная сверка формата выгрузки 1С: ЗУП 3.1 (#111, #120). */
export function useReport1cFormatCheck(
  filters: ReportFilters,
  options?: { enabled?: boolean },
): Report1cFormatCheckState {
  const department = filters.department.trim() || undefined;
  const params = useMemo(
    () => ({
      year: filters.year,
      department,
      controlGroupId: filters.controlGroupId,
      statuses: statusesForFilter(filters.statusFilter),
    }),
    [filters.year, department, filters.controlGroupId, filters.statusFilter],
  );

  const query = useVacationScheduleFormatCheckQuery(params, {
    enabled: options?.enabled ?? true,
  });

  const check = useMemo(
    () => (query.data ? mapServerFormatCheck(query.data) : null),
    [query.data],
  );

  const errorMessage = query.isError
    ? isApiError(query.error)
      ? query.error.message
      : "Не удалось выполнить сверку формата 1С. Проверьте соединение и попробуйте снова."
    : null;

  return {
    check,
    isLoading: query.isPending,
    isError: query.isError,
    errorMessage,
    retry: () => {
      void query.refetch();
    },
  };
}

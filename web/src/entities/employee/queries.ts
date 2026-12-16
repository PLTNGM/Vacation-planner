import { useQuery } from "@tanstack/react-query";

import type { EmployeeListParams, EmployeeListResponse } from "@/shared/api/types";

import { listEmployees } from "./api";

/** Ключи TanStack Query для списка сотрудников. */
export const employeeKeys = {
  all: ["employees"] as const,
  lists: () => [...employeeKeys.all, "list"] as const,
  list: (params: EmployeeListParams) => [...employeeKeys.lists(), params] as const,
};

/** Запрос пагинированного списка сотрудников. */
export function useEmployeesQuery(
  params: EmployeeListParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<EmployeeListResponse>({
    queryKey: employeeKeys.list(params),
    queryFn: ({ signal }) => listEmployees(params, signal),
    enabled: options?.enabled ?? true,
  });
}

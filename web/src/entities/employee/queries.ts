import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  EmployeeCreate,
  EmployeeDetailParams,
  EmployeeDetailResponse,
  EmployeeListParams,
  EmployeeListResponse,
  EmployeeUpdate,
} from "@/shared/api/types";

import {
  archiveEmployee,
  createEmployee,
  getEmployee,
  listEmployees,
  updateEmployee,
} from "./api";

/** Ключи TanStack Query для списка и карточек сотрудников. */
export const employeeKeys = {
  all: ["employees"] as const,
  lists: () => [...employeeKeys.all, "list"] as const,
  list: (params: EmployeeListParams) => [...employeeKeys.lists(), params] as const,
  details: () => [...employeeKeys.all, "detail"] as const,
  detail: (id: number, params: EmployeeDetailParams = {}) =>
    [...employeeKeys.details(), id, params] as const,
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

/** Запрос детальной карточки сотрудника. */
export function useEmployeeQuery(
  employeeId: number | undefined,
  params: EmployeeDetailParams = {},
  options?: { enabled?: boolean },
) {
  const isValidId = employeeId !== undefined && Number.isInteger(employeeId) && employeeId >= 1;

  return useQuery<EmployeeDetailResponse>({
    queryKey: employeeKeys.detail(isValidId ? employeeId : 0, params),
    queryFn: ({ signal }) => getEmployee(employeeId as number, params, signal),
    enabled: isValidId && (options?.enabled ?? true),
  });
}

/** Мутация создания сотрудника с инвалидацией кэша. */
export function useCreateEmployeeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: EmployeeCreate) => createEmployee(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: employeeKeys.all });
    },
  });
}

export type UpdateEmployeeVariables = {
  employeeId: number;
  payload: EmployeeUpdate;
};

/** Мутация редактирования или восстановления сотрудника с инвалидацией связанных кэшей. */
export function useUpdateEmployeeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ employeeId, payload }: UpdateEmployeeVariables) =>
      updateEmployee(employeeId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["control-groups"] }),
      ]);
    },
  });
}

/** Мутация архивации сотрудника с инвалидацией связанных кэшей. */
export function useArchiveEmployeeMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (employeeId: number) => archiveEmployee(employeeId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["control-groups"] }),
      ]);
    },
  });
}

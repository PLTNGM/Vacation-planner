import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AllPagesResult } from "@/shared/api/pagination";
import type {
  EmployeeCreate,
  EmployeeDetailParams,
  EmployeeDetailResponse,
  EmployeeListParams,
  EmployeeListResponse,
  EmployeeResponse,
  EmployeeUpdate,
  ResponsibleManagersResponse,
} from "@/shared/api/types";

import {
  archiveEmployee,
  createEmployee,
  getEmployee,
  getResponsibleManagers,
  listAllEmployees,
  listEmployees,
  updateEmployee,
} from "./api";

/** Ключи TanStack Query для списка и карточек сотрудников. */
export const employeeKeys = {
  all: ["employees"] as const,
  lists: () => [...employeeKeys.all, "list"] as const,
  list: (params: EmployeeListParams) => [...employeeKeys.lists(), params] as const,
  allList: (params: Omit<EmployeeListParams, "limit" | "offset">) =>
    [...employeeKeys.lists(), "all", params] as const,
  details: () => [...employeeKeys.all, "detail"] as const,
  detail: (id: number, params: EmployeeDetailParams = {}) =>
    [...employeeKeys.details(), id, params] as const,
  responsibleManagers: (id: number) =>
    [...employeeKeys.all, "responsible-managers", id] as const,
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

/** Запрос всех страниц списка сотрудников (с авто-пагинацией по 200). */
export function useAllEmployeesQuery(
  params: Omit<EmployeeListParams, "limit" | "offset"> = {},
  options?: { enabled?: boolean },
) {
  return useQuery<AllPagesResult<EmployeeResponse>>({
    queryKey: employeeKeys.allList(params),
    queryFn: ({ signal }) => listAllEmployees(params, signal),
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

/** Запрос ответственных руководителей сотрудника (groups → department → all → admin). */
export function useResponsibleManagersQuery(
  employeeId: number | undefined,
  options?: { enabled?: boolean },
) {
  const isValidId = employeeId !== undefined && Number.isInteger(employeeId) && employeeId >= 1;

  return useQuery<ResponsibleManagersResponse>({
    queryKey: employeeKeys.responsibleManagers(isValidId ? employeeId : 0),
    queryFn: ({ signal }) => getResponsibleManagers(employeeId as number, signal),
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

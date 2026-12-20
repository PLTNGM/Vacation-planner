import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { employeeKeys } from "@/entities/employee";
import type {
  DepartmentCreate,
  DepartmentUpdate,
  EntityStatusFilter,
} from "@/shared/api/types";

import {
  createDepartment,
  deleteDepartment,
  listDepartments,
  updateDepartment,
} from "../api/departmentsApi";

/** Ключи TanStack Query для кэширования справочника подразделений. */
export const departmentKeys = {
  all: ["departments"] as const,
  lists: () => [...departmentKeys.all, "list"] as const,
  list: (status: EntityStatusFilter = "all") => [...departmentKeys.lists(), { status }] as const,
  detail: (id: number) => [...departmentKeys.all, "detail", id] as const,
};

/** Запрос списка подразделений с фильтром по статусу (`all` | `active` | `archived`). */
export function useDepartmentsQuery(status: EntityStatusFilter = "all") {
  return useQuery({
    queryKey: departmentKeys.list(status),
    queryFn: () => listDepartments({ status }),
  });
}

/** Мутация создания подразделения с инвалидацией кэша подразделений. */
export function useCreateDepartmentMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: DepartmentCreate) => createDepartment(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: departmentKeys.all });
    },
  });
}

export type UpdateDepartmentVariables = {
  departmentId: number;
  payload: DepartmentUpdate;
};

/** Мутация обновления подразделения с инвалидацией подразделений и сотрудников. */
export function useUpdateDepartmentMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ departmentId, payload }: UpdateDepartmentVariables) =>
      updateDepartment(departmentId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: departmentKeys.all }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
      ]);
    },
  });
}

/** Мутация удаления подразделения с инвалидацией подразделений и сотрудников. */
export function useDeleteDepartmentMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (departmentId: number) => deleteDepartment(departmentId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: departmentKeys.all }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
      ]);
    },
  });
}

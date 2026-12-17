import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { controlGroupKeys } from "@/entities/control-group";
import { employeeKeys } from "@/entities/employee";
import type { RoleCreate, RoleUpdate } from "@/shared/api/types";

import { createRole, deleteRole, listRoles, updateRole } from "../api/rolesApi";

/** Ключи TanStack Query для кэширования справочника функциональных ролей. */
export const roleKeys = {
  all: ["roles"] as const,
  lists: () => [...roleKeys.all, "list"] as const,
  detail: (id: number) => [...roleKeys.all, "detail", id] as const,
};

/** Запрос списка всех функциональных ролей. */
export function useRolesQuery() {
  return useQuery({
    queryKey: roleKeys.lists(),
    queryFn: listRoles,
  });
}

/** Мутация создания функциональной роли с инвалидацией кэша ролей. */
export function useCreateRoleMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: RoleCreate) => createRole(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: roleKeys.all });
    },
  });
}

export type UpdateRoleVariables = {
  roleId: number;
  payload: RoleUpdate;
};

/** Мутация редактирования функциональной роли с инвалидацией кэша ролей, групп и сотрудников. */
export function useUpdateRoleMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ roleId, payload }: UpdateRoleVariables) => updateRole(roleId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roleKeys.all }),
        queryClient.invalidateQueries({ queryKey: controlGroupKeys.all }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
      ]);
    },
  });
}

/** Мутация удаления функциональной роли с инвалидацией кэша ролей, групп и сотрудников. */
export function useDeleteRoleMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (roleId: number) => deleteRole(roleId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: roleKeys.all }),
        queryClient.invalidateQueries({ queryKey: controlGroupKeys.all }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
      ]);
    },
  });
}

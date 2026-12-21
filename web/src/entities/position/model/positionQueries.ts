import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { employeeKeys } from "@/entities/employee";
import type { EntityStatusFilter, PositionCreate, PositionUpdate } from "@/shared/api/types";

import {
  createPosition,
  deletePosition,
  listPositions,
  updatePosition,
} from "../api/positionsApi";

/** Ключи TanStack Query для кэширования справочника должностей. */
export const positionKeys = {
  all: ["positions"] as const,
  lists: () => [...positionKeys.all, "list"] as const,
  list: (status: EntityStatusFilter = "all") => [...positionKeys.lists(), { status }] as const,
  detail: (id: number) => [...positionKeys.all, "detail", id] as const,
};

/** Запрос списка должностей с фильтром по статусу (`all` | `active` | `archived`). */
export function usePositionsQuery(status: EntityStatusFilter = "all") {
  return useQuery({
    queryKey: positionKeys.list(status),
    queryFn: () => listPositions({ status }),
  });
}

/** Мутация создания должности с инвалидацией должностей и сотрудников. */
export function useCreatePositionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: PositionCreate) => createPosition(payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: positionKeys.all }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
      ]);
    },
  });
}

export type UpdatePositionVariables = {
  positionId: number;
  payload: PositionUpdate;
};

/** Мутация обновления должности с инвалидацией должностей и сотрудников. */
export function useUpdatePositionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ positionId, payload }: UpdatePositionVariables) =>
      updatePosition(positionId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: positionKeys.all }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
      ]);
    },
  });
}

/** Мутация удаления должности с инвалидацией должностей и сотрудников. */
export function useDeletePositionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (positionId: number) => deletePosition(positionId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: positionKeys.all }),
        queryClient.invalidateQueries({ queryKey: employeeKeys.all }),
      ]);
    },
  });
}

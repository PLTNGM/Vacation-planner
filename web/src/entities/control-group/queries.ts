import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AllPagesResult } from "@/shared/api/pagination";
import type {
  ControlGroupCreate,
  ControlGroupDetailParams,
  ControlGroupDetailResponse,
  ControlGroupHistoryEventResponse,
  ControlGroupListItemResponse,
  ControlGroupListParams,
  ControlGroupListResponse,
  ControlGroupUpdate,
  MemberRolesUpdate,
} from "@/shared/api/types";

import {
  archiveControlGroup,
  createControlGroup,
  getControlGroup,
  listAllControlGroups,
  listControlGroupHistory,
  listControlGroups,
  removeGroupMember,
  setGroupMemberRoles,
  updateControlGroup,
} from "./api";

/** Ключи TanStack Query для контрольных групп и их состава. */
export const controlGroupKeys = {
  all: ["control-groups"] as const,
  lists: () => [...controlGroupKeys.all, "list"] as const,
  list: (params: ControlGroupListParams) => [...controlGroupKeys.lists(), params] as const,
  allList: (params: Omit<ControlGroupListParams, "limit" | "offset">) =>
    [...controlGroupKeys.lists(), "all", params] as const,
  details: () => [...controlGroupKeys.all, "detail"] as const,
  detail: (id: number, params: ControlGroupDetailParams = {}) =>
    [...controlGroupKeys.details(), id, params] as const,
};

/** Запрос пагинированного списка контрольных групп. */
export function useControlGroupsQuery(
  params: ControlGroupListParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<ControlGroupListResponse>({
    queryKey: controlGroupKeys.list(params),
    queryFn: ({ signal }) => listControlGroups(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос всех страниц контрольных групп (с авто-пагинацией по 200). */
export function useAllControlGroupsQuery(
  params: Omit<ControlGroupListParams, "limit" | "offset"> = {},
  options?: { enabled?: boolean },
) {
  return useQuery<AllPagesResult<ControlGroupListItemResponse>>({
    queryKey: controlGroupKeys.allList(params),
    queryFn: ({ signal }) => listAllControlGroups(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос детальной карточки контрольной группы. */
export function useControlGroupQuery(
  groupId: number | undefined,
  params: ControlGroupDetailParams = {},
  options?: { enabled?: boolean },
) {
  const isValidId = groupId !== undefined && Number.isInteger(groupId) && groupId >= 1;

  return useQuery<ControlGroupDetailResponse>({
    queryKey: controlGroupKeys.detail(isValidId ? groupId : 0, params),
    queryFn: ({ signal }) => getControlGroup(groupId as number, params, signal),
    enabled: isValidId && (options?.enabled ?? true),
  });
}

/** Мутация создания контрольной группы с инвалидацией кэша. */
export function useCreateControlGroupMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: ControlGroupCreate) => createControlGroup(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: controlGroupKeys.all });
    },
  });
}

export type UpdateControlGroupVariables = {
  groupId: number;
  payload: ControlGroupUpdate;
};

/** Мутация редактирования или восстановления контрольной группы. */
export function useUpdateControlGroupMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ groupId, payload }: UpdateControlGroupVariables) =>
      updateControlGroup(groupId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: controlGroupKeys.all });
    },
  });
}

/** Мутация архивирования контрольной группы. */
export function useArchiveControlGroupMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (groupId: number) => archiveControlGroup(groupId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: controlGroupKeys.all });
    },
  });
}

export type SetGroupMemberRolesVariables = {
  groupId: number;
  employeeId: number;
  payload: MemberRolesUpdate;
};

/** Мутация назначения или замены набора ролей сотрудника в контрольной группе. */
export function useSetGroupMemberRolesMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ groupId, employeeId, payload }: SetGroupMemberRolesVariables) =>
      setGroupMemberRoles(groupId, employeeId, payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: controlGroupKeys.all });
    },
  });
}

export type RemoveGroupMemberVariables = {
  groupId: number;
  employeeId: number;
};

/** Мутация исключения сотрудника из контрольной группы. */
export function useRemoveGroupMemberMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ groupId, employeeId }: RemoveGroupMemberVariables) =>
      removeGroupMember(groupId, employeeId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: controlGroupKeys.all });
    },
  });
}

/** История событий контрольной группы (#106). */
export function useControlGroupHistoryQuery(
  groupId: number | undefined,
  options?: { enabled?: boolean },
) {
  const isValidId = groupId !== undefined && Number.isInteger(groupId) && groupId >= 1;

  return useQuery<ControlGroupHistoryEventResponse[]>({
    queryKey: [...controlGroupKeys.detail(isValidId ? groupId : 0), "history"],
    queryFn: ({ signal }) => listControlGroupHistory(groupId as number, signal),
    enabled: isValidId && (options?.enabled ?? true),
  });
}

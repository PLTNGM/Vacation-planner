import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { fetchAllPages, type AllPagesResult } from "@/shared/api/pagination";
import { withQueryString } from "@/shared/api/query-params";
import type {
  ControlGroupCreate,
  ControlGroupDetailParams,
  ControlGroupDetailResponse,
  ControlGroupHistoryEventResponse,
  ControlGroupListItemResponse,
  ControlGroupListParams,
  ControlGroupListResponse,
  ControlGroupMemberResponse,
  ControlGroupResponse,
  ControlGroupUpdate,
  MemberRolesUpdate,
} from "@/shared/api/types";

/** Возвращает пагинированный список контрольных групп с фильтрацией по статусу и поиску. */
export function listControlGroups(
  params: ControlGroupListParams = {},
  signal?: AbortSignal,
): Promise<ControlGroupListResponse> {
  return api.get<ControlGroupListResponse>(withQueryString(endpoints.controlGroups.list, params), {
    signal,
  });
}

/** Загружает все страницы контрольных групп с фильтрацией по статусу и поиску. */
export function listAllControlGroups(
  params: Omit<ControlGroupListParams, "limit" | "offset"> = {},
  signal?: AbortSignal,
): Promise<AllPagesResult<ControlGroupListItemResponse>> {
  return fetchAllPages(
    (pagination, pageSignal) => listControlGroups({ ...params, ...pagination }, pageSignal),
    { signal },
  );
}

/** Возвращает детальную карточку контрольной группы с участниками и ролевой сводкой. */
export function getControlGroup(
  groupId: number,
  params: ControlGroupDetailParams = {},
  signal?: AbortSignal,
): Promise<ControlGroupDetailResponse> {
  return api.get<ControlGroupDetailResponse>(
    withQueryString(endpoints.controlGroups.detail(groupId), params),
    { signal },
  );
}

/** Создаёт новую контрольную группу. */
export function createControlGroup(payload: ControlGroupCreate): Promise<ControlGroupResponse> {
  return api.post<ControlGroupResponse>(endpoints.controlGroups.list, payload);
}

/** Частично обновляет или восстанавливает контрольную группу. */
export function updateControlGroup(
  groupId: number,
  payload: ControlGroupUpdate,
): Promise<ControlGroupResponse> {
  return api.patch<ControlGroupResponse>(endpoints.controlGroups.detail(groupId), payload);
}

/** Мягко архивирует контрольную группу (`is_active = false`). */
export function archiveControlGroup(groupId: number): Promise<void> {
  return api.delete<void>(endpoints.controlGroups.detail(groupId));
}

/** Назначает или полностью заменяет набор ролей сотрудника в контрольной группе. */
export function setGroupMemberRoles(
  groupId: number,
  employeeId: number,
  payload: MemberRolesUpdate,
): Promise<ControlGroupMemberResponse> {
  return api.put<ControlGroupMemberResponse>(
    endpoints.controlGroups.memberRoles(groupId, employeeId),
    payload,
  );
}

/** Исключает сотрудника из контрольной группы. */
export function removeGroupMember(groupId: number, employeeId: number): Promise<void> {
  return api.delete<void>(endpoints.controlGroups.member(groupId, employeeId));
}

/** Загружает историю событий контрольной группы (#106). */
export function listControlGroupHistory(
  groupId: number,
  signal?: AbortSignal,
): Promise<ControlGroupHistoryEventResponse[]> {
  return api.get<ControlGroupHistoryEventResponse[]>(endpoints.controlGroups.history(groupId), {
    signal,
  });
}

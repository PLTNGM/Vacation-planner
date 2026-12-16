import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  ControlGroupCreate,
  ControlGroupDetailParams,
  ControlGroupDetailResponse,
  ControlGroupListParams,
  ControlGroupListResponse,
  ControlGroupMemberResponse,
  ControlGroupResponse,
  ControlGroupUpdate,
  MemberRolesUpdate,
} from "@/shared/api/types";

function buildControlGroupsQueryString(params: ControlGroupListParams): string {
  const search = new URLSearchParams();
  if (params.status !== undefined) {
    search.set("status", params.status);
  }
  if (params.q !== undefined && params.q !== "") {
    search.set("q", params.q);
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params.offset !== undefined) {
    search.set("offset", String(params.offset));
  }
  return search.toString();
}

/** Возвращает пагинированный список контрольных групп с фильтрацией по статусу и поиску. */
export function listControlGroups(
  params: ControlGroupListParams = {},
  signal?: AbortSignal,
): Promise<ControlGroupListResponse> {
  const query = buildControlGroupsQueryString(params);
  const path = query ? `${endpoints.controlGroups.list}?${query}` : endpoints.controlGroups.list;
  return api.get<ControlGroupListResponse>(path, { signal });
}

/** Возвращает детальную карточку контрольной группы с участниками и ролевой сводкой. */
export function getControlGroup(
  groupId: number,
  params: ControlGroupDetailParams = {},
  signal?: AbortSignal,
): Promise<ControlGroupDetailResponse> {
  const search = new URLSearchParams();
  if (params.include_archived !== undefined) {
    search.set("include_archived", String(params.include_archived));
  }
  const query = search.toString();
  const base = endpoints.controlGroups.detail(groupId);
  const path = query ? `${base}?${query}` : base;
  return api.get<ControlGroupDetailResponse>(path, { signal });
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

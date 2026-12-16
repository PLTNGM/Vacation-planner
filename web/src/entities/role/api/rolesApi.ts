import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type { RoleCreate, RoleResponse, RoleUpdate } from "@/shared/api/types";

/** Возвращает список всех функциональных ролей, отсортированный по названию. */
export function listRoles(): Promise<RoleResponse[]> {
  return api.get<RoleResponse[]>(endpoints.roles.list);
}

/** Возвращает функциональную роль по идентификатору. */
export function getRole(roleId: number): Promise<RoleResponse> {
  return api.get<RoleResponse>(endpoints.roles.detail(roleId));
}

/** Создаёт новую функциональную роль в справочнике. */
export function createRole(payload: RoleCreate): Promise<RoleResponse> {
  return api.post<RoleResponse>(endpoints.roles.list, payload);
}

/** Частично обновляет функциональную роль. */
export function updateRole(roleId: number, payload: RoleUpdate): Promise<RoleResponse> {
  return api.patch<RoleResponse>(endpoints.roles.detail(roleId), payload);
}

/** Физически удаляет функциональную роль из справочника. */
export function deleteRole(roleId: number): Promise<void> {
  return api.delete<void>(endpoints.roles.detail(roleId));
}

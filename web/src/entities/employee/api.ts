import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type { EmployeeListParams, EmployeeListResponse } from "@/shared/api/types";

function buildEmployeesQueryString(params: EmployeeListParams): string {
  const search = new URLSearchParams();
  if (params.status !== undefined) {
    search.set("status", params.status);
  }
  if (params.q !== undefined && params.q !== "") {
    search.set("q", params.q);
  }
  if (params.department !== undefined && params.department !== "") {
    search.set("department", params.department);
  }
  if (params.control_group_id !== undefined) {
    search.set("control_group_id", String(params.control_group_id));
  }
  if (params.role_id !== undefined) {
    search.set("role_id", String(params.role_id));
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params.offset !== undefined) {
    search.set("offset", String(params.offset));
  }
  return search.toString();
}

/** Загружает пагинированный список сотрудников с фильтрацией. */
export function listEmployees(
  params: EmployeeListParams = {},
  signal?: AbortSignal,
): Promise<EmployeeListResponse> {
  const query = buildEmployeesQueryString(params);
  const path = query ? `${endpoints.employees.list}?${query}` : endpoints.employees.list;
  return api.get<EmployeeListResponse>(path, { signal });
}

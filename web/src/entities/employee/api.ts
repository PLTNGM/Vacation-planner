import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  EmployeeCreate,
  EmployeeDetailParams,
  EmployeeDetailResponse,
  EmployeeListParams,
  EmployeeListResponse,
  EmployeeResponse,
  EmployeeUpdate,
} from "@/shared/api/types";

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

/** Возвращает детальную карточку сотрудника с назначениями в контрольных группах. */
export function getEmployee(
  employeeId: number,
  params: EmployeeDetailParams = {},
  signal?: AbortSignal,
): Promise<EmployeeDetailResponse> {
  const search = new URLSearchParams();
  if (params.include_archived !== undefined) {
    search.set("include_archived", String(params.include_archived));
  }
  const query = search.toString();
  const base = endpoints.employees.detail(employeeId);
  const path = query ? `${base}?${query}` : base;
  return api.get<EmployeeDetailResponse>(path, { signal });
}

/** Создаёт нового сотрудника. */
export function createEmployee(payload: EmployeeCreate): Promise<EmployeeResponse> {
  return api.post<EmployeeResponse>(endpoints.employees.list, payload);
}

/** Частично обновляет или восстанавливает сотрудника. */
export function updateEmployee(
  employeeId: number,
  payload: EmployeeUpdate,
): Promise<EmployeeResponse> {
  return api.patch<EmployeeResponse>(endpoints.employees.detail(employeeId), payload);
}

/** Мягко архивирует сотрудника (`is_active = false`). */
export function archiveEmployee(employeeId: number): Promise<void> {
  return api.delete<void>(endpoints.employees.detail(employeeId));
}

import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { fetchAllPages, type AllPagesResult } from "@/shared/api/pagination";
import { withQueryString } from "@/shared/api/query-params";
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

/** Загружает пагинированный список сотрудников с фильтрацией. */
export function listEmployees(
  params: EmployeeListParams = {},
  signal?: AbortSignal,
): Promise<EmployeeListResponse> {
  return api.get<EmployeeListResponse>(withQueryString(endpoints.employees.list, params), {
    signal,
  });
}

/** Загружает все страницы списка сотрудников с фильтрацией. */
export function listAllEmployees(
  params: Omit<EmployeeListParams, "limit" | "offset"> = {},
  signal?: AbortSignal,
): Promise<AllPagesResult<EmployeeResponse>> {
  return fetchAllPages(
    (pagination, pageSignal) => listEmployees({ ...params, ...pagination }, pageSignal),
    { signal },
  );
}

/** Возвращает детальную карточку сотрудника с назначениями в контрольных группах. */
export function getEmployee(
  employeeId: number,
  params: EmployeeDetailParams = {},
  signal?: AbortSignal,
): Promise<EmployeeDetailResponse> {
  return api.get<EmployeeDetailResponse>(
    withQueryString(endpoints.employees.detail(employeeId), params),
    { signal },
  );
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

/** Возвращает динамически вычисленных ответственных руководителей сотрудника. */
export function getResponsibleManagers(
  employeeId: number,
  signal?: AbortSignal,
): Promise<ResponsibleManagersResponse> {
  return api.get<ResponsibleManagersResponse>(endpoints.employees.responsibleManagers(employeeId), {
    signal,
  });
}

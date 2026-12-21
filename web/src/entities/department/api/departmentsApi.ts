import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type {
  DepartmentCreate,
  DepartmentListParams,
  DepartmentResponse,
  DepartmentUpdate,
} from "@/shared/api/types";

/** Возвращает список подразделений со счётчиками сотрудников и дочерних записей. */
export function listDepartments(params: DepartmentListParams = {}): Promise<DepartmentResponse[]> {
  return api.get<DepartmentResponse[]>(
    withQueryString(endpoints.departments.list, { status: params.status }),
  );
}

/** Возвращает подразделение по идентификатору. */
export function getDepartment(departmentId: number): Promise<DepartmentResponse> {
  return api.get<DepartmentResponse>(endpoints.departments.detail(departmentId));
}

/** Создаёт новое подразделение в справочнике. */
export function createDepartment(payload: DepartmentCreate): Promise<DepartmentResponse> {
  return api.post<DepartmentResponse>(endpoints.departments.list, payload);
}

/** Частично обновляет подразделение. */
export function updateDepartment(
  departmentId: number,
  payload: DepartmentUpdate,
): Promise<DepartmentResponse> {
  return api.patch<DepartmentResponse>(endpoints.departments.detail(departmentId), payload);
}

/** Физически удаляет подразделение из справочника. */
export function deleteDepartment(departmentId: number): Promise<void> {
  return api.delete<void>(endpoints.departments.detail(departmentId));
}

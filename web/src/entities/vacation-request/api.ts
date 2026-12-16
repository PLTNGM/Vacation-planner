import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  VacationRequestListParams,
  VacationRequestListResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

function buildVacationRequestsQueryString(params: VacationRequestListParams): string {
  const search = new URLSearchParams();
  if (params.employee_id !== undefined) {
    search.set("employee_id", String(params.employee_id));
  }
  if (params.status !== undefined) {
    search.set("status", params.status);
  }
  if (params.date_from !== undefined && params.date_from !== "") {
    search.set("date_from", params.date_from);
  }
  if (params.date_to !== undefined && params.date_to !== "") {
    search.set("date_to", params.date_to);
  }
  if (params.limit !== undefined) {
    search.set("limit", String(params.limit));
  }
  if (params.offset !== undefined) {
    search.set("offset", String(params.offset));
  }
  return search.toString();
}

/** Загружает пагинированный список заявок на отпуск с фильтрацией по сотруднику, статусу и диапазону дат. */
export function listVacationRequests(
  params: VacationRequestListParams = {},
  signal?: AbortSignal,
): Promise<VacationRequestListResponse> {
  const query = buildVacationRequestsQueryString(params);
  const path = query
    ? `${endpoints.vacationRequests.list}?${query}`
    : endpoints.vacationRequests.list;
  return api.get<VacationRequestListResponse>(path, { signal });
}

/** Загружает карточку заявки на отпуск по идентификатору. */
export function getVacationRequest(
  requestId: number,
  signal?: AbortSignal,
): Promise<VacationRequestResponse> {
  return api.get<VacationRequestResponse>(endpoints.vacationRequests.detail(requestId), {
    signal,
  });
}

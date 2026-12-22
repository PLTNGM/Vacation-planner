import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { fetchAllPages, type AllPagesResult } from "@/shared/api/pagination";
import { withQueryString } from "@/shared/api/query-params";
import type {
  VacationRequestApproveRequest,
  VacationRequestCancelRequest,
  VacationRequestDecisionRequest,
  VacationRequestListParams,
  VacationRequestListResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

/** Загружает пагинированный список заявок на отпуск с фильтрацией по сотруднику, статусу и диапазону дат. */
export function listVacationRequests(
  params: VacationRequestListParams = {},
  signal?: AbortSignal,
): Promise<VacationRequestListResponse> {
  return api.get<VacationRequestListResponse>(
    withQueryString(endpoints.vacationRequests.list, params),
    { signal },
  );
}

/** Загружает все страницы заявок на отпуск с фильтрацией. */
export function listAllVacationRequests(
  params: Omit<VacationRequestListParams, "limit" | "offset"> = {},
  signal?: AbortSignal,
): Promise<AllPagesResult<VacationRequestResponse>> {
  return fetchAllPages(
    (pagination, pageSignal) => listVacationRequests({ ...params, ...pagination }, pageSignal),
    { signal },
  );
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

/** Согласует заявку на отпуск (`force=true` обходит подтверждённую коллизию). */
export function approveVacationRequest(
  requestId: number,
  payload: VacationRequestApproveRequest = {},
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.approve(requestId), payload);
}

/** Отклоняет заявку на отпуск (временная основа возврата на доработку до появления статуса revision). */
export function rejectVacationRequest(
  requestId: number,
  payload: VacationRequestDecisionRequest = {},
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.reject(requestId), payload);
}

/** Отменяет согласование заявки на отпуск (R5, отдельное действие администратора). */
export function cancelVacationRequest(
  requestId: number,
  payload: VacationRequestCancelRequest = {},
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.cancel(requestId), payload);
}

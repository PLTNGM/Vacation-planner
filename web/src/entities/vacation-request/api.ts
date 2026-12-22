import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { fetchAllPages, type AllPagesResult } from "@/shared/api/pagination";
import { withQueryString } from "@/shared/api/query-params";
import type {
  CollisionPreviewRequest,
  CollisionPreviewResponse,
  VacationRequestApproveRequest,
  VacationRequestCancelRequest,
  VacationRequestDecisionRequest,
  VacationRequestDraftCreateRequest,
  VacationRequestDraftUpdateRequest,
  VacationRequestHistoryEventResponse,
  VacationRequestListParams,
  VacationRequestListResponse,
  VacationRequestMessageCreateRequest,
  VacationRequestMessageResponse,
  VacationRequestResponse,
  VacationRequestReturnRequest,
  VacationRequestSubmitRequest,
  VacationRequestWithdrawRequest,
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

/** Возвращает pending-заявку на доработку (pending -> revision) с сохранением резерва (#105). */
export function returnVacationRequest(
  requestId: number,
  payload: VacationRequestReturnRequest,
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.return(requestId), payload);
}

/** Отклоняет pending- или revision-заявку на отпуск с освобождением резерва. */
export function rejectVacationRequest(
  requestId: number,
  payload: VacationRequestDecisionRequest = {},
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.reject(requestId), payload);
}

/** Отменяет заявку: draft/pending/revision (manager/admin), approved — строго admin (#105). */
export function cancelVacationRequest(
  requestId: number,
  payload: VacationRequestCancelRequest = {},
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.cancel(requestId), payload);
}

/** Создаёт черновик заявки с несколькими периодами (контракт #104). */
export function createVacationDraft(
  payload: VacationRequestDraftCreateRequest,
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.list, payload);
}

/** Обновляет черновик/заявку на доработке (контракт #104). */
export function updateVacationDraft(
  requestId: number,
  payload: VacationRequestDraftUpdateRequest,
): Promise<VacationRequestResponse> {
  return api.patch<VacationRequestResponse>(
    endpoints.vacationRequests.detail(requestId),
    payload,
  );
}

/** Удаляет черновик заявки (draft). */
export function deleteVacationDraft(requestId: number): Promise<void> {
  return api.delete<void>(endpoints.vacationRequests.detail(requestId));
}

/** Отправляет черновик или повторно отправляет заявку после доработки (контракт #104). */
export function submitVacationRequest(
  requestId: number,
  payload: VacationRequestSubmitRequest = {},
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.submit(requestId), payload);
}

/** Отзывает заявку её владельцем (draft | pending | revision -> withdrawn, #105). */
export function withdrawVacationRequest(
  requestId: number,
  payload: VacationRequestWithdrawRequest = {},
): Promise<VacationRequestResponse> {
  return api.post<VacationRequestResponse>(endpoints.vacationRequests.withdraw(requestId), payload);
}

/** Загружает ленту сообщений по заявке (#105). */
export function listVacationRequestMessages(
  requestId: number,
  signal?: AbortSignal,
): Promise<VacationRequestMessageResponse[]> {
  return api.get<VacationRequestMessageResponse[]>(
    endpoints.vacationRequests.messages(requestId),
    { signal },
  );
}

/** Добавляет сообщение/комментарий в ленту заявки (#105). */
export function createVacationRequestMessage(
  requestId: number,
  payload: VacationRequestMessageCreateRequest,
): Promise<VacationRequestMessageResponse> {
  return api.post<VacationRequestMessageResponse>(
    endpoints.vacationRequests.messages(requestId),
    payload,
  );
}

/** Загружает историю событий заявки (контракт #99 / R7). */
export function listVacationRequestHistory(
  requestId: number,
  signal?: AbortSignal,
): Promise<VacationRequestHistoryEventResponse[]> {
  return api.get<VacationRequestHistoryEventResponse[]>(
    endpoints.vacationRequests.history(requestId),
    { signal },
  );
}

/** Dry-run проверка коллизий и правил для периода (существующий backend API). */
export function previewVacationCollisions(
  payload: CollisionPreviewRequest,
): Promise<CollisionPreviewResponse> {
  return api.post<CollisionPreviewResponse>(
    endpoints.vacationRequests.previewCollisions,
    payload,
  );
}

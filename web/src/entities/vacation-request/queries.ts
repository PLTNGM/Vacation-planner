import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AllPagesResult } from "@/shared/api/pagination";
import type {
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

import {
  approveVacationRequest,
  cancelVacationRequest,
  createVacationDraft,
  createVacationRequestMessage,
  deleteVacationDraft,
  getVacationRequest,
  listAllVacationRequests,
  listVacationRequestHistory,
  listVacationRequestMessages,
  listVacationRequests,
  rejectVacationRequest,
  returnVacationRequest,
  submitVacationRequest,
  updateVacationDraft,
  withdrawVacationRequest,
} from "./api";

/** Ключи TanStack Query для заявок на отпуск. */
export const vacationRequestKeys = {
  all: ["vacation-requests"] as const,
  lists: () => [...vacationRequestKeys.all, "list"] as const,
  list: (params: VacationRequestListParams) => [...vacationRequestKeys.lists(), params] as const,
  allList: (params: Omit<VacationRequestListParams, "limit" | "offset">) =>
    [...vacationRequestKeys.lists(), "all", params] as const,
  details: () => [...vacationRequestKeys.all, "detail"] as const,
  detail: (id: number) => [...vacationRequestKeys.details(), id] as const,
};

/** Запрос списка заявок на отпуск (фильтрация по году выполняется через date_from / date_to). */
export function useVacationRequestsQuery(
  params: VacationRequestListParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<VacationRequestListResponse>({
    queryKey: vacationRequestKeys.list(params),
    queryFn: ({ signal }) => listVacationRequests(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос всех страниц заявок на отпуск (с авто-пагинацией по 200). */
export function useAllVacationRequestsQuery(
  params: Omit<VacationRequestListParams, "limit" | "offset"> = {},
  options?: { enabled?: boolean },
) {
  return useQuery<AllPagesResult<VacationRequestResponse>>({
    queryKey: vacationRequestKeys.allList(params),
    queryFn: ({ signal }) => listAllVacationRequests(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос детальной заявки на отпуск по идентификатору. */
export function useVacationRequestQuery(
  requestId: number | undefined,
  options?: { enabled?: boolean },
) {
  const isValidId = requestId !== undefined && Number.isInteger(requestId) && requestId >= 1;

  return useQuery<VacationRequestResponse>({
    queryKey: vacationRequestKeys.detail(isValidId ? requestId : 0),
    queryFn: ({ signal }) => getVacationRequest(requestId as number, signal),
    enabled: isValidId && (options?.enabled ?? true),
  });
}

export type ApproveVacationRequestVariables = {
  requestId: number;
  payload?: VacationRequestApproveRequest;
};

export type ReturnVacationRequestVariables = {
  requestId: number;
  payload: VacationRequestReturnRequest;
};

export type RejectVacationRequestVariables = {
  requestId: number;
  payload?: VacationRequestDecisionRequest;
};

export type CancelVacationRequestVariables = {
  requestId: number;
  payload?: VacationRequestCancelRequest;
};

export type SubmitVacationRequestVariables = {
  requestId: number;
  payload?: VacationRequestSubmitRequest;
};

export type WithdrawVacationRequestVariables = {
  requestId: number;
  payload?: VacationRequestWithdrawRequest;
};

function invalidateRequestDecisionCaches(queryClient: ReturnType<typeof useQueryClient>): Promise<void> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: vacationRequestKeys.all }),
    queryClient.invalidateQueries({ queryKey: ["gantt"] }),
    queryClient.invalidateQueries({ queryKey: ["notifications"] }),
    queryClient.invalidateQueries({ queryKey: ["audit"] }),
  ]).then(() => undefined);
}

/** Мутация согласования заявки на отпуск (R4). */
export function useApproveVacationRequestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, payload = {} }: ApproveVacationRequestVariables) =>
      approveVacationRequest(requestId, payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация возврата заявки на доработку (R5, pending -> revision). */
export function useReturnVacationRequestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, payload }: ReturnVacationRequestVariables) =>
      returnVacationRequest(requestId, payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация отклонения заявки на отпуск (pending | revision -> rejected). */
export function useRejectVacationRequestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, payload = {} }: RejectVacationRequestVariables) =>
      rejectVacationRequest(requestId, payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация отмены согласования заявки на отпуск (R5, права администратора). */
export function useCancelVacationRequestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, payload = {} }: CancelVacationRequestVariables) =>
      cancelVacationRequest(requestId, payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация создания черновика заявки с несколькими периодами (контракт #99). */
export function useCreateVacationDraftMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: VacationRequestDraftCreateRequest) => createVacationDraft(payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация обновления черновика/заявки на доработке (контракт #99). */
export function useUpdateVacationDraftMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      requestId,
      payload,
    }: {
      requestId: number;
      payload: VacationRequestDraftUpdateRequest;
    }) => updateVacationDraft(requestId, payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация удаления черновика заявки (draft). */
export function useDeleteVacationDraftMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (requestId: number) => deleteVacationDraft(requestId),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация отправки/повторной отправки заявки сотрудника (контракт #104). */
export function useSubmitVacationRequestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, payload = {} }: SubmitVacationRequestVariables) =>
      submitVacationRequest(requestId, payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Мутация отзыва pending-заявки сотрудником (контракт #99). */
export function useWithdrawVacationRequestMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ requestId, payload = {} }: WithdrawVacationRequestVariables) =>
      withdrawVacationRequest(requestId, payload),
    onSuccess: async () => {
      await invalidateRequestDecisionCaches(queryClient);
    },
  });
}

/** Лента сообщений по заявке (#105). */
export function useVacationRequestMessagesQuery(
  requestId: number | undefined,
  options?: { enabled?: boolean },
) {
  return useQuery<VacationRequestMessageResponse[]>({
    queryKey: [...vacationRequestKeys.detail(requestId ?? 0), "messages"],
    queryFn: ({ signal }) => listVacationRequestMessages(requestId as number, signal),
    enabled: requestId !== undefined && (options?.enabled ?? true),
  });
}

/** Мутация добавления сообщения сотрудника в заявку (контракт #99). */
export function useCreateVacationRequestMessageMutation() {
  const queryClient = useQueryClient();

  return useMutation<VacationRequestMessageResponse, Error, { requestId: number; payload: VacationRequestMessageCreateRequest }>({
    mutationFn: ({ requestId, payload }) => createVacationRequestMessage(requestId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: vacationRequestKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["audit"] }),
      ]);
    },
  });
}

/** История событий заявки (#106). */
export function useVacationRequestHistoryQuery(
  requestId: number | undefined,
  options?: { enabled?: boolean },
) {
  return useQuery<VacationRequestHistoryEventResponse[]>({
    queryKey: [...vacationRequestKeys.detail(requestId ?? 0), "history"],
    queryFn: ({ signal }) => listVacationRequestHistory(requestId as number, signal),
    enabled: requestId !== undefined && (options?.enabled ?? true),
  });
}

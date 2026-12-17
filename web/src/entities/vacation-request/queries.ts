import { useQuery } from "@tanstack/react-query";

import type { AllPagesResult } from "@/shared/api/pagination";
import type {
  VacationRequestListParams,
  VacationRequestListResponse,
  VacationRequestResponse,
} from "@/shared/api/types";

import { getVacationRequest, listAllVacationRequests, listVacationRequests } from "./api";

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

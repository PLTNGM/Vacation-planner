import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AllPagesResult } from "@/shared/api/pagination";
import type {
  CampaignCreate,
  CampaignDetailResponse,
  CampaignLifecycleActionRequest,
  CampaignListParams,
  CampaignPreviewResponse,
  CampaignReminderResponse,
  CampaignResponse,
  CampaignUpdate,
  CurrentCampaignResponse,
  CurrentPublicCampaignResponse,
} from "@/shared/api/types";

import {
  completeCampaign,
  createCampaign,
  deleteCampaign,
  getCampaign,
  getCampaignPreview,
  getCurrentCampaign,
  getPublicCurrentCampaign,
  listAllCampaigns,
  publishCampaign,
  remindCampaignParticipants,
  updateCampaign,
} from "./api";

/** Ключи TanStack Query для кампаний планирования отпусков. */
export const campaignKeys = {
  all: ["campaigns"] as const,
  publicCurrent: () => [...campaignKeys.all, "public-current"] as const,
  current: () => [...campaignKeys.all, "current"] as const,
  lists: () => [...campaignKeys.all, "list"] as const,
  list: (params: CampaignListParams) => [...campaignKeys.lists(), params] as const,
  allList: (params: Omit<CampaignListParams, "limit" | "offset">) =>
    [...campaignKeys.lists(), "all", params] as const,
  details: () => [...campaignKeys.all, "detail"] as const,
  detail: (id: number) => [...campaignKeys.details(), id] as const,
  previews: () => [...campaignKeys.all, "preview"] as const,
  preview: (id: number) => [...campaignKeys.previews(), id] as const,
};

function isValidCampaignId(campaignId: number | undefined): campaignId is number {
  return campaignId !== undefined && Number.isInteger(campaignId) && campaignId >= 1;
}

/** Публичный запрос метаданных активной кампании для экрана входа. */
export function usePublicCurrentCampaignQuery(options?: { enabled?: boolean }) {
  return useQuery<CurrentPublicCampaignResponse>({
    queryKey: campaignKeys.publicCurrent(),
    queryFn: ({ signal }) => getPublicCurrentCampaign(signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос текущей активной кампании с серверными агрегатами прогресса. */
export function useCurrentCampaignQuery(options?: { enabled?: boolean }) {
  return useQuery<CurrentCampaignResponse>({
    queryKey: campaignKeys.current(),
    queryFn: ({ signal }) => getCurrentCampaign(signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос всех страниц кампаний планирования (с авто-пагинацией по 200). */
export function useAllCampaignsQuery(
  params: Omit<CampaignListParams, "limit" | "offset"> = {},
  options?: { enabled?: boolean },
) {
  return useQuery<AllPagesResult<CampaignResponse>>({
    queryKey: campaignKeys.allList(params),
    queryFn: ({ signal }) => listAllCampaigns(params, signal),
    enabled: options?.enabled ?? true,
  });
}

/** Запрос детальной карточки кампании с историей событий. */
export function useCampaignQuery(campaignId: number | undefined, options?: { enabled?: boolean }) {
  const validId = isValidCampaignId(campaignId);

  return useQuery<CampaignDetailResponse>({
    queryKey: campaignKeys.detail(validId ? campaignId : 0),
    queryFn: ({ signal }) => getCampaign(campaignId as number, signal),
    enabled: validId && (options?.enabled ?? true),
  });
}

/** Запрос предпросмотра готовности кампании к публикации. */
export function useCampaignPreviewQuery(
  campaignId: number | undefined,
  options?: { enabled?: boolean },
) {
  const validId = isValidCampaignId(campaignId);

  return useQuery<CampaignPreviewResponse>({
    queryKey: campaignKeys.preview(validId ? campaignId : 0),
    queryFn: ({ signal }) => getCampaignPreview(campaignId as number, signal),
    enabled: validId && (options?.enabled ?? true),
  });
}

function useInvalidateCampaignRelatedCaches() {
  const queryClient = useQueryClient();

  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: campaignKeys.all }),
      queryClient.invalidateQueries({ queryKey: ["compliance"] }),
      queryClient.invalidateQueries({ queryKey: ["gantt"] }),
    ]);
}

/** Мутация создания кампании с инвалидацией кампаний, комплаенса и Ганта. */
export function useCreateCampaignMutation() {
  const invalidate = useInvalidateCampaignRelatedCaches();

  return useMutation({
    mutationFn: (payload: CampaignCreate) => createCampaign(payload),
    onSuccess: invalidate,
  });
}

export type UpdateCampaignVariables = {
  campaignId: number;
  payload: CampaignUpdate;
};

/** Мутация редактирования кампании с инвалидацией кампаний, комплаенса и Ганта. */
export function useUpdateCampaignMutation() {
  const invalidate = useInvalidateCampaignRelatedCaches();

  return useMutation({
    mutationFn: ({ campaignId, payload }: UpdateCampaignVariables) =>
      updateCampaign(campaignId, payload),
    onSuccess: invalidate,
  });
}

/** Мутация удаления черновика кампании с инвалидацией кампаний, комплаенса и Ганта. */
export function useDeleteCampaignMutation() {
  const invalidate = useInvalidateCampaignRelatedCaches();

  return useMutation({
    mutationFn: (campaignId: number) => deleteCampaign(campaignId),
    onSuccess: invalidate,
  });
}

export type CampaignLifecycleActionVariables = {
  campaignId: number;
  payload?: CampaignLifecycleActionRequest;
};

/** Мутация публикации кампании (draft -> active) с инвалидацией кампаний, комплаенса и Ганта. */
export function usePublishCampaignMutation() {
  const invalidate = useInvalidateCampaignRelatedCaches();

  return useMutation({
    mutationFn: ({ campaignId, payload }: CampaignLifecycleActionVariables) =>
      publishCampaign(campaignId, payload),
    onSuccess: invalidate,
  });
}

/** Мутация завершения активной кампании (active -> done) с инвалидацией кампаний, комплаенса и Ганта. */
export function useCompleteCampaignMutation() {
  const invalidate = useInvalidateCampaignRelatedCaches();

  return useMutation({
    mutationFn: ({ campaignId, payload }: CampaignLifecycleActionVariables) =>
      completeCampaign(campaignId, payload),
    onSuccess: invalidate,
  });
}

/** Мутация рассылки напоминаний участникам кампании. */
export function useRemindCampaignMutation() {
  const invalidate = useInvalidateCampaignRelatedCaches();
  const queryClient = useQueryClient();

  return useMutation<CampaignReminderResponse, Error, number>({
    mutationFn: (campaignId) => remindCampaignParticipants(campaignId),
    onSuccess: () =>
      Promise.all([
        invalidate(),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]),
  });
}

import { api } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { fetchAllPages, type AllPagesResult } from "@/shared/api/pagination";
import { withQueryString } from "@/shared/api/query-params";
import type {
  CampaignCreate,
  CampaignDetailResponse,
  CampaignLifecycleActionRequest,
  CampaignListParams,
  CampaignListResponse,
  CampaignPreviewResponse,
  CampaignReminderResponse,
  CampaignResponse,
  CampaignUpdate,
  CurrentCampaignResponse,
  CurrentPublicCampaignResponse,
} from "@/shared/api/types";

/** Возвращает нечувствительную сводку текущей активной кампании для экрана входа. */
export function getPublicCurrentCampaign(
  signal?: AbortSignal,
): Promise<CurrentPublicCampaignResponse> {
  return api.get<CurrentPublicCampaignResponse>(endpoints.campaigns.publicCurrent, { signal });
}

/** Возвращает текущую активную кампанию планирования с серверными агрегатами прогресса. */
export function getCurrentCampaign(signal?: AbortSignal): Promise<CurrentCampaignResponse> {
  return api.get<CurrentCampaignResponse>(endpoints.campaigns.current, { signal });
}

/** Возвращает пагинированный список кампаний планирования (сортировка year DESC). */
export function listCampaigns(
  params: CampaignListParams = {},
  signal?: AbortSignal,
): Promise<CampaignListResponse> {
  return api.get<CampaignListResponse>(withQueryString(endpoints.campaigns.list, params), {
    signal,
  });
}

/** Загружает все страницы кампаний планирования с фильтрацией. */
export function listAllCampaigns(
  params: Omit<CampaignListParams, "limit" | "offset"> = {},
  signal?: AbortSignal,
): Promise<AllPagesResult<CampaignResponse>> {
  return fetchAllPages(
    (pagination, pageSignal) => listCampaigns({ ...params, ...pagination }, pageSignal),
    { signal },
  );
}

/** Возвращает детальную карточку кампании планирования с историей событий. */
export function getCampaign(
  campaignId: number,
  signal?: AbortSignal,
): Promise<CampaignDetailResponse> {
  return api.get<CampaignDetailResponse>(endpoints.campaigns.detail(campaignId), { signal });
}

/** Возвращает срез готовности кампании к публикации (группы, календарь, блокировки и предупреждения). */
export function getCampaignPreview(
  campaignId: number,
  signal?: AbortSignal,
): Promise<CampaignPreviewResponse> {
  return api.get<CampaignPreviewResponse>(endpoints.campaigns.preview(campaignId), { signal });
}

/** Создаёт новую кампанию планирования отпусков в статусе черновика. */
export function createCampaign(payload: CampaignCreate): Promise<CampaignResponse> {
  return api.post<CampaignResponse>(endpoints.campaigns.list, payload);
}

/** Частично обновляет параметры кампании (черновик или активная с подтверждением). */
export function updateCampaign(
  campaignId: number,
  payload: CampaignUpdate,
): Promise<CampaignResponse> {
  return api.patch<CampaignResponse>(endpoints.campaigns.detail(campaignId), payload);
}

/** Физически удаляет кампанию планирования в статусе черновика. */
export function deleteCampaign(campaignId: number): Promise<void> {
  return api.delete<void>(endpoints.campaigns.detail(campaignId));
}

/** Публикует кампанию планирования в статусе черновика (draft -> active). */
export function publishCampaign(
  campaignId: number,
  payload?: CampaignLifecycleActionRequest,
): Promise<CampaignResponse> {
  return api.post<CampaignResponse>(endpoints.campaigns.publish(campaignId), payload);
}

/** Завершает активную кампанию планирования (active -> done). */
export function completeCampaign(
  campaignId: number,
  payload?: CampaignLifecycleActionRequest,
): Promise<CampaignResponse> {
  return api.post<CampaignResponse>(endpoints.campaigns.complete(campaignId), payload);
}

/**
 * Отправляет напоминание активным сотрудникам без заявки на кампанию.
 * Бэкенд пересчитывает получателей и проверяет антиспам-кулдаун.
 */
export function remindCampaignParticipants(
  campaignId: number,
): Promise<CampaignReminderResponse> {
  return api.post<CampaignReminderResponse>(endpoints.campaigns.reminders(campaignId));
}

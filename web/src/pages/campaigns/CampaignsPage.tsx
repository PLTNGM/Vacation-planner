import { useCallback, useMemo, useState } from "react";

import { useNavigate } from "react-router-dom";

import { useAllCampaignsQuery } from "@/entities/campaign";
import {
  CampaignPublishModal,
  CampaignsListCard,
  type CampaignStatusFilter,
  useCampaignLifecycleActions,
} from "@/features/campaigns";
import { isApiError } from "@/shared/api/errors";
import type { CampaignListParams, CampaignResponse } from "@/shared/api/types";
import { pluralize } from "@/shared/lib/format";
import { isOneOf, isString, useSessionState } from "@/shared/lib/useSessionState";
import { useDebouncedValue } from "@/shared/lib/useDebouncedValue";
import { Button, ConfirmModal } from "@/shared/ui";

/**
 * A8 · Кампании, шаг 1 (`/admin/campaigns`, фрейм 6553).
 * Загружает реальные кампании из `/api/v1/campaigns`, считает KPI-плитки,
 * фильтрует по году и статусу и управляет публикацией/завершением/удалением.
 */
export function CampaignsPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useSessionState("vp:campaigns:query", "", isString);
  const [statusFilter, setStatusFilter] = useSessionState<CampaignStatusFilter>(
    "vp:campaigns:status",
    "all",
    isOneOf("all", "draft", "active", "done"),
  );
  const [campaignToPublish, setCampaignToPublish] = useState<CampaignResponse | null>(null);
  const [campaignToComplete, setCampaignToComplete] = useState<CampaignResponse | null>(null);
  const [campaignToDelete, setCampaignToDelete] = useState<CampaignResponse | null>(null);

  const debouncedQuery = useDebouncedValue(query, 300);
  const normalizedQuery = debouncedQuery.trim();

  const filterParams = useMemo<Omit<CampaignListParams, "limit" | "offset">>(() => {
    const params: Omit<CampaignListParams, "limit" | "offset"> = {};
    if (statusFilter !== "all") {
      params.status = statusFilter;
    }
    if (normalizedQuery) {
      params.q = normalizedQuery;
    }
    return params;
  }, [statusFilter, normalizedQuery]);

  const allCampaignsQuery = useAllCampaignsQuery();
  const filteredCampaignsQuery = useAllCampaignsQuery(filterParams);
  const {
    publishCampaign,
    completeCampaign,
    deleteCampaign,
    isPublishing,
    isCompleting,
    isDeleting,
  } = useCampaignLifecycleActions();

  const allCampaigns = useMemo(
    () => allCampaignsQuery.data?.items ?? [],
    [allCampaignsQuery.data?.items],
  );
  const campaigns = useMemo(
    () => filteredCampaignsQuery.data?.items ?? [],
    [filteredCampaignsQuery.data?.items],
  );

  const activeCampaign = allCampaigns.find((campaign) => campaign.status === "active");
  const draftCampaign = allCampaigns.find((campaign) => campaign.status === "draft");

  const openCampaign = (campaign: CampaignResponse) => {
    navigate(`/admin/campaigns/${campaign.id}`);
  };

  const previewCampaign = (campaign: CampaignResponse) => {
    navigate(`/admin/campaigns/${campaign.id}/preview`);
  };

  const handleConfirmPublish = async () => {
    if (!campaignToPublish) return;
    const ok = await publishCampaign(campaignToPublish);
    if (ok) {
      setCampaignToPublish(null);
    }
  };

  const handleConfirmComplete = async () => {
    if (!campaignToComplete) return;
    const ok = await completeCampaign(campaignToComplete);
    if (ok) {
      setCampaignToComplete(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!campaignToDelete) return;
    const ok = await deleteCampaign(campaignToDelete);
    if (ok) {
      setCampaignToDelete(null);
    }
  };

  const campaignsWord = pluralize(allCampaigns.length, ["кампания", "кампании", "кампаний"]);
  const subtitleParts = allCampaignsQuery.isPending
    ? ["Загрузка списка кампаний..."]
    : [
        `${allCampaigns.length} ${campaignsWord}`,
        ...(activeCampaign ? [`активная ${activeCampaign.year}`] : []),
        ...(draftCampaign ? [`черновик ${draftCampaign.year}`] : []),
      ];

  const loadErrorMessage = isApiError(filteredCampaignsQuery.error)
    ? filteredCampaignsQuery.error.message
    : undefined;

  const closePublishModal = useCallback(() => {
    if (!isPublishing) setCampaignToPublish(null);
  }, [isPublishing]);

  const closeCompleteModal = useCallback(() => {
    if (!isCompleting) setCampaignToComplete(null);
  }, [isCompleting]);

  const closeDeleteModal = useCallback(() => {
    if (!isDeleting) setCampaignToDelete(null);
  }, [isDeleting]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Кампании</h1>
          <p className="mt-2 text-body text-muted">{subtitleParts.join(" · ")}</p>
        </div>

        <Button onClick={() => navigate("/admin/campaigns/new")}>Создать кампанию</Button>
      </header>

      <CampaignsListCard
        campaigns={campaigns}
        allCampaigns={allCampaigns}
        isLoading={filteredCampaignsQuery.isPending}
        isError={filteredCampaignsQuery.isError}
        errorMessage={loadErrorMessage}
        onRetry={() => {
          void allCampaignsQuery.refetch();
          void filteredCampaignsQuery.refetch();
        }}
        query={query}
        onQueryChange={setQuery}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onOpen={openCampaign}
        onPreview={previewCampaign}
        onPublish={(campaign) => setCampaignToPublish(campaign)}
        onComplete={(campaign) => setCampaignToComplete(campaign)}
        onDelete={(campaign) => setCampaignToDelete(campaign)}
      />

      {campaignToPublish ? (
        <CampaignPublishModal
          year={String(campaignToPublish.year)}
          employees={campaignToPublish.active_employees_total}
          isLoading={isPublishing}
          onClose={closePublishModal}
          onConfirm={() => {
            void handleConfirmPublish();
          }}
        />
      ) : null}

      <ConfirmModal
        open={campaignToComplete !== null}
        title={
          campaignToComplete ? `Завершить кампанию ${campaignToComplete.year}?` : "Завершить кампанию?"
        }
        description="После завершения кампания станет доступна только для чтения."
        confirmLabel="Завершить"
        isLoading={isCompleting}
        onConfirm={handleConfirmComplete}
        onCancel={closeCompleteModal}
      />

      <ConfirmModal
        open={campaignToDelete !== null}
        title={
          campaignToDelete
            ? `Удалить черновик кампании ${campaignToDelete.year}?`
            : "Удалить черновик?"
        }
        description="Черновик и история его событий будут удалены без возможности восстановления."
        confirmLabel="Удалить"
        isLoading={isDeleting}
        onConfirm={handleConfirmDelete}
        onCancel={closeDeleteModal}
      />
    </div>
  );
}

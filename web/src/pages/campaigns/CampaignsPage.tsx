import { useCallback, useMemo, useState } from "react";

import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  useAllCampaignsQuery,
  useCompleteCampaignMutation,
  useDeleteCampaignMutation,
  usePublishCampaignMutation,
} from "@/entities/campaign";
import {
  CampaignPublishModal,
  CampaignsListCard,
  type CampaignStatusFilter,
} from "@/features/campaigns";
import { isApiError } from "@/shared/api/errors";
import type { CampaignListParams, CampaignResponse } from "@/shared/api/types";
import { pluralize } from "@/shared/lib/format";
import { useDebouncedValue } from "@/shared/lib/useDebouncedValue";
import { Button, ConfirmModal } from "@/shared/ui";

/**
 * A8 · Кампании, шаг 1 (`/admin/campaigns`, фрейм 6553).
 * Загружает реальные кампании из `/api/v1/campaigns`, считает KPI-плитки,
 * фильтрует по году и статусу и управляет публикацией/завершением/удалением.
 */
export function CampaignsPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<CampaignStatusFilter>("all");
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

  const publishMutation = usePublishCampaignMutation();
  const completeMutation = useCompleteCampaignMutation();
  const deleteMutation = useDeleteCampaignMutation();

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
    const target = campaignToPublish;
    try {
      await publishMutation.mutateAsync({ campaignId: target.id });
      setCampaignToPublish(null);
      notify({
        title: `Кампания ${target.year} опубликована`,
        description: "Сотрудники теперь могут планировать отпуска на этот год",
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось опубликовать кампанию",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleConfirmComplete = async () => {
    if (!campaignToComplete) return;
    const target = campaignToComplete;
    try {
      await completeMutation.mutateAsync({ campaignId: target.id });
      setCampaignToComplete(null);
      notify({
        title: `Кампания ${target.year} завершена`,
        description: "Кампания переведена в режим только для чтения",
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось завершить кампанию",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!campaignToDelete) return;
    const target = campaignToDelete;
    try {
      await deleteMutation.mutateAsync(target.id);
      setCampaignToDelete(null);
      notify({
        title: `Черновик ${target.year} удалён`,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось удалить черновик",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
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
    setCampaignToPublish(null);
  }, []);

  const closeCompleteModal = useCallback(() => {
    if (!completeMutation.isPending) setCampaignToComplete(null);
  }, [completeMutation.isPending]);

  const closeDeleteModal = useCallback(() => {
    if (!deleteMutation.isPending) setCampaignToDelete(null);
  }, [deleteMutation.isPending]);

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
          isLoading={publishMutation.isPending}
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
        isLoading={completeMutation.isPending}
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
        isLoading={deleteMutation.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={closeDeleteModal}
      />
    </div>
  );
}

import { useCallback, useState } from "react";

import { useNavigate, useParams } from "react-router-dom";

import { CAMPAIGN_STATUS_META, useCampaignPreviewQuery } from "@/entities/campaign";
import {
  CampaignPreviewMainCard,
  CampaignPublishModal,
  CampaignReadyCard,
  CampaignRouteError,
  parsePositiveCampaignId,
  useCampaignLifecycleActions,
} from "@/features/campaigns";
import { Button, Skeleton } from "@/shared/ui";

/** A8 · Предпросмотр кампании перед публикацией (`/admin/campaigns/:campaignId/preview`, фрейм 6709). */
export function CampaignPreviewPage() {
  const { campaignId } = useParams();
  const navigate = useNavigate();

  const validCampaignId = parsePositiveCampaignId(campaignId);
  const previewQuery = useCampaignPreviewQuery(validCampaignId);
  const { publishCampaign, isPublishing } = useCampaignLifecycleActions();
  const [publishOpen, setPublishOpen] = useState(false);

  const closePublishModal = useCallback(() => {
    if (!isPublishing) {
      setPublishOpen(false);
    }
  }, [isPublishing]);

  const handleBackToList = () => navigate("/admin/campaigns");

  if (validCampaignId === undefined) {
    return <CampaignRouteError kind="invalidId" onBackToList={handleBackToList} />;
  }

  if (previewQuery.isPending) {
    return (
      <div aria-label="Загрузка предпросмотра кампании" className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-9 w-80" />
            <Skeleton className="h-4 w-56" />
          </div>
          <Skeleton className="h-11 w-48" />
        </div>
        <div className="grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
          <Skeleton className="h-[620px] w-full rounded-card" />
          <Skeleton className="h-[620px] w-full rounded-card" />
        </div>
      </div>
    );
  }

  if (previewQuery.isError || !previewQuery.data) {
    return (
      <CampaignRouteError
        kind="error"
        error={previewQuery.error}
        errorTitle="Не удалось загрузить предпросмотр"
        onBackToList={handleBackToList}
        onRetry={() => {
          void previewQuery.refetch();
        }}
      />
    );
  }

  const preview = previewQuery.data;
  const { campaign } = preview;

  const handleConfirmPublish = async () => {
    const ok = await publishCampaign({ id: campaign.id, year: campaign.year });
    setPublishOpen(false);
    if (ok) {
      navigate("/admin/campaigns");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Предпросмотр кампании {campaign.year}</h1>
          <p className="mt-2 text-body text-muted">
            {CAMPAIGN_STATUS_META[campaign.status].label} · проверка перед публикацией
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => navigate(`/admin/campaigns/${campaign.id}`)}
          >
            Назад к настройкам
          </Button>
        </div>
      </header>

      <div className="mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
        <CampaignPreviewMainCard preview={preview} />

        <CampaignReadyCard
          preview={preview}
          isPublishing={isPublishing}
          onPublish={() => setPublishOpen(true)}
        />
      </div>

      {publishOpen ? (
        <CampaignPublishModal
          year={String(campaign.year)}
          employees={preview.active_employees_total}
          isLoading={isPublishing}
          onClose={closePublishModal}
          onConfirm={() => {
            void handleConfirmPublish();
          }}
        />
      ) : null}
    </div>
  );
}

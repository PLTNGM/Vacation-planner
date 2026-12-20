import { useCallback, useState } from "react";

import { useNavigate, useParams } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  CAMPAIGN_STATUS_META,
  useCampaignPreviewQuery,
  usePublishCampaignMutation,
} from "@/entities/campaign";
import {
  CampaignPreviewMainCard,
  CampaignPublishModal,
  CampaignReadyCard,
} from "@/features/campaigns";
import { isApiError } from "@/shared/api/errors";
import { Button, EmptyState, Skeleton } from "@/shared/ui";

/** A8 · Предпросмотр кампании перед публикацией (`/admin/campaigns/:campaignId/preview`, фрейм 6709). */
export function CampaignPreviewPage() {
  const { campaignId } = useParams();
  const navigate = useNavigate();

  const parsedId = campaignId ? Number(campaignId) : NaN;
  const validCampaignId = Number.isInteger(parsedId) && parsedId >= 1 ? parsedId : undefined;

  if (validCampaignId === undefined) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState
          title="Кампания не найдена"
          description="Некорректный идентификатор кампании."
          action={
            <Button variant="secondary" onClick={() => navigate("/admin/campaigns")}>
              К списку кампаний
            </Button>
          }
        />
      </div>
    );
  }

  return <CampaignPreviewContent campaignId={validCampaignId} />;
}

function CampaignPreviewContent({ campaignId }: { campaignId: number }) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const previewQuery = useCampaignPreviewQuery(campaignId);
  const publishMutation = usePublishCampaignMutation();
  const [publishOpen, setPublishOpen] = useState(false);

  const closePublishModal = useCallback(() => {
    if (!publishMutation.isPending) {
      setPublishOpen(false);
    }
  }, [publishMutation.isPending]);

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
    const isNotFound = isApiError(previewQuery.error) && previewQuery.error.status === 404;
    const errorMessage = isApiError(previewQuery.error)
      ? previewQuery.error.message
      : "Проверьте соединение и попробуйте снова";

    return (
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <EmptyState
          title={isNotFound ? "Кампания не найдена" : "Не удалось загрузить предпросмотр"}
          description={
            isNotFound ? "Возможно, кампания была удалена или не существует." : errorMessage
          }
          action={
            isNotFound ? (
              <Button variant="secondary" onClick={() => navigate("/admin/campaigns")}>
                К списку кампаний
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  void previewQuery.refetch();
                }}
              >
                Повторить
              </Button>
            )
          }
        />
      </div>
    );
  }

  const preview = previewQuery.data;
  const { campaign } = preview;

  const handleConfirmPublish = async () => {
    try {
      await publishMutation.mutateAsync({ campaignId: campaign.id });
      setPublishOpen(false);
      notify({
        title: `Кампания ${campaign.year} опубликована`,
        description: "Сотрудники теперь могут планировать отпуска на этот год",
        tone: "success",
      });
      navigate("/admin/campaigns");
    } catch (error) {
      setPublishOpen(false);
      notify({
        title: "Не удалось опубликовать кампанию",
        description: isApiError(error) ? error.message : "Попробуйте повторить позже",
        tone: "error",
      });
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
          isPublishing={publishMutation.isPending}
          onPublish={() => setPublishOpen(true)}
        />
      </div>

      {publishOpen ? (
        <CampaignPublishModal
          year={String(campaign.year)}
          employees={preview.active_employees_total}
          isLoading={publishMutation.isPending}
          onClose={closePublishModal}
          onConfirm={() => {
            void handleConfirmPublish();
          }}
        />
      ) : null}
    </div>
  );
}

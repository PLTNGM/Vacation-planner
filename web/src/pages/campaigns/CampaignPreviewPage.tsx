import { useState } from "react";

import { useLocation, useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  CampaignPreviewMainCard,
  CampaignPublishModal,
  CampaignReadyCard,
  defaultCampaignDraft,
  defaultCampaignPreview,
  defaultCampaignPreviewGroups,
  type CampaignDraft,
} from "@/features/campaigns";
import { Button } from "@/shared/ui";

/** A8 · Предпросмотр кампании перед публикацией (`/admin/campaigns/preview`, фрейм 6709). */
export function CampaignPreviewPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { notify } = useToast();
  const stateDraft = (location.state as Partial<CampaignDraft> | null) ?? {};
  const draft: CampaignDraft = { ...defaultCampaignDraft, ...stateDraft };
  const [publishOpen, setPublishOpen] = useState(false);

  const publish = () => {
    setPublishOpen(false);
    notify({
      title: `Кампания ${draft.year} опубликована`,
      description: `Уведомления отправлены ${defaultCampaignPreview.employees} сотрудникам и руководителям`,
      tone: "success",
    });
    navigate("/admin/campaigns");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Предпросмотр кампании {draft.year}</h1>
          <p className="mt-2 text-body text-muted">Черновик · проверка перед публикацией</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => navigate("/admin/campaigns/new")}>
            Назад к настройкам
          </Button>
        </div>
      </header>

      <div className="mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
        <CampaignPreviewMainCard
          draft={draft}
          groups={defaultCampaignPreviewGroups}
          employees={defaultCampaignPreview.employees}
          rolesCount={defaultCampaignPreview.roles}
        />

        <CampaignReadyCard
          draft={draft}
          groupsCount={defaultCampaignPreview.groups}
          calendarEdition={defaultCampaignPreview.calendarEdition}
          onPublish={() => setPublishOpen(true)}
        />
      </div>

      {publishOpen ? (
        <CampaignPublishModal
          year={draft.year}
          employees={defaultCampaignPreview.employees}
          onClose={() => setPublishOpen(false)}
          onConfirm={publish}
        />
      ) : null}
    </div>
  );
}

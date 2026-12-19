import { useState } from "react";

import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import {
  CampaignFormCard,
  CampaignHistoryCard,
  CampaignPreviewCard,
  CampaignPublishCard,
  CampaignPublishModal,
  defaultCampaignDraft,
  defaultCampaignPreview,
  validateCampaignDates,
  type CampaignDatesErrors,
  type CampaignDraft,
} from "@/features/campaigns";
import { Button } from "@/shared/ui";

/**
 * A8 · Создание кампании и настройка правил (`/admin/campaigns/new`, фрейм 3593).
 * Слева форма и история кампании, справа предпросмотр и блок публикации.
 */
export function CampaignCreatePage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [draft, setDraft] = useState<CampaignDraft>(defaultCampaignDraft);
  const [errors, setErrors] = useState<CampaignDatesErrors>({});
  const [publishOpen, setPublishOpen] = useState(false);

  const datesValid = Object.keys(validateCampaignDates(draft)).length === 0;

  const checkDraft = (): boolean => {
    const nextErrors = validateCampaignDates(draft);
    if (draft.year.trim().length !== 4) {
      notify({
        title: "Укажите год планирования",
        description: "Год состоит из четырёх цифр, например 2027",
        tone: "info",
      });
      return false;
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      notify({
        title: "Проверьте даты кампании",
        description: nextErrors.wishTo ?? nextErrors.approveTo ?? "",
        tone: "info",
      });
      return false;
    }
    setErrors({});
    return true;
  };

  const saveDraft = () => {
    if (!checkDraft()) return;
    notify({ title: "Черновик сохранён", description: `Кампания ${draft.year}`, tone: "success" });
    navigate("/admin/campaigns/preview", { state: draft });
  };

  const openPublish = () => {
    if (!checkDraft()) return;
    setPublishOpen(true);
  };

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
          <h1 className="text-h1 font-bold text-ink">Новая кампания</h1>
          <p className="mt-2 text-body text-muted">
            Кампании · {draft.year} · черновик
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={saveDraft}>
            Сохранить черновик
          </Button>
        </div>
      </header>

      <div className="mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          <CampaignFormCard
            draft={draft}
            errors={errors}
            onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          />
          <CampaignHistoryCard adminName={draft.adminName} published={false} />
        </div>

        <div className="flex min-h-0 flex-col gap-4">
          <CampaignPreviewCard
            draft={draft}
            employees={defaultCampaignPreview.employees}
            groups={defaultCampaignPreview.groups}
            datesValid={datesValid}
          />
          <CampaignPublishCard draft={draft} onPublish={openPublish} />
        </div>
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

import { useMemo, useState } from "react";

import { useNavigate } from "react-router-dom";

import { useToast } from "@/app/providers/useToast";
import { CampaignsListCard } from "@/features/campaigns";
import { mockCampaignDraft, mockCampaigns, type CampaignRecord } from "@/mocks/campaigns";
import { Button } from "@/shared/ui";

/**
 * A8 · Кампании, шаг 1 (`/admin/campaigns`, фрейм 6553).
 * Сводка внутри общей карточки, поиск по году и таблица кампаний; черновик
 * открывает настройки, завершённые кампании доступны только для просмотра.
 */
export function CampaignsPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const [query, setQuery] = useState("");

  const campaigns = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return mockCampaigns;
    return mockCampaigns.filter(
      (campaign) =>
        String(campaign.year).includes(normalized) ||
        campaign.note.toLowerCase().includes(normalized),
    );
  }, [query]);

  const draft = mockCampaigns.find((campaign) => campaign.status === "draft");
  const draftYear = draft?.year ?? 2027;

  const openCampaign = (campaign: CampaignRecord) => {
    if (campaign.status === "draft") {
      navigate("/admin/campaigns/new");
      return;
    }
    notify({
      title: `Кампания ${campaign.year} завершена`,
      description: "Доступна только для просмотра в отчётах",
      tone: "info",
    });
  };

  const previewCampaign = (campaign: CampaignRecord) => {
    if (campaign.status === "draft") {
      navigate("/admin/campaigns/preview", {
        state: { ...mockCampaignDraft, year: String(campaign.year) },
      });
      return;
    }
    notify({
      title: `Кампания ${campaign.year} завершена`,
      description: "Предпросмотр доступен только для черновика",
      tone: "info",
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Кампании</h1>
          <p className="mt-2 text-body text-muted">
            {mockCampaigns.length} кампаний · черновик {draftYear} · следующий год{" "}
            {draftYear + 1}
          </p>
        </div>

        <Button onClick={() => navigate("/admin/campaigns/new")}>Создать кампанию</Button>
      </header>

      <CampaignsListCard
        campaigns={campaigns}
        query={query}
        onQueryChange={setQuery}
        onOpen={openCampaign}
        onPreview={previewCampaign}
      />
    </div>
  );
}

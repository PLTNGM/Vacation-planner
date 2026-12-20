import { useNavigate, useParams } from "react-router-dom";

import { useAuth } from "@/app/providers/useAuth";
import { useCampaignQuery } from "@/entities/campaign";
import {
  CampaignEditor,
  CampaignEditorSkeleton,
  CampaignRouteError,
  parsePositiveCampaignId,
} from "@/features/campaigns";

/** A8 · Создание и редактирование кампании планирования (`/admin/campaigns/new`, `/admin/campaigns/:campaignId`). */
export function CampaignCreatePage() {
  const { campaignId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const isCreateMode = campaignId === undefined;
  const validCampaignId = isCreateMode ? undefined : parsePositiveCampaignId(campaignId);
  const campaignQuery = useCampaignQuery(validCampaignId);
  const handleBackToList = () => navigate("/admin/campaigns");

  if (!isCreateMode && validCampaignId === undefined) {
    return <CampaignRouteError kind="invalidId" onBackToList={handleBackToList} />;
  }
  if (!isCreateMode && campaignQuery.isPending) {
    return <CampaignEditorSkeleton />;
  }
  if (!isCreateMode && (campaignQuery.isError || !campaignQuery.data)) {
    return (
      <CampaignRouteError
        kind="error"
        error={campaignQuery.error}
        notFoundDescription="Возможно, черновик был удалён или кампания не существует."
        onBackToList={handleBackToList}
        onRetry={() => {
          void campaignQuery.refetch();
        }}
      />
    );
  }

  const campaign = isCreateMode ? null : (campaignQuery.data ?? null);
  return (
    <CampaignEditor
      key={campaign ? `campaign-${campaign.id}-${campaign.updated_at}` : "create"}
      campaign={campaign}
      currentUserId={user?.id ?? null}
      onNavigateToList={handleBackToList}
      onNavigateToCampaign={(id) => navigate(`/admin/campaigns/${id}`)}
      onNavigateToPreview={(id) => navigate(`/admin/campaigns/${id}/preview`)}
    />
  );
}

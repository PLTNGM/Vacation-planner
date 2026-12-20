import type { CampaignDetailResponse } from "@/shared/api/types";
import { ConfirmModal } from "@/shared/ui";

import { useCampaignEditor } from "../model/useCampaignEditor";
import { ActiveCampaignEditModal } from "./ActiveCampaignEditModal";
import { CampaignEditorHeader } from "./CampaignEditorHeader";
import { CampaignFormCard } from "./CampaignFormCard";
import { CampaignHistoryCard } from "./CampaignHistoryCard";
import { CampaignPreviewCard } from "./CampaignPreviewCard";
import { CampaignPublishCard } from "./CampaignPublishCard";
import { CampaignPublishModal } from "./CampaignPublishModal";

type CampaignEditorProps = {
  campaign: CampaignDetailResponse | null;
  currentUserId: number | null;
  onNavigateToList: () => void;
  onNavigateToCampaign: (campaignId: number) => void;
  onNavigateToPreview: (campaignId: number) => void;
};

/** Рабочая область A8 «Настройка и редактирование кампании планирования». */
export function CampaignEditor({
  campaign,
  currentUserId,
  onNavigateToList,
  onNavigateToCampaign,
  onNavigateToPreview,
}: CampaignEditorProps) {
  const editor = useCampaignEditor({
    campaign,
    currentUserId,
    onNavigateToList,
    onNavigateToCampaign,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <CampaignEditorHeader
        heading={editor.heading}
        subtitle={editor.subtitle}
        status={campaign?.status ?? null}
        isMutating={editor.isMutating}
        isCreating={editor.isCreating}
        isUpdating={editor.isUpdating}
        onSave={() => {
          void editor.handleSave();
        }}
        onOpenDelete={() => editor.setDeleteOpen(true)}
        onOpenPreview={() => {
          if (campaign) onNavigateToPreview(campaign.id);
        }}
        onOpenComplete={() => editor.setCompleteOpen(true)}
        onBackToList={onNavigateToList}
      />

      {editor.formError ? (
        <p
          role="alert"
          className="mt-3 rounded-control border border-danger-border bg-danger-soft px-4 py-2.5 text-caption text-danger"
        >
          {editor.formError}
        </p>
      ) : null}

      <div className="mt-4 grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          <CampaignFormCard
            draft={editor.draft}
            errors={editor.errors}
            adminOptions={editor.adminOptions}
            selectedResponsibleId={editor.selectedResponsibleId}
            calendarHint={editor.calendarHint}
            disabled={editor.isDone}
            yearDisabled={editor.isActive}
            onChange={editor.handleDraftChange}
          />
          <CampaignHistoryCard events={campaign?.events} adminNamesById={editor.adminNamesById} />
        </div>

        <div className="flex min-h-0 flex-col gap-4">
          <CampaignPreviewCard
            yearLabel={editor.draft.year}
            wishTo={editor.draft.wishTo}
            minContinuous={editor.draft.minContinuous}
            maxPeriods={editor.draft.maxPeriods}
            employees={editor.employeesCount}
            groups={editor.groupsCount}
            datesValid={editor.datesValid}
            rulesValid={editor.rulesValid}
            calendarLoaded={editor.calendarLoaded}
            calendarLoading={editor.calendarLoading}
            status={campaign?.status ?? "draft"}
            unassignedEmployeesCount={editor.unassignedEmployeesCount}
            blockingReasons={editor.blockingReasons}
          />
          <CampaignPublishCard
            status={campaign?.status ?? "draft"}
            wishTo={editor.draft.wishTo}
            approveTo={editor.draft.approveTo}
            canPublish={editor.canPublish}
            blockingReasons={editor.blockingReasons}
            isSubmitting={editor.isMutating}
            onPublish={editor.isDraft ? editor.handleOpenPublish : undefined}
            onComplete={editor.isActive ? () => editor.setCompleteOpen(true) : undefined}
          />
        </div>
      </div>

      {editor.publishOpen ? (
        <CampaignPublishModal
          year={editor.draft.year}
          employees={editor.employeesCount}
          isLoading={editor.isPublishingModalPending}
          onClose={editor.closePublishModal}
          onConfirm={() => {
            void editor.handleConfirmPublish();
          }}
        />
      ) : null}

      {editor.activeEditPatch !== null && campaign ? (
        <ActiveCampaignEditModal
          year={campaign.year}
          isLoading={editor.isUpdating}
          onClose={editor.closeActiveEditModal}
          onConfirm={(commentText) => {
            void editor.handleConfirmActiveEdit(commentText);
          }}
        />
      ) : null}

      <ConfirmModal
        open={editor.deleteOpen}
        title={campaign ? `Удалить черновик кампании ${campaign.year}?` : "Удалить черновик?"}
        description="Черновик и история его событий будут удалены без возможности восстановления."
        confirmLabel="Удалить"
        isLoading={editor.isDeleting}
        onConfirm={editor.handleConfirmDelete}
        onCancel={editor.closeDeleteModal}
      />

      <ConfirmModal
        open={editor.completeOpen}
        title={campaign ? `Завершить кампанию ${campaign.year}?` : "Завершить кампанию?"}
        description="После завершения кампания перейдёт в режим только для чтения."
        confirmLabel="Завершить"
        isLoading={editor.isCompleting}
        onConfirm={editor.handleConfirmComplete}
        onCancel={editor.closeCompleteModal}
      />
    </div>
  );
}

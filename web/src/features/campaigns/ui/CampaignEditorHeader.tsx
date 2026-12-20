import type { CampaignStatus } from "@/shared/api/types";
import { Button } from "@/shared/ui";

type CampaignEditorHeaderProps = {
  heading: string;
  subtitle: string;
  status: CampaignStatus | null;
  isMutating: boolean;
  isCreating: boolean;
  isUpdating: boolean;
  onSave: () => void;
  onOpenDelete: () => void;
  onOpenPreview: () => void;
  onOpenComplete: () => void;
  onBackToList: () => void;
};

/** Шапка экрана создания и редактирования кампании с кнопками по текущему статусу. */
export function CampaignEditorHeader({
  heading,
  subtitle,
  status,
  isMutating,
  isCreating,
  isUpdating,
  onSave,
  onOpenDelete,
  onOpenPreview,
  onOpenComplete,
  onBackToList,
}: CampaignEditorHeaderProps) {
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-h1 font-bold text-ink">{heading}</h1>
        <p className="mt-2 text-body text-muted">{subtitle}</p>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {status === null ? (
          <Button variant="secondary" disabled={isMutating} onClick={onSave}>
            {isCreating ? "Сохранение..." : "Сохранить черновик"}
          </Button>
        ) : status === "draft" ? (
          <>
            <Button variant="secondary" disabled={isMutating} onClick={onOpenDelete}>
              Удалить черновик
            </Button>
            <Button variant="secondary" disabled={isMutating} onClick={onOpenPreview}>
              Предпросмотр
            </Button>
            <Button disabled={isMutating} onClick={onSave}>
              {isUpdating ? "Сохранение..." : "Сохранить"}
            </Button>
          </>
        ) : status === "active" ? (
          <>
            <Button variant="secondary" disabled={isMutating} onClick={onOpenComplete}>
              Завершить кампанию
            </Button>
            <Button disabled={isMutating} onClick={onSave}>
              {isUpdating ? "Сохранение..." : "Сохранить изменения"}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onBackToList}>
            К списку кампаний
          </Button>
        )}
      </div>
    </header>
  );
}

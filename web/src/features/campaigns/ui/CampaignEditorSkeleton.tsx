import { Skeleton } from "@/shared/ui";

/** Скелетон загрузки экрана настройки / редактирования кампании (A8). */
export function CampaignEditorSkeleton() {
  return (
    <div aria-label="Загрузка карточки кампании" className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-4 w-48" />
        </div>
        <Skeleton className="h-11 w-44" />
      </div>
      <div className="grid min-h-0 flex-1 gap-5 xl:grid-cols-[minmax(0,1010px)_minmax(340px,506px)]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-[520px] w-full rounded-card" />
          <Skeleton className="h-[140px] w-full rounded-card" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-[360px] w-full rounded-card" />
          <Skeleton className="h-[300px] w-full rounded-card" />
        </div>
      </div>
    </div>
  );
}

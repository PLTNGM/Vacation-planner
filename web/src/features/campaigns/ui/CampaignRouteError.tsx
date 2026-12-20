import { isApiError } from "@/shared/api/errors";
import { Button, EmptyState } from "@/shared/ui";

export type CampaignRouteErrorProps = {
  kind: "invalidId" | "notFound" | "error";
  error?: unknown;
  errorTitle?: string;
  notFoundDescription?: string;
  onBackToList: () => void;
  onRetry?: () => void;
};

/** Общее состояние ошибки маршрутов кампании: некорректный ID, 404 или сбой загрузки. */
export function CampaignRouteError({
  kind,
  error,
  errorTitle = "Не удалось загрузить кампанию",
  notFoundDescription = "Возможно, кампания была удалена или не существует.",
  onBackToList,
  onRetry,
}: CampaignRouteErrorProps) {
  const resolvedKind = kind === "error" && isApiError(error) && error.status === 404 ? "notFound" : kind;

  const isInvalidOrNotFound = resolvedKind === "invalidId" || resolvedKind === "notFound";
  const title = isInvalidOrNotFound ? "Кампания не найдена" : errorTitle;
  const description =
    resolvedKind === "invalidId"
      ? "Некорректный идентификатор кампании."
      : resolvedKind === "notFound"
        ? notFoundDescription
        : isApiError(error)
          ? error.message
          : "Проверьте соединение и попробуйте снова";

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <EmptyState
        title={title}
        description={description}
        action={
          isInvalidOrNotFound ? (
            <Button variant="secondary" onClick={onBackToList}>
              К списку кампаний
            </Button>
          ) : onRetry ? (
            <Button variant="secondary" onClick={onRetry}>
              Повторить
            </Button>
          ) : undefined
        }
      />
    </div>
  );
}

import { Skeleton } from "@/shared/ui";

/** Заглушка на время восстановления JWT-сессии при старте приложения. */
export function AuthLoadingScreen() {
  return (
    <div
      role="status"
      aria-label="Проверка сессии"
      className="flex min-h-screen items-center justify-center bg-page px-6"
    >
      <div className="flex w-full max-w-[360px] flex-col gap-3 rounded-card border border-line bg-surface p-6">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  );
}

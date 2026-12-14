import { cn } from "@/shared/lib/cn";

/** Блок-заглушка загрузки: повторяет силуэт контента, без спиннера. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("animate-pulse rounded-control bg-surface-muted", className)}
    />
  );
}

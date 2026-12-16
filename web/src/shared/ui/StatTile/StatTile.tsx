import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

export type StatTileProps = {
  label: string;
  value: ReactNode;
  hint: string;
  className?: string;
};

/**
 * Плитка сводки над таблицей (списочные экраны A5, A9, A2): оверлайн,
 * значение и пояснение. Единый размер `372 × 84` на всех страницах.
 */
export function StatTile({ label, value, hint, className }: StatTileProps) {
  return (
    <div
      className={cn(
        "h-[84px] rounded-card border border-line bg-surface px-5 py-3.5",
        className,
      )}
    >
      <p className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
        {label}
      </p>
      <p className="mt-0.5 text-[22px] leading-[27px] font-bold text-ink">{value}</p>
      <p className="mt-0.5 text-[10.5px] leading-[13px] text-muted">{hint}</p>
    </div>
  );
}

import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

export type KpiTileProps = {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: "default" | "dark";
  className?: string;
};

export function KpiTile({ label, value, hint, icon, tone = "default", className }: KpiTileProps) {
  const isDark = tone === "dark";

  return (
    <section
      className={cn(
        "flex min-h-[84px] flex-col justify-between rounded-card border px-5 py-4",
        isDark ? "border-transparent bg-ink" : "border-line bg-surface",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p
          className={cn(
            "text-overline font-bold uppercase",
            isDark ? "text-onDark-muted" : "text-faint",
          )}
        >
          {label}
        </p>
        {icon ? (
          <span className={isDark ? "text-accent" : "text-muted"} aria-hidden>
            {icon}
          </span>
        ) : null}
      </div>

      <div className="mt-1 flex items-end justify-between gap-3">
        <p className={cn("text-kpi font-bold", isDark ? "text-onDark" : "text-ink")}>{value}</p>
      </div>

      {hint ? (
        <p className={cn("mt-0.5 text-micro", isDark ? "text-onDark-muted" : "text-muted")}>
          {hint}
        </p>
      ) : null}
    </section>
  );
}

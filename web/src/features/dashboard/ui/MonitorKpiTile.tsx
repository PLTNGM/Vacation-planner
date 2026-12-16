import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

type MonitorKpiTileProps = {
  label: string;
  value: number;
  caption: string;
  icon: ReactNode;
  tone?: "default" | "dark";
};

/**
 * KPI-плитка A9 (296 × 84, r14): подпись 11.5/600, под ней в одну строку
 * крупное значение 32/39 и пояснение 11/14 (по базовой линии); иконка-бейдж
 * 28 × 28 в правом верхнем углу — тёмная на светлой плитке и жёлтая на тёмной.
 */
export function MonitorKpiTile({
  label,
  value,
  caption,
  icon,
  tone = "default",
}: MonitorKpiTileProps) {
  const dark = tone === "dark";

  return (
    <div
      className={cn(
        "relative h-[84px] rounded-[14px] border px-[18px] pt-3.5",
        dark ? "border-ink bg-ink" : "border-line bg-surface",
      )}
    >
      <p
        className={cn(
          "pr-10 text-[11.5px] leading-[14px] font-semibold",
          dark ? "text-onDark-muted" : "text-muted",
        )}
      >
        {label}
      </p>

      <div className="mt-1 flex items-baseline gap-2">
        <span
          className={cn(
            "text-[32px] leading-[39px] font-bold",
            dark ? "text-accent" : "text-ink",
          )}
        >
          {value}
        </span>
        <span className="text-[11px] leading-[14px] text-faint">{caption}</span>
      </div>

      <span
        aria-hidden
        className={cn(
          "absolute top-3.5 right-[18px] flex h-7 w-7 items-center justify-center rounded-[9px]",
          dark ? "bg-dark-elevated text-accent" : "bg-page text-ink",
        )}
      >
        {icon}
      </span>
    </div>
  );
}

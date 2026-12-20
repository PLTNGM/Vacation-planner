import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

const tones = {
  accent: "bg-accent text-ink",
  accentSoft: "bg-accent-soft text-ink",
  dark: "bg-ink text-onDark",
  muted: "bg-surface-muted text-muted",
  outline: "border border-line bg-surface text-ink-soft",
} as const;

const sizes = {
  compact: "h-[19px] rounded-[10px] px-2 text-chip font-bold",
  default: "h-6 rounded-button px-3 text-micro font-semibold",
} as const;

export type StatusTone = keyof typeof tones;
export type StatusSize = keyof typeof sizes;

export type StatusChipProps = {
  children: ReactNode;
  tone?: StatusTone;
  size?: StatusSize;
  className?: string;
};

export function StatusChip({
  children,
  tone = "muted",
  size = "default",
  className,
}: StatusChipProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap",
        tones[tone],
        sizes[size],
        className,
      )}
    >
      {children}
    </span>
  );
}

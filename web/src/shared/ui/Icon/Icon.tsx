import type { LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/cn";

export type IconProps = {
  icon: LucideIcon;
  size?: number;
  strokeWidth?: number;
  className?: string;
  label?: string;
};

/** Единая обёртка иконок: 16 px, stroke 1.5, цвет muted по умолчанию. */
export function Icon({ icon: Glyph, size = 16, strokeWidth = 1.5, className, label }: IconProps) {
  if (label) {
    return (
      <Glyph
        role="img"
        aria-label={label}
        size={size}
        strokeWidth={strokeWidth}
        className={cn("shrink-0", className)}
      />
    );
  }

  return (
    <Glyph
      aria-hidden
      size={size}
      strokeWidth={strokeWidth}
      className={cn("shrink-0 text-muted", className)}
    />
  );
}

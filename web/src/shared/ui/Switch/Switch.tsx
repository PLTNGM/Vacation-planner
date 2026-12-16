import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/shared/lib/cn";

export type SwitchProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "type"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

/**
 * Переключатель состояния (ui-system.md, раздел 3): трек 44 × 24, радиус pill.
 * Включён — тёмный трек `ink` и жёлтый кружок `accent` справа (макет A2, узел Switch).
 */
export function Switch({ checked, onCheckedChange, className, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-pill border transition-colors",
        checked ? "border-transparent bg-ink" : "border-line bg-surface-muted",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          "block h-[18px] w-[18px] rounded-pill transition-transform",
          checked ? "translate-x-[23px] bg-accent" : "translate-x-[3px] bg-surface",
        )}
      />
    </button>
  );
}

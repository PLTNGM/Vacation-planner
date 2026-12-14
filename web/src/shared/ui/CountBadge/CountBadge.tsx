import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

export function CountBadge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] min-w-[34px] items-center justify-center rounded-pill bg-accent-soft px-2 text-[11px] leading-[13px] font-bold text-ink",
        className,
      )}
    >
      {children}
    </span>
  );
}

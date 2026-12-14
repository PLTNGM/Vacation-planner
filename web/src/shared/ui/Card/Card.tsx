import { useId, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

import { CountBadge } from "../CountBadge/CountBadge";

export type CardProps = {
  title?: ReactNode;
  subtitle?: ReactNode;
  count?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
};

export function Card({
  title,
  subtitle,
  count,
  actions,
  footer,
  children,
  className,
  bodyClassName,
}: CardProps) {
  const titleId = useId();
  const hasHeader = Boolean(title || actions);

  return (
    <section
      aria-labelledby={title ? titleId : undefined}
      className={cn("rounded-card border border-line bg-surface", className)}
    >
      {hasHeader ? (
        <header className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {title ? (
                <h2 id={titleId} className="text-h2 font-bold text-ink">
                  {title}
                </h2>
              ) : null}
              {count !== undefined ? <CountBadge>{count}</CountBadge> : null}
            </div>
            {subtitle ? <p className="mt-1 text-cell text-muted">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}

      <div className={cn("px-6", bodyClassName)}>{children}</div>

      {footer ? (
        <footer className="mt-2 border-t border-line px-6 py-3 text-caption text-muted">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}

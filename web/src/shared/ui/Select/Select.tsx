import { ChevronDown } from "lucide-react";
import { forwardRef, useId, type ReactNode, type SelectHTMLAttributes } from "react";

import { cn } from "@/shared/lib/cn";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
  /** Переопределение стиля подписи для плотных экранов (A2). */
  labelClassName?: string;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, error, className, labelClassName, id, children, required, ...props },
  ref,
) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const messageId = `${selectId}-message`;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label
          htmlFor={selectId}
          className={cn("text-caption font-medium text-ink-soft", labelClassName)}
        >
          {label}
          {required ? <span className="text-accent-deep"> *</span> : null}
        </label>
      ) : null}

      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? messageId : undefined}
          className={cn(
            "h-11 w-full appearance-none rounded-control border bg-surface pr-9 pl-3.5 text-body text-ink transition-colors focus:border-accent focus:outline-none",
            error ? "border-danger" : "border-line",
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          size={16}
          strokeWidth={1.6}
          className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-muted"
        />
      </div>

      {error ? (
        <p id={messageId} className="text-micro text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-micro text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

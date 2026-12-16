import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  hint?: string;
  error?: string;
  icon?: ReactNode;
  /** Переопределение стиля подписи для плотных экранов (A2). */
  labelClassName?: string;
};

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, icon, className, labelClassName, id, required, ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label
          htmlFor={inputId}
          className={cn("text-caption font-medium text-ink-soft", labelClassName)}
        >
          {label}
          {required ? <span className="text-accent-deep"> *</span> : null}
        </label>
      ) : null}

      <div className="relative">
        {icon ? (
          <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted">
            {icon}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? messageId : undefined}
          className={cn(
            "h-11 w-full rounded-control border bg-surface px-3.5 text-body text-ink transition-colors placeholder:text-faint focus:border-accent focus:outline-none",
            icon && "pl-9",
            error ? "border-danger" : "border-line",
            className,
          )}
          {...props}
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

import { useId } from "react";

import { cn } from "@/shared/lib/cn";

export type RadioOption = {
  value: string;
  label: string;
  description?: string;
};

export type RadioGroupProps = {
  label?: string;
  name: string;
  value: string;
  options: RadioOption[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
};

/**
 * Вертикальный список опций-карточек (ui-system.md, раздел 3):
 * 10 px радиус, выбранная — `accent-soft` + рамка `accent` и маркер `ink`/`accent`.
 */
export function RadioGroup({
  label,
  name,
  value,
  options,
  onValueChange,
  disabled = false,
  className,
}: RadioGroupProps) {
  const labelId = useId();

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {label ? (
        <p
          id={labelId}
          className="text-[11.5px] leading-[14px] font-medium text-ink-soft"
        >
          {label}
        </p>
      ) : null}

      <div
        role="radiogroup"
        aria-labelledby={label ? labelId : undefined}
        className="flex min-h-0 flex-1 flex-col gap-2"
      >
        {options.map((option) => {
          const selected = option.value === value;

          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              name={name}
              value={option.value}
              disabled={disabled}
              onClick={() => onValueChange(option.value)}
              className={cn(
                "flex w-full flex-1 items-center gap-2.5 rounded-control border px-3 py-1 text-left transition-colors",
                "disabled:pointer-events-none disabled:opacity-50",
                selected
                  ? "border-accent bg-accent-soft"
                  : "border-line bg-surface hover:bg-surface-soft",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-pill border",
                  selected ? "border-ink bg-ink" : "border-disabled bg-surface",
                )}
              >
                {selected ? <span className="h-2 w-2 rounded-pill bg-accent" /> : null}
              </span>

              <span className="min-w-0">
                <span className="block text-micro font-semibold text-ink">{option.label}</span>
                {option.description ? (
                  <span className="mt-0.5 block text-[10.5px] leading-[13px] text-muted">
                    {option.description}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

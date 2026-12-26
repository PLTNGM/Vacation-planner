import { cn } from "@/shared/lib/cn";

import type { ImportMode, ImportModeOption } from "../model/import-data";

type ImportModeCardProps = {
  options: ImportModeOption[];
  value: ImportMode;
  onChange: (mode: ImportMode) => void;
  disabled?: boolean;
};

/**
 * Карточка «Режим импорта» (A3): что делать с совпадениями по табельному
 * номеру или e-mail. Тонкие строки-радио, выбранная — тёмный маркер.
 */
export function ImportModeCard({ options, value, onChange, disabled = false }: ImportModeCardProps) {
  return (
    <fieldset
      className="h-[210px] shrink-0 rounded-card border border-line bg-surface px-6 pt-5"
      disabled={disabled}
    >
      <legend className="sr-only">Режим импорта</legend>

      <p className="text-[16px] font-bold leading-[19px] text-ink">Режим импорта</p>
      <p className="mt-[3px] text-[10.5px] leading-[13px] text-faint">Что делать с совпадениями</p>

      <div className="mt-[7px] flex flex-col gap-1">
        {options.map((option) => {
          const selected = option.value === value;

          return (
            <label
              key={option.value}
              className={cn(
                "flex h-[30px] items-center gap-2.5",
                disabled ? "cursor-default opacity-70" : "cursor-pointer",
              )}
            >
              <input
                type="radio"
                name="import-mode"
                value={option.value}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(option.value)}
                className="peer sr-only"
              />
              <span
                aria-hidden
                className={cn(
                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-pill border",
                  selected
                    ? "border-ink bg-ink"
                    : "border-line bg-surface peer-focus-visible:border-accent",
                )}
              >
                {selected ? <span className="h-1.5 w-1.5 rounded-pill bg-accent" /> : null}
              </span>
              <span
                className={cn(
                  "text-[12.5px] leading-[15px] text-ink",
                  selected ? "font-semibold" : "font-normal",
                )}
              >
                {option.label}
              </span>
            </label>
          );
        })}
      </div>

      <p className="mt-[22px] text-[10px] leading-[12px] text-faint">
        Совпадение — по табельному номеру или e-mail
      </p>
    </fieldset>
  );
}

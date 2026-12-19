import { Check } from "lucide-react";

import { cn } from "@/shared/lib/cn";

export type ImportStep = {
  title: string;
  description: string;
};

type ImportStepperProps = {
  steps: ImportStep[];
  /** Индекс текущего шага, с нуля. */
  current: number;
};

/**
 * Шаги импорта (A3): файл → проверка → импорт. Пройденные шаги помечены
 * тёмным кругом с жёлтой галочкой, текущий — жёлтым кругом с номером.
 * Текущий шаг отмечен `aria-current="step"` для тестов и скринридеров.
 */
export function ImportStepper({ steps, current }: ImportStepperProps) {
  return (
    <ol
      aria-label="Шаги импорта"
      className="grid h-[72px] grid-cols-3 rounded-card border border-line bg-surface"
    >
      {steps.map((step, index) => {
        const done = index < current;
        const active = index === current;

        return (
          <li
            key={step.title}
            aria-current={active ? "step" : undefined}
            data-state={done ? "done" : active ? "active" : "pending"}
            className="relative pl-6 pt-3.5"
          >
            {index < steps.length - 1 ? (
              <span
                aria-hidden
                className="absolute left-[260px] top-9 hidden h-px w-[212px] bg-line 2xl:block"
              />
            ) : null}

            <span
              aria-hidden
              className={cn(
                "absolute left-6 top-[22px] flex h-7 w-7 items-center justify-center rounded-pill text-caption font-bold",
                done && "bg-ink text-accent",
                active && "bg-accent text-ink",
                !done && !active && "bg-line-muted text-muted",
              )}
            >
              {done ? <Check size={12} strokeWidth={2.4} /> : index + 1}
            </span>

            <p className="pl-[38px] text-caption font-semibold leading-4 text-ink">{step.title}</p>
            <p className="mt-[3px] pl-[38px] text-[10.5px] leading-[13px] text-faint">
              {step.description}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

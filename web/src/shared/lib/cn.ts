import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * Кастомные размеры шрифта из tailwind.config.ts нужно зарегистрировать,
 * иначе tailwind-merge принимает `text-micro` за цвет и выкидывает `text-onDark`/`text-ink`.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        "text-h1",
        "text-h2",
        "text-h3",
        "text-kpi",
        "text-brand",
        "text-body",
        "text-body-strong",
        "text-caption",
        "text-table-name",
        "text-cell",
        "text-micro",
        "text-overline",
        "text-table-head",
        "text-chip",
        "text-button",
        "text-login-cta",
      ],
    },
  },
});

/** Склеивает CSS-классы и разрешает конфликты утилит Tailwind. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

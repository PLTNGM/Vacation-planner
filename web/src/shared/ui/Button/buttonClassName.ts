import { cn } from "@/shared/lib/cn";

const variants = {
  primary: "bg-accent font-bold text-ink hover:bg-accent-hover active:bg-accent-pressed",
  secondary: "border border-line bg-surface font-semibold text-ink hover:bg-surface-soft",
  ghost: "font-semibold text-ink hover:bg-surface-soft",
} as const;

export type ButtonVariant = keyof typeof variants;

const BASE =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-button px-4 text-button transition-colors disabled:pointer-events-none disabled:opacity-50";

type ButtonClassNameOptions = {
  variant?: ButtonVariant;
  fullWidth?: boolean;
  className?: string;
};

/** Классы кнопки — для `<button>`, ссылок и других интерактивных элементов. */
export function buttonClassName({
  variant = "primary",
  fullWidth = false,
  className,
}: ButtonClassNameOptions = {}): string {
  return cn(BASE, variants[variant], fullWidth && "w-full", className);
}

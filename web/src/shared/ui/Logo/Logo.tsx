import { cn } from "@/shared/lib/cn";

export type LogoProps = {
  size?: number;
  className?: string;
};

/** Логотип продукта — новый favicon из public/favicon.svg. */
export function Logo({ size = 46, className }: LogoProps) {
  return (
    <img
      src="/favicon.svg"
      alt="Планирование отпусков"
      width={size}
      height={size}
      draggable={false}
      className={cn("shrink-0 select-none", className)}
      style={{ width: size, height: size }}
    />
  );
}

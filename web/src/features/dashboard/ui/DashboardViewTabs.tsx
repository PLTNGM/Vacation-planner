import { cn } from "@/shared/lib/cn";

export type DashboardView = "overview" | "gantt";

const TABS: { value: DashboardView; label: string }[] = [
  { value: "overview", label: "Обзор" },
  { value: "gantt", label: "Диаграмма" },
];

type DashboardViewTabsProps = {
  value: DashboardView;
  onChange: (view: DashboardView) => void;
};

/** Переключатель режима дашборда: «Обзор | Диаграмма». */
export function DashboardViewTabs({ value, onChange }: DashboardViewTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Режим просмотра обзора"
      className="inline-flex h-11 shrink-0 items-center gap-1 rounded-button border border-line bg-surface p-1"
    >
      {TABS.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={cn(
              "h-9 w-[116px] rounded-control text-[13px] leading-4 whitespace-nowrap transition-colors",
              active
                ? "bg-ink font-semibold text-onDark"
                : "font-medium text-ink-soft hover:bg-surface-soft",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

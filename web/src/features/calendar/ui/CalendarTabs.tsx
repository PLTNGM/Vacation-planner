import { cn } from "@/shared/lib/cn";

export type CalendarTab = "calendar" | "holidays";

const TABS: { value: CalendarTab; label: string }[] = [
  { value: "calendar", label: "Календарь" },
  { value: "holidays", label: "Праздники" },
];

type CalendarTabsProps = {
  value: CalendarTab;
  onChange: (tab: CalendarTab) => void;
};

/** Переключатель разделов производственного календаря (A6/A7): 372 × 48 px. */
export function CalendarTabs({ value, onChange }: CalendarTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Разделы производственного календаря"
      className="inline-flex h-12 w-[372px] shrink-0 items-center gap-1 rounded-button bg-surface p-1"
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
              "h-10 w-[180px] rounded-control text-[13px] leading-4 whitespace-nowrap transition-colors",
              active
                ? "bg-ink font-semibold text-onDark"
                : "bg-surface font-medium text-ink-soft hover:bg-surface-soft",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

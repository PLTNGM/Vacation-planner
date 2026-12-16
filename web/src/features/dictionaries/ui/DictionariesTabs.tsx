import { cn } from "@/shared/lib/cn";

export type DictionaryTab = "roles" | "departments" | "positions";

const TABS: { value: DictionaryTab; label: string; width: number }[] = [
  { value: "roles", label: "Роли в команде", width: 180 },
  { value: "departments", label: "Подразделения", width: 160 },
  { value: "positions", label: "Должности", width: 140 },
];

type DictionariesTabsProps = {
  value: DictionaryTab;
  onChange: (tab: DictionaryTab) => void;
};

/** Переключатель справочников (A4): сегментированный контрол 48 px. */
export function DictionariesTabs({ value, onChange }: DictionariesTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Справочники"
      className="inline-flex h-12 shrink-0 items-center gap-1 rounded-button bg-surface-muted p-1"
    >
      {TABS.map((tab) => {
        const active = tab.value === value;

        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            style={{ width: tab.width }}
            onClick={() => onChange(tab.value)}
            className={cn(
              "h-10 rounded-control text-[13px] leading-4 whitespace-nowrap transition-colors",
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

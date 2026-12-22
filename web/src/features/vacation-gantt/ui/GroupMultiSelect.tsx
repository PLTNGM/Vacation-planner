import { Check, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ControlGroupListItemResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { SearchInput } from "@/shared/ui";

type GroupMultiSelectProps = {
  groups: readonly ControlGroupListItemResponse[];
  selectedIds: ReadonlySet<number>;
  onToggle: (groupId: number) => void;
  onSelectAll: () => void;
};

/** Множественный выбор контрольных групп для фильтра Ганта с поиском и «Выбрать все». */
export function GroupMultiSelect({
  groups,
  selectedIds,
  onToggle,
  onSelectAll,
}: GroupMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open]);

  const filteredGroups = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return normalized
      ? groups.filter((group) => group.name.toLowerCase().includes(normalized))
      : groups;
  }, [groups, query]);

  const selectedCount = selectedIds.size;
  const allSelected = groups.length > 0 && selectedCount === groups.length;
  const label =
    selectedCount === 0
      ? "Группы не выбраны"
      : allSelected
        ? "Все группы"
        : selectedCount === 1
          ? (groups.find((group) => selectedIds.has(group.id))?.name ?? "1 группа")
          : `Выбрано: ${selectedCount} из ${groups.length}`;

  return (
    <div
      ref={containerRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label="Контрольные группы"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex h-9 min-w-[150px] max-w-[240px] items-center justify-between gap-2 rounded-control border border-line bg-surface px-3 text-[11.5px] font-medium text-ink-soft focus:border-accent focus:outline-none"
      >
        <span className="truncate">{label}</span>
        <ChevronDown
          aria-hidden
          size={14}
          strokeWidth={1.8}
          className={cn(
            "shrink-0 text-muted transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Фильтр по контрольным группам"
          className="absolute top-[calc(100%+6px)] right-0 z-40 w-[280px] rounded-card border border-line bg-surface p-3 shadow-[0_12px_30px_rgba(21,21,21,0.14)]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10.5px] leading-[13px] font-bold tracking-[0.06em] text-faint uppercase">
              Контрольные группы
            </p>
            <button
              type="button"
              onClick={onSelectAll}
              disabled={allSelected}
              className="text-[11px] font-semibold text-ink hover:underline disabled:pointer-events-none disabled:text-faint"
            >
              Выбрать все
            </button>
          </div>

          <SearchInput
            className="h-8 text-[11.5px]"
            containerClassName="mt-2"
            placeholder="Поиск группы"
            aria-label="Поиск контрольной группы"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

          <div className="mt-2 flex max-h-[220px] flex-col gap-0.5 overflow-y-auto">
            {filteredGroups.length > 0 ? (
              filteredGroups.map((group) => {
                const checked = selectedIds.has(group.id);
                return (
                  <label
                    key={group.id}
                    className="flex cursor-pointer items-center gap-2 rounded-[8px] px-2 py-1.5 text-[11.5px] leading-[15px] text-ink hover:bg-surface-soft"
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() => onToggle(group.id)}
                    />
                    <span
                      aria-hidden
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                        checked
                          ? "border-ink bg-ink text-onDark"
                          : "border-line bg-surface",
                      )}
                    >
                      {checked ? <Check size={11} strokeWidth={2.4} /> : null}
                    </span>
                    <span className="truncate">{group.name}</span>
                  </label>
                );
              })
            ) : (
              <p className="px-2 py-2 text-[11.5px] leading-[15px] text-muted">
                Группы не найдены
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

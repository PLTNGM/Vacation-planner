import { ChevronDown, Search } from "lucide-react";
import { useId, useMemo, useState, type KeyboardEvent } from "react";

import type { CalendarHolidayBriefResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";

type HolidayComboboxProps = {
  value: string;
  holidays: readonly CalendarHolidayBriefResponse[];
  onChange: (holidayId: string) => void;
  disabled?: boolean;
  error?: boolean;
  placeholder?: string;
  className?: string;
  inputId?: string;
};

/**
 * Поле выбора праздника с поиском: можно вводить текст, список фильтруется
 * и открывается поверх остальных полей.
 */
export function HolidayCombobox({
  value,
  holidays,
  onChange,
  disabled = false,
  error = false,
  placeholder = "Выберите праздник",
  className,
  inputId,
}: HolidayComboboxProps) {
  const generatedId = useId();
  const id = inputId ?? generatedId;
  const listId = `${id}-listbox`;

  const sortedHolidays = useMemo(
    () => [...holidays].sort((left, right) => left.title.localeCompare(right.title, "ru")),
    [holidays],
  );
  const selected = sortedHolidays.find((holiday) => String(holiday.id) === value) ?? null;

  const [inputValue, setInputValue] = useState(selected?.title ?? "");
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);

  const query = inputValue.trim().toLowerCase();
  const filtered = query
    ? sortedHolidays.filter((holiday) => holiday.title.toLowerCase().includes(query))
    : sortedHolidays;

  const displayValue = open ? inputValue : (selected?.title ?? inputValue);

  const choose = (holiday: CalendarHolidayBriefResponse) => {
    setInputValue(holiday.title);
    onChange(String(holiday.id));
    setOpen(false);
    setHighlighted(0);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setHighlighted((current) =>
        filtered.length === 0 ? 0 : Math.min(current + 1, filtered.length - 1),
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setHighlighted((current) => Math.max(current - 1, 0));
    } else if (event.key === "Enter") {
      if (open && filtered[highlighted]) {
        event.preventDefault();
        choose(filtered[highlighted]);
      }
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div
      className={cn("relative", className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <Search
        aria-hidden
        size={15}
        strokeWidth={1.5}
        className="pointer-events-none absolute top-1/2 left-4 z-10 -translate-y-1/2 text-muted"
      />
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        value={displayValue}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={(event) => {
          if (disabled) return;
          setInputValue(selected?.title ?? "");
          setOpen(true);
          setHighlighted(0);
          event.currentTarget.select();
        }}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
        onChange={(event) => {
          const next = event.target.value;
          setInputValue(next);
          setHighlighted(0);
          setOpen(true);
          if (selected) {
            onChange("");
          }
        }}
        onKeyDown={handleKeyDown}
        className={cn(
          "h-12 w-full rounded-[12px] border bg-surface pr-11 pl-10 text-[13px] leading-[17px] font-medium text-ink placeholder:text-faint focus:border-accent focus:outline-none disabled:bg-surface-soft disabled:text-muted",
          error ? "border-danger" : "border-line",
        )}
      />
      <ChevronDown
        aria-hidden
        size={16}
        strokeWidth={1.6}
        className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-muted"
      />

      {open && !disabled ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Праздники"
          className="absolute top-[calc(100%+4px)] right-0 left-0 z-30 max-h-[200px] overflow-y-auto rounded-[10px] border border-line bg-surface py-1 shadow-[0_10px_28px_rgba(21,21,21,0.12)]"
        >
          {filtered.length === 0 ? (
            <p className="px-3.5 py-2 text-[12.5px] leading-[16px] text-muted">
              {sortedHolidays.length === 0 ? "Нет праздников в справочнике" : "Праздник не найден"}
            </p>
          ) : (
            filtered.map((holiday, index) => {
              const isSelected = String(holiday.id) === value;
              const isHighlighted = index === highlighted;
              return (
                <button
                  key={holiday.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHighlighted(index)}
                  onClick={() => choose(holiday)}
                  className={cn(
                    "flex h-9 w-full items-center px-3.5 text-left text-[12.5px] leading-[16px] transition-colors",
                    isHighlighted || isSelected
                      ? "bg-surface-soft font-semibold text-ink"
                      : "font-medium text-ink-soft hover:bg-surface-soft",
                  )}
                >
                  {holiday.title}
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}

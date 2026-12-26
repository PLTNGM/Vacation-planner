import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import type { ControlGroupListItemResponse } from "@/shared/api/types";
import { cn } from "@/shared/lib/cn";
import { formatNumber, pluralize } from "@/shared/lib/format";

import {
  REPORT_STATUS_OPTIONS,
  REPORT_TEMPLATES,
  type ReportFilters,
} from "../model/report";

type SelectFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className: string;
  children: ReactNode;
  disabled?: boolean;
};

function SelectField({
  label,
  value,
  onChange,
  className,
  children,
  disabled,
}: SelectFieldProps) {
  return (
    <label className={cn("flex shrink-0 flex-col", className)}>
      <span className="mb-[6px] text-[11.5px] leading-[14px] font-semibold text-muted">
        {label}
      </span>
      <span className="relative block">
        <select
          aria-label={label}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-full appearance-none rounded-control border border-line bg-surface pr-9 pl-3.5 text-[13px] leading-[16px] text-ink focus:border-accent focus:outline-none disabled:bg-surface-soft disabled:text-muted"
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          size={16}
          strokeWidth={1.6}
          className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-muted"
        />
      </span>
    </label>
  );
}

type ReportFiltersCardProps = {
  filters: ReportFilters;
  years: readonly number[];
  departments: readonly string[];
  groups: readonly ControlGroupListItemResponse[];
  count: number;
  countLoading: boolean;
  disabled?: boolean;
  onChange: (patch: Partial<ReportFilters>) => void;
};

/** A10 · карточка параметров выгрузки графика отпусков. */
export function ReportFiltersCard({
  filters,
  years,
  departments,
  groups,
  count,
  countLoading,
  disabled = false,
  onChange,
}: ReportFiltersCardProps) {
  const yearOptions = Array.from(new Set([...years, filters.year])).sort((a, b) => a - b);
  const departmentOptions = Array.from(
    new Set([
      ...departments,
      ...(filters.department ? [filters.department] : []),
    ]),
  ).sort((a, b) => a.localeCompare(b, "ru"));

  return (
    <section
      aria-label="Параметры выгрузки"
      className="flex h-[110px] w-full shrink-0 flex-wrap items-start gap-5 rounded-card border border-line bg-surface px-6 pt-[14px]"
    >
      <SelectField
        label="Год"
        value={String(filters.year)}
        onChange={(value) => onChange({ year: Number(value) })}
        className="w-[110px]"
        disabled={disabled}
      >
        {yearOptions.map((year) => (
          <option key={year} value={year}>
            {year}
          </option>
        ))}
      </SelectField>

      <SelectField
        label="Подразделение"
        value={filters.department}
        onChange={(value) => onChange({ department: value })}
        className="w-[250px]"
        disabled={disabled}
      >
        <option value="">Все подразделения</option>
        {departmentOptions.map((department) => (
          <option key={department} value={department}>
            {department}
          </option>
        ))}
      </SelectField>

      <SelectField
        label="Контрольная группа"
        value={filters.controlGroupId == null ? "" : String(filters.controlGroupId)}
        onChange={(value) =>
          onChange({ controlGroupId: value ? Number(value) : null })
        }
        className="w-[250px]"
        disabled={disabled}
      >
        <option value="">Все группы</option>
        {groups.map((group) => (
          <option key={group.id} value={group.id}>
            {group.name}
          </option>
        ))}
      </SelectField>

      <SelectField
        label="Статус"
        value={filters.statusFilter}
        onChange={(value) =>
          onChange({ statusFilter: value as ReportFilters["statusFilter"] })
        }
        className="w-[220px]"
        disabled={disabled}
      >
        {REPORT_STATUS_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </SelectField>

      <SelectField
        label="Шаблон выгрузки"
        value={filters.template}
        onChange={(value) =>
          onChange({ template: value as ReportFilters["template"] })
        }
        className="w-[280px]"
        disabled={disabled}
      >
        {REPORT_TEMPLATES.map((template) => (
          <option key={template.value} value={template.value}>
            {template.label}
          </option>
        ))}
      </SelectField>

      <div className="mt-5 flex h-11 w-[278px] shrink-0 flex-col justify-center rounded-control bg-surface-soft px-3.5">
        <span className="text-[11.5px] leading-[14px] font-medium text-faint">
          К выгрузке
        </span>
        <span className="mt-[2px] text-[14px] leading-[17px] font-semibold text-ink">
          {countLoading
            ? "Загрузка…"
            : `${formatNumber(count)} ${pluralize(count, [
                "строка",
                "строки",
                "строк",
              ])}`}
        </span>
      </div>
    </section>
  );
}

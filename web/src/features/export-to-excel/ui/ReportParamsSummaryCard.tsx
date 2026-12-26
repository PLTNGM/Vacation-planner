import { formatNumber, pluralize } from "@/shared/lib/format";

import {
  groupNameFor,
  statusLabelFor,
  templateDescriptionFor,
  templateLabelFor,
  type ReportFilters,
} from "../model/report";
import type { ControlGroupListItemResponse } from "@/shared/api/types";

type ReportParamsSummaryCardProps = {
  filters: ReportFilters;
  groups: readonly ControlGroupListItemResponse[];
  rowsCount: number;
  employeesCount: number;
  departmentsCount: number;
  onEdit: () => void;
};

/** A10 · карточка параметров на экране предпросмотра выгрузки. */
export function ReportParamsSummaryCard({
  filters,
  groups,
  rowsCount,
  employeesCount,
  departmentsCount,
  onEdit,
}: ReportParamsSummaryCardProps) {
  const items = [
    { label: "Год", value: String(filters.year) },
    { label: "Подразделение", value: filters.department.trim() || "Все подразделения" },
    { label: "Контрольная группа", value: groupNameFor(filters, groups) },
    { label: "Статус", value: statusLabelFor(filters.statusFilter) },
  ];

  return (
    <section
      aria-label="Параметры выгрузки"
      className="relative flex h-[110px] w-full shrink-0 flex-col rounded-card border border-line bg-surface px-6 pt-[14px]"
    >
      <div className="grid grid-cols-[110px_250px_250px_220px_280px_minmax(0,1fr)] gap-5">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <p className="text-[11.5px] leading-[14px] font-semibold text-muted">
              {item.label}
            </p>
            <p className="mt-[6px] truncate text-[13px] leading-[16px] font-semibold text-ink">
              {item.value}
            </p>
          </div>
        ))}
        <div className="min-w-0">
          <p className="text-[11.5px] leading-[14px] font-semibold text-muted">
            Шаблон выгрузки
          </p>
          <p className="mt-[6px] truncate text-[13px] leading-[16px] font-semibold text-ink">
            {templateLabelFor(filters.template)}
          </p>
          <p className="mt-[3px] truncate text-[10px] leading-[12px] text-muted">
            {templateDescriptionFor(filters.template)}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onEdit}
        className="absolute top-[14px] right-6 text-[12px] leading-[15px] font-semibold text-ink transition-colors hover:text-ink-soft"
      >
        Изменить
      </button>

      <p className="-ml-[10px] mt-[18px] text-[11.5px] leading-[14px] text-muted">
        К выгрузке · {formatNumber(rowsCount)}{" "}
        {pluralize(rowsCount, ["строка", "строки", "строк"])} · {formatNumber(employeesCount)}{" "}
        {pluralize(employeesCount, ["сотрудник", "сотрудника", "сотрудников"])} ·{" "}
        {formatNumber(departmentsCount)}{" "}
        {pluralize(departmentsCount, ["подразделение", "подразделения", "подразделений"])}
      </p>
    </section>
  );
}

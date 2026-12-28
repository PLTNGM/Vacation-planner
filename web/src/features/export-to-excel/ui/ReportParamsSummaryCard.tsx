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
      className="relative flex w-full shrink-0 flex-col rounded-card border border-line bg-surface px-4 pb-4 pt-4 sm:px-6 sm:pt-[14px] min-[1880px]:h-[110px] min-[1880px]:px-6 min-[1880px]:pb-0 min-[1880px]:pt-[14px]"
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 min-[1880px]:grid-cols-[110px_250px_250px_220px_280px_minmax(0,1fr)] min-[1880px]:gap-5">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <p className="text-[11.5px] font-semibold leading-[14px] text-muted">{item.label}</p>
            <p className="mt-[6px] truncate text-[13px] font-semibold leading-[16px] text-ink">
              {item.value}
            </p>
          </div>
        ))}
        <div className="col-span-2 min-w-0 sm:col-span-1 min-[1880px]:col-auto">
          <p className="text-[11.5px] font-semibold leading-[14px] text-muted">Шаблон выгрузки</p>
          <p className="mt-[6px] truncate text-[13px] font-semibold leading-[16px] text-ink">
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
        className="mt-3 self-start text-[12px] font-semibold leading-[15px] text-ink transition-colors hover:text-ink-soft min-[1880px]:absolute min-[1880px]:right-6 min-[1880px]:top-[14px] min-[1880px]:mt-0"
      >
        Изменить
      </button>

      <p className="mt-3 text-[11.5px] leading-[14px] text-muted min-[1880px]:-ml-[10px] min-[1880px]:mt-[18px]">
        К выгрузке · {formatNumber(rowsCount)} {pluralize(rowsCount, ["строка", "строки", "строк"])}{" "}
        · {formatNumber(employeesCount)}{" "}
        {pluralize(employeesCount, ["сотрудник", "сотрудника", "сотрудников"])} ·{" "}
        {formatNumber(departmentsCount)}{" "}
        {pluralize(departmentsCount, ["подразделение", "подразделения", "подразделений"])}
      </p>
    </section>
  );
}

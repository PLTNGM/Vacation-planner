import { AlertTriangle, CheckCircle2, Clock, XCircle } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import {
  Button,
  Card,
  EmptyState,
  SearchInput,
  Select,
  Skeleton,
  StatusChip,
} from "@/shared/ui";

import {
  formatApprovalPeriod,
  type ApprovalRequestItem,
  type ApprovalStatusFilter,
} from "../model/approval";
import { APPROVAL_STATUS_FILTER_OPTIONS, APPROVAL_STATUS_META } from "./status";

export type ApprovalListCardProps = {
  items: ApprovalRequestItem[];
  totalCount: number;
  groups: { id: number; name: string }[];
  groupFilter: number | "all";
  onGroupFilterChange: (value: number | "all") => void;
  employeeSearch: string;
  onEmployeeSearchChange: (value: string) => void;
  statusFilter: ApprovalStatusFilter;
  onStatusFilterChange: (value: ApprovalStatusFilter) => void;
  selectedIds: number[];
  onToggleSelect: (requestId: number) => void;
  onToggleSelectAll: () => void;
  visiblePendingIds: number[];
  activeRequestId: number | null;
  onActivate: (requestId: number) => void;
  onApproveSelected: () => void;
  isApproving: boolean;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  hasActiveFilters: boolean;
};

/** Список заявок раздела «На согласовании» (R4): фильтры, выбор нескольких заявок и действия. */
export function ApprovalListCard({
  items,
  totalCount,
  groups,
  groupFilter,
  onGroupFilterChange,
  employeeSearch,
  onEmployeeSearchChange,
  statusFilter,
  onStatusFilterChange,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  visiblePendingIds,
  activeRequestId,
  onActivate,
  onApproveSelected,
  isApproving,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  hasActiveFilters,
}: ApprovalListCardProps) {
  const selectedSet = new Set(selectedIds);
  const selectedCount = selectedIds.length;
  const allPendingSelected =
    visiblePendingIds.length > 0 &&
    visiblePendingIds.every((requestId) => selectedSet.has(requestId));

  return (
    <Card
      title="Заявки на согласовании"
      subtitle={`Всего заявок за год: ${totalCount}`}
      count={items.length}
      className="min-h-0 min-w-0"
      bodyClassName="flex flex-col gap-3 pt-3 pb-4"
    >
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Select
          label="Контрольная группа"
          labelClassName="text-[10px] font-bold tracking-[0.06em] text-faint uppercase"
          className="h-9 text-[11.5px]"
          value={groupFilter === "all" ? "all" : String(groupFilter)}
          onChange={(event) => {
            const value = event.target.value;
            onGroupFilterChange(value === "all" ? "all" : Number(value));
          }}
        >
          <option value="all">Все группы</option>
          {groups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.name}
            </option>
          ))}
        </Select>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="approval-employee-search"
            className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase"
          >
            Сотрудник
          </label>
          <SearchInput
            id="approval-employee-search"
            aria-label="Поиск сотрудника"
            placeholder="Поиск по ФИО"
            containerClassName="[&_input]:h-9 [&_input]:text-[11.5px]"
            value={employeeSearch}
            onChange={(event) => onEmployeeSearchChange(event.target.value)}
          />
        </div>

        <Select
          label="Статус"
          labelClassName="text-[10px] font-bold tracking-[0.06em] text-faint uppercase"
          className="h-9 text-[11.5px]"
          value={statusFilter}
          onChange={(event) => onStatusFilterChange(event.target.value as ApprovalStatusFilter)}
        >
          <option value="all">Все статусы</option>
          {APPROVAL_STATUS_FILTER_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line-soft bg-surface-soft px-3 py-2">
        <label className="flex cursor-pointer items-center gap-2 text-[11.5px] font-semibold text-ink">
          <input
            type="checkbox"
            className="h-3.5 w-3.5 accent-[var(--color-ink)]"
            checked={allPendingSelected}
            onChange={onToggleSelectAll}
            disabled={visiblePendingIds.length === 0 || isApproving}
          />
          Выделить всё
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {selectedCount > 0 ? (
            <span className="text-[11px] leading-[14px] text-muted">
              Выбрано: {selectedCount}
            </span>
          ) : null}
          <Button
            size="sm"
            className="h-8 text-[11px]"
            onClick={onApproveSelected}
            disabled={selectedCount === 0 || isApproving}
          >
            {isApproving
              ? "Согласование..."
              : selectedCount > 0
                ? `Согласовать (${selectedCount})`
                : "Согласовать"}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-2" aria-label="Загрузка заявок">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
      ) : isError ? (
        <div className="flex flex-col items-start gap-2 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-3">
          <p className="text-[11.5px] leading-[15px] text-danger">
            {errorMessage ?? "Не удалось загрузить заявки. Проверьте соединение и попробуйте снова."}
          </p>
          <Button variant="secondary" size="sm" className="h-8 text-[11px]" onClick={onRetry}>
            Повторить
          </Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Clock size={28} strokeWidth={1.5} />}
          title="Заявки не найдены"
          description={
            hasActiveFilters
              ? "Попробуйте изменить фильтры по группе, сотруднику или статусу."
              : "Заявки на отпуск за выбранный год пока отсутствуют."
          }
        />
      ) : (
        <ul className="space-y-1.5" aria-label="Список заявок на согласование">
          {items.map((item) => {
            const { request, effectiveStatus } = item;
            const employeeName = item.employee?.full_name ?? request.employee_full_name;
            const statusMeta = APPROVAL_STATUS_META[effectiveStatus];
            const isSelectable = effectiveStatus === "pending";
            const isActive = activeRequestId === request.id;
            return (
              <li
                key={request.id}
                className={cn(
                  "flex items-start gap-2.5 rounded-[10px] border px-3 py-2.5 transition-colors",
                  isActive
                    ? "border-accent bg-accent-soft/40"
                    : "border-line-soft bg-surface hover:border-line",
                )}
              >
                <input
                  type="checkbox"
                  aria-label={`Выбрать заявку: ${employeeName}, ${formatApprovalPeriod(request.start_date, request.end_date)}`}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--color-ink)]"
                  checked={isSelectable && selectedSet.has(request.id)}
                  disabled={!isSelectable || isApproving}
                  onChange={() => onToggleSelect(request.id)}
                />
                <button
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onActivate(request.id)}
                  className="min-w-0 flex-1 cursor-pointer text-left"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="truncate text-[12px] leading-[15px] font-semibold text-ink">
                      {employeeName}
                    </span>
                    <StatusChip tone={statusMeta.tone} size="compact">
                      {statusMeta.label}
                    </StatusChip>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-[14px] text-muted">
                    {formatApprovalPeriod(request.start_date, request.end_date)} ·{" "}
                    {request.vacation_days} дн. отпуска
                  </p>
                  <p className="mt-0.5 truncate text-[10.5px] leading-[13px] text-faint">
                    {item.groups.length > 0
                      ? item.groups.map((group) => group.name).join(", ")
                      : "Без контрольной группы"}
                  </p>
                  {item.hasConfirmedCollision || item.hasComplianceViolation ? (
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] leading-[13px]">
                      {item.hasConfirmedCollision ? (
                        <span className="inline-flex items-center gap-1 text-danger">
                          <XCircle aria-hidden size={12} strokeWidth={1.7} />
                          Подтверждённая коллизия
                        </span>
                      ) : null}
                      {item.hasComplianceViolation ? (
                        <span className="inline-flex items-center gap-1 text-[#7A5B00]">
                          <AlertTriangle aria-hidden size={12} strokeWidth={1.7} />
                          Есть замечания проверок
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <span className="mt-1 inline-flex items-center gap-1 text-[10.5px] leading-[13px] text-muted">
                      <CheckCircle2 aria-hidden size={12} strokeWidth={1.7} />
                      Замечаний не найдено
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

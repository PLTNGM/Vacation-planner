import { AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  buildReport1cRows,
  parseReportFilters,
  Report1cFormatCheckCard,
  Report1cPreviewTable,
  ReportParamsSummaryCard,
  statusLabelFor,
  T7PreviewTable,
  templateLabelFor,
  useReport1cFormatCheck,
  useReportData,
  useReportExport,
} from "@/features/export-to-excel";
import { formatNumber, pluralize } from "@/shared/lib/format";
import { Button } from "@/shared/ui";

const PREVIEW_PAGE_SIZE = 10;

/**
 * A10 · Предпросмотр выгрузки (`/admin/reports/export/preview`).
 * Проверка таблицы формы Т-7 и формирование Excel-файла.
 */
export function ExportPreviewPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { selectedYear } = useSelectedYear();
  const [searchParams] = useSearchParams();
  const queryString = searchParams.toString();
  const filters = useMemo(
    () => parseReportFilters(new URLSearchParams(queryString), selectedYear),
    [queryString, selectedYear],
  );

  const [page, setPage] = useState(1);
  const isOneCTemplate = filters.template === "1c-zup-3.1";
  const { groups, dataset, groupMemberships, isLoading, isError, errorMessage, retry } =
    useReportData(filters, { includeGroupMemberships: isOneCTemplate });
  const { isExporting, error, clearError, retry: retryExport, exportForFilters } =
    useReportExport();
  const oneCRows = useMemo(
    () => (isOneCTemplate ? buildReport1cRows(dataset.rows, groupMemberships) : []),
    [dataset.rows, groupMemberships, isOneCTemplate],
  );
  const oneCFormatCheck = useReport1cFormatCheck(filters, {
    enabled: isOneCTemplate,
  });

  const pendingWarning =
    !isLoading && !isError && filters.statusFilter === "approved" && dataset.pendingCount > 0;

  const departmentLabel = filters.department.trim() || "все подразделения";
  const groupLabel =
    filters.controlGroupId == null
      ? "все контрольные группы"
      : (groups.find((group) => group.id === filters.controlGroupId)?.name ??
        `группа №${filters.controlGroupId}`);

  const pendingWord = pluralize(dataset.pendingCount, [
    "заявка ещё не согласована",
    "заявки ещё не согласованы",
    "заявок ещё не согласованы",
  ]);
  const rowsWord = pluralize(dataset.rows.length, ["строка", "строки", "строк"]);

  const handleCancelExport = () => {
    notify({
      title: "Выгрузка отменена",
      description: "Вернитесь к согласованию заявок, затем сформируйте отчёт снова",
      tone: "info",
    });
    navigate("/admin/reports");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Предпросмотр выгрузки</h1>
          <p className="mt-2 text-body text-muted">
            {filters.year} · {departmentLabel.toLowerCase()} ·{" "}
            {groupLabel.toLowerCase()} · {statusLabelFor(filters.statusFilter).toLowerCase()} ·{" "}
            {templateLabelFor(filters.template).toLowerCase()}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 pt-2.5">
          <Button
            variant="secondary"
            onClick={() => navigate("/admin/reports")}
            className="h-11 w-[190px] text-[13px] font-semibold"
          >
            Назад к параметрам
          </Button>
          <Button
            onClick={() => {
              void exportForFilters(filters, groups);
            }}
            disabled={isExporting || isLoading || isError}
            className="h-11 w-[200px] text-[13px] font-bold"
          >
            {isExporting ? "Формируем…" : "Сформировать Excel"}
          </Button>
        </div>
      </header>

      <div className="mt-6">
        <ReportParamsSummaryCard
          filters={filters}
          groups={groups}
          rowsCount={dataset.rows.length}
          employeesCount={dataset.employeesCount}
          departmentsCount={dataset.departmentsCount}
          onEdit={() => navigate("/admin/reports")}
        />
      </div>

      {isOneCTemplate && !isLoading && !isError ? (
        <div className="mt-3">
          <Report1cFormatCheckCard
            check={oneCFormatCheck.check}
            isLoading={oneCFormatCheck.isLoading}
            isError={oneCFormatCheck.isError}
            errorMessage={oneCFormatCheck.errorMessage}
            onRetry={oneCFormatCheck.retry}
          />
        </div>
      ) : null}

      {pendingWarning ? (
        <div
          role="status"
          className="mt-3 flex min-h-24 w-full shrink-0 items-center justify-between gap-6 rounded-[12px] border border-accent-border bg-accent-soft px-6 py-4"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle
              aria-hidden
              size={16}
              strokeWidth={1.8}
              className="mt-0.5 shrink-0 text-accent-deep"
            />
            <div className="min-w-0">
              <p className="text-[12.5px] leading-[15px] font-bold text-ink">
                {formatNumber(dataset.pendingCount)} {pendingWord}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-[17px] text-ink-soft">
                В файл попадут только согласованные периоды — {formatNumber(dataset.rows.length)}{" "}
                {rowsWord}.
                <br />
                Несогласованные заявки останутся в системе.
              </p>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Действие с несогласованными заявками"
            className="flex shrink-0 flex-col gap-2.5 pr-2"
          >
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="radio"
                name="pending-export-choice"
                checked
                readOnly
                className="sr-only"
              />
              <span
                aria-hidden
                className="flex h-4 w-4 items-center justify-center rounded-full border border-[#8A6D00] bg-surface"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-ink" />
              </span>
              <span className="text-[11.5px] leading-[14px] font-semibold text-ink">
                Только согласованные
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="radio"
                name="pending-export-choice"
                checked={false}
                onChange={handleCancelExport}
                className="sr-only"
              />
              <span
                aria-hidden
                className="flex h-4 w-4 items-center justify-center rounded-full border border-faint bg-surface"
              />
              <span className="text-[11.5px] leading-[14px] font-medium text-ink-soft">
                Отменить и вернуться к согласованию
              </span>
            </label>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-3 flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11.5px] leading-[15px] text-danger"
        >
          <span>Не удалось сформировать Excel: {error}</span>
          <button
            type="button"
            onClick={() => {
              clearError();
              void retryExport();
            }}
            className="shrink-0 font-semibold underline"
          >
            Повторить
          </button>
        </div>
      ) : null}

      <div className="mt-3">
        {isOneCTemplate ? (
          <Report1cPreviewTable
            rows={oneCRows}
            total={oneCRows.length}
            page={page}
            pageSize={PREVIEW_PAGE_SIZE}
            onPageChange={setPage}
            isLoading={isLoading}
            isError={isError}
            errorMessage={errorMessage}
            onRetry={retry}
          />
        ) : (
          <T7PreviewTable
            rows={dataset.rows}
            total={dataset.rows.length}
            page={page}
            pageSize={PREVIEW_PAGE_SIZE}
            onPageChange={setPage}
            isLoading={isLoading}
            isError={isError}
            errorMessage={errorMessage}
            onRetry={retry}
          />
        )}
      </div>
    </div>
  );
}

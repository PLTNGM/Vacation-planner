import { AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import {
  buildReportQueryString,
  DEFAULT_REPORT_FILTERS,
  ExportJournalModal,
  formatPendingDateRange,
  isReportFilters,
  LastExportCard,
  ReportFiltersCard,
  ReportPreviewTable,
  statusLabelFor,
  useExportJournal,
  useReportData,
  useReportExport,
  type ReportFilters,
} from "@/features/export-to-excel";
import { pluralize } from "@/shared/lib/format";
import { useSessionState } from "@/shared/lib/useSessionState";
import { Button, Modal } from "@/shared/ui";

const LIST_PAGE_SIZE = 8;

/**
 * A10 · Отчёты и выгрузка (`/admin/reports`).
 * Параметры выгрузки графика отпусков для 1С, предпросмотр и журнал выгрузок.
 */
export function ReportsPage() {
  const navigate = useNavigate();
  const { selectedYear, setSelectedYear, availableYears } = useSelectedYear();
  const [filtersState, setFiltersState] = useSessionState<ReportFilters>(
    "vp:reports:filters",
    {
      ...DEFAULT_REPORT_FILTERS,
      year: selectedYear,
    },
    isReportFilters,
  );
  const filters = useMemo<ReportFilters>(
    () => ({ ...filtersState, year: selectedYear }),
    [filtersState, selectedYear],
  );
  const [page, setPage] = useState(1);
  const [pendingModalOpen, setPendingModalOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const exportJournal = useExportJournal();

  const { groups, departments, dataset, isLoading, isError, errorMessage, retry } =
    useReportData(filters);
  const {
    isExporting,
    error,
    clearError,
    retry: retryExport,
    exportForFilters,
    redownloadEntry,
  } = useReportExport();

  const lastEntry =
    exportJournal.isLoading && exportJournal.entries.length === 0
      ? null
      : (exportJournal.entries[0] ?? null);
  const showPendingWarning =
    !isLoading && !isError && filters.statusFilter === "approved" && dataset.pendingCount > 0;

  const updateFilters = (patch: Partial<ReportFilters>) => {
    if (patch.year !== undefined) {
      setSelectedYear(patch.year);
    }
    setFiltersState((current) => ({ ...current, ...patch }));
    setPage(1);
    clearError();
  };

  const handlePreview = () => {
    navigate(`/admin/reports/export/preview?${buildReportQueryString(filters)}`);
  };

  const handleExport = () => {
    void exportForFilters(filters, groups);
  };

  const pendingWord = pluralize(dataset.pendingCount, [
    "заявка ещё не согласована",
    "заявки ещё не согласованы",
    "заявок ещё не согласованы",
  ]);

  return (
    <div className="flex flex-col xl:min-h-0 xl:flex-1">
      <header className="flex shrink-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink sm:text-h1">
            Отчёты и выгрузка
          </h1>
          <p className="mt-2 text-body text-muted">
            Excel для 1С · {selectedYear} · {statusLabelFor(filters.statusFilter).toLowerCase()}
          </p>
        </div>

        <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:gap-3 sm:pt-2.5">
          <Button
            variant="secondary"
            onClick={handlePreview}
            className="h-10 min-w-0 flex-1 px-3 text-[13px] font-semibold sm:h-11 sm:w-[150px] sm:flex-none sm:px-4"
          >
            Предпросмотр
          </Button>
          <Button
            onClick={handleExport}
            disabled={isExporting}
            className="h-10 min-w-0 flex-1 px-3 text-[13px] font-bold sm:h-11 sm:w-[200px] sm:flex-none sm:px-4"
          >
            {isExporting ? "Формируем…" : "Сформировать Excel"}
          </Button>
        </div>
      </header>

      <div className="mt-4 sm:mt-6">
        <ReportFiltersCard
          filters={filters}
          years={availableYears}
          departments={departments}
          groups={groups}
          count={dataset.rows.length}
          countLoading={isLoading}
          disabled={isExporting}
          onChange={updateFilters}
        />
      </div>

      <section
        aria-label="Сводка выгрузки"
        className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] border border-line-soft bg-surface-soft px-4 py-2.5 text-[11.5px] leading-[15px] text-muted sm:gap-6"
      >
        <span>
          Согласовано:{" "}
          <strong className="font-semibold text-ink">
            {isLoading ? "…" : dataset.approvedCount}
          </strong>
        </span>
        <span>
          Не согласовано:{" "}
          <strong
            className={
              dataset.pendingCount > 0 ? "font-semibold text-[#8A6D00]" : "font-semibold text-ink"
            }
          >
            {isLoading ? "…" : dataset.pendingCount}
          </strong>
        </span>
        <span>
          Попадёт в Excel:{" "}
          <strong className="font-semibold text-ink">
            {isLoading ? "…" : dataset.rows.length}
          </strong>
        </span>
      </section>

      {showPendingWarning ? (
        <div
          role="status"
          className="mt-4 flex min-h-12 w-full shrink-0 items-center justify-between gap-x-4 gap-y-2 rounded-[12px] border border-accent-border bg-accent-soft px-4 py-2 sm:py-0"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertTriangle
              aria-hidden
              size={16}
              strokeWidth={1.8}
              className="shrink-0 text-accent-deep"
            />
            <p className="text-[11.5px] font-medium leading-[14px] text-ink">
              {dataset.pendingCount} {pendingWord} — в файл попадут только согласованные периоды.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPendingModalOpen(true)}
            className="shrink-0 text-[11.5px] font-semibold leading-[16px] text-ink hover:underline"
          >
            Показать
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-4 flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-3 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11.5px] leading-[15px] text-danger"
        >
          <span>Не удалось сформировать Excel: {error}</span>
          <button
            type="button"
            onClick={() => {
              void retryExport();
            }}
            className="shrink-0 font-semibold underline"
          >
            Повторить
          </button>
        </div>
      ) : null}

      <div className="mt-4 flex flex-col xl:min-h-0 xl:flex-1">
        <ReportPreviewTable
          rows={dataset.rows}
          total={dataset.rows.length}
          page={page}
          pageSize={LIST_PAGE_SIZE}
          onPageChange={setPage}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          onRetry={retry}
        />
      </div>

      <LastExportCard
        entry={lastEntry}
        isDownloading={isExporting}
        onDownload={() => {
          if (lastEntry) void redownloadEntry(lastEntry);
        }}
        onOpenJournal={() => setJournalOpen(true)}
      />

      <Modal
        open={pendingModalOpen}
        title="Несогласованные заявки"
        description="Эти заявки не попадут в Excel-файл, пока не будут согласованы"
        onClose={() => setPendingModalOpen(false)}
        className="max-w-[720px]"
        footer={
          <Button variant="secondary" onClick={() => setPendingModalOpen(false)}>
            Понятно
          </Button>
        }
      >
        <div className="pb-2">
          <div className="hidden grid-cols-[minmax(0,1.4fr)_160px_130px] gap-3 border-b border-line py-2 text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.05em] text-faint sm:grid">
            <span>Сотрудник</span>
            <span>Период</span>
            <span>Статус</span>
          </div>
          <ul>
            {dataset.pendingRows.map(({ request, period, employee }) => (
              <li
                key={`${request.id}-${period.id}`}
                className="flex flex-col gap-1.5 border-b border-line-soft py-3 text-[11.5px] leading-[15px] last:border-b-0 sm:grid sm:grid-cols-[minmax(0,1.4fr)_160px_130px] sm:items-center sm:gap-3 sm:py-2.5"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">
                    {employee.full_name}
                  </span>
                  <span className="block truncate text-[10px] leading-[13px] text-muted">
                    {employee.department?.trim() || "Без подразделения"} ·{" "}
                    {employee.tab_number ?? "—"}
                  </span>
                </span>
                <span className="text-ink-soft">
                  {formatPendingDateRange({ request, period, employee })}
                </span>
                <span>
                  <span className="inline-flex h-6 items-center rounded-[12px] border border-accent-border bg-accent-soft px-2.5 text-[10px] font-medium text-ink">
                    На согласовании
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Modal>

      <ExportJournalModal
        open={journalOpen}
        entries={exportJournal.entries}
        isLoading={exportJournal.isLoading}
        isError={exportJournal.isError}
        errorMessage={exportJournal.errorMessage}
        onRetry={exportJournal.retry}
        onClose={() => setJournalOpen(false)}
      />
    </div>
  );
}

import { AlertTriangle } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import {
  buildReportQueryString,
  DEFAULT_REPORT_FILTERS,
  ExportJournalModal,
  formatPendingDateRange,
  LastExportCard,
  readExportJournal,
  ReportFiltersCard,
  ReportPreviewTable,
  statusLabelFor,
  useExportJournal,
  useReportData,
  useReportExport,
  type ExportJournalEntry,
  type ReportFilters,
} from "@/features/export-to-excel";
import { pluralize } from "@/shared/lib/format";
import { Button, Modal } from "@/shared/ui";

const LIST_PAGE_SIZE = 8;

/**
 * A10 · Отчёты и выгрузка (`/admin/reports`).
 * Параметры выгрузки графика отпусков для 1С, предпросмотр и журнал выгрузок.
 */
export function ReportsPage() {
  const navigate = useNavigate();
  const { selectedYear, setSelectedYear, availableYears } = useSelectedYear();
  const [filtersState, setFiltersState] = useState<ReportFilters>(() => ({
    ...DEFAULT_REPORT_FILTERS,
    year: selectedYear,
  }));
  const filters = useMemo<ReportFilters>(
    () => ({ ...filtersState, year: selectedYear }),
    [filtersState, selectedYear],
  );
  const [page, setPage] = useState(1);
  const [pendingModalOpen, setPendingModalOpen] = useState(false);
  const [journalOpen, setJournalOpen] = useState(false);
  const [journal, setJournal] = useState<ExportJournalEntry[]>(() =>
    readExportJournal(),
  );
  const exportJournal = useExportJournal(journal);

  const { groups, departments, dataset, isLoading, isError, errorMessage, retry } =
    useReportData(filters);
  const { isExporting, error, clearError, retry: retryExport, exportForFilters, redownloadEntry } =
    useReportExport({
      onExported: (entries) => setJournal(entries),
    });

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
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Отчёты и выгрузка</h1>
          <p className="mt-2 text-body text-muted">
            Excel для 1С · {selectedYear} ·{" "}
            {statusLabelFor(filters.statusFilter).toLowerCase()}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 pt-2.5">
          <Button
            variant="secondary"
            onClick={handlePreview}
            className="h-11 w-[150px] text-[13px] font-semibold"
          >
            Предпросмотр
          </Button>
          <Button
            onClick={handleExport}
            disabled={isExporting}
            className="h-11 w-[200px] text-[13px] font-bold"
          >
            {isExporting ? "Формируем…" : "Сформировать Excel"}
          </Button>
        </div>
      </header>

      <div className="mt-6">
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
        className="mt-4 flex flex-wrap items-center gap-6 rounded-[10px] border border-line-soft bg-surface-soft px-4 py-2.5 text-[11.5px] leading-[15px] text-muted"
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
              dataset.pendingCount > 0
                ? "font-semibold text-[#8A6D00]"
                : "font-semibold text-ink"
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
          className="mt-4 flex h-12 w-full shrink-0 items-center justify-between gap-4 rounded-[12px] border border-accent-border bg-accent-soft px-4"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <AlertTriangle
              aria-hidden
              size={16}
              strokeWidth={1.8}
              className="shrink-0 text-accent-deep"
            />
            <p className="truncate text-[11.5px] leading-[14px] font-medium text-ink">
              {dataset.pendingCount} {pendingWord} — в файл попадут только согласованные
              периоды.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPendingModalOpen(true)}
            className="shrink-0 text-[11.5px] leading-[16px] font-semibold text-ink hover:underline"
          >
            Показать
          </button>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-4 flex min-h-11 shrink-0 items-center justify-between gap-3 rounded-[10px] border border-danger-border bg-danger-soft px-3.5 py-2.5 text-[11.5px] leading-[15px] text-danger"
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

      <div className="mt-4">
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
        journalSource={exportJournal.source}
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
          <div className="grid grid-cols-[minmax(0,1.4fr)_160px_130px] gap-3 border-b border-line py-2 text-[9.5px] leading-[11px] font-bold tracking-[0.05em] text-faint uppercase">
            <span>Сотрудник</span>
            <span>Период</span>
            <span>Статус</span>
          </div>
          <ul>
            {dataset.pendingRows.map(({ request, period, employee }) => (
              <li
                key={`${request.id}-${period.id}`}
                className="grid grid-cols-[minmax(0,1.4fr)_160px_130px] items-center gap-3 border-b border-line-soft py-2.5 text-[11.5px] leading-[15px] last:border-b-0"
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
                <span className="text-ink-soft">{formatPendingDateRange({ request, period, employee })}</span>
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
        source={exportJournal.source}
        isLoading={exportJournal.isLoading}
        isError={exportJournal.isError}
        errorMessage={exportJournal.errorMessage}
        isFallback={exportJournal.isFallback}
        fallbackNote={exportJournal.fallbackNote}
        contractNote={exportJournal.contractNote}
        onRetry={exportJournal.retry}
        onClose={() => setJournalOpen(false)}
      />
    </div>
  );
}

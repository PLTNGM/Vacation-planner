import { Download, FileSpreadsheet } from "lucide-react";

import { Button } from "@/shared/ui";

import { formatFileSize, formatJournalDate, type ExportJournalEntry } from "../model/report";

type LastExportCardProps = {
  entry: ExportJournalEntry | null;
  onDownload: () => void;
  onOpenJournal: () => void;
  isDownloading?: boolean;
};

/** A10 / R6 · карточка «Последняя выгрузка» с переходом в журнал. */
export function LastExportCard({
  entry,
  onDownload,
  onOpenJournal,
  isDownloading = false,
}: LastExportCardProps) {
  return (
    <section
      aria-label="Последняя выгрузка"
      className="mt-4 flex w-full shrink-0 flex-col gap-3 rounded-card border border-line bg-surface px-4 py-4 sm:h-[84px] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-0"
    >
      <div className="flex min-w-0 items-center gap-3">
        <FileSpreadsheet aria-hidden size={16} strokeWidth={1.6} className="shrink-0 text-ink" />
        <div className="min-w-0">
          <p className="text-[11.5px] font-semibold leading-[14px] text-ink">
            {entry ? "Последняя выгрузка" : "Выгрузок ещё не было"}
          </p>
          <p className="mt-[5px] text-[10.5px] leading-[13px] text-muted">
            {entry
              ? `${formatJournalDate(entry.createdAt)} · ${entry.userName}`
              : "Сформируйте Excel — запись появится в журнале"}
          </p>
          {entry ? (
            <p className="mt-[6px] text-[10px] leading-[12px] text-faint">
              {entry.fileName} · {formatFileSize(entry.fileSize)}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-4">
        <span className="rounded-[8px] bg-surface-muted px-2 py-1 text-[10px] font-semibold leading-[12px] text-ink-soft">
          Серверный журнал
        </span>
        <button
          type="button"
          onClick={onOpenJournal}
          className="text-[11px] font-medium leading-[14px] text-muted transition-colors hover:text-ink"
        >
          Журнал выгрузок
        </button>
        {entry ? (
          <Button
            variant="secondary"
            onClick={onDownload}
            disabled={isDownloading}
            className="h-11 w-full px-4 text-[13px] font-semibold sm:w-[158px]"
          >
            <Download aria-hidden size={16} strokeWidth={1.6} />
            {isDownloading ? "Формируем…" : "Скачать"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

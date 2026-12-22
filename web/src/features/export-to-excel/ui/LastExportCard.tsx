import { Download, FileSpreadsheet } from "lucide-react";

import { Button } from "@/shared/ui";

import {
  formatFileSize,
  formatJournalDate,
  type ExportJournalEntry,
  type ExportJournalSource,
} from "../model/report";

type LastExportCardProps = {
  entry: ExportJournalEntry | null;
  onDownload: () => void;
  onOpenJournal: () => void;
  isDownloading?: boolean;
  journalSource?: ExportJournalSource;
};

/** A10 / R6 · карточка «Последняя выгрузка» с переходом в журнал. */
export function LastExportCard({
  entry,
  onDownload,
  onOpenJournal,
  isDownloading = false,
  journalSource = "local",
}: LastExportCardProps) {
  return (
    <section
      aria-label="Последняя выгрузка"
      className="mt-4 flex h-[84px] w-full shrink-0 items-center justify-between gap-4 rounded-card border border-line bg-surface px-6"
    >
      <div className="flex min-w-0 items-start gap-3">
        <FileSpreadsheet
          aria-hidden
          size={16}
          strokeWidth={1.6}
          className="mt-[18px] shrink-0 text-ink"
        />
        <div className="min-w-0">
          <p className="text-[11.5px] leading-[14px] font-semibold text-ink">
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

      <div className="flex shrink-0 items-center gap-4">
        <span
          className={
            journalSource === "server"
              ? "rounded-[8px] bg-surface-muted px-2 py-1 text-[10px] leading-[12px] font-semibold text-ink-soft"
              : "rounded-[8px] bg-[#FFF3D6] px-2 py-1 text-[10px] leading-[12px] font-semibold text-[#8A6D00]"
          }
        >
          {journalSource === "server" ? "Серверный журнал" : "Локальный журнал (временно)"}
        </span>
        <button
          type="button"
          onClick={onOpenJournal}
          className="text-[11px] leading-[14px] font-medium text-muted transition-colors hover:text-ink"
        >
          Журнал выгрузок
        </button>
        {entry ? (
          <Button
            variant="secondary"
            onClick={onDownload}
            disabled={isDownloading}
            className="h-11 w-[158px] px-4 text-[13px] font-semibold"
          >
            <Download aria-hidden size={16} strokeWidth={1.6} />
            {isDownloading ? "Формируем…" : "Скачать"}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

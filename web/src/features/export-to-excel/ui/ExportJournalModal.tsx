import { AlertTriangle } from "lucide-react";

import {
  formatFileSize,
  formatJournalDate,
  statusLabelFor,
  templateLabelFor,
  type ExportJournalEntry,
} from "../model/report";
import { Button, EmptyState, Modal, Skeleton } from "@/shared/ui";

type ExportJournalModalProps = {
  open: boolean;
  entries: readonly ExportJournalEntry[];
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  onClose: () => void;
};

/** A10 / R6 · серверный журнал выгрузок Excel. */
export function ExportJournalModal({
  open,
  entries,
  isLoading = false,
  isError = false,
  errorMessage,
  onRetry,
  onClose,
}: ExportJournalModalProps) {
  return (
    <Modal
      open={open}
      title="Журнал выгрузок"
      description="Серверный журнал сформированных Excel-файлов"
      onClose={onClose}
      className="max-w-[960px]"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Закрыть
        </Button>
      }
    >
      <div className="pb-2">
        {isError ? (
          <EmptyState
            title="Не удалось загрузить журнал выгрузок"
            description={errorMessage ?? "Проверьте соединение с сервером и попробуйте снова"}
            action={
              onRetry ? (
                <Button variant="secondary" onClick={onRetry}>
                  Повторить
                </Button>
              ) : null
            }
          />
        ) : isLoading && entries.length === 0 ? (
          <div aria-label="Загрузка журнала выгрузок" className="space-y-2 py-2">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="py-6">
            <EmptyState
              icon={<AlertTriangle size={26} strokeWidth={1.5} />}
              title="Журнал пока пуст"
              description="Сформируйте Excel-файл, и запись появится здесь."
            />
          </div>
        ) : (
          <>
            <div className="hidden grid-cols-[140px_120px_minmax(0,1fr)_200px] gap-3 border-b border-line py-2 text-[9.5px] font-bold uppercase leading-[11px] tracking-[0.05em] text-faint sm:grid">
              <span>Дата</span>
              <span>Автор</span>
              <span>Параметры</span>
              <span>Файл</span>
            </div>
            <ul aria-label="Записи журнала выгрузок">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-col gap-1.5 border-b border-line-soft py-3 text-[11.5px] leading-[15px] last:border-b-0 sm:grid sm:grid-cols-[140px_120px_minmax(0,1fr)_200px] sm:items-center sm:gap-3 sm:py-2.5"
                >
                  <span className="text-ink-soft">{formatJournalDate(entry.createdAt)}</span>
                  <span className="truncate text-ink-soft">{entry.userName}</span>
                  <span className="min-w-0 truncate text-muted">
                    {entry.year} · {entry.department || "Все подразделения"} ·{" "}
                    {entry.controlGroupName} · {statusLabelFor(entry.statusFilter)} ·{" "}
                    {templateLabelFor(entry.template)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{entry.fileName}</span>
                    <span className="flex items-center gap-1.5 text-[10px] leading-[12px] text-faint">
                      {formatFileSize(entry.fileSize)}
                      <span className="rounded-[6px] bg-surface-muted px-1.5 py-0.5 text-[9px] font-semibold text-ink-soft">
                        Сервер
                      </span>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Modal>
  );
}

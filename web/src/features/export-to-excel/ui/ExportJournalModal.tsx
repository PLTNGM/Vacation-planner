import { AlertTriangle, CloudOff, Info } from "lucide-react";

import {
  formatFileSize,
  formatJournalDate,
  statusLabelFor,
  type ExportJournalEntry,
  type ExportJournalSource,
} from "../model/report";
import { Button, EmptyState, Modal, Skeleton } from "@/shared/ui";

type ExportJournalModalProps = {
  open: boolean;
  entries: readonly ExportJournalEntry[];
  source: ExportJournalSource;
  isLoading?: boolean;
  isError?: boolean;
  errorMessage?: string | null;
  isFallback?: boolean;
  fallbackNote?: string | null;
  contractNote?: string;
  onRetry?: () => void;
  onClose: () => void;
};

/** A10 / R6 · журнал выгрузок: серверный API с временным локальным fallback. */
export function ExportJournalModal({
  open,
  entries,
  source,
  isLoading = false,
  isError = false,
  errorMessage,
  isFallback = false,
  fallbackNote,
  contractNote,
  onRetry,
  onClose,
}: ExportJournalModalProps) {
  const isServer = source === "server";
  return (
    <Modal
      open={open}
      title="Журнал выгрузок"
      description={
        isServer
          ? "Серверный журнал сформированных Excel-файлов"
          : "Локальный журнал на этом устройстве (серверный журнал ещё не подключён)"
      }
      onClose={onClose}
      className="max-w-[840px]"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Закрыть
        </Button>
      }
    >
      <div className="pb-2">
        {isFallback ? (
          <p className="mb-3 flex items-start gap-1.5 rounded-[8px] border border-[#F4D58D] bg-[#FFF8E5] px-3 py-2 text-[11px] leading-[15px] text-[#7A5B00]">
            <CloudOff aria-hidden size={13} strokeWidth={1.7} className="mt-0.5 shrink-0" />
            <span>{fallbackNote ?? "Показан локальный журнал на этом устройстве."}</span>
          </p>
        ) : null}

        {isError ? (
          <EmptyState
            title="Не удалось загрузить журнал выгрузок"
            description={
              errorMessage ??
              "Проверьте соединение с сервером и попробуйте снова"
            }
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
            {isLoading ? (
              <p className="mb-2 text-[10.5px] leading-[14px] text-muted">
                Загрузка серверного журнала… Показаны локальные записи.
              </p>
            ) : null}
            <div className="grid grid-cols-[150px_130px_minmax(0,1fr)_200px] gap-3 border-b border-line py-2 text-[9.5px] leading-[11px] font-bold tracking-[0.05em] text-faint uppercase">
              <span>Дата</span>
              <span>Автор</span>
              <span>Параметры</span>
              <span>Файл</span>
            </div>
            <ul aria-label="Записи журнала выгрузок">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="grid grid-cols-[150px_130px_minmax(0,1fr)_200px] items-center gap-3 border-b border-line-soft py-2.5 text-[11.5px] leading-[15px] last:border-b-0"
                >
                  <span className="text-ink-soft">{formatJournalDate(entry.createdAt)}</span>
                  <span className="truncate text-ink-soft">{entry.userName}</span>
                  <span className="min-w-0 truncate text-muted">
                    {entry.year} · {entry.department || "Все подразделения"} ·{" "}
                    {entry.controlGroupName} · {statusLabelFor(entry.statusFilter)}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{entry.fileName}</span>
                    <span className="flex items-center gap-1.5 text-[10px] leading-[12px] text-faint">
                      {formatFileSize(entry.fileSize)}
                      <span
                        className={
                          entry.source === "server"
                            ? "rounded-[6px] bg-surface-muted px-1.5 py-0.5 text-[9px] font-semibold text-ink-soft"
                            : "rounded-[6px] bg-[#FFF3D6] px-1.5 py-0.5 text-[9px] font-semibold text-[#8A6D00]"
                        }
                      >
                        {entry.source === "server" ? "Сервер" : "Локально"}
                      </span>
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        {contractNote ? (
          <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-[13px] text-faint">
            <Info aria-hidden size={12} strokeWidth={1.7} className="mt-0.5 shrink-0" />
            {contractNote}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

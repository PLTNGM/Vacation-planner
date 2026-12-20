import { formatFileSize, formatJournalDate, statusLabelFor, type ExportJournalEntry } from "../model/report";
import { Button, Modal } from "@/shared/ui";

type ExportJournalModalProps = {
  open: boolean;
  entries: readonly ExportJournalEntry[];
  onClose: () => void;
};

/** A10 · журнал выгрузок (хранится локально в браузере). */
export function ExportJournalModal({ open, entries, onClose }: ExportJournalModalProps) {
  return (
    <Modal
      open={open}
      title="Журнал выгрузок"
      description="История сформированных Excel-файлов на этом устройстве"
      onClose={onClose}
      className="max-w-[820px]"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Закрыть
        </Button>
      }
    >
      {entries.length === 0 ? (
        <p className="px-1 py-6 text-center text-[12.5px] leading-[17px] text-muted">
          Журнал пока пуст — сформируйте Excel-файл, и запись появится здесь.
        </p>
      ) : (
        <div className="pb-2">
          <div className="grid grid-cols-[150px_130px_minmax(0,1fr)_200px] gap-3 border-b border-line py-2 text-[9.5px] leading-[11px] font-bold tracking-[0.05em] text-faint uppercase">
            <span>Дата</span>
            <span>Автор</span>
            <span>Параметры</span>
            <span>Файл</span>
          </div>
          <ul>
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
                  <span className="block text-[10px] leading-[12px] text-faint">
                    {formatFileSize(entry.fileSize)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

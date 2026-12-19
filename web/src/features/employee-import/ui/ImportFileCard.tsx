import { FileSpreadsheet, Upload } from "lucide-react";
import { useRef, type DragEvent } from "react";

type ImportFileCardProps = {
  fileName: string;
  fileMeta: string;
  onFileSelected: (file: File) => void;
};

/**
 * Карточка «Файл» (A3): текущий файл, замена через выбор на компьютере
 * или drag-and-drop. Ограничения формата проверяются до загрузки.
 */
export function ImportFileCard({ fileName, fileMeta, onFileSelected }: ImportFileCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const pickFile = () => inputRef.current?.click();

  const takeFirst = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFileSelected(file);
  };

  const onDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    takeFirst(event.dataTransfer.files);
  };

  return (
    <section className="h-[248px] shrink-0 rounded-card border border-line bg-surface px-6 pt-5">
      <h2 className="text-[16px] font-bold leading-[19px] text-ink">Файл</h2>
      <p className="mt-[3px] text-[10.5px] leading-[13px] text-faint">Шаблон .xlsx</p>

      <div className="mt-[11px] flex h-12 items-center gap-2.5 rounded-control bg-surface-soft px-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-chip bg-accent">
          <FileSpreadsheet aria-hidden size={16} strokeWidth={1.5} className="text-ink" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-semibold leading-[15px] text-ink">{fileName}</p>
          <p className="mt-0.5 truncate text-[10.5px] leading-[13px] text-muted">{fileMeta}</p>
        </div>

        <button
          type="button"
          onClick={pickFile}
          className="shrink-0 text-[11px] font-semibold leading-[13px] text-ink hover:underline"
        >
          Заменить
        </button>
      </div>

      <button
        type="button"
        onClick={pickFile}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
        className="mt-4 flex h-[60px] w-full items-center gap-2.5 rounded-control border border-line px-3.5 text-left hover:bg-surface-soft"
      >
        <Upload aria-hidden size={16} strokeWidth={1.5} className="shrink-0 text-muted" />
        <span>
          <span className="block text-[11.5px] font-medium leading-[14px] text-ink-soft">
            Перетащите новый файл
          </span>
          <span className="mt-[3px] block text-[10.5px] leading-[13px] text-faint">
            или выберите на компьютере
          </span>
        </span>
      </button>

      <p className="mt-4 text-[10px] leading-[12px] text-faint">.xlsx или .csv · до 5 МБ</p>

      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.csv"
        className="sr-only"
        onChange={(event) => {
          takeFirst(event.target.files);
          event.target.value = "";
        }}
      />
    </section>
  );
}

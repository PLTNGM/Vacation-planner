import { FileSpreadsheet, Upload } from "lucide-react";
import { useRef, type DragEvent } from "react";

import { cn } from "@/shared/lib/cn";

type ImportFileCardProps = {
  fileName?: string;
  fileMeta?: string;
  isLoading?: boolean;
  onFileSelected: (file: File) => void;
};

/**
 * Карточка «Файл» (A3): выбор файла на компьютере или drag-and-drop.
 * Отдельного блока с текущим файлом нет — имя выбранного файла показывается
 * прямо в зоне загрузки.
 */
export function ImportFileCard({
  fileName,
  fileMeta,
  isLoading = false,
  onFileSelected,
}: ImportFileCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hasFile = Boolean(fileName);

  const pickFile = () => {
    if (!isLoading) {
      inputRef.current?.click();
    }
  };

  const takeFirst = (files: FileList | null) => {
    if (isLoading) return;
    const file = files?.[0];
    if (file) onFileSelected(file);
  };

  const onDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    takeFirst(event.dataTransfer.files);
  };

  return (
    <section
      aria-label="Файл"
      className="h-[144px] shrink-0 rounded-card border border-line bg-surface px-6 pt-5"
    >
      <h2 className="text-[16px] leading-[19px] font-bold text-ink">Файл</h2>
      <p className="mt-[3px] text-[10.5px] leading-[13px] text-faint">
        {isLoading ? "Проверяем файл…" : "Шаблон .xlsx"}
      </p>

      <button
        type="button"
        onClick={pickFile}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
        disabled={isLoading}
        aria-busy={isLoading}
        title={fileMeta}
        className="mt-[14px] flex h-[60px] w-full items-center gap-2.5 rounded-control border border-line px-3.5 text-left hover:bg-surface-soft disabled:cursor-wait disabled:opacity-70"
      >
        <span
          className={cn(
            "flex h-8 w-8 shrink-0 items-center justify-center rounded-chip",
            hasFile ? "bg-accent" : "bg-surface-muted",
          )}
        >
          <FileSpreadsheet
            aria-hidden
            size={16}
            strokeWidth={1.5}
            className={hasFile ? "text-ink" : "text-muted"}
          />
        </span>
        <span className="min-w-0">
          <span
            className={cn(
              "block truncate text-[11.5px] leading-[14px] font-semibold",
              hasFile ? "text-ink" : "text-ink-soft",
            )}
          >
            {fileName || "Перетащите файл сюда"}
          </span>
          <span className="mt-[3px] block truncate text-[10.5px] leading-[13px] text-faint">
            Поддерживаются .xlsx и .csv · до 5 МБ
          </span>
        </span>
        <Upload
          aria-hidden
          size={16}
          strokeWidth={1.5}
          className="ml-auto shrink-0 text-muted"
        />
      </button>

      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.csv"
        aria-label="Файл для импорта"
        disabled={isLoading}
        className="sr-only"
        onChange={(event) => {
          takeFirst(event.target.files);
          event.target.value = "";
        }}
      />
    </section>
  );
}

import { AlertTriangle } from "lucide-react";

import type { ImportErrorRow } from "@/mocks/employee-import";

const GRID = "grid grid-cols-[76px_260px_160px_350px_minmax(0,1fr)] items-center gap-0";

type ImportErrorsTableProps = {
  rows: ImportErrorRow[];
  onFix: (row: ImportErrorRow) => void;
};

/**
 * Строки с ошибками (A3): номер строки файла, ФИО, табельный, причина
 * и действие. Импорт не применяется частично — строку правят в исходном файле.
 * Список прокручивается внутри блока (высота — шесть строк), шапка остаётся на месте.
 */
export function ImportErrorsTable({ rows, onFix }: ImportErrorsTableProps) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <h2 className="mt-7 shrink-0 text-[16px] font-bold leading-[19px] text-ink">
        Строки с ошибками
      </h2>

      <div className="mt-[13px] h-6 shrink-0">
        <div className={`${GRID} items-start text-table-head font-bold uppercase text-faint`}>
          <span>Строка</span>
          <span>ФИО</span>
          <span>Табельный</span>
          <span>Проблема</span>
          <span>Действие</span>
        </div>
      </div>

      <ul className="scrollbar-subtle min-h-0 flex-1 overflow-y-auto">
        {rows.map((row) => (
          <li key={row.row} className={`${GRID} relative h-14`}>
            <span className="text-micro font-medium text-muted">{row.row}</span>
            <span className="truncate pr-4 text-[12.5px] font-semibold leading-[15px] text-ink">
              {row.fullName}
            </span>
            <span className="text-[12.5px] leading-[15px] text-muted">
              {row.personnelNumber ?? "—"}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 pr-4">
              <AlertTriangle
                aria-hidden
                size={14}
                strokeWidth={1.5}
                className="shrink-0 text-accent-deep"
              />
              <span className="truncate text-micro font-medium text-ink-soft">{row.problem}</span>
            </span>
            <button
              type="button"
              onClick={() => onFix(row)}
              className="justify-self-start text-[11.5px] font-semibold leading-[14px] text-ink hover:underline"
            >
              Исправить
            </button>

            <span aria-hidden className="absolute bottom-0 left-0 h-px w-full bg-line-soft" />
          </li>
        ))}
      </ul>
    </div>
  );
}

import type { ImportPreview } from "@/mocks/employee-import";

/** Импорт применяется целиком: строки с ошибками в запись не попадают. */
export function importedRows(preview: ImportPreview): number {
  return preview.totalRows - preview.errorRows;
}

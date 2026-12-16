import type { ImportPreview } from "@/mocks/employee-import";

/** Количество строк, которые попадут в импорт (новые + обновляемые). */
export function importedRows(preview: Pick<ImportPreview, "newRows" | "updatedRows">): number {
  return preview.newRows + preview.updatedRows;
}

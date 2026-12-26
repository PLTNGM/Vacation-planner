import type {
  EmployeeImportConfirmResponse,
  EmployeeImportDetailResponse,
  EmployeeImportErrorItem,
  EmployeeImportModeStats,
  EmployeeImportPreviewResponse,
} from "@/shared/api/types";
import { pluralize } from "@/shared/lib/format";

import type { ImportErrorRow, ImportMode, ImportPreview, ImportResult } from "../model/import-data";

/** Преобразует ошибку строки из API в отображаемую модель таблицы. */
export function mapImportError(item: EmployeeImportErrorItem): ImportErrorRow {
  return {
    row: item.row,
    fullName: item.full_name,
    personnelNumber: item.tab_number,
    problem: item.problem,
  };
}

/** Преобразует ответ предпросмотра API в модель страницы. */
export function mapImportPreview(response: EmployeeImportPreviewResponse): ImportPreview {
  return {
    importId: response.import_id,
    fileName: response.file_name,
    fileSize: response.file_size,
    totalRows: response.total_rows,
    newRows: response.new_rows,
    existingRows: response.existing_rows,
    errorRows: response.error_rows,
    modeStats: response.mode_stats,
    ignoredColumns: response.ignored_columns,
    newDepartments: response.new_departments,
    newPositions: response.new_positions,
    errors: response.errors.map(mapImportError),
    errorsTruncated: response.errors_truncated,
    createdAt: response.created_at,
    expiresAt: response.expires_at,
  };
}

/** Прогноз распределения строк для выбранного режима импорта. */
export function statsForMode(
  preview: Pick<ImportPreview, "modeStats">,
  mode: ImportMode,
): EmployeeImportModeStats {
  return preview.modeStats[mode];
}

/** Количество строк, которые будут обработаны в выбранном режиме (созданы, обновлены или подтверждены без изменений). */
export function importedRows(
  stats: Pick<EmployeeImportModeStats, "create" | "update" | "unchanged">,
): number {
  return stats.create + stats.update + stats.unchanged;
}

/** Преобразует ответ подтверждения импорта в итоговую модель страницы. */
export function mapConfirmResult(
  response: EmployeeImportConfirmResponse,
  preview: Pick<ImportPreview, "fileName" | "fileSize" | "ignoredColumns"> | null,
): ImportResult {
  return {
    importId: response.import_id,
    status: response.status,
    mode: response.mode,
    fileName: preview?.fileName ?? `Импорт #${response.import_id}`,
    fileSize: preview?.fileSize ?? null,
    totalRows: response.total_rows,
    created: response.created,
    updated: response.updated,
    unchanged: response.unchanged,
    skipped: response.skipped_by_mode,
    errorRows: response.error_rows,
    createdDepartments: response.created_departments,
    createdPositions: response.created_positions,
    ignoredColumns: preview?.ignoredColumns ?? [],
    errorMessage: null,
    protocolAvailable: true,
  };
}

/** Восстанавливает итог завершённой/упавшей сессии из карточки импорта (ссылка из уведомления). */
export function mapImportDetailResult(
  detail: EmployeeImportDetailResponse,
): ImportResult | null {
  if (detail.status === "preview" || detail.mode === null) {
    return null;
  }

  return {
    importId: detail.id,
    status: detail.status,
    mode: detail.mode,
    fileName: detail.file_name,
    fileSize: detail.file_size,
    totalRows: detail.total_rows,
    created: detail.created_count,
    updated: detail.updated_count,
    unchanged: detail.unchanged_count,
    skipped: detail.skipped_count,
    errorRows: detail.error_count,
    createdDepartments: detail.created_departments,
    createdPositions: detail.created_positions,
    ignoredColumns: detail.ignored_columns,
    errorMessage: detail.error_message,
    protocolAvailable: detail.protocol_url !== null,
  };
}

/** Строка метаданных файла для карточки «Файл»: количество строк и размер в КБ. */
export function formatImportFileMeta(totalRows: number, fileSize: number | null): string {
  const rows = pluralize(totalRows, ["строка", "строки", "строк"]);
  if (fileSize === null) {
    return `${totalRows} ${rows}`;
  }
  const sizeKb = Math.max(1, Math.ceil(fileSize / 1024));
  return `${totalRows} ${rows} · ${sizeKb} КБ`;
}

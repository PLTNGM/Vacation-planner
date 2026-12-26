import { describe, expect, it } from "vitest";

import type {
  EmployeeImportConfirmResponse,
  EmployeeImportDetailResponse,
  EmployeeImportPreviewResponse,
} from "@/shared/api/types";

import {
  formatImportFileMeta,
  importedRows,
  mapConfirmResult,
  mapImportDetailResult,
  mapImportPreview,
  statsForMode,
} from "./import-preview";

const previewResponse: EmployeeImportPreviewResponse = {
  import_id: 7,
  status: "preview",
  file_name: "Сотрудники.xlsx",
  file_size: 2048,
  total_rows: 10,
  new_rows: 2,
  existing_rows: 7,
  error_rows: 1,
  mode_stats: {
    add: { create: 2, update: 0, unchanged: 0, skip_by_mode: 7, error: 1 },
    update: { create: 0, update: 5, unchanged: 2, skip_by_mode: 2, error: 1 },
    merge: { create: 2, update: 5, unchanged: 2, skip_by_mode: 0, error: 1 },
  },
  ignored_columns: ["Лишняя"],
  new_departments: ["Отдел"],
  new_positions: ["Должность"],
  errors: [{ row: 3, full_name: "Иванов Иван", tab_number: "001", problem: "Дубль" }],
  errors_truncated: false,
  created_at: "2026-12-26T10:00:00Z",
  expires_at: "2026-12-27T10:00:00Z",
};

const confirmResponse: EmployeeImportConfirmResponse = {
  import_id: 7,
  status: "completed",
  mode: "merge",
  total_rows: 10,
  created: 2,
  updated: 5,
  unchanged: 2,
  skipped_by_mode: 0,
  error_rows: 1,
  created_departments: ["Отдел"],
  created_positions: ["Должность"],
  confirmed_at: "2026-12-26T10:05:00Z",
  protocol_url: "/api/v1/employees/import/7/protocol",
};

const detailResponse: EmployeeImportDetailResponse = {
  id: 7,
  status: "failed",
  mode: "add",
  file_name: "Сотрудники.xlsx",
  file_size: 2048,
  total_rows: 10,
  created_count: 0,
  updated_count: 0,
  unchanged_count: 0,
  skipped_count: 9,
  error_count: 1,
  error_message: "Ни одна строка не была применена или подтверждена",
  created_by_account_id: 1,
  created_by_name: "Администратор",
  confirmed_by_account_id: 1,
  confirmed_by_name: "Администратор",
  created_at: "2026-12-26T10:00:00Z",
  expires_at: "2026-12-27T10:00:00Z",
  confirmed_at: "2026-12-26T10:05:00Z",
  protocol_url: "/api/v1/employees/import/7/protocol",
  ignored_columns: ["Лишняя"],
  created_departments: [],
  created_positions: [],
  errors: [],
  errors_truncated: false,
};

describe("employee import preview model", () => {
  it("преобразует предпросмотр API и выбирает статистику режима", () => {
    const preview = mapImportPreview(previewResponse);

    expect(preview.importId).toBe(7);
    expect(preview.fileName).toBe("Сотрудники.xlsx");
    expect(preview.errors).toEqual([
      { row: 3, fullName: "Иванов Иван", personnelNumber: "001", problem: "Дубль" },
    ]);
    expect(preview.newRows).toBe(2);
    expect(preview.existingRows).toBe(7);
    expect(preview.ignoredColumns).toEqual(["Лишняя"]);
    expect(statsForMode(preview, "add")).toMatchObject({ create: 2, skip_by_mode: 7 });
    expect(statsForMode(preview, "update")).toMatchObject({ update: 5, unchanged: 2 });
    expect(importedRows(statsForMode(preview, "merge"))).toBe(9);
  });

  it("преобразует подтверждение в итог с сохранением файла и лишних колонок", () => {
    const preview = mapImportPreview(previewResponse);
    const result = mapConfirmResult(confirmResponse, preview);

    expect(result).toMatchObject({
      importId: 7,
      status: "completed",
      mode: "merge",
      fileName: "Сотрудники.xlsx",
      fileSize: 2048,
      created: 2,
      updated: 5,
      unchanged: 2,
      errorRows: 1,
      protocolAvailable: true,
    });
    expect(result.createdDepartments).toEqual(["Отдел"]);
    expect(result.ignoredColumns).toEqual(["Лишняя"]);
  });

  it("восстанавливает итог из карточки импорта и игнорирует preview", () => {
    expect(
      mapImportDetailResult({ ...detailResponse, status: "preview", mode: null }),
    ).toBeNull();

    const failed = mapImportDetailResult(detailResponse);
    expect(failed).toMatchObject({
      importId: 7,
      status: "failed",
      mode: "add",
      errorMessage: "Ни одна строка не была применена или подтверждена",
      skipped: 9,
      protocolAvailable: true,
    });
  });

  it("форматирует метаданные файла в КБ и без размера", () => {
    expect(formatImportFileMeta(10, 2048)).toBe("10 строк · 2 КБ");
    expect(formatImportFileMeta(1, null)).toBe("1 строка");
  });
});

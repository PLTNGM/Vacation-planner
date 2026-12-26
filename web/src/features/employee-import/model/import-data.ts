/** Типы и отображаемые модели массового импорта сотрудников (A3). */

import type {
  EmployeeImportMode,
  EmployeeImportModeStats,
} from "@/shared/api/types";

export type ImportMode = EmployeeImportMode;

export type ImportErrorRow = {
  /** Реальный 1-based номер строки файла (шапка — строка 1). */
  row: number;
  fullName: string;
  personnelNumber: string | null;
  problem: string;
};

export type ImportModeOption = {
  value: ImportMode;
  label: string;
};

export type ImportPreview = {
  importId: number;
  fileName: string;
  fileSize: number;
  totalRows: number;
  newRows: number;
  existingRows: number;
  errorRows: number;
  modeStats: Record<ImportMode, EmployeeImportModeStats>;
  ignoredColumns: string[];
  newDepartments: string[];
  newPositions: string[];
  errors: ImportErrorRow[];
  errorsTruncated: boolean;
  createdAt: string;
  expiresAt: string;
};

export type ImportResult = {
  importId: number;
  status: "completed" | "failed";
  mode: ImportMode;
  fileName: string;
  fileSize: number | null;
  totalRows: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  errorRows: number;
  createdDepartments: string[];
  createdPositions: string[];
  ignoredColumns: string[];
  errorMessage: string | null;
  protocolAvailable: boolean;
};

export const defaultImportModes: ImportModeOption[] = [
  { value: "add", label: "Добавить новых" },
  { value: "update", label: "Обновить существующих" },
  { value: "merge", label: "Добавить и обновить" },
];

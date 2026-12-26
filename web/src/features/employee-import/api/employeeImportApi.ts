import { api, type DownloadedFile } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import type {
  EmployeeImportConfirmRequest,
  EmployeeImportConfirmResponse,
  EmployeeImportDetailResponse,
  EmployeeImportPreviewResponse,
} from "@/shared/api/types";

/** Скачивает серверный шаблон .xlsx для массового импорта сотрудников. */
export function downloadEmployeeImportTemplate(): Promise<DownloadedFile> {
  return api.getBlob(endpoints.employees.importTemplate);
}

/** Загружает файл на предпросмотр (multipart/form-data, поле file). */
export function previewEmployeeImport(file: File): Promise<EmployeeImportPreviewResponse> {
  const formData = new FormData();
  formData.append("file", file);

  return api.post<EmployeeImportPreviewResponse>(endpoints.employees.importPreview, formData);
}

/** Подтверждает сессию импорта в выбранном режиме. */
export function confirmEmployeeImport(
  payload: EmployeeImportConfirmRequest,
): Promise<EmployeeImportConfirmResponse> {
  return api.post<EmployeeImportConfirmResponse>(endpoints.employees.importConfirm, payload);
}

/** Загружает карточку сессии импорта (для перехода по ссылке из уведомления). */
export function fetchEmployeeImport(
  importId: number,
  signal?: AbortSignal,
): Promise<EmployeeImportDetailResponse> {
  return api.get<EmployeeImportDetailResponse>(endpoints.employees.importDetail(importId), {
    signal,
  });
}

/** Скачивает полный CSV-протокол завершённой или упавшей сессии импорта. */
export function downloadEmployeeImportProtocol(importId: number): Promise<DownloadedFile> {
  return api.getBlob(endpoints.employees.importProtocol(importId));
}

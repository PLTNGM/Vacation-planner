import { api, type DownloadedFile } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type { VacationRequestStatus } from "@/shared/api/types";

export type ExportVacationScheduleParams = {
  year: number;
  department?: string;
  controlGroupId?: number | null;
  statuses?: VacationRequestStatus[];
};

/** Скачивает .xlsx-выгрузку графика отпусков для 1С. */
export function exportVacationScheduleXlsx(
  params: ExportVacationScheduleParams,
): Promise<DownloadedFile> {
  const query = new URLSearchParams();
  query.set("year", String(params.year));
  const department = params.department?.trim();
  if (department) {
    query.set("department", department);
  }
  if (params.controlGroupId != null) {
    query.set("control_group_id", String(params.controlGroupId));
  }
  for (const status of params.statuses ?? []) {
    query.append("status", status);
  }
  return api.getBlob(
    `${endpoints.reports.vacationScheduleXlsx}?${query.toString()}`,
  );
}

export type ExportJournalStatusFilter = "approved" | "approved_pending";

export type ExportJournalParams = {
  year?: number;
  department?: string;
  control_group_id?: number | null;
  limit?: number;
  offset?: number;
};

/**
 * Контракт записи серверного журнала выгрузок (R6).
 * Ожидаемые поля ответа backend: id, created_at, user_id, user_name, year,
 * department, control_group_id, control_group_name, status_filter, template,
 * file_name, file_size, download_url.
 */
export type ExportJournalEntryResponse = {
  id: number | string;
  created_at: string;
  user_id?: number | null;
  user_name: string;
  year: number;
  department: string | null;
  control_group_id: number | null;
  control_group_name: string | null;
  status_filter: ExportJournalStatusFilter;
  template: string;
  file_name: string;
  file_size: number;
  download_url?: string | null;
};

export type ExportJournalListResponse = {
  items: ExportJournalEntryResponse[];
  total: number;
  limit: number;
  offset: number;
};

/** Тело POST-запроса для фиксации выгрузки в серверном журнале. */
export type ExportJournalCreateRequest = {
  year: number;
  department?: string | null;
  control_group_id?: number | null;
  status_filter: ExportJournalStatusFilter;
  template: string;
  file_name: string;
  file_size: number;
};

/** Загружает журнал выгрузок с сервера (контракт R6). */
export function listExportJournal(
  params: ExportJournalParams = {},
  signal?: AbortSignal,
): Promise<ExportJournalListResponse> {
  return api.get<ExportJournalListResponse>(
    withQueryString(endpoints.reports.exportJournal, params),
    { signal },
  );
}

/** Добавляет запись в серверный журнал выгрузок (контракт R6). */
export function createExportJournalEntry(
  payload: ExportJournalCreateRequest,
): Promise<ExportJournalEntryResponse> {
  return api.post<ExportJournalEntryResponse>(endpoints.reports.exportJournal, payload);
}

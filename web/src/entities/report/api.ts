import { api, type DownloadedFile } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
import { withQueryString } from "@/shared/api/query-params";
import type { VacationRequestStatus } from "@/shared/api/types";

/** Код шаблона выгрузки графика отпусков (передаётся в query-параметре `template`). */
export type ReportTemplateCode = "1c-zup-3.1" | "t-7";

export type ExportVacationScheduleParams = {
  year: number;
  department?: string;
  controlGroupId?: number | null;
  statuses?: VacationRequestStatus[];
  template?: ReportTemplateCode;
};

/** Скачивает .xlsx-выгрузку графика отпусков (1С или печатная форма Т-7). */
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
  if (params.template) {
    query.set("template", params.template);
  }
  return api.getBlob(
    `${endpoints.reports.vacationScheduleXlsx}?${query.toString()}`,
  );
}

export type ExportJournalParams = {
  year?: number;
  department?: string;
  control_group_id?: number | null;
  limit?: number;
  offset?: number;
};

/** Запись серверного журнала выгрузок Excel для 1С (R6). */
export type ExportJournalEntryResponse = {
  id: number;
  created_at: string;
  user_account_id: number | null;
  user_name: string;
  year: number;
  department: string | null;
  control_group_id: number | null;
  control_group_name: string | null;
  status_filter: string;
  template: string;
  file_name: string;
  file_size: number;
  download_url: string | null;
};

export type ExportJournalListResponse = {
  items: ExportJournalEntryResponse[];
  total: number;
  limit: number;
  offset: number;
};

/** Загружает серверный журнал выгрузок (R6). */
export function listExportJournal(
  params: ExportJournalParams = {},
  signal?: AbortSignal,
): Promise<ExportJournalListResponse> {
  return api.get<ExportJournalListResponse>(
    withQueryString(endpoints.reports.exportJournal, params),
    { signal },
  );
}

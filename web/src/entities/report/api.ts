import { api, type DownloadedFile } from "@/shared/api/client";
import { endpoints } from "@/shared/api/endpoints";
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

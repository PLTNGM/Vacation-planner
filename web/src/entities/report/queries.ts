import { useQuery } from "@tanstack/react-query";

import {
  getVacationScheduleFormatCheck,
  listExportJournal,
  type ExportJournalListResponse,
  type ExportJournalParams,
  type VacationScheduleFormatCheckParams,
  type VacationScheduleFormatCheckResponse,
} from "./api";

/** Ключи TanStack Query для журнала выгрузок и сверки формата 1С (R6, #120). */
export const reportKeys = {
  all: ["reports"] as const,
  exportJournalList: (params: ExportJournalParams) =>
    [...reportKeys.all, "export-journal", params] as const,
  formatCheck: (params: VacationScheduleFormatCheckParams) =>
    [...reportKeys.all, "format-check", params] as const,
};

/** Серверный журнал выгрузок с состояниями загрузки/ошибки (R6). */
export function useExportJournalQuery(
  params: ExportJournalParams = {},
  options?: { enabled?: boolean },
) {
  return useQuery<ExportJournalListResponse>({
    queryKey: reportKeys.exportJournalList(params),
    queryFn: ({ signal }) => listExportJournal(params, signal),
    enabled: options?.enabled ?? true,
    retry: false,
  });
}

/** Серверная сверка формата выгрузки 1С: ЗУП 3.1 (#111, #120). */
export function useVacationScheduleFormatCheckQuery(
  params: VacationScheduleFormatCheckParams,
  options?: { enabled?: boolean },
) {
  return useQuery<VacationScheduleFormatCheckResponse>({
    queryKey: reportKeys.formatCheck(params),
    queryFn: ({ signal }) => getVacationScheduleFormatCheck(params, signal),
    enabled: options?.enabled ?? true,
    retry: false,
  });
}

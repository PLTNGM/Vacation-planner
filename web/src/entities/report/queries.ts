import { useQuery } from "@tanstack/react-query";

import {
  listExportJournal,
  type ExportJournalListResponse,
  type ExportJournalParams,
} from "./api";

/** Ключи TanStack Query для журнала выгрузок (R6). */
export const reportKeys = {
  all: ["reports"] as const,
  exportJournalList: (params: ExportJournalParams) =>
    [...reportKeys.all, "export-journal", params] as const,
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

import { useMemo } from "react";

import { useExportJournalQuery } from "@/entities/report";
import { isApiError } from "@/shared/api/errors";

import { mapServerJournalEntry, type ExportJournalEntry } from "./report";

export type ExportJournalState = {
  entries: ExportJournalEntry[];
  isLoading: boolean;
  isError: boolean;
  errorMessage: string | null;
  retry: () => void;
};

/** R6 · Серверный журнал выгрузок Excel для 1С. */
export function useExportJournal(): ExportJournalState {
  const query = useExportJournalQuery({ limit: 50 });

  const entries = useMemo(() => {
    if (!query.data) return [];
    return query.data.items.map(mapServerJournalEntry);
  }, [query.data]);

  const errorMessage = query.isError
    ? isApiError(query.error)
      ? query.error.message
      : "Не удалось загрузить журнал выгрузок. Проверьте соединение и попробуйте снова."
    : null;

  return {
    entries,
    isLoading: query.isPending,
    isError: query.isError,
    errorMessage,
    retry: () => {
      void query.refetch();
    },
  };
}

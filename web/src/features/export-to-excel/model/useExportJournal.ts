import { useMemo } from "react";

import { useExportJournalQuery } from "@/entities/report";
import { isApiError } from "@/shared/api/errors";

import {
  isExportJournalUnavailableError,
  mapServerJournalEntry,
  type ExportJournalEntry,
  type ExportJournalSource,
} from "./report";

export const EXPORT_JOURNAL_CONTRACT_NOTE =
  "Ожидаемый контракт backend (R6): GET /api/v1/reports/export-journal — список записей с пагинацией; POST /api/v1/reports/export-journal — фиксация выгрузки. Фильтрация по responsibility_scope руководителя.";

export type ExportJournalState = {
  entries: ExportJournalEntry[];
  source: ExportJournalSource;
  isLoading: boolean;
  isError: boolean;
  errorMessage: string | null;
  isFallback: boolean;
  fallbackNote: string | null;
  contractNote: string;
  retry: () => void;
};

/**
 * R6 · Журнал выгрузок с приоритетом серверного API и временным локальным fallback.
 * Если серверный эндпоинт ещё не реализован (404/405/501 или сеть недоступна) —
 * показываются локальные записи с явной пометкой. Прочие ошибки API (403, 500) — состояние ошибки.
 */
export function useExportJournal(localEntries: readonly ExportJournalEntry[]): ExportJournalState {
  const query = useExportJournalQuery({ limit: 50 });
  const isFallback = query.isError && isExportJournalUnavailableError(query.error);
  const isServerError = query.isError && !isFallback;

  const entries = useMemo(() => {
    if (query.isSuccess) {
      return query.data.items.map(mapServerJournalEntry);
    }
    return [...localEntries];
  }, [query.isSuccess, query.data, localEntries]);

  const errorMessage = isServerError
    ? isApiError(query.error)
      ? query.error.message
      : "Не удалось загрузить журнал выгрузок. Проверьте соединение и попробуйте снова."
    : null;

  return {
    entries,
    source: query.isSuccess ? "server" : "local",
    isLoading: query.isPending,
    isError: isServerError,
    errorMessage,
    isFallback,
    fallbackNote: isFallback
      ? "Серверный журнал ещё не подключён — показан локальный журнал на этом устройстве."
      : null,
    contractNote: EXPORT_JOURNAL_CONTRACT_NOTE,
    retry: () => {
      void query.refetch();
    },
  };
}

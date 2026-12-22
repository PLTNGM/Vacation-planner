import { useRef, useState } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useToast } from "@/app/providers/useToast";
import {
  exportVacationScheduleXlsx,
  useCreateExportJournalEntryMutation,
} from "@/entities/report";
import { isApiError } from "@/shared/api/errors";

import {
  appendExportJournal,
  groupNameFor,
  statusesForFilter,
  type ExportJournalEntry,
  type ReportFilters,
} from "./report";
import type { ControlGroupListItemResponse } from "@/shared/api/types";

function saveBlob(blob: Blob, fileName: string) {
  if (typeof URL.createObjectURL !== "function") return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

type ExportOptions = {
  onExported?: (entries: ExportJournalEntry[], entry: ExportJournalEntry) => void;
};

/** Общая логика формирования Excel-файла и записи в журнал (A10 / R7). */
export function useReportExport({ onExported }: ExportOptions = {}) {
  const { user } = useAuth();
  const { notify } = useToast();
  const createJournalMutation = useCreateExportJournalEntryMutation();
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string>();
  const lastAttemptRef = useRef<{
    filters: ReportFilters;
    groupName: string;
  } | null>(null);

  const runExport = async (filters: ReportFilters, groupName: string) => {
    lastAttemptRef.current = { filters, groupName };
    setError(undefined);
    setIsExporting(true);
    try {
      const { blob, fileName } = await exportVacationScheduleXlsx({
        year: filters.year,
        department: filters.department.trim() || undefined,
        controlGroupId: filters.controlGroupId,
        statuses: statusesForFilter(filters.statusFilter),
      });
      const finalName = fileName || `vacation-schedule-${filters.year}.xlsx`;
      saveBlob(blob, finalName);
      const entry: ExportJournalEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: new Date().toISOString(),
        userName: user?.name ?? "Пользователь",
        year: filters.year,
        department: filters.department.trim(),
        controlGroupId: filters.controlGroupId,
        controlGroupName: groupName,
        statusFilter: filters.statusFilter,
        template: filters.template,
        fileName: finalName,
        fileSize: blob.size,
        source: "local",
      };
      const nextJournal = appendExportJournal(entry);
      onExported?.(nextJournal, entry);
      // R6: фиксация выгрузки в серверном журнале. Пока эндпоинт не реализован,
      // ошибка POST игнорируется — запись остаётся в локальном fallback.
      createJournalMutation.mutate(
        {
          year: entry.year,
          department: entry.department || null,
          control_group_id: entry.controlGroupId,
          status_filter: entry.statusFilter,
          template: entry.template,
          file_name: entry.fileName,
          file_size: entry.fileSize,
        },
        { onError: () => undefined },
      );
      notify({
        title: "Excel сформирован",
        description: finalName,
        tone: "success",
      });
      return true;
    } catch (caught) {
      const message = isApiError(caught)
        ? caught.message
        : "Не удалось сформировать файл. Попробуйте ещё раз";
      setError(message);
      notify({
        title: "Не удалось сформировать Excel",
        description: message,
        tone: "error",
      });
      return false;
    } finally {
      setIsExporting(false);
    }
  };

  const retry = () => {
    const last = lastAttemptRef.current;
    if (!last) return Promise.resolve(false);
    return runExport(last.filters, last.groupName);
  };

  const exportForFilters = (
    filters: ReportFilters,
    groups: readonly ControlGroupListItemResponse[],
  ) => runExport(filters, groupNameFor(filters, groups));

  const redownloadEntry = (entry: ExportJournalEntry) =>
    runExport(
      {
        year: entry.year,
        department: entry.department,
        controlGroupId: entry.controlGroupId,
        statusFilter: entry.statusFilter,
        template: entry.template,
      },
      entry.controlGroupName,
    );

  return {
    isExporting,
    error,
    clearError: () => setError(undefined),
    retry,
    exportForFilters,
    redownloadEntry,
  };
}

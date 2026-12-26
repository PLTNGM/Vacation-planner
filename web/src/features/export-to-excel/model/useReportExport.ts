import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import { exportVacationScheduleXlsx, reportKeys } from "@/entities/report";
import { isApiError } from "@/shared/api/errors";
import type { ControlGroupListItemResponse, VacationRequestStatus } from "@/shared/api/types";

import {
  defaultReportFileName,
  groupNameFor,
  normalizeReportTemplate,
  statusesForFilter,
  type ExportJournalEntry,
  type ReportFilters,
} from "./report";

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

/** Общая логика формирования Excel-файла и обновления серверного журнала (A10 / R6). */
export function useReportExport() {
  const { notify } = useToast();
  const queryClient = useQueryClient();
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string>();
  const lastAttemptRef = useRef<{
    filters: ReportFilters;
    groupName: string;
    statusesOverride?: VacationRequestStatus[];
  } | null>(null);

  const runExport = async (
    filters: ReportFilters,
    groupName: string,
    statusesOverride?: VacationRequestStatus[],
  ) => {
    lastAttemptRef.current = { filters, groupName, statusesOverride };
    setError(undefined);
    setIsExporting(true);
    try {
      const template = normalizeReportTemplate(filters.template);
      const { blob, fileName } = await exportVacationScheduleXlsx({
        year: filters.year,
        department: filters.department.trim() || undefined,
        controlGroupId: filters.controlGroupId,
        statuses: statusesOverride ?? statusesForFilter(filters.statusFilter),
        template,
      });
      const finalName = fileName || defaultReportFileName(filters.year, template);
      saveBlob(blob, finalName);
      // Запись в export_journal создаётся сервером внутри GET /vacation-schedule.xlsx;
      // инвалидируем список журнала, чтобы UI получил свежие данные.
      await queryClient.invalidateQueries({ queryKey: [...reportKeys.all, "export-journal"] });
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
    return runExport(last.filters, last.groupName, last.statusesOverride);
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
        statusFilter:
          entry.statusFilter === "approved_pending" ? "approved_pending" : "approved",
        template: normalizeReportTemplate(entry.template),
      },
      entry.controlGroupName,
      statusesForFilter(entry.statusFilter),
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

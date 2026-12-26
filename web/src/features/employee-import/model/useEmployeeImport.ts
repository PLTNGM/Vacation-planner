import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  EmployeeImportConfirmRequest,
  EmployeeImportConfirmResponse,
  EmployeeImportDetailResponse,
  EmployeeImportPreviewResponse,
} from "@/shared/api/types";

import {
  confirmEmployeeImport,
  fetchEmployeeImport,
  previewEmployeeImport,
} from "../api/employeeImportApi";

/** Ключи TanStack Query для сессий импорта сотрудников. */
export const employeeImportKeys = {
  all: ["employee-imports"] as const,
  detail: (importId: number) => [...employeeImportKeys.all, "detail", importId] as const,
};

/** Загружает карточку сессии импорта по import_id (переход по уведомлению). */
export function useEmployeeImportDetailQuery(
  importId: number | null,
  options?: { enabled?: boolean },
) {
  return useQuery<EmployeeImportDetailResponse>({
    queryKey: employeeImportKeys.detail(importId ?? 0),
    queryFn: ({ signal }) => fetchEmployeeImport(importId as number, signal),
    enabled: importId !== null && (options?.enabled ?? true),
  });
}

/** Загружает файл на предпросмотр (без записи в основные таблицы). */
export function usePreviewEmployeeImportMutation() {
  return useMutation<EmployeeImportPreviewResponse, Error, File>({
    mutationFn: previewEmployeeImport,
  });
}

/** Подтверждает импорт и сбрасывает кеши справочников и сотрудников. */
export function useConfirmEmployeeImportMutation() {
  const queryClient = useQueryClient();

  return useMutation<EmployeeImportConfirmResponse, Error, EmployeeImportConfirmRequest>({
    mutationFn: confirmEmployeeImport,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["employees"] }),
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["control-groups"] }),
        queryClient.invalidateQueries({ queryKey: ["departments"] }),
        queryClient.invalidateQueries({ queryKey: ["positions"] }),
        queryClient.invalidateQueries({ queryKey: employeeImportKeys.all }),
      ]);
    },
  });
}

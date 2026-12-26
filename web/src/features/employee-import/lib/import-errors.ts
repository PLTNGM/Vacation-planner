import { isApiError } from "@/shared/api/errors";

const PREVIEW_FALLBACK = "Не удалось загрузить и проверить файл. Попробуйте ещё раз.";
const CONFIRM_FALLBACK = "Не удалось выполнить импорт. Попробуйте ещё раз.";

/** Понятное сообщение об ошибке предпросмотра файла (413/422/403 и сеть). */
export function describeImportPreviewError(error: unknown): string {
  if (!isApiError(error)) {
    return PREVIEW_FALLBACK;
  }
  if (error.status === 413) {
    return "Файл больше 5 МБ — уменьшите его и загрузите снова.";
  }
  if (error.status === 403) {
    return "Недостаточно прав для импорта сотрудников.";
  }
  if (error.status === 422) {
    return error.message || "Проверьте структуру файла и заполнение обязательных колонок.";
  }
  return error.message || PREVIEW_FALLBACK;
}

/** Понятное сообщение об ошибке подтверждения импорта (404/409 и сеть). */
export function describeImportConfirmError(error: unknown): string {
  if (!isApiError(error)) {
    return CONFIRM_FALLBACK;
  }
  if (error.status === 404) {
    return "Сессия импорта не найдена. Загрузите файл заново.";
  }
  if (error.status === 409) {
    return error.message || "Сессия импорта истекла или уже завершена. Загрузите файл заново.";
  }
  return error.message || CONFIRM_FALLBACK;
}

/** Возвращает import_id из тела 409 Conflict, если импорт уже переведён в failed. */
export function resolveConflictImportId(error: unknown): number | null {
  if (!isApiError(error) || error.status !== 409) {
    return null;
  }
  const payload = error.payload;
  if (!payload || typeof payload !== "object" || !("import_id" in payload)) {
    return null;
  }
  const value = (payload as { import_id?: unknown }).import_id;
  return typeof value === "number" && Number.isInteger(value) && value >= 1 ? value : null;
}

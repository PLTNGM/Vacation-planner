import type { CampaignEventType, CampaignStatus } from "@/shared/api/types";
import type { StatusTone } from "@/shared/ui";

export type CampaignStatusMeta = {
  label: string;
  tone: StatusTone;
};

/** Единый источник истины по статусам кампании планирования: подпись и тон StatusChip. */
export const CAMPAIGN_STATUS_META: Record<CampaignStatus, CampaignStatusMeta> = {
  draft: { label: "Черновик", tone: "accentSoft" },
  active: { label: "Активна", tone: "accent" },
  done: { label: "Завершена", tone: "muted" },
};

/** Подписи типов событий в журнале истории кампании планирования. */
export const CAMPAIGN_EVENT_TYPE_LABELS: Record<CampaignEventType, string> = {
  created: "Черновик создан",
  updated: "Параметры изменены",
  published: "Кампания опубликована",
  completed: "Кампания завершена",
  reminded: "Напоминания отправлены",
};

export type CampaignTrackedField =
  | "year"
  | "intake_start_date"
  | "intake_end_date"
  | "approval_start_date"
  | "approval_end_date"
  | "min_continuous_days"
  | "max_periods"
  | "responsible_account_id";

/** Человекочитаемые названия отслеживаемых полей кампании для отображения diff событий. */
export const CAMPAIGN_TRACKED_FIELD_LABELS: Record<CampaignTrackedField, string> = {
  year: "Год планирования",
  intake_start_date: "Начало приёма пожеланий",
  intake_end_date: "Окончание приёма пожеланий",
  approval_start_date: "Начало согласования",
  approval_end_date: "Окончание согласования",
  min_continuous_days: "Минимальная непрерывная часть",
  max_periods: "Максимум заявок за год",
  responsible_account_id: "Ответственный администратор",
};

/** Возвращает русскую подпись отслеживаемого поля или исходный ключ при отсутствии в справочнике. */
export function getCampaignTrackedFieldLabel(field: string): string {
  if (Object.hasOwn(CAMPAIGN_TRACKED_FIELD_LABELS, field)) {
    return CAMPAIGN_TRACKED_FIELD_LABELS[field as CampaignTrackedField];
  }
  return field;
}

/** Форматирует сводку счётчиков рассылки напоминаний из payload события `reminded`. */
export function formatCampaignReminderSummary(changes: Record<string, unknown>): string | null {
  const reminded = typeof changes.reminded_count === "number" ? changes.reminded_count : null;
  const skipped = typeof changes.skipped_count === "number" ? changes.skipped_count : null;
  if (reminded !== null && skipped !== null) {
    return `Получателей: ${reminded}, пропущено: ${skipped}`;
  }
  if (reminded !== null) {
    return `Получателей: ${reminded}`;
  }
  return null;
}

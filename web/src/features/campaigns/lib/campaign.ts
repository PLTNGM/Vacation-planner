import type { CampaignDraft } from "../model/campaign-data";

export type CampaignDatesErrors = {
  wishTo?: string;
  approveTo?: string;
};

type ParsedDate = {
  day: number;
  month: number;
  year: number;
  utcMs: number;
};

const MONTHS_GENITIVE = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
] as const;

const MS_PER_DAY = 86_400_000;

function parseDisplayDate(value: string): ParsedDate | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return { day, month, year, utcMs };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Количество дней в диапазоне включительно; null, если даты некорректны или порядок нарушен. */
export function inclusiveDays(from: string, to: string): number | null {
  const start = parseDisplayDate(from);
  const end = parseDisplayDate(to);
  if (!start || !end || end.utcMs < start.utcMs) return null;
  return Math.round((end.utcMs - start.utcMs) / MS_PER_DAY) + 1;
}

/** Форматирует дату «ДД.ММ.ГГГГ» в вид «31 октября 2026». */
export function formatLongDate(value: string): string {
  const parsed = parseDisplayDate(value);
  if (!parsed) return value || "—";
  return `${parsed.day} ${MONTHS_GENITIVE[parsed.month - 1]} ${parsed.year}`;
}

/** Форматирует диапазон дат кампании (например, «01.10 — 31.10.2026»). */
export function formatRange(from: string, to: string): string {
  const start = parseDisplayDate(from);
  const end = parseDisplayDate(to);
  if (!start || !end) return `${from || "—"} — ${to || "—"}`;

  if (start.year === end.year) {
    return `${pad2(start.day)}.${pad2(start.month)} — ${pad2(end.day)}.${pad2(end.month)}.${end.year}`;
  }
  return `${from} — ${to}`;
}

/** Проверяет корректность и порядок дат этапов кампании. */
export function validateCampaignDates(
  draft: Pick<CampaignDraft, "wishFrom" | "wishTo" | "approveFrom" | "approveTo">,
): CampaignDatesErrors {
  const errors: CampaignDatesErrors = {};
  const wishFrom = parseDisplayDate(draft.wishFrom);
  const wishTo = parseDisplayDate(draft.wishTo);
  const approveFrom = parseDisplayDate(draft.approveFrom);
  const approveTo = parseDisplayDate(draft.approveTo);

  if (!wishFrom || !wishTo) {
    errors.wishTo = "Укажите даты приёма пожеланий в формате ДД.ММ.ГГГГ";
  } else if (wishTo.utcMs < wishFrom.utcMs) {
    errors.wishTo = "Дата окончания приёма не может быть раньше начала";
  }

  if (!approveFrom || !approveTo) {
    errors.approveTo = "Укажите даты согласования в формате ДД.ММ.ГГГГ";
  } else if (approveTo.utcMs < approveFrom.utcMs) {
    errors.approveTo = "Дата окончания согласования не может быть раньше начала";
  } else if (wishTo && approveFrom.utcMs < wishTo.utcMs) {
    errors.approveTo = "Согласование не может начинаться раньше окончания приёма";
  }

  return errors;
}

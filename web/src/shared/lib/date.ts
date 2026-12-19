/**
 * Календарные даты без часовых поясов: внутреннее представление — строка YYYY-MM-DD,
 * все вычисления идут через UTC-полночь, чтобы не ловить сдвиг на день.
 */
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MONTHS_RU = [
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

export function isCalendarDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && toCalendarDate(date) === value;
}

export function parseCalendarDate(value: string): Date {
  if (!isCalendarDate(value)) {
    throw new Error(`Ожидалась календарная дата YYYY-MM-DD, получено: ${value}`);
  }
  return new Date(`${value}T00:00:00Z`);
}

export function toCalendarDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Сдвиг даты на N дней (отрицательное N — назад). */
export function addDays(value: string, days: number): string {
  const date = parseCalendarDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return toCalendarDate(date);
}

/** Число календарных дней между датами включительно (31.10 → 31.10 = 1). */
export function daysInclusive(from: string, to: string): number {
  const start = parseCalendarDate(from).getTime();
  const end = parseCalendarDate(to).getTime();
  if (end < start) {
    throw new Error(`Дата окончания ${to} раньше даты начала ${from}`);
  }
  return Math.round((end - start) / 86_400_000) + 1;
}

/** «31 октября 2026» — подписи в интерфейсе и aria-label. */
export function formatDateRu(value: string): string {
  const date = parseCalendarDate(value);
  const month = MONTHS_RU[date.getUTCMonth()];
  return `${date.getUTCDate()} ${month} ${date.getUTCFullYear()}`;
}

/** «31.10.2026» — компактный формат для таблиц. */
export function formatDateShort(value: string): string {
  const date = parseCalendarDate(value);
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${day}.${month}.${date.getUTCFullYear()}`;
}

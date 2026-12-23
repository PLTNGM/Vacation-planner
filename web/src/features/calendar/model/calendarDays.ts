import type {
  CalendarDayResponse,
  CalendarDayType,
  CalendarYearMetaResponse,
} from "@/shared/api/types";
import { addDays, formatDateShort, isCalendarDate, parseCalendarDate, toCalendarDate } from "@/shared/lib/date";
import { pluralize } from "@/shared/lib/format";

/** Эффективный тип дня: исключение из API либо базовая пятидневка. */
export type EffectiveDayType = CalendarDayType | "working";

export type MonthSummary = {
  month: number;
  title: string;
  days: number;
  work: number;
  off: number;
  fill: number;
};

export type MonthGridCell = {
  date: string;
  inMonth: boolean;
  weekday: number;
};

export const MONTHS_NOMINATIVE = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
] as const;

export const MONTHS_GENITIVE = [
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

export const WEEKDAYS_SHORT = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"] as const;

export const WEEKDAYS_FULL = [
  "Понедельник",
  "Вторник",
  "Среда",
  "Четверг",
  "Пятница",
  "Суббота",
  "Воскресенье",
] as const;

export const DAY_TYPE_LABELS: Record<CalendarDayType, string> = {
  holiday: "Праздник",
  day_off: "Выходной",
  shortened: "Сокращённый",
  working_day: "Рабочий день",
};

export const DAY_TYPE_ORDER: readonly CalendarDayType[] = [
  "holiday",
  "day_off",
  "shortened",
  "working_day",
];

export const DAY_TYPE_BADGE_CLASSES: Record<CalendarDayType, string> = {
  holiday: "bg-accent-soft text-ink",
  day_off: "bg-surface-muted text-ink-soft",
  shortened: "bg-surface-muted text-ink-soft",
  working_day: "bg-accent-hover text-ink",
};

export const DAY_TYPE_WIDTH_CLASSES: Record<CalendarDayType, string> = {
  holiday: "w-[84px]",
  day_off: "w-[80px]",
  shortened: "w-[96px]",
  working_day: "w-[96px]",
};

export const DAY_SOURCE_LABELS = {
  manual: "manual",
  xml_import: "xml_import",
} as const;

/**
 * Маска даты `ДД.ММ.ГГГГ`: точки ставятся после дня и месяца, максимум 10 символов.
 * Пример: `22102026` → `22.10.2026`.
 */
export function maskDateInput(value: string, previous = ""): string {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  if (digits.length === 0) return "";
  if (digits.length === 1) return digits;
  const day = digits.slice(0, 2);
  if (digits.length === 2) {
    return previous === `${day}.` ? day : `${day}.`;
  }
  const month = digits.slice(2, 4);
  if (digits.length === 3) {
    return `${day}.${month}`;
  }
  if (digits.length === 4) {
    const formatted = `${day}.${month}`;
    return previous === `${formatted}.` ? formatted : `${formatted}.`;
  }
  return `${day}.${month}.${digits.slice(4, 8)}`;
}

/** Преобразует `ДД.ММ.ГГГГ` в ISO `YYYY-MM-DD`; пустая строка → `""`, ошибка → `null`. */
export function parseDateInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(trimmed);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  return isCalendarDate(iso) ? iso : null;
}

/** Количество календарных дней в году. */
export function getDaysInYear(year: number): number {
  return Math.round(
    (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86_400_000,
  );
}

/** Количество календарных дней в месяце (month: 0–11). */
export function getMonthDays(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** Индекс дня недели с понедельника: 0 — ПН, 6 — ВС. */
export function getWeekdayIndex(date: string): number {
  return (parseCalendarDate(date).getUTCDay() + 6) % 7;
}

export function isWeekendDate(date: string): boolean {
  return getWeekdayIndex(date) >= 5;
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

export function createExceptionMap(
  days: readonly CalendarDayResponse[],
): Map<string, CalendarDayResponse> {
  return new Map(days.map((day) => [day.day_date, day]));
}

export function getEffectiveDayType(
  date: string,
  exception?: CalendarDayResponse | null,
): EffectiveDayType {
  if (exception) {
    return exception.day_type;
  }
  return isWeekendDate(date) ? "day_off" : "working";
}

export function isWorkingDayType(type: EffectiveDayType): boolean {
  return type === "working" || type === "working_day" || type === "shortened";
}

export function getCellLabel(type: EffectiveDayType): string {
  switch (type) {
    case "holiday":
      return "Праздник";
    case "shortened":
      return "Сокращённый";
    case "day_off":
      return "Выходной";
    case "working_day":
    case "working":
      return "Рабочий";
  }
}

export function getStatusDescription(type: EffectiveDayType): string {
  switch (type) {
    case "holiday":
      return "праздничный день";
    case "shortened":
      return "сокращённый рабочий день";
    case "day_off":
      return "выходной день";
    case "working_day":
    case "working":
      return "рабочий день";
  }
}

export function formatMonthTitle(month: number, year: number): string {
  return `${MONTHS_NOMINATIVE[month]} ${year}`;
}

export function formatMonthSubtitle(
  date: string,
  exception?: CalendarDayResponse | null,
): string {
  const parsed = parseCalendarDate(date);
  const weekday = WEEKDAYS_FULL[getWeekdayIndex(date)];
  const type = getEffectiveDayType(date, exception);
  return `${weekday}, ${parsed.getUTCDate()} ${
    MONTHS_GENITIVE[parsed.getUTCMonth()]
  } — ${getStatusDescription(type)}`;
}

/** Подпись к выбранному дню: «Пятница · 53-я неделя». */
export function formatDaySubtitle(date: string): string {
  const weekday = WEEKDAYS_FULL[getWeekdayIndex(date)];
  const week = getIsoWeek(date);
  return `${weekday} · ${week}-я неделя`;
}

/** Номер недели ISO 8601. */
export function getIsoWeek(date: string): number {
  const parsed = parseCalendarDate(date);
  const target = new Date(parsed.getTime());
  const dayNumber = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNumber + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNumber = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNumber + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

export function formatFullDate(date: string): string {
  const parsed = parseCalendarDate(date);
  return `${parsed.getUTCDate()} ${MONTHS_GENITIVE[parsed.getUTCMonth()]} ${parsed.getUTCFullYear()}`;
}

export function formatDays(count: number): string {
  return `${count} ${pluralize(count, ["день", "дня", "дней"])}`;
}

export type YearSummary = {
  totalDays: number;
  workingDays: number;
  offDays: number;
  holidaysCount: number;
  exceptionsCount: number;
  manualCount: number;
};

/** Сводка по году с учётом всех дней-исключений. */
export function getYearSummary(
  year: number,
  days: readonly CalendarDayResponse[],
): YearSummary {
  const exceptions = createExceptionMap(days);
  const totalDays = getDaysInYear(year);
  let workingDays = 0;
  let holidaysCount = 0;

  for (let dayIndex = 0; dayIndex < totalDays; dayIndex += 1) {
    const date = addDays(`${year}-01-01`, dayIndex);
    const exception = exceptions.get(date);
    const type = getEffectiveDayType(date, exception);
    if (isWorkingDayType(type)) {
      workingDays += 1;
    }
    if (type === "holiday") {
      holidaysCount += 1;
    }
  }

  return {
    totalDays,
    workingDays,
    offDays: totalDays - workingDays,
    holidaysCount,
    exceptionsCount: days.length,
    manualCount: days.filter((day) => day.source === "manual").length,
  };
}

export function getMonthSummaries(
  year: number,
  days: readonly CalendarDayResponse[],
): MonthSummary[] {
  const exceptions = createExceptionMap(days);
  return MONTHS_NOMINATIVE.map((title, month) => {
    const monthDays = getMonthDays(year, month);
    const firstDate = `${monthKey(year, month)}-01`;
    let work = 0;
    for (let index = 0; index < monthDays; index += 1) {
      const date = addDays(firstDate, index);
      if (isWorkingDayType(getEffectiveDayType(date, exceptions.get(date)))) {
        work += 1;
      }
    }
    return {
      month,
      title,
      days: monthDays,
      work,
      off: monthDays - work,
      fill: Math.round((work / monthDays) * 202),
    };
  });
}

export function sortDaysByDate(
  days: readonly CalendarDayResponse[],
): CalendarDayResponse[] {
  return [...days].sort((left, right) => left.day_date.localeCompare(right.day_date));
}

export function getMonthDaysList(
  days: readonly CalendarDayResponse[],
  year: number,
  month: number,
): CalendarDayResponse[] {
  const prefix = `${monthKey(year, month)}-`;
  return sortDaysByDate(days).filter((day) => day.day_date.startsWith(prefix));
}

/**
 * Сетка месяца 7 × 6 (42 ячейки), неделя начинается с понедельника.
 * Все месяцы имеют одинаковую высоту сетки, чтобы карточка не меняла размер.
 */
export function getMonthGrid(year: number, month: number): MonthGridCell[] {
  const firstDate = `${monthKey(year, month)}-01`;
  const offset = getWeekdayIndex(firstDate);
  const start = addDays(firstDate, -offset);
  const prefix = `${monthKey(year, month)}-`;
  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(start, index);
    return {
      date,
      inMonth: date.startsWith(prefix),
      weekday: index % 7,
    };
  });
}

/** Локальные дата и время импорта: «12.11.2026 · 14:32». */
export function formatImportedAt(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day}.${month}.${year} · ${hours}:${minutes}`;
}

export function formatXmlDate(value: string | null | undefined): string {
  if (!value) return "—";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return formatDateShort(value);
  }
  return value;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toMonthDay(value: string): string {
  const parsed = parseCalendarDate(value);
  return `${String(parsed.getUTCMonth() + 1).padStart(2, "0")}.${String(
    parsed.getUTCDate(),
  ).padStart(2, "0")}`;
}

/** Клиентская выгрузка календаря в формате xmlcalendar.ru (совместима с импортом). */
export function buildCalendarXml(
  year: number,
  meta: CalendarYearMetaResponse | undefined,
  days: readonly CalendarDayResponse[],
): string {
  const sortedDays = sortDaysByDate(days);
  const holidayIdsByTitle = new Map<string, number>();
  const holidays: { id: number; title: string }[] = [];
  for (const day of sortedDays) {
    if (day.day_type !== "holiday" || !day.title) continue;
    const key = day.title.toLowerCase();
    if (!holidayIdsByTitle.has(key)) {
      const id = holidays.length + 1;
      holidayIdsByTitle.set(key, id);
      holidays.push({ id, title: day.title });
    }
  }

  const attributes = [
    `year="${year}"`,
    meta?.xml_date ? `date="${escapeXml(meta.xml_date.replaceAll("-", "."))}"` : null,
    `lang="${escapeXml(meta?.lang ?? "ru")}"`,
    `country="${escapeXml(meta?.country ?? "ru")}"`,
  ]
    .filter(Boolean)
    .join(" ");

  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];

  if (holidays.length === 0) {
    lines.push(`<calendar ${attributes}>`);
  } else {
    lines.push(`<calendar ${attributes}>`);
    lines.push("  <holidays>");
    for (const holiday of holidays) {
      lines.push(
        `    <holiday id="${holiday.id}" title="${escapeXml(holiday.title)}"/>`,
      );
    }
    lines.push("  </holidays>");
  }

  lines.push("  <days>");
  for (const day of sortedDays) {
    const typeCode =
      day.day_type === "holiday" || day.day_type === "day_off"
        ? "1"
        : day.day_type === "shortened"
          ? "2"
          : "3";
    const parts = [`d="${toMonthDay(day.day_date)}"`, `t="${typeCode}"`];
    if (day.day_type === "holiday" && day.title) {
      const holidayId = holidayIdsByTitle.get(day.title.toLowerCase());
      if (holidayId !== undefined) {
        parts.push(`h="${holidayId}"`);
      }
    }
    if (day.transferred_from) {
      parts.push(`f="${toMonthDay(day.transferred_from)}"`);
    }
    lines.push(`    <day ${parts.join(" ")}/>`);
  }
  lines.push("  </days>");
  lines.push("</calendar>");

  return lines.join("\n");
}

/** Ближайшая дата в выбранном месяце: сегодня для текущего месяца, иначе 1-е число. */
export function getDefaultDateForMonth(year: number, month: number): string {
  const today = toCalendarDate(new Date());
  const parsedToday = parseCalendarDate(today);
  if (parsedToday.getUTCFullYear() === year && parsedToday.getUTCMonth() === month) {
    return today;
  }
  return `${monthKey(year, month)}-01`;
}

export function isSameMonth(date: string, year: number, month: number): boolean {
  return date.startsWith(`${monthKey(year, month)}-`);
}

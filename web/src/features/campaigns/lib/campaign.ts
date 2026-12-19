const MONTHS = [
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
];

/** Разбирает строку ДД.ММ.ГГГГ в день (UTC), либо null при неверной дате. */
export function parseRuDate(value: string): number | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return time;
}

/** Количество календарных дней между датами включительно. */
export function inclusiveDays(from: string, to: string): number | null {
  const start = parseRuDate(from);
  const end = parseRuDate(to);
  if (start === null || end === null) return null;
  return Math.round((end - start) / 86_400_000) + 1;
}

/** «31.10.2026» → «31 октября 2026». */
export function formatLongDate(value: string): string {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) return value;
  const month = MONTHS[Number(match[2]) - 1] ?? "";
  return `${Number(match[1])} ${month} ${match[3]}`.trim();
}

/** «01.10.2026» + «31.10.2026» → «01.10 — 31.10.2026» (год один раз, если совпадает). */
export function formatRange(from: string, to: string): string {
  const start = /^(\d{2}\.\d{2})\.(\d{4})$/.exec(from.trim());
  const end = /^(\d{2}\.\d{2})\.(\d{4})$/.exec(to.trim());
  if (!start || !end) return `${from} — ${to}`;
  return start[2] === end[2] ? `${start[1]} — ${end[1]}.${end[2]}` : `${from} — ${to}`;
}

export type CampaignDatesErrors = {
  wishTo?: string;
  approveTo?: string;
};

/** Проверка дат кампании: формат, порядок начала/окончания. */
export function validateCampaignDates(draft: {
  wishFrom: string;
  wishTo: string;
  approveFrom: string;
  approveTo: string;
}): CampaignDatesErrors {
  const errors: CampaignDatesErrors = {};

  if (
    parseRuDate(draft.wishFrom) === null ||
    parseRuDate(draft.wishTo) === null
  ) {
    errors.wishTo = "Укажите даты приёма пожеланий в формате ДД.ММ.ГГГГ";
  } else if ((parseRuDate(draft.wishTo) ?? 0) < (parseRuDate(draft.wishFrom) ?? 0)) {
    errors.wishTo = "Дата окончания приёма не может быть раньше даты начала";
  }

  if (
    parseRuDate(draft.approveFrom) === null ||
    parseRuDate(draft.approveTo) === null
  ) {
    errors.approveTo = "Укажите даты согласования в формате ДД.ММ.ГГГГ";
  } else if ((parseRuDate(draft.approveTo) ?? 0) < (parseRuDate(draft.approveFrom) ?? 0)) {
    errors.approveTo = "Дата окончания согласования не может быть раньше даты начала";
  }

  return errors;
}

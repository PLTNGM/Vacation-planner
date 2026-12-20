import type { CampaignCreate, CampaignResponse, CampaignUpdate } from "@/shared/api/types";
import { formatDateRu, formatDateShort, isCalendarDate } from "@/shared/lib/date";

import type { CampaignDraft } from "../model/campaign-data";

export type CampaignDatesErrors = {
  wishFrom?: string;
  wishTo?: string;
  approveFrom?: string;
  approveTo?: string;
};

export type CampaignFormErrors = CampaignDatesErrors & {
  year?: string;
  minContinuous?: string;
  maxPeriods?: string;
  responsibleAccountId?: string;
};

type ParsedDate = {
  day: number;
  month: number;
  year: number;
  utcMs: number;
};

const MS_PER_DAY = 86_400_000;
const MIN_CAMPAIGN_YEAR = 1900;
const MAX_CAMPAIGN_YEAR = 2100;
const MIN_CONTINUOUS_DAYS_LIMIT = 1;
const MAX_CONTINUOUS_DAYS_LIMIT = 366;
const MIN_PERIODS_LIMIT = 1;
const MAX_PERIODS_LIMIT = 50;

const dateTimeFormatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const shortDateFormatter = new Intl.DateTimeFormat("ru-RU", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function buildParsedDate(year: number, month: number, day: number): ParsedDate | null {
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

function parseDisplayDate(value: string): ParsedDate | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) return null;
  return buildParsedDate(Number(match[3]), Number(match[2]), Number(match[1]));
}

function parseFlexibleDate(value: string): ParsedDate | null {
  const trimmed = value.trim();
  if (isCalendarDate(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    return buildParsedDate(y, m, d);
  }
  return parseDisplayDate(trimmed);
}

/** Преобразует ISO-дату `YYYY-MM-DD` в отображаемый формат `ДД.ММ.ГГГГ`. */
export function isoToDisplayDate(isoDate: string): string {
  const trimmed = isoDate.trim();
  if (!isCalendarDate(trimmed)) return "";
  return formatDateShort(trimmed);
}

/** Преобразует отображаемую дату `ДД.ММ.ГГГГ` в ISO-формат `YYYY-MM-DD` или возвращает null. */
export function displayToIsoDate(displayDate: string): string | null {
  const parsed = parseDisplayDate(displayDate);
  if (!parsed) return null;
  return `${parsed.year}-${pad2(parsed.month)}-${pad2(parsed.day)}`;
}

/** Количество дней в диапазоне включительно; null, если даты некорректны или порядок нарушен. */
export function inclusiveDays(from: string, to: string): number | null {
  const start = parseFlexibleDate(from);
  const end = parseFlexibleDate(to);
  if (!start || !end || end.utcMs < start.utcMs) return null;
  return Math.round((end.utcMs - start.utcMs) / MS_PER_DAY) + 1;
}

/** Разбирает строковый параметр маршрута в положительный целочисленный ID кампании. */
export function parsePositiveCampaignId(rawId: string | undefined): number | undefined {
  if (!rawId) return undefined;
  const trimmed = rawId.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : undefined;
}

/** Форматирует дату «ДД.ММ.ГГГГ» или «YYYY-MM-DD» в вид «31 октября 2026». */
export function formatLongDate(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "—";
  const isoDate = isCalendarDate(trimmed) ? trimmed : displayToIsoDate(trimmed);
  return isoDate ? formatDateRu(isoDate) : trimmed;
}

/** Форматирует диапазон дат кампании (например, «01.10 — 31.10.2026»). */
export function formatRange(from: string, to: string): string {
  const start = parseFlexibleDate(from);
  const end = parseFlexibleDate(to);
  if (!start || !end) return `${from || "—"} — ${to || "—"}`;

  if (start.year === end.year) {
    return `${pad2(start.day)}.${pad2(start.month)} — ${pad2(end.day)}.${pad2(end.month)}.${end.year}`;
  }
  return `${pad2(start.day)}.${pad2(start.month)}.${start.year} — ${pad2(end.day)}.${pad2(end.month)}.${end.year}`;
}

/** Форматирует ISO-метку времени в краткую календарную дату «ДД.ММ.ГГГГ». */
export function formatShortDateFromIso(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return "—";
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return "—";
  return shortDateFormatter.format(date);
}

/** Форматирует ISO-метку времени с датой и часами для журнала событий кампании. */
export function formatDateTimeRu(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return "—";
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return "—";
  return dateTimeFormatter.format(date);
}

/** Проверяет корректность и порядок дат этапов кампании (включая правило approval_end.year <= year). */
export function validateCampaignDates(
  draft: Pick<CampaignDraft, "wishFrom" | "wishTo" | "approveFrom" | "approveTo"> & {
    year?: string;
  },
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
  } else if (draft.year !== undefined) {
    const parsedYear = Number(draft.year.trim());
    if (
      Number.isInteger(parsedYear) &&
      parsedYear >= MIN_CAMPAIGN_YEAR &&
      parsedYear <= MAX_CAMPAIGN_YEAR &&
      approveTo.year > parsedYear
    ) {
      errors.approveTo =
        "Год окончания согласования не может превышать год кампании планирования";
    }
  }

  return errors;
}

/** Проверяет все поля формы кампании по правилам бэкенда (`year`, даты, ТК РФ / ЛНД). */
export function validateCampaignForm(draft: CampaignDraft): CampaignFormErrors {
  const errors: CampaignFormErrors = { ...validateCampaignDates(draft) };

  const yearTrimmed = draft.year.trim();
  const parsedYear = Number(yearTrimmed);
  if (
    !/^\d{4}$/.test(yearTrimmed) ||
    !Number.isInteger(parsedYear) ||
    parsedYear < MIN_CAMPAIGN_YEAR ||
    parsedYear > MAX_CAMPAIGN_YEAR
  ) {
    errors.year = `Укажите год от ${MIN_CAMPAIGN_YEAR} до ${MAX_CAMPAIGN_YEAR}`;
  }

  const minDays = Number(draft.minContinuous.trim());
  if (
    !draft.minContinuous.trim() ||
    !Number.isInteger(minDays) ||
    minDays < MIN_CONTINUOUS_DAYS_LIMIT ||
    minDays > MAX_CONTINUOUS_DAYS_LIMIT
  ) {
    errors.minContinuous = `Укажите число дней от ${MIN_CONTINUOUS_DAYS_LIMIT} до ${MAX_CONTINUOUS_DAYS_LIMIT}`;
  }

  const maxPeriods = Number(draft.maxPeriods.trim());
  if (
    !draft.maxPeriods.trim() ||
    !Number.isInteger(maxPeriods) ||
    maxPeriods < MIN_PERIODS_LIMIT ||
    maxPeriods > MAX_PERIODS_LIMIT
  ) {
    errors.maxPeriods = `Укажите число заявок от ${MIN_PERIODS_LIMIT} до ${MAX_PERIODS_LIMIT}`;
  }

  return errors;
}

/** Создаёт начальное состояние формы новой кампании. */
export function createInitialCampaignDraft(
  defaultYear: number,
  responsibleAccountId?: number | null,
): CampaignDraft {
  return {
    year: String(defaultYear),
    wishFrom: "",
    wishTo: "",
    approveFrom: "",
    approveTo: "",
    minContinuous: "14",
    maxPeriods: "3",
    responsibleAccountId: responsibleAccountId ? String(responsibleAccountId) : "",
  };
}

/** Преобразует ответ API кампании в состояние формы редактирования. */
export function campaignToDraft(campaign: CampaignResponse): CampaignDraft {
  return {
    year: String(campaign.year),
    wishFrom: isoToDisplayDate(campaign.intake_start_date),
    wishTo: isoToDisplayDate(campaign.intake_end_date),
    approveFrom: isoToDisplayDate(campaign.approval_start_date),
    approveTo: isoToDisplayDate(campaign.approval_end_date),
    minContinuous: String(campaign.min_continuous_days),
    maxPeriods: String(campaign.max_periods),
    responsibleAccountId: String(campaign.responsible_account_id),
  };
}

/** Формирует тело `POST /api/v1/campaigns` из валидной формы. */
export function buildCampaignCreatePayload(
  draft: CampaignDraft,
  fallbackResponsibleId?: number | null,
): CampaignCreate {
  const responsibleRaw = draft.responsibleAccountId.trim();
  const parsedResponsible = responsibleRaw ? Number(responsibleRaw) : fallbackResponsibleId ?? null;

  return {
    year: Number(draft.year.trim()),
    intake_start_date: displayToIsoDate(draft.wishFrom) as string,
    intake_end_date: displayToIsoDate(draft.wishTo) as string,
    approval_start_date: displayToIsoDate(draft.approveFrom) as string,
    approval_end_date: displayToIsoDate(draft.approveTo) as string,
    min_continuous_days: Number(draft.minContinuous.trim()),
    max_periods: Number(draft.maxPeriods.trim()),
    responsible_account_id:
      parsedResponsible && Number.isInteger(parsedResponsible) && parsedResponsible >= 1
        ? parsedResponsible
        : null,
  };
}

/** Формирует diff-пейлоад `PATCH /api/v1/campaigns/{id}` только из изменённых полей. */
export function buildCampaignUpdatePayload(
  campaign: CampaignResponse,
  draft: CampaignDraft,
  options?: { omitYear?: boolean },
): CampaignUpdate {
  const payload: CampaignUpdate = {};
  const nextYear = Number(draft.year.trim());
  const nextWishFrom = displayToIsoDate(draft.wishFrom);
  const nextWishTo = displayToIsoDate(draft.wishTo);
  const nextApproveFrom = displayToIsoDate(draft.approveFrom);
  const nextApproveTo = displayToIsoDate(draft.approveTo);
  const nextMinContinuous = Number(draft.minContinuous.trim());
  const nextMaxPeriods = Number(draft.maxPeriods.trim());
  const nextResponsible = Number(draft.responsibleAccountId.trim());

  if (!options?.omitYear && Number.isInteger(nextYear) && nextYear !== campaign.year) {
    payload.year = nextYear;
  }
  if (nextWishFrom && nextWishFrom !== campaign.intake_start_date) {
    payload.intake_start_date = nextWishFrom;
  }
  if (nextWishTo && nextWishTo !== campaign.intake_end_date) {
    payload.intake_end_date = nextWishTo;
  }
  if (nextApproveFrom && nextApproveFrom !== campaign.approval_start_date) {
    payload.approval_start_date = nextApproveFrom;
  }
  if (nextApproveTo && nextApproveTo !== campaign.approval_end_date) {
    payload.approval_end_date = nextApproveTo;
  }
  if (Number.isInteger(nextMinContinuous) && nextMinContinuous !== campaign.min_continuous_days) {
    payload.min_continuous_days = nextMinContinuous;
  }
  if (Number.isInteger(nextMaxPeriods) && nextMaxPeriods !== campaign.max_periods) {
    payload.max_periods = nextMaxPeriods;
  }
  if (
    Number.isInteger(nextResponsible) &&
    nextResponsible >= 1 &&
    nextResponsible !== campaign.responsible_account_id
  ) {
    payload.responsible_account_id = nextResponsible;
  }

  return payload;
}

/** Сопоставляет ошибки `422` от FastAPI с полями формы кампании. */
export function mapCampaignApiFieldErrors(
  serverFields: Record<string, string>,
): { mapped: CampaignFormErrors; hasAny: boolean } {
  const mapped: CampaignFormErrors = {};
  let hasAny = false;

  const mapField = (apiKey: string, formKey: keyof CampaignFormErrors) => {
    const message = serverFields[apiKey];
    if (message) {
      mapped[formKey] = message;
      hasAny = true;
    }
  };

  mapField("year", "year");
  mapField("intake_start_date", "wishFrom");
  mapField("intake_end_date", "wishTo");
  mapField("approval_start_date", "approveFrom");
  mapField("approval_end_date", "approveTo");
  mapField("min_continuous_days", "minContinuous");
  mapField("max_periods", "maxPeriods");
  mapField("responsible_account_id", "responsibleAccountId");

  return { mapped, hasAny };
}

/** Вычисляет 1-2 инициала из ФИО или email ответственного администратора. */
export function getInitials(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return "—";
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
  }
  const clean = trimmed.replace(/[^a-zA-Zа-яА-ЯёЁ0-9]/g, "");
  return (clean.slice(0, 2) || trimmed.slice(0, 2)).toUpperCase();
}

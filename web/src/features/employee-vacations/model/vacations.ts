import type {
  CollisionPreviewResponse,
  EmployeeVacationStatus,
  VacationBalanceSummaryResponse,
  VacationPeriodResultResponse,
  VacationRequestResponse,
} from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";

import { mapBackendStatus } from "./status";

export type RevisionPeriodNotice = {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
};

/** Структурированное замечание руководителя для баннера C4. */
export type RevisionNotice = {
  reasonLabel: string;
  comment: string | null;
  periods: RevisionPeriodNotice[];
  authorName: string;
  createdAt: string;
};

export type EmployeePeriodDraft = {
  id: string;
  startDate: string;
  endDate: string;
  calendarDays?: number;
  vacationDays?: number;
  excludedHolidays?: number;
  needsRevision?: boolean;
  revisionNote?: string | null;
};

export type EmployeeCampaignRules = {
  year: number;
  status: "draft" | "active" | "done";
  intake_start_date: string;
  intake_end_date: string;
  approval_end_date?: string;
  min_continuous_days: number;
  max_periods: number;
};

export type EmployeeRequestView = {
  id: number;
  source: "api" | "local";
  employeeId: number;
  employeeName: string;
  year: number;
  status: EmployeeVacationStatus;
  periods: EmployeePeriodDraft[];
  comment: string | null;
  reviewerName: string | null;
  decisionComment: string | null;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  revisionNotice: RevisionNotice | null;
  originalApiRequest: VacationRequestResponse | null;
};

export const EMPLOYEE_MOCK_CONTRACT_NOTE =
  "Заявки, черновики, отправка, отзыв и доработка сохраняются на сервере.";

export const EMPLOYEE_SUBMIT_CONTRACT_NOTE =
  "Заявка будет отправлена на согласование руководителю через серверный API.";

export const EMPLOYEE_WITHDRAW_CONTRACT_NOTE =
  "Заявка отозвана; зарезервированные дни освобождены.";

export function formatEmployeePeriodLabel(period: Pick<EmployeePeriodDraft, "startDate" | "endDate">): string {
  if (!period.startDate || !period.endDate) return "Даты не указаны";
  return period.startDate === period.endDate
    ? formatDateRu(period.startDate)
    : `${formatDateRu(period.startDate)} — ${formatDateRu(period.endDate)}`;
}

export function formatEmployeePeriodRange(period: Pick<EmployeePeriodDraft, "startDate" | "endDate">): string {
  if (!period.startDate && !period.endDate) return "Период не заполнен";
  if (period.startDate && !period.endDate) return `с ${formatDateRu(period.startDate)}`;
  if (!period.startDate && period.endDate) return `по ${formatDateRu(period.endDate)}`;
  return formatEmployeePeriodLabel(period);
}

function daysBetweenInclusive(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

export function getPeriodCalendarDays(period: EmployeePeriodDraft): number {
  return period.calendarDays ?? daysBetweenInclusive(period.startDate, period.endDate);
}

function buildRevisionNoticeFromRequest(request: VacationRequestResponse): RevisionNotice | null {
  if (request.status !== "revision") return null;
  const flaggedPeriods = request.periods
    .filter((period) => period.needs_revision)
    .map((period) => ({
      id: String(period.id),
      label: formatEmployeePeriodLabel({
        startDate: period.start_date,
        endDate: period.end_date,
      }),
      startDate: period.start_date,
      endDate: period.end_date,
    }));
  const firstNote =
    request.decision_comment ??
    request.periods.find((period) => period.revision_note)?.revision_note ??
    null;
  return {
    reasonLabel: "Замечания руководителя",
    comment: firstNote,
    periods: flaggedPeriods,
    authorName: request.reviewer_full_name ?? "Руководитель",
    createdAt: request.reviewed_at ?? request.updated_at,
  };
}

export function mapApiRequestToView(request: VacationRequestResponse): EmployeeRequestView {
  const periods: EmployeePeriodDraft[] = request.periods.map((period) => ({
    id: String(period.id),
    startDate: period.start_date,
    endDate: period.end_date,
    calendarDays: period.calendar_days,
    vacationDays: period.vacation_days,
    excludedHolidays: period.excluded_holidays,
    needsRevision: period.needs_revision,
    revisionNote: period.revision_note,
  }));
  return {
    id: request.id,
    source: "api",
    employeeId: request.employee_id,
    employeeName: request.employee_full_name,
    year: request.planning_year,
    status: mapBackendStatus(request.status),
    periods,
    comment: request.comment,
    reviewerName: request.reviewer_full_name,
    decisionComment: request.decision_comment,
    createdAt: request.created_at,
    updatedAt: request.updated_at,
    submittedAt: request.submitted_at,
    revisionNotice: buildRevisionNoticeFromRequest(request),
    originalApiRequest: request,
  };
}

/**
 * Преобразует и фильтрует заявки сотрудника из API за указанный год планирования.
 */
export function resolveEmployeeRequests(input: {
  apiRequests: readonly VacationRequestResponse[];
  employeeId: number;
  year: number;
}): EmployeeRequestView[] {
  return input.apiRequests
    .filter(
      (apiRequest) =>
        apiRequest.employee_id === input.employeeId &&
        apiRequest.planning_year === input.year,
    )
    .map(mapApiRequestToView)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export type DraftValidationError = {
  code: string;
  message: string;
  periodIds?: string[];
};

export type EmployeeDraftValidation = {
  errors: DraftValidationError[];
  warnings: string[];
};

export type ValidateEmployeeDraftInput = {
  periods: readonly EmployeePeriodDraft[];
  year: number;
  campaign: EmployeeCampaignRules | null;
  balance: VacationBalanceSummaryResponse | null;
  requestStatus?: EmployeeVacationStatus;
  otherActivePeriods?: readonly { vacation_days: number }[];
  excludeSelfReserveDays?: number;
  today?: string;
  unverifiedYears?: readonly number[];
};

export function localTodayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Проверяет черновик заявки сотрудника по правилам сценария C2/C3 и контракту #104. */
export function validateEmployeeDraft(input: ValidateEmployeeDraftInput): EmployeeDraftValidation {
  const { periods, year, campaign, balance } = input;
  const today = input.today ?? localTodayIso();
  const errors: DraftValidationError[] = [];
  const warnings: string[] = [];

  if (periods.length === 0) {
    errors.push({
      code: "empty",
      message: "Добавьте хотя бы один период отпуска.",
    });
  }

  for (const period of periods) {
    if (!period.startDate || !period.endDate) {
      errors.push({
        code: "incomplete_period",
        message: "Укажите даты начала и окончания для каждого периода.",
        periodIds: [period.id],
      });
      continue;
    }
    if (period.startDate > period.endDate) {
      errors.push({
        code: "date_order",
        message: `Дата начала не может быть позже даты окончания (${formatEmployeePeriodLabel(period)}).`,
        periodIds: [period.id],
      });
    }
    // Допускается переход дек→янв: проверяется только год даты начала (planning_year).
    if (!period.startDate.startsWith(`${year}-`)) {
      errors.push({
        code: "year_range",
        message: `Периоды должны начинаться в пределах ${year} года.`,
        periodIds: [period.id],
      });
    }
  }

  const validPeriods = periods
    .filter((period) => period.startDate && period.endDate && period.startDate <= period.endDate)
    .sort((left, right) => left.startDate.localeCompare(right.startDate));
  for (let index = 0; index < validPeriods.length - 1; index += 1) {
    const current = validPeriods[index];
    const next = validPeriods[index + 1];
    if (next && current && next.startDate <= current.endDate) {
      errors.push({
        code: "overlap",
        message: `Периоды не должны пересекаться: ${formatEmployeePeriodLabel(current)} и ${formatEmployeePeriodLabel(next)}.`,
        periodIds: [current.id, next.id],
      });
    }
  }

  const totalVacationDays = periods.reduce(
    (sum, period) => sum + (period.vacationDays ?? 0),
    0,
  );
  const availableBefore = balance
    ? balance.available_balance + (input.excludeSelfReserveDays ?? 0)
    : null;
  const availableAfter = availableBefore !== null ? availableBefore - totalVacationDays : null;

  if (campaign) {
    const otherPeriods = input.otherActivePeriods ?? [];
    const totalPeriodsCount = otherPeriods.length + periods.length;
    if (totalPeriodsCount > campaign.max_periods) {
      errors.push({
        code: "max_periods",
        message: `Максимальное число периодов в заявке — ${campaign.max_periods}.`,
      });
    }
    const normTooSmall =
      balance !== null && balance.annual_vacation_days < campaign.min_continuous_days;
    const hasLongPart =
      otherPeriods.some((period) => period.vacation_days >= campaign.min_continuous_days) ||
      periods.some(
        (period) =>
          period.startDate &&
          period.endDate &&
          (period.vacationDays ?? getPeriodCalendarDays(period)) >= campaign.min_continuous_days,
      );
    const hasRemainingSlot = totalPeriodsCount < campaign.max_periods;
    const canCompleteLater =
      hasRemainingSlot &&
      availableAfter !== null &&
      availableAfter >= campaign.min_continuous_days;
    if (periods.length > 0 && !normTooSmall && !hasLongPart && !canCompleteLater) {
      errors.push({
        code: "min_continuous_days",
        message: `Нужна хотя бы одна непрерывная часть не менее ${campaign.min_continuous_days} списываемых дней.`,
      });
    }
    if (campaign.status === "draft") {
      errors.push({
        code: "campaign_not_started",
        message: `Кампания ещё не началась. Приём пожеланий стартует ${formatDateRu(campaign.intake_start_date)}.`,
      });
    } else if (campaign.status === "done") {
      errors.push({
        code: "campaign_done",
        message: "Кампания завершена — отправка пожеланий недоступна.",
      });
    } else if (input.requestStatus === "revision") {
      if (campaign.approval_end_date && today > campaign.approval_end_date) {
        errors.push({
          code: "deadline",
          message: `Окно доработки и согласования истекло ${formatDateRu(campaign.approval_end_date)}.`,
        });
      }
    } else {
      if (today > campaign.intake_end_date) {
        errors.push({
          code: "deadline",
          message: `Дедлайн подачи пожеланий истёк ${formatDateRu(campaign.intake_end_date)}.`,
        });
      } else if (today < campaign.intake_start_date) {
        errors.push({
          code: "intake_not_started",
          message: `Приём пожеланий начинается ${formatDateRu(campaign.intake_start_date)}.`,
        });
      }
    }
  }

  if (availableBefore !== null && totalVacationDays > availableBefore) {
    errors.push({
      code: "balance_exceeded",
      message: `Суммарные списываемые дни (${totalVacationDays}) превышают доступный остаток (${availableBefore}).`,
    });
  }

  if ((input.unverifiedYears?.length ?? 0) > 0) {
    warnings.push(
      `Расчёт предварительный: производственный календарь на ${input.unverifiedYears?.join(", ")} год не подтверждён.`,
    );
  }

  return { errors, warnings };
}

export function applyPeriodResults(
  periods: readonly EmployeePeriodDraft[],
  results: readonly VacationPeriodResultResponse[],
): EmployeePeriodDraft[] {
  return periods.map((period, index) => {
    const result = results[index];
    if (!result) return period;
    return {
      ...period,
      calendarDays: result.calendar_days,
      vacationDays: result.vacation_days,
      excludedHolidays: result.excluded_holidays,
    };
  });
}

export type PeriodConflictInfo = {
  periodId: string;
  messages: string[];
  hasBlocking: boolean;
  hasConfirmedCollision: boolean;
};

export function getRevisionConflictMessages(
  periodId: string,
  response: CollisionPreviewResponse,
): PeriodConflictInfo {
  const messages: string[] = [];
  for (const collision of response.collisions) {
    if (collision.kind === "no_backup") {
      messages.push(
        `На эти даты в роли «${collision.role_name}» не остаётся доступного дублёра.`,
      );
    } else {
      messages.push(
        `На эти даты в роли «${collision.role_name}» не остаётся доступных сотрудников.`,
      );
    }
  }
  for (const compliance of response.compliance_by_year) {
    for (const check of compliance.checks) {
      if (check.status === "violation" && !messages.includes(check.message)) {
        messages.push(check.message);
      }
    }
  }
  return {
    periodId,
    messages: Array.from(new Set(messages)),
    hasBlocking: response.would_block_approve || messages.length > 0,
    hasConfirmedCollision: response.collisions.some(
      (collision) => collision.severity === "confirmed",
    ),
  };
}

export function matchRevisionPeriods(
  periods: readonly EmployeePeriodDraft[],
  notice: RevisionNotice | null,
): Set<string> {
  const matched = new Set<string>();
  if (!notice) return matched;
  if (notice.periods.length === 0) {
    for (const period of periods) matched.add(period.id);
    return matched;
  }
  for (const revisionPeriod of notice.periods) {
    const exact = periods.find(
      (period) =>
        period.id === revisionPeriod.id ||
        (period.startDate === revisionPeriod.startDate &&
          period.endDate === revisionPeriod.endDate),
    );
    if (exact) matched.add(exact.id);
  }
  return matched;
}

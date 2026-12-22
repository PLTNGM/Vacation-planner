import type { RevisionNotice } from "@/features/manager-workflow";
import { getMockWorkflowSnapshot } from "@/features/manager-workflow";
import type {
  CollisionPreviewResponse,
  EmployeeVacationStatus,
  VacationBalanceSummaryResponse,
  VacationPeriodResultResponse,
  VacationRequestResponse,
} from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";

import type { EmployeePeriodDraft, LocalEmployeeRequest } from "./employee-store";
import { mapBackendStatus } from "./status";

export type EmployeeCampaignRules = {
  year: number;
  status: "draft" | "active" | "done";
  intake_start_date: string;
  intake_end_date: string;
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
  "Демо-данные: черновик, отправка, отзыв и доработка хранятся локально до появления backend-контракта multi-period заявок (#99).";

export const EMPLOYEE_SUBMIT_CONTRACT_NOTE =
  "Отправка выполняется в mock-слое. Ожидаемый контракт: POST /api/v1/vacation-requests/{id}/submit (draft/revision → pending).";

export const EMPLOYEE_WITHDRAW_CONTRACT_NOTE =
  "Отзыв выполняется через существующий POST /api/v1/vacation-requests/{id}/cancel для заявок из API или в mock-слое для локальных черновиков; целевой контракт — POST /api/v1/vacation-requests/{id}/withdraw.";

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

export function mapApiRequestToView(request: VacationRequestResponse): EmployeeRequestView {
  const period: EmployeePeriodDraft = {
    id: `api-${request.id}`,
    startDate: request.start_date,
    endDate: request.end_date,
    calendarDays: request.calendar_days,
    vacationDays: request.vacation_days,
    excludedHolidays: request.excluded_holidays,
  };
  return {
    id: request.id,
    source: "api",
    employeeId: request.employee_id,
    employeeName: request.employee_full_name,
    year: Number(request.start_date.slice(0, 4)),
    status: mapBackendStatus(request.status),
    periods: [period],
    comment: request.comment,
    reviewerName: request.reviewer_full_name,
    decisionComment: request.decision_comment,
    createdAt: request.created_at,
    updatedAt: request.updated_at,
    submittedAt: request.created_at,
    revisionNotice: null,
    originalApiRequest: request,
  };
}

function mapLocalRequestToView(request: LocalEmployeeRequest): EmployeeRequestView {
  return {
    id: request.id,
    source: "local",
    employeeId: request.employeeId,
    employeeName: request.employeeName,
    year: request.year,
    status: request.status,
    periods: request.periods,
    comment: request.comment,
    reviewerName: request.reviewerName,
    decisionComment: request.decisionComment,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    submittedAt: request.submittedAt,
    revisionNotice: null,
    originalApiRequest: null,
  };
}

/**
 * Объединяет заявки из API и локального mock-слоя и применяет mock-переопределения
 * статуса/замечаний руководителя (R3/R5) для текущей сессии.
 */
export function resolveEmployeeRequests(input: {
  apiRequests: readonly VacationRequestResponse[];
  localRequests: readonly LocalEmployeeRequest[];
  employeeId: number;
  year: number;
  workflow?: ReturnType<typeof getMockWorkflowSnapshot>;
}): EmployeeRequestView[] {
  const workflow = input.workflow ?? getMockWorkflowSnapshot();
  const localById = new Map(input.localRequests.map((request) => [request.id, request]));
  const views = new Map<number, EmployeeRequestView>();

  for (const apiRequest of input.apiRequests) {
    if (apiRequest.employee_id !== input.employeeId) continue;
    if (Number(apiRequest.start_date.slice(0, 4)) !== input.year) continue;
    const local = localById.get(apiRequest.id);
    views.set(apiRequest.id, local ? mapLocalRequestToView(local) : mapApiRequestToView(apiRequest));
  }

  for (const localRequest of input.localRequests) {
    if (localRequest.employeeId !== input.employeeId) continue;
    if (localRequest.year !== input.year) continue;
    if (!views.has(localRequest.id)) {
      views.set(localRequest.id, mapLocalRequestToView(localRequest));
    }
  }

  return Array.from(views.values())
    .map((view) => {
      const override = workflow.statusOverrides[view.id];
      const notice = workflow.revisionByRequest[view.id] ?? null;
      let status = view.status;
      if (override && !(view.source === "local" && override !== "revision")) {
        status = override === "revision" ? "revision" : mapBackendStatus(override);
      }
      return {
        ...view,
        status,
        revisionNotice: status === "revision" ? notice : null,
      };
    })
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
  today?: string;
  unverifiedYears?: readonly number[];
};

function localTodayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Проверяет черновик заявки сотрудника по правилам сценария C2/C3. */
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
    if (
      !period.startDate.startsWith(`${year}-`) ||
      !period.endDate.startsWith(`${year}-`)
    ) {
      errors.push({
        code: "year_range",
        message: `Периоды должны находиться в пределах ${year} года.`,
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

  if (campaign) {
    if (periods.length > campaign.max_periods) {
      errors.push({
        code: "max_periods",
        message: `Максимальное число периодов в заявке — ${campaign.max_periods}.`,
      });
    }
    const hasLongPart = periods.some(
      (period) =>
        period.startDate &&
        period.endDate &&
        getPeriodCalendarDays(period) >= campaign.min_continuous_days,
    );
    if (periods.length > 0 && !hasLongPart) {
      errors.push({
        code: "min_continuous_days",
        message: `Нужна хотя бы одна непрерывная часть не менее ${campaign.min_continuous_days} календарных дней.`,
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

  const totalVacationDays = periods.reduce(
    (sum, period) => sum + (period.vacationDays ?? 0),
    0,
  );
  if (balance && totalVacationDays > balance.available_balance) {
    errors.push({
      code: "balance_exceeded",
      message: `Суммарные списываемые дни (${totalVacationDays}) превышают доступный остаток (${balance.available_balance}).`,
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

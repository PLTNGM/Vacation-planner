import { AlertTriangle, MessageSquare, Save, Send } from "lucide-react";
import { useMemo, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import {
  RequestMessageFeed,
  recordEmployeeReply,
  recordEmployeeResubmission,
  recordEmployeeSubmission,
  useMockWorkflow,
} from "@/features/manager-workflow";
import { useVacationCalculationQuery } from "@/entities/vacation";
import { isApiError } from "@/shared/api/errors";
import type {
  CalendarDayResponse,
  VacationBalanceSummaryResponse,
} from "@/shared/api/types";
import { Button, Card } from "@/shared/ui";

import {
  saveEmployeeDraft,
  submitEmployeeRequest,
  type EmployeePeriodDraft,
} from "../model/employee-store";
import { usePeriodConflicts } from "../model/usePeriodConflicts";
import {
  EMPLOYEE_MOCK_CONTRACT_NOTE,
  EMPLOYEE_SUBMIT_CONTRACT_NOTE,
  applyPeriodResults,
  formatEmployeePeriodLabel,
  matchRevisionPeriods,
  validateEmployeeDraft,
  type EmployeeCampaignRules,
  type EmployeeRequestView,
} from "../model/vacations";
import { PeriodEditorCard } from "./PeriodEditorCard";
import { SubmitRequestModal } from "./SubmitRequestModal";

type MyVacationDraftEditorProps = {
  employeeId: number;
  employeeName: string;
  year: number;
  campaign: EmployeeCampaignRules | null;
  balance: VacationBalanceSummaryResponse | null;
  calendarDays: readonly CalendarDayResponse[];
  calendarLoaded: boolean;
  managerName: string | null;
  request: EmployeeRequestView | null;
  onCancelNew?: () => void;
  onSaved?: () => void;
};

function hasOverlaps(periods: readonly EmployeePeriodDraft[]): boolean {
  const sorted = [...periods]
    .filter((period) => period.startDate && period.endDate && period.startDate <= period.endDate)
    .sort((left, right) => left.startDate.localeCompare(right.startDate));
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const current = sorted[index];
    const next = sorted[index + 1];
    if (current && next && next.startDate <= current.endDate) return true;
  }
  return false;
}

/** C2–C4 · редактор черновика/заявки на доработке с расчётом, валидацией и отправкой. */
export function MyVacationDraftEditor({
  employeeId,
  employeeName,
  year,
  campaign,
  balance,
  calendarDays,
  calendarLoaded,
  managerName,
  request,
  onCancelNew,
  onSaved,
}: MyVacationDraftEditorProps) {
  const { notify } = useToast();
  const workflow = useMockWorkflow();
  const isRevision = request?.status === "revision";

  const [periods, setPeriods] = useState<EmployeePeriodDraft[]>(() =>
    request?.periods.length ? request.periods : [],
  );
  const [comment, setComment] = useState(() => request?.comment ?? "");
  const [submitOpen, setSubmitOpen] = useState(false);
  const [replyText, setReplyText] = useState("");

  const calcInput = useMemo(
    () =>
      periods
        .filter(
          (period) =>
            period.startDate &&
            period.endDate &&
            period.startDate <= period.endDate &&
            period.startDate.startsWith(`${year}-`) &&
            period.endDate.startsWith(`${year}-`),
        )
        .map((period) => ({ start_date: period.startDate, end_date: period.endDate })),
    [periods, year],
  );
  const canCalculate =
    calcInput.length > 0 &&
    calcInput.length === periods.length &&
    !hasOverlaps(periods);
  const calculation = useVacationCalculationQuery(calcInput, { enabled: canCalculate });
  const isCalculating = canCalculate && calculation.isPending;
  const calculationError = calculation.isError
    ? isApiError(calculation.error)
      ? calculation.error.message
      : "Не удалось рассчитать периоды. Проверьте соединение и попробуйте снова."
    : null;

  const periodsWithResults = useMemo(
    () => applyPeriodResults(periods, calculation.data?.periods ?? []),
    [periods, calculation.data?.periods],
  );

  const validation = useMemo(
    () =>
      validateEmployeeDraft({
        periods: periodsWithResults,
        year,
        campaign,
        balance,
        unverifiedYears: calculation.data?.unverified_years,
      }),
    [periodsWithResults, year, campaign, balance, calculation.data?.unverified_years],
  );

  const conflicts = usePeriodConflicts({
    employeeId,
    periods: periodsWithResults,
    excludeRequestId: request?.source === "api" ? request.id : null,
    enabled: isRevision,
  });

  const revisionPeriodIds = useMemo(
    () => matchRevisionPeriods(periodsWithResults, request?.revisionNotice ?? null),
    [periodsWithResults, request?.revisionNotice],
  );

  const hasPeriods = periods.length > 0;
  const needsCalculation = hasPeriods && canCalculate && !calculation.data;
  const calculationProblem = calculationError
    ? [{ code: "calculation", message: `Не удалось рассчитать периоды: ${calculationError}` }]
    : needsCalculation && !isCalculating
      ? [{ code: "calculation_pending", message: "Дождитесь расчёта периодов перед отправкой." }]
      : [];
  const submitBlocked =
    validation.errors.length > 0 ||
    calculationProblem.length > 0 ||
    isCalculating;

  const totalCalendarDays = calculation.data
    ? calculation.data.total.calendar_days
    : hasPeriods
      ? periodsWithResults.reduce((sum, period) => sum + (period.calendarDays ?? 0), 0)
      : null;
  const totalVacationDays = calculation.data
    ? calculation.data.total.vacation_days
    : hasPeriods
      ? periodsWithResults.reduce((sum, period) => sum + (period.vacationDays ?? 0), 0)
      : null;
  const totalExcludedHolidays = calculation.data
    ? calculation.data.total.excluded_holidays
    : hasPeriods
      ? periodsWithResults.reduce((sum, period) => sum + (period.excludedHolidays ?? 0), 0)
      : null;

  const saveDraft = () =>
    saveEmployeeDraft({
      id: request?.id ?? null,
      employeeId,
      employeeName,
      year,
      periods: periodsWithResults,
      comment,
      initialStatus: request?.status,
    });

  const handleSaveDraft = () => {
    saveDraft();
    onSaved?.();
    notify({
      title: "Черновик сохранён",
      description: EMPLOYEE_MOCK_CONTRACT_NOTE,
      tone: "success",
    });
  };

  const handleConfirmSubmit = () => {
    const saved = saveDraft();
    const submitted = submitEmployeeRequest(saved.id);
    if (!submitted) {
      notify({
        title: "Не удалось отправить заявку",
        description: "Заявка уже отправлена или недоступна для изменения.",
        tone: "error",
      });
      return;
    }
    const periodLabel = periodsWithResults.map(formatEmployeePeriodLabel).join("; ");
    const submissionInput = {
      requestId: saved.id,
      groupId: null,
      employeeName,
      periodLabel,
      comment: comment.trim() || null,
      authorName: employeeName,
    };
    if (isRevision || workflow.statusOverrides[saved.id] === "revision") {
      recordEmployeeResubmission(submissionInput);
    } else {
      recordEmployeeSubmission(submissionInput);
    }
    setSubmitOpen(false);
    onSaved?.();
    notify({
      title: isRevision ? "Заявка отправлена повторно" : "Заявка отправлена руководителю",
      description: EMPLOYEE_SUBMIT_CONTRACT_NOTE,
      tone: "success",
    });
  };

  const handleReply = () => {
    if (!request) return;
    const text = replyText.trim();
    if (!text) return;
    recordEmployeeReply({
      requestId: request.id,
      groupId: null,
      employeeName,
      text,
    });
    setReplyText("");
    notify({
      title: "Комментарий отправлен",
      description: "Демо-режим: комментарий сохранён в локальной ленте сообщений.",
      tone: "success",
    });
  };

  const notice = request?.revisionNotice ?? null;

  return (
    <div className="space-y-4">
      {isRevision ? (
        <div
          role="status"
          aria-label="Замечания руководителя"
          className="rounded-[10px] border border-[#E3B341] bg-[#FFF8E5] px-4 py-3 text-[11.5px] leading-[15px] text-[#7A5B00]"
        >
          <p className="flex items-start gap-2 font-semibold">
            <AlertTriangle aria-hidden size={15} strokeWidth={1.8} className="mt-0.5 shrink-0" />
            Заявка возвращена на доработку
          </p>
          <p className="mt-1">
            Причина: <strong>{notice?.reasonLabel ?? "Замечания руководителя"}</strong>
          </p>
          {notice?.comment || request?.decisionComment ? (
            <p className="mt-1">
              Комментарий руководителя: {notice?.comment ?? request?.decisionComment}
            </p>
          ) : null}
          {notice ? (
            <p className="mt-1 text-[10.5px] leading-[13px] text-[#8A6D00]">
              Автор: {notice.authorName}.{notice.periods.length > 0 ? ` Периоды к изменению: ${notice.periods.map((period) => period.label).join("; ")}.` : ""}
            </p>
          ) : null}
        </div>
      ) : null}

      <PeriodEditorCard
        year={year}
        periods={periodsWithResults}
        onChange={setPeriods}
        calendarDays={calendarDays}
        calendarLoaded={calendarLoaded}
        totalCalendarDays={totalCalendarDays}
        totalVacationDays={totalVacationDays}
        totalExcludedHolidays={totalExcludedHolidays}
        isCalculating={isCalculating}
        calculationError={calculationError}
        errors={validation.errors}
        warnings={validation.warnings}
        revisionPeriodIds={revisionPeriodIds}
        conflicts={conflicts}
      />

      <Card title="Комментарий и действия" bodyClassName="flex flex-col gap-3 py-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-[11px] leading-[14px] font-semibold text-muted">
            Комментарий к заявке (необязательно)
          </span>
          <textarea
            rows={2}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Например, пожелания по датам или комментарий руководителю"
            className="w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2 text-[11.5px] leading-[16px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
          />
        </label>

        {calculationProblem.length > 0 ? (
          <ul role="alert" className="text-[11px] leading-[14px] text-danger">
            {calculationProblem.map((error) => (
              <li key={error.code}>{error.message}</li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {onCancelNew ? (
              <Button variant="secondary" onClick={onCancelNew}>
                Отмена
              </Button>
            ) : null}
            <Button variant="secondary" onClick={handleSaveDraft}>
              <Save aria-hidden size={15} strokeWidth={1.7} />
              Сохранить черновик
            </Button>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Button
              onClick={() => setSubmitOpen(true)}
              disabled={submitBlocked}
              title={
                submitBlocked
                  ? "Исправьте ошибки и дождитесь расчёта периодов"
                  : undefined
              }
            >
              <Send aria-hidden size={15} strokeWidth={1.7} />
              {isRevision ? "Отправить повторно" : "Отправить руководителю"}
            </Button>
            {validation.errors.length > 0 ? (
              <span className="text-[10.5px] leading-[13px] text-danger">
                Отправка недоступна, пока есть ошибки проверок.
              </span>
            ) : null}
          </div>
        </div>

        <p className="text-[10.5px] leading-[14px] text-faint">{EMPLOYEE_MOCK_CONTRACT_NOTE}</p>
      </Card>

      {request ? (
        <Card title="Переписка по заявке" bodyClassName="flex flex-col gap-3 py-4">
          <RequestMessageFeed requestIds={[request.id]} />
          <label className="flex flex-col gap-1.5">
            <span className="flex items-center gap-1.5 text-[11px] leading-[14px] font-semibold text-muted">
              <MessageSquare aria-hidden size={13} strokeWidth={1.7} />
              Ответить комментарием
            </span>
            <textarea
              rows={2}
              value={replyText}
              onChange={(event) => setReplyText(event.target.value)}
              placeholder="Например, уточнение по выбранным датам"
              className="w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2 text-[11.5px] leading-[16px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
            />
          </label>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] leading-[14px] text-faint">
              Демо-слой сообщений; контракт: GET/POST /api/v1/vacation-requests/{"{id}"}/messages.
            </span>
            <Button
              variant="secondary"
              onClick={handleReply}
              disabled={replyText.trim().length === 0}
            >
              Отправить комментарий
            </Button>
          </div>
        </Card>
      ) : null}

      <SubmitRequestModal
        open={submitOpen}
        employeeName={employeeName}
        periods={periodsWithResults}
        totalVacationDays={totalVacationDays ?? 0}
        totalCalendarDays={totalCalendarDays ?? 0}
        managerName={managerName}
        errors={[...validation.errors, ...calculationProblem]}
        warnings={validation.warnings}
        isRevision={Boolean(isRevision)}
        isSubmitting={false}
        onClose={() => setSubmitOpen(false)}
        onConfirm={handleConfirmSubmit}
      />
    </div>
  );
}

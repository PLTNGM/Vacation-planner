import { AlertTriangle, MessageSquare, Save, Send, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { useToast } from "@/app/providers/useToast";
import {
  useCreateVacationDraftMutation,
  useCreateVacationRequestMessageMutation,
  useDeleteVacationDraftMutation,
  useSubmitVacationRequestMutation,
  useUpdateVacationDraftMutation,
} from "@/entities/vacation-request";
import { RequestMessageFeed } from "@/features/manager-workflow";
import { useVacationCalculationQuery } from "@/entities/vacation";
import { isApiError } from "@/shared/api/errors";
import type {
  CalendarDayResponse,
  VacationBalanceSummaryResponse,
  VacationPeriodPatchPayload,
  VacationRequestResponse,
} from "@/shared/api/types";
import { Button, Card } from "@/shared/ui";

import { usePeriodConflicts } from "../model/usePeriodConflicts";
import {
  applyPeriodResults,
  matchRevisionPeriods,
  validateEmployeeDraft,
  type EmployeeCampaignRules,
  type EmployeePeriodDraft,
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
  otherActivePeriods?: readonly { vacation_days: number }[];
  onCancelNew?: () => void;
  onSaved?: (savedRequestId?: number) => void;
  onDeleted?: () => void;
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

/** C2–C4 · редактор черновика/заявки на доработке с расчётом, валидацией и API-отправкой. */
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
  otherActivePeriods,
  onCancelNew,
  onSaved,
  onDeleted,
}: MyVacationDraftEditorProps) {
  const { notify } = useToast();
  const createDraftMutation = useCreateVacationDraftMutation();
  const updateDraftMutation = useUpdateVacationDraftMutation();
  const deleteDraftMutation = useDeleteVacationDraftMutation();
  const submitMutation = useSubmitVacationRequestMutation();
  const createMessageMutation = useCreateVacationRequestMessageMutation();
  const isRevision = request?.status === "revision";

  const [periods, setPeriods] = useState<EmployeePeriodDraft[]>(() =>
    request?.periods.length ? request.periods : [],
  );
  const [comment, setComment] = useState(() => request?.comment ?? "");
  const [submitOpen, setSubmitOpen] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [savedApiRequestId, setSavedApiRequestId] = useState<number | null>(() =>
    request?.source === "api" ? request.id : null,
  );

  const calcInput = useMemo(
    () =>
      periods
        .filter(
          (period) =>
            period.startDate &&
            period.endDate &&
            period.startDate <= period.endDate &&
            period.startDate.startsWith(`${year}-`),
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

  const excludeSelfReserveDays =
    isRevision && request?.source === "api"
      ? request.periods.reduce((sum, period) => sum + (period.vacationDays ?? 0), 0)
      : 0;

  const validation = useMemo(
    () =>
      validateEmployeeDraft({
        periods: periodsWithResults,
        year,
        campaign,
        balance,
        requestStatus: request?.status,
        otherActivePeriods,
        excludeSelfReserveDays,
        unverifiedYears: calculation.data?.unverified_years,
      }),
    [
      periodsWithResults,
      year,
      campaign,
      balance,
      request?.status,
      otherActivePeriods,
      excludeSelfReserveDays,
      calculation.data?.unverified_years,
    ],
  );

  const conflicts = usePeriodConflicts({
    employeeId,
    periods: periodsWithResults,
    excludeRequestId: savedApiRequestId,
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

  const isSaving = createDraftMutation.isPending || updateDraftMutation.isPending;
  const isDeleting = deleteDraftMutation.isPending;
  const isSubmitting = isSaving || submitMutation.isPending;
  const canDeleteDraft =
    savedApiRequestId !== null && (!request || request.status === "draft");

  const toPatchPayload = (items: readonly EmployeePeriodDraft[]): VacationPeriodPatchPayload[] =>
    items.map((period) => ({
      ...(/^\d+$/.test(period.id) ? { id: Number(period.id) } : {}),
      start_date: period.startDate,
      end_date: period.endDate,
    }));

  const saveDraftToApi = async (): Promise<VacationRequestResponse> => {
    const normalizedComment = comment.trim() || null;
    if (savedApiRequestId !== null) {
      const updated = await updateDraftMutation.mutateAsync({
        requestId: savedApiRequestId,
        payload: {
          periods: toPatchPayload(periodsWithResults),
          comment: normalizedComment,
        },
      });
      setPeriods(
        updated.periods.map((period) => ({
          id: String(period.id),
          startDate: period.start_date,
          endDate: period.end_date,
          calendarDays: period.calendar_days,
          vacationDays: period.vacation_days,
          excludedHolidays: period.excluded_holidays,
        })),
      );
      return updated;
    }
    const created = await createDraftMutation.mutateAsync({
      employee_id: employeeId,
      periods: periodsWithResults.map((period) => ({
        start_date: period.startDate,
        end_date: period.endDate,
      })),
      comment: normalizedComment,
    });
    setSavedApiRequestId(created.id);
    setPeriods(
      created.periods.map((period) => ({
        id: String(period.id),
        startDate: period.start_date,
        endDate: period.end_date,
        calendarDays: period.calendar_days,
        vacationDays: period.vacation_days,
        excludedHolidays: period.excluded_holidays,
      })),
    );
    return created;
  };

  const handleSaveDraft = async () => {
    if (!canCalculate) {
      notify({
        title: "Не удалось сохранить черновик",
        description: "Добавьте корректные непересекающиеся периоды отпуска.",
        tone: "error",
      });
      return;
    }
    try {
      const saved = await saveDraftToApi();
      onSaved?.(saved.id);
      notify({
        title: "Черновик сохранён",
        description: `Заявка №${saved.id} сохранена на сервере.`,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось сохранить черновик",
        description: isApiError(error)
          ? error.message
          : "Проверьте соединение и попробуйте снова.",
        tone: "error",
      });
    }
  };

  const handleDeleteDraft = async () => {
    if (savedApiRequestId === null) return;
    try {
      await deleteDraftMutation.mutateAsync(savedApiRequestId);
      setSavedApiRequestId(null);
      onDeleted?.();
      notify({
        title: "Черновик удалён",
        description: "Черновик заявки удалён.",
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось удалить черновик",
        description: isApiError(error)
          ? error.message
          : "Проверьте соединение и попробуйте снова.",
        tone: "error",
      });
    }
  };

  const handleConfirmSubmit = async () => {
    try {
      const saved = await saveDraftToApi();
      const submitted = await submitMutation.mutateAsync({
        requestId: saved.id,
        payload: { comment: comment.trim() || null },
      });
      setSubmitOpen(false);
      onSaved?.(submitted.id);
      notify({
        title: isRevision ? "Заявка отправлена повторно" : "Заявка отправлена руководителю",
        description: `Заявка №${submitted.id} переведена в статус «На согласовании».`,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось отправить заявку",
        description: isApiError(error)
          ? error.message
          : "Проверьте соединение и попробуйте снова.",
        tone: "error",
      });
    }
  };

  const handleReply = async () => {
    const targetRequestId = savedApiRequestId ?? request?.id ?? null;
    if (targetRequestId === null) return;
    const text = replyText.trim();
    if (!text) return;
    try {
      await createMessageMutation.mutateAsync({
        requestId: targetRequestId,
        payload: { text, kind: "comment" },
      });
      setReplyText("");
      notify({
        title: "Комментарий отправлен",
        description: "Комментарий сохранён в ленте заявки.",
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось отправить комментарий",
        description: isApiError(error)
          ? error.message
          : "Проверьте соединение и попробуйте снова.",
        tone: "error",
      });
    }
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
        maxPeriods={campaign?.max_periods ?? null}
        otherPeriodsCount={otherActivePeriods?.length ?? 0}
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
            <Button
              variant="secondary"
              onClick={handleSaveDraft}
              disabled={isSaving || isDeleting || isSubmitting || !canCalculate}
              title={
                !canCalculate
                  ? "Добавьте хотя бы один период и укажите корректные даты начала и окончания"
                  : undefined
              }
            >
              <Save aria-hidden size={15} strokeWidth={1.7} />
              Сохранить черновик
            </Button>
            {!canCalculate ? (
              <span className="text-[10.5px] leading-[13px] text-danger">
                {periods.length === 0
                  ? "Добавьте хотя бы один период."
                  : "Чтобы сохранить, укажите даты начала и окончания для всех периодов."}
              </span>
            ) : null}
            {canDeleteDraft ? (
              <Button variant="secondary" onClick={handleDeleteDraft} disabled={isDeleting || isSubmitting}>
                <Trash2 aria-hidden size={15} strokeWidth={1.7} />
                Удалить черновик
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col items-end gap-1">
            <Button
              onClick={() => setSubmitOpen(true)}
              disabled={submitBlocked || isSubmitting}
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
              maxLength={800}
              value={replyText}
              onChange={(event) => setReplyText(event.target.value)}
              placeholder="Например, уточнение по выбранным датам"
              className="w-full resize-y rounded-[8px] border border-line bg-surface px-3 py-2 text-[11.5px] leading-[16px] text-ink placeholder:text-faint focus:border-accent focus:outline-none"
            />
          </label>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] leading-[14px] text-faint">
              Сообщение сохраняется на сервере в ленте заявки (до 800 символов).
            </span>
            <Button
              variant="secondary"
              onClick={() => {
                void handleReply();
              }}
              disabled={replyText.trim().length === 0 || createMessageMutation.isPending}
            >
              {createMessageMutation.isPending ? "Отправка..." : "Отправить комментарий"}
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
        isSubmitting={isSubmitting}
        onClose={() => setSubmitOpen(false)}
        onConfirm={handleConfirmSubmit}
      />
    </div>
  );
}

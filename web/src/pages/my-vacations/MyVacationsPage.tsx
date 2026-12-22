import { CalendarDays, ClipboardList, Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  CAMPAIGN_STATUS_META,
  useAllCampaignsQuery,
} from "@/entities/campaign";
import { useCalendarQuery } from "@/entities/calendar";
import { useResponsibleManagersQuery } from "@/entities/employee";
import { useVacationBalanceQuery } from "@/entities/vacation-balance";
import {
  useAllVacationRequestsQuery,
  useCancelVacationRequestMutation,
} from "@/entities/vacation-request";
import {
  buildRequestHistoryEvents,
  HISTORY_SOURCE_LABELS,
} from "@/features/audit-history";
import {
  EMPLOYEE_STATUS_META,
  EMPLOYEE_WITHDRAW_CONTRACT_NOTE,
  formatEmployeePeriodLabel,
  isEditableEmployeeStatus,
  isWithdrawableEmployeeStatus,
  localTodayIso,
  MyVacationDraftEditor,
  resolveEmployeeRequests,
  useEmployeeStore,
  withdrawEmployeeRequest,
  type EmployeeRequestView,
} from "@/features/employee-vacations";
import { formatWorkflowTime, useMockWorkflow } from "@/features/manager-workflow";
import { isApiError } from "@/shared/api/errors";
import type { CampaignResponse, ResponsibleManagersResponse } from "@/shared/api/types";
import { formatDateRu } from "@/shared/lib/date";
import { formatNumber } from "@/shared/lib/format";
import {
  Button,
  Card,
  ConfirmModal,
  EmptyState,
  Skeleton,
  StatusChip,
} from "@/shared/ui";

function getManagerName(
  campaign: CampaignResponse | null,
  responsibleManagers: ResponsibleManagersResponse | undefined,
): string | null {
  const resolvedNames = (responsibleManagers?.items ?? [])
    .map((item) => item.display_name.trim())
    .filter((name) => name.length > 0);
  if (resolvedNames.length > 0) {
    return resolvedNames.join(", ");
  }
  if (!campaign) return null;
  const withManager = campaign as CampaignResponse & {
    manager_name?: string | null;
    manager_display_name?: string | null;
  };
  return (
    withManager.manager_name ??
    withManager.manager_display_name ??
    campaign.responsible_display_name ??
    null
  );
}

function ReadOnlyRequestCard({
  request,
  onWithdraw,
  onCreateNew,
  isWithdrawing,
  canCreateNew,
}: {
  request: EmployeeRequestView;
  onWithdraw: () => void;
  onCreateNew: () => void;
  isWithdrawing: boolean;
  canCreateNew: boolean;
}) {
  const meta = EMPLOYEE_STATUS_META[request.status];
  const vacationDays = request.periods.reduce(
    (sum, period) => sum + (period.vacationDays ?? 0),
    0,
  );
  return (
    <Card
      title={`Заявка №${request.id}`}
      subtitle={`${request.employeeName} · ${request.year} год`}
      actions={
        <div className="flex items-center gap-2">
          {request.source === "local" ? (
            <StatusChip size="compact" tone="outline">
              Демо
            </StatusChip>
          ) : null}
          <StatusChip tone={meta.tone}>{meta.label}</StatusChip>
        </div>
      }
      bodyClassName="flex flex-col gap-3 py-4"
    >
      <ul className="space-y-1.5" aria-label="Периоды заявки">
        {request.periods.map((period) => (
          <li
            key={period.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11.5px] leading-[15px]"
          >
            <span className="font-semibold text-ink">
              {formatEmployeePeriodLabel(period)}
            </span>
            <span className="text-muted">
              {period.calendarDays ?? 0} календ. · {period.vacationDays ?? 0} списыв.
              {(period.excludedHolidays ?? 0) > 0
                ? ` · праздников: ${period.excludedHolidays}`
                : ""}
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-4 text-[11px] leading-[14px] text-muted">
        <span>
          Списываемых дней: <strong className="font-semibold text-ink">{vacationDays}</strong>
        </span>
        {request.submittedAt ? (
          <span>Отправлено: {formatWorkflowTime(request.submittedAt)}</span>
        ) : null}
        {request.reviewerName ? <span>Проверил: {request.reviewerName}</span> : null}
      </div>

      {request.comment ? (
        <p className="rounded-[8px] border border-line-soft px-3 py-2 text-[11px] leading-[15px] text-ink-soft">
          Комментарий сотрудника: {request.comment}
        </p>
      ) : null}

      {request.decisionComment ? (
        <p className="rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2 text-[11px] leading-[15px] text-ink-soft">
          Комментарий руководителя: {request.decisionComment}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {isWithdrawableEmployeeStatus(request.status) ? (
          <Button variant="secondary" onClick={onWithdraw} disabled={isWithdrawing}>
            {isWithdrawing ? "Отзыв..." : "Отозвать"}
          </Button>
        ) : null}
        {canCreateNew ? (
          <Button variant="secondary" onClick={onCreateNew}>
            <Plus aria-hidden size={14} strokeWidth={1.7} />
            Создать новую заявку
          </Button>
        ) : null}
        {request.status === "approved" ? (
          <span className="text-[10.5px] leading-[13px] text-muted">
            Период включён в утверждённый график отпусков.
          </span>
        ) : null}
        {request.source === "local" ? (
          <span className="text-[10.5px] leading-[13px] text-faint">
            Демо-данные: заявка хранится локально до backend-контракта #99.
          </span>
        ) : null}
      </div>
    </Card>
  );
}

/**
 * C2–C4 · «Мои отпуска» сотрудника (`/my-vacations`).
 * Редактор периодов с калькулятором, черновик, отправка, отзыв и доработка.
 */
export function MyVacationsPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const { selectedYear, availableYears, setSelectedYear } = useSelectedYear();
  const workflow = useMockWorkflow();

  const employeeId = user?.employeeId ?? null;
  const employeeName = user?.name ?? "Сотрудник";

  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null);
  const [newDraftOpen, setNewDraftOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const cancelMutation = useCancelVacationRequestMutation();

  const campaignsQuery = useAllCampaignsQuery();
  const campaigns = useMemo(
    () => campaignsQuery.data?.items ?? [],
    [campaignsQuery.data?.items],
  );
  const yearCampaign = campaigns.find((campaign) => campaign.year === selectedYear) ?? null;

  const balanceQuery = useVacationBalanceQuery(employeeId ?? undefined, {
    enabled: employeeId !== null,
  });
  const responsibleManagersQuery = useResponsibleManagersQuery(employeeId ?? undefined, {
    enabled: employeeId !== null,
  });
  const requestsQuery = useAllVacationRequestsQuery(
    {
      employee_id: employeeId ?? undefined,
      planning_year: selectedYear,
    },
    { enabled: employeeId !== null },
  );
  const calendarQuery = useCalendarQuery({ year: selectedYear }, { enabled: Boolean(selectedYear) });

  const employeeStore = useEmployeeStore();
  const localStoreRequests = useMemo(
    () =>
      employeeStore.requests.filter(
        (request) => request.employeeId === employeeId && request.year === selectedYear,
      ),
    [employeeStore.requests, employeeId, selectedYear],
  );
  const allRequests = useMemo(() => {
    if (employeeId === null) return [];
    return resolveEmployeeRequests({
      apiRequests: requestsQuery.data?.items ?? [],
      localRequests: localStoreRequests,
      employeeId,
      year: selectedYear,
      workflow,
    });
  }, [
    employeeId,
    requestsQuery.data?.items,
    localStoreRequests,
    selectedYear,
    workflow,
  ]);

  const activeRequest =
    allRequests.find((request) => request.id === selectedRequestId) ??
    allRequests[0] ??
    null;

  const showReadOnly =
    activeRequest !== null && !isEditableEmployeeStatus(activeRequest.status);
  const showEditorForExisting =
    activeRequest !== null && isEditableEmployeeStatus(activeRequest.status);
  const showNewEditor = newDraftOpen && !showEditorForExisting;

  const calendarDays = useMemo(
    () => calendarQuery.data?.days ?? [],
    [calendarQuery.data?.days],
  );
  const calendarLoaded = Boolean(
    calendarQuery.data?.years.some((year) => year.year === selectedYear),
  );

  const managerName = getManagerName(yearCampaign, responsibleManagersQuery.data);

  const historyEvents = useMemo(() => {
    if (!activeRequest) return [];
    return buildRequestHistoryEvents({
      requestId: activeRequest.id,
      request: activeRequest.originalApiRequest,
      employeeName: activeRequest.employeeName,
      mockEvents: workflow.auditEvents,
    });
  }, [activeRequest, workflow.auditEvents]);

  const yearOptions = useMemo(
    () =>
      Array.from(
        new Set([selectedYear, ...availableYears, ...campaigns.map((campaign) => campaign.year)]),
      ).sort((left, right) => right - left),
    [selectedYear, availableYears, campaigns],
  );

  const todayIso = localTodayIso();
  const campaignAllowsNew =
    yearCampaign?.status === "active" &&
    (!yearCampaign.intake_start_date || todayIso >= yearCampaign.intake_start_date) &&
    (!yearCampaign.intake_end_date || todayIso <= yearCampaign.intake_end_date);

  const otherActivePeriods = useMemo(
    () =>
      allRequests
        .filter(
          (req) =>
            req.id !== activeRequest?.id &&
            (req.status === "pending" || req.status === "revision" || req.status === "approved"),
        )
        .flatMap((req) =>
          req.periods.map((period) => ({ vacation_days: period.vacationDays ?? 0 })),
        ),
    [allRequests, activeRequest?.id],
  );

  if (user && employeeId === null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <header className="shrink-0">
          <h1 className="text-h1 font-bold text-ink">Мои отпуска</h1>
          <p className="mt-2 text-body text-muted">
            Пожелания по отпуску и статус заявки
          </p>
        </header>
        <Card className="mt-4 min-h-0 flex-1">
          <EmptyState
            title="Учётная запись не привязана к сотруднику"
            description="Обратитесь к администратору, чтобы привязать учётную запись к карточке сотрудника."
          />
        </Card>
      </div>
    );
  }

  const handleConfirmWithdraw = async () => {
    if (!activeRequest) return;
    try {
      if (activeRequest.source === "api") {
        await cancelMutation.mutateAsync({
          requestId: activeRequest.id,
          payload: { comment: "Отзыв заявки сотрудником" },
        });
      } else {
        withdrawEmployeeRequest(activeRequest.id);
      }
      setWithdrawOpen(false);
      notify({
        title: "Заявка отозвана",
        description: EMPLOYEE_WITHDRAW_CONTRACT_NOTE,
        tone: "success",
      });
    } catch (error) {
      notify({
        title: "Не удалось отозвать заявку",
        description: isApiError(error)
          ? error.message
          : "Проверьте соединение и попробуйте снова.",
        tone: "error",
      });
    }
  };

  const requestsLoading = employeeId !== null && requestsQuery.isPending;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Мои отпуска</h1>
          <p className="mt-2 text-body text-muted">
            Пожелания по отпуску, черновик заявки и статус согласования
          </p>
        </div>
        <label className="flex shrink-0 flex-col gap-1.5">
          <span className="text-[10px] leading-[12px] font-bold tracking-[0.06em] text-faint uppercase">
            Год кампании
          </span>
          <select
            aria-label="Год кампании"
            value={selectedYear}
            onChange={(event) => {
              setSelectedYear(Number(event.target.value));
              setSelectedRequestId(null);
              setNewDraftOpen(false);
            }}
            className="h-10 w-[120px] rounded-control border border-line bg-surface px-3 text-[12px] text-ink focus:border-accent focus:outline-none"
          >
            {yearOptions.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
      </header>

      <section className="mt-4 grid shrink-0 gap-3 md:grid-cols-3" aria-label="Кампания и баланс">
        <Card
          title={yearCampaign ? `Кампания ${yearCampaign.year}` : "Кампания планирования"}
          subtitle={
            yearCampaign
              ? `Приём пожеланий: ${formatDateRu(yearCampaign.intake_start_date)} – ${formatDateRu(yearCampaign.intake_end_date)}`
              : "Кампания на выбранный год не найдена"
          }
          actions={
            yearCampaign ? (
              <StatusChip tone={CAMPAIGN_STATUS_META[yearCampaign.status].tone}>
                {CAMPAIGN_STATUS_META[yearCampaign.status].label}
              </StatusChip>
            ) : null
          }
          bodyClassName="py-3"
        >
          {yearCampaign ? (
            <p className="text-[11px] leading-[15px] text-muted">
              Минимальная непрерывная часть:{" "}
              <strong className="font-semibold text-ink">
                {yearCampaign.min_continuous_days} дн.
              </strong>{" "}
              · Максимум периодов:{" "}
              <strong className="font-semibold text-ink">{yearCampaign.max_periods}</strong>
              {yearCampaign.responsible_display_name
                ? ` · Ответственный: ${yearCampaign.responsible_display_name}`
                : ""}
            </p>
          ) : (
            <p className="text-[11px] leading-[15px] text-muted">
              Правила кампании и дедлайн недоступны. Проверьте год или обратитесь к администратору.
            </p>
          )}
        </Card>

        <Card title="Отпускной баланс" bodyClassName="py-3">
          {balanceQuery.isPending ? (
            <Skeleton className="h-10 w-full" />
          ) : balanceQuery.data ? (
            <div className="grid grid-cols-2 gap-2 text-[11px] leading-[14px]">
              <div>
                <span className="block text-[10px] text-faint">Доступный остаток</span>
                <strong className="text-[14px] font-semibold text-ink">
                  {formatNumber(balanceQuery.data.available_balance)} дн.
                </strong>
              </div>
              <div>
                <span className="block text-[10px] text-faint">Норма</span>
                <strong className="text-[14px] font-semibold text-ink">
                  {balanceQuery.data.annual_vacation_days} дн.
                </strong>
              </div>
              <div>
                <span className="block text-[10px] text-faint">Зарезервировано</span>
                <strong className="font-semibold text-ink">
                  {formatNumber(balanceQuery.data.reserved_days)} дн.
                </strong>
              </div>
              <div>
                <span className="block text-[10px] text-faint">Использовано</span>
                <strong className="font-semibold text-ink">
                  {formatNumber(balanceQuery.data.used_days)} дн.
                </strong>
              </div>
            </div>
          ) : (
            <p className="text-[11px] leading-[15px] text-muted">
              Не удалось загрузить баланс отпуска.
            </p>
          )}
        </Card>

        <Card title="Правила и подсказки" bodyClassName="py-3">
          <p className="text-[11px] leading-[15px] text-muted">
            Добавьте один или несколько периодов, проверьте расчёт и отправьте заявку
            руководителю до дедлайна. Черновик можно сохранить и вернуться к нему позже.
          </p>
          <p className="mt-1.5 text-[10.5px] leading-[13px] text-faint">
            Черновик, отправка и доработка работают в демо-режиме до реализации backend-контракта #99.
          </p>
        </Card>
      </section>

      <section className="mt-4 flex flex-col gap-4">
        {requestsLoading ? (
          <Card title="Мои заявки" bodyClassName="py-4">
            <div className="flex flex-col gap-2" aria-label="Загрузка заявок">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          </Card>
        ) : allRequests.length > 0 ? (
          <Card
            title="Мои заявки"
            subtitle={`Заявки на отпуск за ${selectedYear} год`}
            count={allRequests.length}
            bodyClassName="py-3"
          >
            <ul className="space-y-1.5" aria-label="Список моих заявок">
              {allRequests.map((request) => {
                const meta = EMPLOYEE_STATUS_META[request.status];
                const isActive = activeRequest?.id === request.id;
                return (
                  <li key={`${request.source}-${request.id}`}>
                    <button
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setSelectedRequestId(request.id);
                        setNewDraftOpen(false);
                      }}
                      className={`flex w-full flex-wrap items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-left text-[11.5px] leading-[15px] ${
                        isActive
                          ? "border-accent bg-accent-soft/40"
                          : "border-line-soft bg-surface hover:border-line"
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block font-semibold text-ink">
                          {request.periods.map(formatEmployeePeriodLabel).join("; ") ||
                            "Периоды не указаны"}
                        </span>
                        <span className="block text-[10.5px] text-muted">
                          Заявка №{request.id}
                          {request.source === "local" ? " · демо" : ""}
                        </span>
                      </span>
                      <StatusChip size="compact" tone={meta.tone}>
                        {meta.label}
                      </StatusChip>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
        ) : null}

        {showEditorForExisting && activeRequest ? (
          <MyVacationDraftEditor
            key={`existing-${activeRequest.id}-${activeRequest.source}`}
            employeeId={employeeId as number}
            employeeName={activeRequest.employeeName || employeeName}
            year={selectedYear}
            campaign={
              yearCampaign
                ? {
                    year: yearCampaign.year,
                    status: yearCampaign.status,
                    intake_start_date: yearCampaign.intake_start_date,
                    intake_end_date: yearCampaign.intake_end_date,
                    approval_end_date: yearCampaign.approval_end_date,
                    min_continuous_days: yearCampaign.min_continuous_days,
                    max_periods: yearCampaign.max_periods,
                  }
                : null
            }
            balance={balanceQuery.data ?? null}
            calendarDays={calendarDays}
            calendarLoaded={calendarLoaded}
            managerName={managerName}
            request={activeRequest}
            otherActivePeriods={otherActivePeriods}
            onSaved={(savedId) => {
              if (savedId !== undefined) setSelectedRequestId(savedId);
              setNewDraftOpen(false);
            }}
            onDeleted={() => {
              setSelectedRequestId(null);
              setNewDraftOpen(false);
            }}
          />
        ) : null}

        {showReadOnly && activeRequest ? (
          <ReadOnlyRequestCard
            request={activeRequest}
            isWithdrawing={cancelMutation.isPending}
            canCreateNew={campaignAllowsNew}
            onWithdraw={() => setWithdrawOpen(true)}
            onCreateNew={() => setNewDraftOpen(true)}
          />
        ) : null}

        {!activeRequest && !newDraftOpen && !requestsLoading ? (
          <Card title="Заявка на отпуск" bodyClassName="py-5">
            <EmptyState
              icon={<ClipboardList size={30} strokeWidth={1.5} />}
              title={`Заявка на ${selectedYear} год не создана`}
              description="Добавьте периоды отпуска, сохраните черновик или отправьте заявку руководителю."
              action={
                <Button
                  onClick={() => setNewDraftOpen(true)}
                  disabled={!yearCampaign && campaignsQuery.isSuccess}
                >
                  <Plus aria-hidden size={15} strokeWidth={1.7} />
                  Добавить период
                </Button>
              }
            />
          </Card>
        ) : null}

        {showNewEditor ? (
          <MyVacationDraftEditor
            key={`new-${selectedYear}`}
            employeeId={employeeId as number}
            employeeName={employeeName}
            year={selectedYear}
            campaign={
              yearCampaign
                ? {
                    year: yearCampaign.year,
                    status: yearCampaign.status,
                    intake_start_date: yearCampaign.intake_start_date,
                    intake_end_date: yearCampaign.intake_end_date,
                    approval_end_date: yearCampaign.approval_end_date,
                    min_continuous_days: yearCampaign.min_continuous_days,
                    max_periods: yearCampaign.max_periods,
                  }
                : null
            }
            balance={balanceQuery.data ?? null}
            calendarDays={calendarDays}
            calendarLoaded={calendarLoaded}
            managerName={managerName}
            request={null}
            otherActivePeriods={otherActivePeriods}
            onCancelNew={() => setNewDraftOpen(false)}
            onSaved={(savedId) => {
              if (savedId !== undefined) setSelectedRequestId(savedId);
              setNewDraftOpen(false);
            }}
          />
        ) : null}

        {activeRequest ? (
          <Card
            title="История заявки"
            subtitle={`Статус и изменения по заявке №${activeRequest.id}`}
            bodyClassName="py-4"
          >
            {historyEvents.length === 0 ? (
              <EmptyState
                icon={<CalendarDays size={26} strokeWidth={1.5} />}
                title="История пока пуста"
                description="После отправки заявки здесь появятся статусы, комментарии и решения руководителя."
              />
            ) : (
              <ol aria-label="История заявки" className="space-y-2">
                {historyEvents.map((event) => (
                  <li
                    key={event.id}
                    className="rounded-[8px] border border-line-soft bg-surface-soft px-3 py-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-[11.5px] leading-[15px] font-semibold text-ink">
                        {event.title}
                      </p>
                      <span className="text-[10px] leading-[12px] text-faint">
                        {formatWorkflowTime(event.createdAt)}
                      </span>
                    </div>
                    {event.description ? (
                      <p className="mt-1 text-[11px] leading-[15px] whitespace-pre-wrap text-ink-soft">
                        {event.description}
                      </p>
                    ) : null}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] leading-[12px] text-muted">
                      <span>Автор: {event.authorName}</span>
                      <StatusChip size="compact" tone={event.source === "api" ? "dark" : "accentSoft"}>
                        {HISTORY_SOURCE_LABELS[event.source]}
                      </StatusChip>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        ) : null}
      </section>

      <ConfirmModal
        open={withdrawOpen}
        title="Отозвать заявку?"
        description="Заявка вернётся в редактирование; руководитель увидит, что она отозвана сотрудником."
        confirmLabel="Отозвать"
        isLoading={cancelMutation.isPending}
        onConfirm={handleConfirmWithdraw}
        onCancel={() => {
          if (!cancelMutation.isPending) setWithdrawOpen(false);
        }}
      />
    </div>
  );
}

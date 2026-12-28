import { ClipboardCheck } from "lucide-react";
import { useContext, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { AuthContext } from "@/app/providers/auth-context";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  APPROVAL_STATUS_FILTER_OPTIONS,
  ApprovalConfirmModal,
  ApprovalDetailCard,
  ApprovalListCard,
  ApprovalResultModal,
  buildApprovalItems,
  filterApprovalItems,
  formatRequestPeriodsSummary,
  getApprovableItems,
  isForceableCollisionError,
  type ApprovalRequestItem,
  type ApprovalRunReport,
  type ApprovalStatusFilter,
} from "@/features/approval";
import {
  createReturnTargetFromPeriod,
  createRevisionPeriod,
  ReturnForRevisionModal,
  type ReturnForRevisionMode,
  type ReturnForRevisionResult,
  type ReturnForRevisionTarget,
} from "@/features/return-for-revision";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useAllEmployeesQuery } from "@/entities/employee";
import { useControlGroupGanttQueries } from "@/entities/gantt";
import {
  useAllVacationRequestsQuery,
  useApproveVacationRequestMutation,
} from "@/entities/vacation-request";
import { isApiError } from "@/shared/api/errors";
import { isInteger, isOneOf, isString, useSessionState } from "@/shared/lib/useSessionState";
import { Card, EmptyState, Skeleton } from "@/shared/ui";

const FORCE_COMMENT = "Согласовано с подтверждённой коллизией взаимозаменяемости";
const isApprovalGroupFilter = (value: unknown): value is number | "all" =>
  value === "all" || isInteger(value);

const isApprovalStatusFilter = isOneOf<ApprovalStatusFilter>(
  "all",
  ...APPROVAL_STATUS_FILTER_OPTIONS.map((option) => option.value),
);

/**
 * R4 · «На согласовании» (`/admin/approvals`).
 * Список заявок с фильтрами по группе, сотруднику и статусу, карточка заявки,
 * массовое согласование через существующий API и обработка 409 по коллизиям.
 */
export function ApprovalsPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { selectedYear } = useSelectedYear();
  const approveMutation = useApproveVacationRequestMutation();

  const [groupFilter, setGroupFilter] = useSessionState<number | "all">(
    "vp:approvals:group",
    "all",
    isApprovalGroupFilter,
  );
  const [employeeSearch, setEmployeeSearch] = useSessionState(
    "vp:approvals:employee",
    "",
    isString,
  );
  const [statusFilter, setStatusFilter] = useSessionState<ApprovalStatusFilter>(
    "vp:approvals:status",
    "pending",
    isApprovalStatusFilter,
  );
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [activeRequestId, setActiveRequestId] = useState<number | null>(null);
  const [confirmIds, setConfirmIds] = useState<number[] | null>(null);
  const [report, setReport] = useState<ApprovalRunReport | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [revisionRequest, setRevisionRequest] = useState<{
    mode: ReturnForRevisionMode;
    target: ReturnForRevisionTarget;
  } | null>(null);

  const auth = useContext(AuthContext);
  const canCancelApproved = auth?.user?.systemRole === "admin";

  const employeesQuery = useAllEmployeesQuery({ status: "active" });
  const groupsQuery = useAllControlGroupsQuery({ status: "active" });
  const requestsQuery = useAllVacationRequestsQuery({
    date_from: `${selectedYear}-01-01`,
    date_to: `${selectedYear}-12-31`,
  });

  const employees = useMemo(
    () => employeesQuery.data?.items ?? [],
    [employeesQuery.data?.items],
  );
  const groups = useMemo(() => groupsQuery.data?.items ?? [], [groupsQuery.data?.items]);
  const requests = useMemo(() => requestsQuery.data?.items ?? [], [requestsQuery.data?.items]);
  const groupIds = useMemo(() => groups.map((group) => group.id), [groups]);
  const ganttsQuery = useControlGroupGanttQueries(
    groupIds,
    { year: selectedYear },
    { enabled: !groupsQuery.isPending && groupIds.length > 0 },
  );

  const items = useMemo(
    () => buildApprovalItems(requests, employees, ganttsQuery.data),
    [requests, employees, ganttsQuery.data],
  );

  const filteredItems = useMemo(
    () =>
      filterApprovalItems(items, {
        groupId: groupFilter,
        status: statusFilter,
        employeeSearch,
      }),
    [items, groupFilter, statusFilter, employeeSearch],
  );

  const visiblePendingIds = useMemo(
    () => getApprovableItems(filteredItems).map((item) => item.request.id),
    [filteredItems],
  );

  const activeItem =
    filteredItems.find((item) => item.request.id === activeRequestId) ??
    filteredItems[0] ??
    null;

  const confirmItems = useMemo(() => {
    if (!confirmIds) return [];
    const idSet = new Set(confirmIds);
    return getApprovableItems(items).filter((item) => idSet.has(item.request.id));
  }, [confirmIds, items]);

  const isLoading =
    employeesQuery.isPending ||
    groupsQuery.isPending ||
    requestsQuery.isPending ||
    (groupIds.length > 0 && ganttsQuery.isPending);
  const isError =
    employeesQuery.isError || groupsQuery.isError || requestsQuery.isError || ganttsQuery.isError;
  const firstError =
    employeesQuery.error ?? groupsQuery.error ?? requestsQuery.error ?? ganttsQuery.error;
  const errorMessage = isApiError(firstError) ? firstError.message : undefined;

  const retryAll = () => {
    void employeesQuery.refetch();
    void groupsQuery.refetch();
    void requestsQuery.refetch();
    if (groupIds.length > 0) {
      void ganttsQuery.refetch();
    }
  };

  const toggleSelect = (requestId: number) => {
    setSelectedIds((current) =>
      current.includes(requestId)
        ? current.filter((id) => id !== requestId)
        : [...current, requestId],
    );
  };

  const toggleSelectAll = () => {
    setSelectedIds((current) => {
      const currentSet = new Set(current);
      const allSelected =
        visiblePendingIds.length > 0 &&
        visiblePendingIds.every((requestId) => currentSet.has(requestId));
      if (allSelected) {
        return current.filter((id) => !visiblePendingIds.includes(id));
      }
      for (const requestId of visiblePendingIds) {
        currentSet.add(requestId);
      }
      return Array.from(currentSet);
    });
  };

  const openSelectedConfirm = () => {
    const selectedSet = new Set(selectedIds);
    const targets = getApprovableItems(items)
      .filter((item) => selectedSet.has(item.request.id))
      .map((item) => item.request.id);
    if (targets.length > 0) {
      setConfirmIds(targets);
    }
  };

  const openReturnForRevision = (item: ApprovalRequestItem) => {
    const { request } = item;
    const employeeName = item.employee?.full_name ?? request.employee_full_name;
    const firstPeriod = request.periods[0];
    setRevisionRequest({
      mode: "revision",
      target: createReturnTargetFromPeriod({
        requestId: request.id,
        groupId: item.groups[0]?.id ?? null,
        groupName: item.groups[0]?.name ?? null,
        employeeId: request.employee_id,
        employeeName,
        startDate: firstPeriod?.start_date ?? "",
        endDate: firstPeriod?.end_date ?? "",
        periods: request.periods.map((period) =>
          createRevisionPeriod(period.id, period.start_date, period.end_date),
        ),
        status: item.effectiveStatus,
        source: "approval",
      }),
    });
  };

  const openCancelApproval = (item: ApprovalRequestItem) => {
    const { request } = item;
    const employeeName = item.employee?.full_name ?? request.employee_full_name;
    const firstPeriod = request.periods[0];
    setRevisionRequest({
      mode: "cancel-approval",
      target: createReturnTargetFromPeriod({
        requestId: request.id,
        groupId: item.groups[0]?.id ?? null,
        groupName: item.groups[0]?.name ?? null,
        employeeId: request.employee_id,
        employeeName,
        startDate: firstPeriod?.start_date ?? "",
        endDate: firstPeriod?.end_date ?? "",
        periods: request.periods.map((period) =>
          createRevisionPeriod(period.id, period.start_date, period.end_date),
        ),
        status: item.effectiveStatus,
        source: "approval",
      }),
    });
  };

  const handleRevisionSubmitted = (result: ReturnForRevisionResult) => {
    setSelectedIds((current) => current.filter((id) => id !== result.requestId));
    if (result.mode === "cancel-approval") {
      notify({
        title: "Согласование отменено",
        description: `${result.employeeName}: заявка возвращена на доработку. ${result.notificationMessage}`,
        tone: "info",
      });
      return;
    }
    notify({
      title: "Заявка возвращена на доработку",
      description: `${result.employeeName}: ${result.periodLabel}. Причина: ${result.reasonLabel}. ${result.notificationMessage}`,
      tone: "success",
    });
  };

  const handleConfirmApprove = async () => {
    const targets = confirmItems;
    if (targets.length === 0) return;
    setIsRunning(true);
    const nextReport: ApprovalRunReport = { approved: [], failed: [] };

    for (const item of targets) {
      const { request } = item;
      const employeeName = item.employee?.full_name ?? request.employee_full_name;
      const periodLabel = formatRequestPeriodsSummary(request);
      try {
        await approveMutation.mutateAsync({ requestId: request.id });
        nextReport.approved.push({ requestId: request.id, employeeName, periodLabel });
      } catch (error) {
        nextReport.failed.push({
          requestId: request.id,
          employeeName,
          periodLabel,
          message: isApiError(error)
            ? error.message
            : "Не удалось согласовать заявку. Проверьте соединение и попробуйте снова.",
          canForce: isForceableCollisionError(error),
        });
      }
    }

    setReport(nextReport);
    setConfirmIds(null);
    setResultOpen(true);
    setSelectedIds((current) =>
      current.filter((id) => !nextReport.approved.some((entry) => entry.requestId === id)),
    );
    setIsRunning(false);
    notify({
      title:
        nextReport.failed.length === 0
          ? "Заявки согласованы"
          : "Согласование завершено с замечаниями",
      description: `Согласовано: ${nextReport.approved.length}, не удалось: ${nextReport.failed.length}. Уведомления сотрудникам о решении отправлены в ленту уведомлений.`,
      tone: nextReport.failed.length === 0 ? "success" : "info",
    });
  };

  const handleForceApprove = async () => {
    if (!report) return;
    const forceable = report.failed.filter((failure) => failure.canForce);
    if (forceable.length === 0) return;
    setIsRunning(true);
    const nextReport: ApprovalRunReport = {
      approved: [...report.approved],
      failed: report.failed.filter((failure) => !failure.canForce),
    };

    for (const failure of forceable) {
      try {
        await approveMutation.mutateAsync({
          requestId: failure.requestId,
          payload: { force: true, comment: FORCE_COMMENT },
        });
        nextReport.approved.push({
          requestId: failure.requestId,
          employeeName: failure.employeeName,
          periodLabel: failure.periodLabel,
        });
      } catch (error) {
        nextReport.failed.push({
          ...failure,
          canForce: false,
          message: isApiError(error)
            ? error.message
            : "Не удалось согласовать заявку. Проверьте соединение и попробуйте снова.",
        });
      }
    }

    setReport(nextReport);
    setIsRunning(false);
    notify({
      title:
        nextReport.failed.length === 0
          ? "Заявки согласованы с обоснованием"
          : "Согласование завершено с замечаниями",
      description: `Согласовано: ${nextReport.approved.length}, не удалось: ${nextReport.failed.length}.`,
      tone: nextReport.failed.length === 0 ? "success" : "info",
    });
  };

  const pendingCount = items.filter((item) => item.effectiveStatus === "pending").length;
  const hasActiveFilters =
    groupFilter !== "all" || statusFilter !== "pending" || employeeSearch.trim().length > 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">На согласовании</h1>
          <p className="mt-2 text-body text-muted">
            Заявки на отпуск за {selectedYear} год · на проверке: {pendingCount}
          </p>
        </div>
      </header>

      <div className="mt-4 grid min-h-0 flex-1 gap-4 overflow-hidden xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <ApprovalListCard
          items={filteredItems}
          totalCount={items.length}
          groups={groups.map((group) => ({ id: group.id, name: group.name }))}
          groupFilter={groupFilter}
          onGroupFilterChange={setGroupFilter}
          employeeSearch={employeeSearch}
          onEmployeeSearchChange={setEmployeeSearch}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleSelectAll={toggleSelectAll}
          visiblePendingIds={visiblePendingIds}
          activeRequestId={activeItem?.request.id ?? null}
          onActivate={setActiveRequestId}
          onApproveSelected={openSelectedConfirm}
          isApproving={isRunning}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          onRetry={retryAll}
          hasActiveFilters={hasActiveFilters}
        />

        {isLoading && !activeItem ? (
          <Card title="Карточка заявки" className="min-h-0 min-w-0" bodyClassName="pt-3 pb-4">
            <div className="flex flex-col gap-3" aria-label="Загрузка карточки заявки">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-16 w-full" />
              ))}
            </div>
          </Card>
        ) : activeItem ? (
          <ApprovalDetailCard
            item={activeItem}
            isApproving={isRunning}
            canCancelApproved={canCancelApproved}
            onApprove={() => setConfirmIds([activeItem.request.id])}
            onOpenGantt={() => navigate("/admin/graphics")}
            onOpenHistory={() => navigate(`/admin/history?request_id=${activeItem.request.id}`)}
            onReturnForRevision={() => openReturnForRevision(activeItem)}
            onCancelApproval={() => openCancelApproval(activeItem)}
          />
        ) : (
          <Card title="Карточка заявки" className="min-h-0 min-w-0" bodyClassName="pt-3 pb-4">
            <EmptyState
              icon={<ClipboardCheck size={30} strokeWidth={1.5} />}
              title="Заявка не выбрана"
              description="Выберите заявку в списке слева, чтобы проверить периоды, коллизии и согласовать её."
            />
          </Card>
        )}
      </div>

      <ApprovalConfirmModal
        open={confirmIds !== null}
        items={confirmItems}
        isLoading={isRunning}
        onConfirm={() => {
          void handleConfirmApprove();
        }}
        onCancel={() => {
          if (!isRunning) setConfirmIds(null);
        }}
      />

      <ApprovalResultModal
        open={resultOpen}
        report={report}
        isLoading={isRunning}
        onForceApprove={() => {
          void handleForceApprove();
        }}
        onClose={() => {
          if (!isRunning) {
            setResultOpen(false);
            setReport(null);
          }
        }}
      />

      {revisionRequest ? (
        <ReturnForRevisionModal
          key={`${revisionRequest.mode}-${revisionRequest.target.requestId}`}
          open
          target={revisionRequest.target}
          mode={revisionRequest.mode}
          authorName={auth?.user?.name}
          onClose={() => setRevisionRequest(null)}
          onSubmitted={handleRevisionSubmitted}
        />
      ) : null}
    </div>
  );
}

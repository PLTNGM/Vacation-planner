import { useContext, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { AuthContext } from "@/app/providers/auth-context";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  RequestChangeModal,
  type ChangeRequestModalMode,
  type ChangeRequestTarget,
} from "@/features/manager-workflow";
import {
  createReturnTargetFromPeriod,
  createRevisionPeriod,
  ReturnForRevisionModal,
  type ReturnForRevisionMode,
  type ReturnForRevisionResult,
  type ReturnForRevisionTarget,
} from "@/features/return-for-revision";
import {
  VacationGantt,
  type GanttRequestChangeContext,
  type GanttVacationActionContext,
} from "@/features/vacation-gantt";

function buildChangeTarget(context: GanttRequestChangeContext): ChangeRequestTarget {
  if (context.kind === "collision") {
    const { group, collision } = context;
    return {
      groupId: group.control_group_id,
      groupName: group.control_group_name,
      roleId: collision.role_id,
      roleName: collision.role_name,
      dateFrom: collision.start_date,
      dateTo: collision.end_date,
      source: "collision",
      recipients: collision.participants
        .filter((participant) => !participant.is_read_only && participant.request_id != null)
        .map((participant) => ({
          employeeId: participant.employee_id,
          fullName: participant.full_name,
          requestId: participant.request_id,
          requestStatus: participant.request_status,
          periodId: participant.period_id ?? null,
        })),
    };
  }

  const { group, member, vacation } = context;
  const primaryRole = member.roles[0];
  return {
    groupId: group.control_group_id,
    groupName: group.control_group_name,
    roleId: primaryRole?.id ?? null,
    roleName: primaryRole?.name ?? null,
    dateFrom: vacation.start_date,
    dateTo: vacation.end_date,
    source: "vacation",
    recipients: [
      {
        employeeId: member.employee_id,
        fullName: member.full_name,
        requestId: vacation.request_id,
        requestStatus: vacation.status,
        periodId: vacation.period_id ?? null,
      },
    ],
  };
}

function getTargetKey(target: ChangeRequestTarget): string {
  return [
    target.source,
    target.groupId,
    target.dateFrom,
    target.dateTo,
    ...target.recipients.map((recipient) => `${recipient.employeeId}:${recipient.periodId ?? ""}`),
  ].join("-");
}

/**
 * R2 · «Графики отпусков» (`/admin/graphics`).
 * Отдельный маршрут для руководителя и администратора с диаграммой Ганта по контрольным группам.
 */
export function VacationGraphicsPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const { selectedYear } = useSelectedYear();
  const auth = useContext(AuthContext);
  const [changeTarget, setChangeTarget] = useState<{
    mode: ChangeRequestModalMode;
    target: ChangeRequestTarget;
  } | null>(null);
  const [revisionRequest, setRevisionRequest] = useState<{
    mode: ReturnForRevisionMode;
    target: ReturnForRevisionTarget;
  } | null>(null);

  const targetKey = useMemo(
    () => (changeTarget ? `${changeTarget.mode}-${getTargetKey(changeTarget.target)}` : ""),
    [changeTarget],
  );

  const openChangeRequest = (
    context: GanttRequestChangeContext,
    mode: ChangeRequestModalMode = "change",
  ) => {
    setChangeTarget({ mode, target: buildChangeTarget(context) });
  };

  const handleMessageEmployee = (context: GanttVacationActionContext) => {
    openChangeRequest({ kind: "vacation", ...context }, "message");
  };

  const handleReturnForRevision = (context: GanttVacationActionContext) => {
    const { group, member, vacation } = context;
    const effectiveStatus = vacation.status;
    const seenPeriodIds = new Set<number>();
    const requestPeriods = member.vacations
      .filter((item) => item.request_id === vacation.request_id)
      .filter((item) => {
        const key = item.period_id ?? item.request_id;
        if (seenPeriodIds.has(key)) return false;
        seenPeriodIds.add(key);
        return true;
      })
      .map((item) =>
        createRevisionPeriod(item.period_id ?? item.request_id, item.start_date, item.end_date),
      );
    const target = createReturnTargetFromPeriod({
      requestId: vacation.request_id,
      periodId: vacation.period_id,
      groupId: group.control_group_id,
      groupName: group.control_group_name,
      employeeId: member.employee_id,
      employeeName: member.full_name,
      startDate: vacation.start_date,
      endDate: vacation.end_date,
      periods: requestPeriods,
      status: effectiveStatus,
      source: "gantt",
    });

    if (effectiveStatus === "approved") {
      if (auth?.user?.systemRole !== "admin") {
        notify({
          title: "Требуются права администратора",
          description: `Согласованную заявку ${member.full_name} можно вернуть только через «Отменить согласование» с обоснованием. Обратитесь к администратору.`,
          tone: "info",
        });
        return;
      }
      setRevisionRequest({ mode: "cancel-approval", target });
      return;
    }

    if (effectiveStatus === "rejected" || effectiveStatus === "cancelled") {
      notify({
        title: "Возврат недоступен",
        description: `Заявка ${member.full_name} уже отклонена или отозвана — возврат на доработку невозможен.`,
        tone: "info",
      });
      return;
    }

    setRevisionRequest({ mode: "revision", target });
  };

  const handleRevisionSubmitted = (result: ReturnForRevisionResult) => {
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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">Графики отпусков</h1>
          <p className="mt-2 text-body text-muted">
            Диаграмма Ганта по контрольным группам за {selectedYear} год
          </p>
        </div>
      </header>

      <div className="mt-4 flex min-h-0 flex-1 flex-col">
        <VacationGantt
          year={selectedYear}
          onRequestChange={openChangeRequest}
          onMessageEmployee={handleMessageEmployee}
          onReturnForRevision={handleReturnForRevision}
          onCheckFill={() => navigate("/dashboard")}
        />
      </div>

      {changeTarget ? (
        <RequestChangeModal
          key={targetKey}
          open
          mode={changeTarget.mode}
          target={changeTarget.target}
          onClose={() => setChangeTarget(null)}
          onSent={(response) => {
            notify({
              title:
                changeTarget.mode === "change"
                  ? "Запрос на изменение отправлен"
                  : "Сообщение сотруднику отправлено",
              description:
                changeTarget.mode === "change"
                  ? `Заявка переведена в статус «На доработке». Создано уведомлений: ${response.created}, обновлено: ${response.updated}, пропущено: ${response.skipped}.`
                  : `Сообщение сохранено в ленте заявки. Создано уведомлений: ${response.created}, обновлено: ${response.updated}, пропущено: ${response.skipped}.`,
              tone: "success",
            });
          }}
        />
      ) : null}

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

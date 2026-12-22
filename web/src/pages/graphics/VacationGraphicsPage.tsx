import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  RequestChangeModal,
  type ChangeRequestTarget,
} from "@/features/manager-workflow";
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
      recipients: collision.participants.map((participant) => ({
        employeeId: participant.employee_id,
        fullName: participant.full_name,
        requestId: participant.request_id,
        requestStatus: participant.request_status,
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
    ...target.recipients.map((recipient) => recipient.employeeId),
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
  const [changeTarget, setChangeTarget] = useState<ChangeRequestTarget | null>(null);

  const targetKey = useMemo(
    () => (changeTarget ? getTargetKey(changeTarget) : ""),
    [changeTarget],
  );

  const openChangeRequest = (context: GanttRequestChangeContext) => {
    setChangeTarget(buildChangeTarget(context));
  };

  const handleMessageEmployee = (context: GanttVacationActionContext) => {
    openChangeRequest({ kind: "vacation", ...context });
  };

  const handleReturnForRevision = (context: GanttVacationActionContext) => {
    notify({
      title: "Возврат на доработку",
      description: `${context.member.full_name}: форма возврата заявки будет доступна в сценарии R5.`,
      tone: "info",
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
          target={changeTarget}
          onClose={() => setChangeTarget(null)}
          onSent={(response) => {
            notify({
              title: "Запрос на изменение отправлен",
              description: `Создано уведомлений: ${response.created}, обновлено: ${response.updated}, пропущено: ${response.skipped}.`,
              tone: "success",
            });
          }}
        />
      ) : null}
    </div>
  );
}

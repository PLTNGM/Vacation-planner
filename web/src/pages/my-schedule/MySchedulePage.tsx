import { CalendarDays } from "lucide-react";
import { useMemo } from "react";

import { useAuth } from "@/app/providers/useAuth";
import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useControlGroupGanttQueries } from "@/entities/gantt";
import { useAllVacationRequestsQuery } from "@/entities/vacation-request";
import {
  isEditableEmployeeStatus,
  resolveEmployeeRequests,
  useEmployeeStore,
} from "@/features/employee-vacations";
import { useMockWorkflow } from "@/features/manager-workflow";
import { VacationGantt } from "@/features/vacation-gantt";
import { isApiError } from "@/shared/api/errors";
import type {
  EmployeeVacationStatus,
  GanttVacationBarResponse,
  GanttVacationStatus,
} from "@/shared/api/types";
import { Button, Card, EmptyState, Skeleton } from "@/shared/ui";

const EMPLOYEE_SCHEDULE_CONTRACT_NOTE =
  "Backend: GET /control-groups и GET /control-groups/{id}/gantt должны для роли employee возвращать только его контрольные группы, собственные периоды во всех статусах и периоды коллег без черновиков.";

function toGanttStatus(status: EmployeeVacationStatus): GanttVacationStatus {
  switch (status) {
    case "draft":
      return "draft";
    case "revision":
      return "revision";
    case "approved":
      return "approved";
    case "rejected":
      return "rejected";
    case "cancelled":
    case "withdrawn":
      return "cancelled";
    default:
      return "pending";
  }
}

function calendarDaysBetween(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

/**
 * C5 · «График отпусков» сотрудника (`/my-schedule`).
 * Отдельная read-only страница: только свои контрольные группы, своя строка выделена,
 * свои периоды во всех статусах, периоды коллег без черновиков.
 */
export function MySchedulePage() {
  const { user } = useAuth();
  const { selectedYear } = useSelectedYear();
  const workflow = useMockWorkflow();
  const employeeStore = useEmployeeStore();
  const employeeId = user?.employeeId ?? null;

  const groupsQuery = useAllControlGroupsQuery({ status: "active" });
  const activeGroups = useMemo(
    () => groupsQuery.data?.items ?? [],
    [groupsQuery.data?.items],
  );
  const allGroupIds = useMemo(
    () => activeGroups.map((group) => group.id),
    [activeGroups],
  );
  const allGanttQueries = useControlGroupGanttQueries(
    allGroupIds,
    { year: selectedYear },
    { enabled: allGroupIds.length > 0 },
  );

  const ownGroupIds = useMemo(() => {
    if (employeeId === null) return [];
    const ownIds: number[] = [];
    for (const group of allGanttQueries.data) {
      if (group.members.some((member) => member.employee_id === employeeId)) {
        ownIds.push(group.control_group_id);
      }
    }
    return ownIds;
  }, [allGanttQueries.data, employeeId]);

  const requestsQuery = useAllVacationRequestsQuery(
    {
      employee_id: employeeId ?? undefined,
      date_from: `${selectedYear}-01-01`,
      date_to: `${selectedYear}-12-31`,
    },
    { enabled: employeeId !== null },
  );

  const localRequests = useMemo(
    () =>
      employeeStore.requests.filter(
        (request) => request.employeeId === employeeId && request.year === selectedYear,
      ),
    [employeeStore.requests, employeeId, selectedYear],
  );

  const ownRequests = useMemo(() => {
    if (employeeId === null) return [];
    return resolveEmployeeRequests({
      apiRequests: requestsQuery.data?.items ?? [],
      localRequests,
      employeeId,
      year: selectedYear,
      workflow,
    });
  }, [employeeId, requestsQuery.data?.items, localRequests, selectedYear, workflow]);

  const extraVacationsByEmployee = useMemo<Record<number, GanttVacationBarResponse[]>>(() => {
    if (employeeId === null) return {};
    const bars: GanttVacationBarResponse[] = [];
    for (const request of ownRequests) {
      const status = toGanttStatus(request.status);
      const baseKey = isEditableEmployeeStatus(request.status)
        ? request.id * 100
        : request.id;
      request.periods.forEach((period, index) => {
        if (!period.startDate || !period.endDate) return;
        const calendarDays = period.calendarDays ?? calendarDaysBetween(period.startDate, period.endDate);
        bars.push({
          request_id: index === 0 ? baseKey : baseKey + index,
          start_date: period.startDate,
          end_date: period.endDate,
          display_start_date: period.startDate,
          display_end_date: period.endDate,
          status,
          calendar_days: calendarDays,
          vacation_days: period.vacationDays ?? 0,
          excluded_holidays: period.excludedHolidays ?? 0,
          working_days: period.vacationDays ?? calendarDays,
          unverified_years: [],
        });
      });
    }
    return bars.length > 0 ? { [employeeId]: bars } : {};
  }, [employeeId, ownRequests]);

  const ownGroupsGantt = useMemo(
    () =>
      allGanttQueries.data.filter((group) =>
        ownGroupIds.includes(group.control_group_id),
      ),
    [allGanttQueries.data, ownGroupIds],
  );

  const hasVisiblePeriods = useMemo(() => {
    if ((extraVacationsByEmployee[employeeId ?? -1]?.length ?? 0) > 0) return true;
    return ownGroupsGantt.some((group) =>
      group.members.some((member) => member.vacations.length > 0),
    );
  }, [extraVacationsByEmployee, employeeId, ownGroupsGantt]);

  const isLoading = groupsQuery.isPending || allGanttQueries.isPending;
  const isError = groupsQuery.isError || allGanttQueries.isError;
  const errorObject = groupsQuery.error ?? allGanttQueries.error;
  const errorMessage = isApiError(errorObject)
    ? errorObject.message
    : "Не удалось загрузить график отпусков. Проверьте соединение и попробуйте снова.";

  const retry = () => {
    if (groupsQuery.isError) void groupsQuery.refetch();
    if (allGanttQueries.isError) void allGanttQueries.refetch();
  };

  if (user && employeeId === null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <header className="shrink-0">
          <h1 className="text-h1 font-bold text-ink">График отпусков</h1>
          <p className="mt-2 text-body text-muted">
            Ваши отпуска и отпуска коллег в контрольных группах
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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h1 font-bold text-ink">График отпусков</h1>
          <p className="mt-2 text-body text-muted">
            Ваши периоды во всех статусах и отпуска коллег в контрольных группах · {selectedYear} год
          </p>
        </div>
      </header>

      <div className="mt-4 flex min-h-0 flex-1 flex-col">
        {isLoading ? (
          <Card className="min-h-0 flex-1" bodyClassName="p-6">
            <div className="flex flex-col gap-3" aria-label="Загрузка графика отпусков">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          </Card>
        ) : isError ? (
          <Card className="min-h-0 flex-1" bodyClassName="p-6">
            <EmptyState
              title="Не удалось загрузить график отпусков"
              description={errorMessage}
              action={
                <Button variant="secondary" onClick={retry}>
                  Повторить
                </Button>
              }
            />
          </Card>
        ) : activeGroups.length === 0 || ownGroupIds.length === 0 ? (
          <Card className="min-h-0 flex-1" bodyClassName="p-6">
            <EmptyState
              icon={<CalendarDays size={30} strokeWidth={1.5} />}
              title="Вы не состоите ни в одной контрольной группе"
              description="Обратитесь к администратору, чтобы вас добавили в контрольную группу."
            />
          </Card>
        ) : !hasVisiblePeriods ? (
          <Card className="min-h-0 flex-1" bodyClassName="p-6">
            <EmptyState
              icon={<CalendarDays size={30} strokeWidth={1.5} />}
              title="Нет данных за год"
              description={`За ${selectedYear} год пока нет доступных периодов отпусков по вашим контрольным группам.`}
            />
          </Card>
        ) : (
          <VacationGantt
            year={selectedYear}
            readOnly
            hideCollisions
            highlightEmployeeId={employeeId}
            allowedGroupIds={ownGroupIds}
            extraVacationsByEmployee={extraVacationsByEmployee}
            title="График отпусков"
            subtitle={`Ваши контрольные группы и отпуска коллег за ${selectedYear} год`}
          />
        )}
      </div>

      <div
        role="note"
        aria-label="Контракт графика отпусков сотрудника"
        className="mt-3 shrink-0 rounded-[10px] border border-line-soft bg-surface-soft px-4 py-2 text-[10.5px] leading-[14px] text-muted"
      >
        {EMPLOYEE_SCHEDULE_CONTRACT_NOTE}
      </div>
    </div>
  );
}

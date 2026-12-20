import { useMemo } from "react";

import { useControlGroupQuery } from "@/entities/control-group";
import { useAllControlGroupsQuery } from "@/entities/control-group";
import { useAllEmployeesQuery } from "@/entities/employee";
import { useAllVacationRequestsQuery } from "@/entities/vacation-request";
import { isApiError } from "@/shared/api/errors";

import { buildReportDataset, type ReportFilters } from "./report";

/** Загружает сотрудников, группы и заявки года и строит предпросмотр выгрузки. */
export function useReportData(filters: ReportFilters) {
  const employeesQuery = useAllEmployeesQuery({ status: "all" });
  const groupsQuery = useAllControlGroupsQuery({ status: "all" });
  const requestsQuery = useAllVacationRequestsQuery({
    date_from: `${filters.year}-01-01`,
    date_to: `${filters.year}-12-31`,
  });
  const groupQuery = useControlGroupQuery(
    filters.controlGroupId ?? undefined,
    { include_archived: true },
    { enabled: filters.controlGroupId != null },
  );

  const employees = useMemo(
    () => employeesQuery.data?.items ?? [],
    [employeesQuery.data?.items],
  );
  const groups = useMemo(
    () => groupsQuery.data?.items ?? [],
    [groupsQuery.data?.items],
  );
  const requests = useMemo(
    () => requestsQuery.data?.items ?? [],
    [requestsQuery.data?.items],
  );

  const departments = useMemo(() => {
    const names = new Set<string>();
    for (const employee of employees) {
      const department = employee.department?.trim();
      if (department) names.add(department);
    }
    return Array.from(names).sort((left, right) => left.localeCompare(right, "ru"));
  }, [employees]);

  const groupMemberIds = useMemo(() => {
    if (filters.controlGroupId == null) return undefined;
    if (!groupQuery.data) return null;
    return new Set(groupQuery.data.members.map((member) => member.employee_id));
  }, [filters.controlGroupId, groupQuery.data]);

  const dataset = useMemo(
    () =>
      buildReportDataset({
        year: filters.year,
        employees,
        requests,
        filters,
        groupMemberIds,
      }),
    [filters, employees, requests, groupMemberIds],
  );

  const groupLoading = filters.controlGroupId != null && groupQuery.isPending;
  const isLoading =
    employeesQuery.isPending || groupsQuery.isPending || requestsQuery.isPending || groupLoading;
  const isError =
    employeesQuery.isError ||
    groupsQuery.isError ||
    requestsQuery.isError ||
    (filters.controlGroupId != null && groupQuery.isError);
  const firstError =
    employeesQuery.error ??
    groupsQuery.error ??
    requestsQuery.error ??
    (filters.controlGroupId != null ? groupQuery.error : null);
  const errorMessage = isApiError(firstError)
    ? firstError.message
    : "Проверьте соединение с сервером и попробуйте снова";

  const retry = () => {
    if (employeesQuery.isError) void employeesQuery.refetch();
    if (groupsQuery.isError) void groupsQuery.refetch();
    if (requestsQuery.isError) void requestsQuery.refetch();
    if (filters.controlGroupId != null && groupQuery.isError) void groupQuery.refetch();
  };

  return {
    employees,
    groups,
    departments,
    dataset,
    isLoading,
    isError,
    errorMessage,
    retry,
  };
}

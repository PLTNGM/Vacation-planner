import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  controlGroupKeys,
  getControlGroup,
  useAllControlGroupsQuery,
  useControlGroupQuery,
} from "@/entities/control-group";
import { useDepartmentsQuery } from "@/entities/department";
import { useAllEmployeesQuery } from "@/entities/employee";
import { useAllVacationRequestsQuery } from "@/entities/vacation-request";
import { isApiError } from "@/shared/api/errors";

import {
  buildReportDataset,
  type Report1cGroupMembership,
  type Report1cGroupMembershipMap,
  type ReportFilters,
} from "./report";

type UseReportDataOptions = {
  /** Подгрузить активные контрольные группы и роли для предпросмотра формата 1С (#120). */
  includeGroupMemberships?: boolean;
};

/** Загружает сотрудников, группы и заявки года и строит предпросмотр выгрузки. */
export function useReportData(
  filters: ReportFilters,
  options?: UseReportDataOptions,
) {
  const includeGroupMemberships = options?.includeGroupMemberships ?? false;
  const employeesQuery = useAllEmployeesQuery({ status: "all" });
  const departmentsQuery = useDepartmentsQuery("all");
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

  const departments = useMemo(
    () => (departmentsQuery.data ?? []).map((department) => department.name),
    [departmentsQuery.data],
  );

  const activeGroups = useMemo(
    () => groups.filter((group) => group.is_active),
    [groups],
  );
  const groupDetailQueries = useQueries({
    queries: includeGroupMemberships
      ? activeGroups.map((group) => ({
          queryKey: controlGroupKeys.detail(group.id, { include_archived: true }),
          queryFn: ({ signal }: { signal: AbortSignal }) =>
            getControlGroup(group.id, { include_archived: true }, signal),
          retry: false,
        }))
      : [],
  });
  const groupMemberships = useMemo<Report1cGroupMembershipMap>(() => {
    const result = new Map<number, Report1cGroupMembership[]>();
    if (!includeGroupMemberships) return result;
    activeGroups.forEach((group, index) => {
      const detail = groupDetailQueries[index]?.data;
      if (!detail) return;
      for (const member of detail.members) {
        const memberships = result.get(member.employee_id) ?? [];
        memberships.push({
          name: group.name,
          roles: member.roles.map((role) => role.name),
        });
        result.set(member.employee_id, memberships);
      }
    });
    return result;
  }, [activeGroups, groupDetailQueries, includeGroupMemberships]);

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
  const membershipsLoading =
    includeGroupMemberships &&
    activeGroups.length > 0 &&
    groupDetailQueries.some((query) => query.isPending);
  const isLoading =
    employeesQuery.isPending ||
    groupsQuery.isPending ||
    requestsQuery.isPending ||
    groupLoading ||
    membershipsLoading;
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
    groupMemberships,
    isLoading,
    isError,
    errorMessage,
    retry,
  };
}

import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import { useCreateAccountInviteMutation } from "@/entities/account";
import { useAllControlGroupsQuery, useSetGroupMemberRolesMutation } from "@/entities/control-group";
import { useDepartmentsQuery } from "@/entities/department";
import { useCreateEmployeeMutation } from "@/entities/employee";
import { usePositionsQuery } from "@/entities/position";
import { useRolesQuery } from "@/entities/role";
import {
  useAccrueVacationBalanceMutation,
  useAdjustVacationBalanceMutation,
} from "@/entities/vacation-balance";
import { scopeToAccountUpdate, validateScope } from "@/features/access-manage";
import {
  EmployeeAccountCard,
  EmployeeBalanceCard,
  EmployeeForm,
  InviteTokenModal,
  groupMembershipsByGroup,
  parseDays,
  useEmployeeForm,
  type EmployeeFormValues,
  type SelectOption,
} from "@/features/employee-create";
import { applyFormApiError, isApiError } from "@/shared/api/errors";
import type {
  AccountInviteCreate,
  AccountInviteCreatedResponse,
  EmployeeResponse,
} from "@/shared/api/types";
import { Button } from "@/shared/ui";

type PipelineProgress = {
  accrualDone: boolean;
  adjustmentDone: boolean;
  completedGroupIds: number[];
  inviteCreated: AccountInviteCreatedResponse | null;
};

type PipelineErrorState = {
  failedStep: string;
  message: string;
  completedSummary: string[];
};

class PipelineStepError extends Error {
  readonly stepLabel: string;
  readonly causeError: unknown;

  constructor(stepLabel: string, causeError: unknown) {
    const message = isApiError(causeError)
      ? causeError.message
      : causeError instanceof Error
        ? causeError.message
        : "Неизвестная ошибка";
    super(message);
    this.stepLabel = stepLabel;
    this.causeError = causeError;
  }
}

function buildCompletedSummary(
  progress: PipelineProgress,
  year: number,
  pastDays: number,
): string[] {
  const items: string[] = ["Карточка сотрудника сохранена"];
  if (progress.accrualDone) {
    items.push(`Отпуск за ${year} год начислен`);
  }
  if (pastDays !== 0 && progress.adjustmentDone) {
    items.push("Остаток прошлых лет скорректирован");
  }
  if (progress.completedGroupIds.length > 0) {
    items.push(`Назначены роли в контрольных группах (${progress.completedGroupIds.length})`);
  }
  if (progress.inviteCreated) {
    items.push("Создано приглашение в систему");
  }
  return items;
}

/**
 * A2 · Добавление сотрудника и учётной записи (`/admin/employees/new`).
 * Выполняет последовательное создание сотрудника, начисление баланса, корректировку остатка,
 * назначение в контрольные группы и выпуск приглашения с защитой от дублирования при частичном сбое.
 */
export function EmployeeCreatePage() {
  const navigate = useNavigate();
  const { selectedYear } = useSelectedYear();
  const { notify } = useToast();
  const employee = useEmployeeForm();

  const departmentsQuery = useDepartmentsQuery("all");
  const positionsQuery = usePositionsQuery("active");
  const groupsQuery = useAllControlGroupsQuery({ status: "all" });
  const rolesQuery = useRolesQuery();

  const createEmployeeMutation = useCreateEmployeeMutation();
  const accrueMutation = useAccrueVacationBalanceMutation();
  const adjustMutation = useAdjustVacationBalanceMutation();
  const setGroupMemberRolesMutation = useSetGroupMemberRolesMutation();
  const createInviteMutation = useCreateAccountInviteMutation();

  const [createdEmployee, setCreatedEmployee] = useState<EmployeeResponse | null>(null);
  const [formError, setFormError] = useState<string>();
  const [pipelineError, setPipelineError] = useState<PipelineErrorState | null>(null);
  const [inviteModal, setInviteModal] = useState<AccountInviteCreatedResponse | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const initialProgress: PipelineProgress = {
    accrualDone: false,
    adjustmentDone: false,
    completedGroupIds: [],
    inviteCreated: null,
  };
  const progressRef = useRef<PipelineProgress>(initialProgress);
  const [pipelineProgress, setPipelineProgress] = useState<PipelineProgress>(initialProgress);

  const patchProgress = useCallback((patch: Partial<PipelineProgress>) => {
    const next = { ...progressRef.current, ...patch };
    progressRef.current = next;
    setPipelineProgress(next);
  }, []);

  const departmentsAll = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data]);
  const groupsAll = useMemo(() => groupsQuery.data?.items ?? [], [groupsQuery.data?.items]);

  const departments = useMemo(
    () => departmentsAll.filter((item) => item.is_active).map((item) => item.name),
    [departmentsAll],
  );

  const positions = useMemo(
    () => (positionsQuery.data ?? []).map((item) => item.name),
    [positionsQuery.data],
  );

  const groupOptions = useMemo<SelectOption[]>(
    () =>
      groupsAll
        .filter((group) => group.is_active)
        .map((group) => ({
          id: String(group.id),
          name: group.name,
        })),
    [groupsAll],
  );

  const roleOptions = useMemo<SelectOption[]>(
    () =>
      (rolesQuery.data ?? []).map((role) => ({
        id: String(role.id),
        name: role.name,
      })),
    [rolesQuery.data],
  );

  const validateAccount = (): boolean => {
    if (!employee.accountEnabled) return true;
    if (!employee.systemRole) {
      employee.setAccountError("Выберите системную роль");
      return false;
    }
    if (employee.systemRole === "manager") {
      const scopeError = validateScope("manager", employee.effectiveScope, {
        departments: departmentsAll,
        groups: groupsAll,
      });
      if (scopeError) {
        employee.setAccountError(scopeError);
        return false;
      }
    }
    return true;
  };

  const executePostCreateSteps = useCallback(
    async (targetEmployee: EmployeeResponse, values: EmployeeFormValues) => {
      const pastDays = parseDays(values.pastDays);
      const groupedMemberships = groupMembershipsByGroup(employee.memberships);

      if (!progressRef.current.accrualDone) {
        try {
          await accrueMutation.mutateAsync({
            employeeId: targetEmployee.id,
            payload: { year: selectedYear },
          });
          patchProgress({ accrualDone: true });
        } catch (error) {
          throw new PipelineStepError(`Начисление отпуска за ${selectedYear} год`, error);
        }
      }

      if (pastDays !== 0 && !progressRef.current.adjustmentDone) {
        try {
          await adjustMutation.mutateAsync({
            employeeId: targetEmployee.id,
            payload: {
              days_delta: pastDays,
              comment: "Перенесённый остаток при создании сотрудника",
            },
          });
          patchProgress({ adjustmentDone: true });
        } catch (error) {
          throw new PipelineStepError("Корректировка остатка прошлых лет", error);
        }
      }

      for (const { groupId, roleIds } of groupedMemberships) {
        if (progressRef.current.completedGroupIds.includes(groupId)) {
          continue;
        }
        try {
          await setGroupMemberRolesMutation.mutateAsync({
            groupId,
            employeeId: targetEmployee.id,
            payload: { role_ids: roleIds },
          });
          patchProgress({
            completedGroupIds: [...progressRef.current.completedGroupIds, groupId],
          });
        } catch (error) {
          throw new PipelineStepError("Назначение в контрольные группы", error);
        }
      }

      if (employee.accountEnabled && employee.systemRole && !progressRef.current.inviteCreated) {
        try {
          const invitePayload: AccountInviteCreate = {
            employee_id: targetEmployee.id,
            system_role: employee.systemRole,
            ...(employee.systemRole === "manager"
              ? scopeToAccountUpdate(employee.effectiveScope)
              : {}),
          };
          const invite = await createInviteMutation.mutateAsync(invitePayload);
          patchProgress({ inviteCreated: invite });
        } catch (error) {
          throw new PipelineStepError("Выпуск приглашения в систему", error);
        }
      }
    },
    [
      accrueMutation,
      adjustMutation,
      createInviteMutation,
      employee.accountEnabled,
      employee.effectiveScope,
      employee.memberships,
      employee.systemRole,
      patchProgress,
      selectedYear,
      setGroupMemberRolesMutation,
    ],
  );

  const finishOrShowError = useCallback(
    (targetEmployee: EmployeeResponse, values: EmployeeFormValues, stepError?: unknown) => {
      if (stepError) {
        const failedStep =
          stepError instanceof PipelineStepError ? stepError.stepLabel : "Последующий шаг";
        const message =
          stepError instanceof PipelineStepError
            ? stepError.message
            : "Не удалось завершить настройку сотрудника";
        const pastDays = parseDays(values.pastDays);
        setPipelineError({
          failedStep,
          message,
          completedSummary: buildCompletedSummary(progressRef.current, selectedYear, pastDays),
        });
        notify({
          title: "Сотрудник создан, но не все шаги выполнены",
          description: `${failedStep}: ${message}`,
          tone: "error",
        });
        return;
      }

      setPipelineError(null);
      if (progressRef.current.inviteCreated) {
        setInviteModal(progressRef.current.inviteCreated);
        notify({
          title: "Сотрудник создан и приглашён",
          description: targetEmployee.full_name,
          tone: "success",
        });
        return;
      }

      notify({
        title: "Сотрудник создан",
        description: targetEmployee.full_name,
        tone: "success",
      });
      navigate("/admin/employees");
    },
    [navigate, notify, selectedYear],
  );

  const onSubmit = async (values: EmployeeFormValues) => {
    if (isRunning) return;
    if (!validateAccount()) return;

    setFormError(undefined);
    setPipelineError(null);
    setIsRunning(true);

    try {
      let targetEmployee = createdEmployee;

      if (!targetEmployee) {
        try {
          targetEmployee = await createEmployeeMutation.mutateAsync({
            last_name: values.last_name.trim(),
            first_name: values.first_name.trim(),
            middle_name: values.middle_name.trim() || null,
            email: values.email.trim(),
            tab_number: values.tab_number.trim() || null,
            department: values.department.trim() || null,
            position: values.position.trim() || null,
            annual_vacation_days: parseDays(values.annual_vacation_days),
          });
          setCreatedEmployee(targetEmployee);
        } catch (error) {
          applyFormApiError(error, {
            fallbackMessage: "Не удалось создать сотрудника",
            onFieldErrors: (serverFields) => {
              const fieldNames: Array<keyof EmployeeFormValues> = [
                "last_name",
                "first_name",
                "middle_name",
                "tab_number",
                "department",
                "position",
                "email",
                "annual_vacation_days",
              ];
              let hasFieldError = false;
              for (const fieldName of fieldNames) {
                if (serverFields[fieldName]) {
                  employee.form.setError(fieldName, { message: serverFields[fieldName] });
                  hasFieldError = true;
                }
              }
              return hasFieldError;
            },
            onFormError: setFormError,
          });
          return;
        }
      }

      try {
        await executePostCreateSteps(targetEmployee, values);
        finishOrShowError(targetEmployee, values);
      } catch (stepError) {
        finishOrShowError(targetEmployee, values, stepError);
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleRetryRemaining = async () => {
    if (!createdEmployee || isRunning) return;
    const isPastDaysValid = await employee.form.trigger("pastDays");
    if (!isPastDaysValid) return;
    if (!validateAccount()) return;

    const values = employee.form.getValues();
    setPipelineError(null);
    setIsRunning(true);
    try {
      await executePostCreateSteps(createdEmployee, values);
      finishOrShowError(createdEmployee, values);
    } catch (stepError) {
      finishOrShowError(createdEmployee, values, stepError);
    } finally {
      setIsRunning(false);
    }
  };

  const groupedMemberships = useMemo(
    () => groupMembershipsByGroup(employee.memberships),
    [employee.memberships],
  );
  const allGroupsDone =
    createdEmployee !== null &&
    groupedMemberships.length > 0 &&
    groupedMemberships.every((item) => pipelineProgress.completedGroupIds.includes(item.groupId));
  const profileDisabled = isRunning || createdEmployee !== null;
  const pastDaysDisabled = isRunning || pipelineProgress.adjustmentDone;
  const membershipsDisabled = isRunning || allGroupsDone;
  const accountDisabled = isRunning || pipelineProgress.inviteCreated !== null;

  const finishInviteModal = useCallback(() => {
    setInviteModal(null);
    navigate("/admin/employees");
  }, [navigate]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto xl:overflow-hidden">
      <header className="shrink-0">
        <h1 className="text-[26px] font-bold leading-[32px] text-ink">Новый сотрудник</h1>
        <p className="mt-1.5 text-[13px] leading-4 text-muted">
          Сотрудники · карточка и учётная запись · кампания {selectedYear}
        </p>
      </header>

      {formError ? (
        <div
          role="alert"
          className="border-danger/30 bg-danger/5 shrink-0 rounded-control border px-4 py-2.5 text-caption text-danger"
        >
          {formError}
        </div>
      ) : null}

      {pipelineError && createdEmployee ? (
        <div
          role="alert"
          className="border-danger/30 bg-danger/5 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-control border px-4 py-3 text-caption"
        >
          <div className="min-w-0">
            <p className="font-semibold text-ink">
              Сотрудник создан: {createdEmployee.full_name} (ID: {createdEmployee.id})
            </p>
            <p className="mt-0.5 text-muted">
              Выполнено: {pipelineError.completedSummary.join(" · ")}
            </p>
            <p className="mt-0.5 text-danger">
              Ошибка на шаге «{pipelineError.failedStep}»: {pipelineError.message}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={isRunning}
              onClick={() => navigate("/admin/employees")}
            >
              Перейти к списку сотрудников
            </Button>
            <Button
              disabled={isRunning}
              onClick={() => {
                void handleRetryRemaining();
              }}
            >
              {isRunning ? "Выполнение..." : "Повторить оставшиеся шаги"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_506px]">
        <EmployeeForm
          employee={employee}
          groups={groupOptions}
          roles={roleOptions}
          departments={departments}
          positions={positions}
          mode="create"
          profileDisabled={profileDisabled}
          pastDaysDisabled={pastDaysDisabled}
          membershipsDisabled={membershipsDisabled}
          onSubmit={employee.form.handleSubmit(
            (values) => {
              void onSubmit(values);
            },
            () => {
              validateAccount();
            },
          )}
        />

        <div className="flex flex-col gap-2.5 xl:min-h-0">
          <EmployeeBalanceCard year={selectedYear} balance={employee.balance} />

          <EmployeeAccountCard
            mode="create"
            account={null}
            enabled={employee.accountEnabled}
            role={employee.systemRole}
            scope={employee.scope}
            initialScope={employee.initialScope}
            departments={departmentsAll}
            groups={groupsAll}
            error={employee.accountError}
            disabled={accountDisabled}
            onEnabledChange={employee.setAccountEnabled}
            onRoleChange={employee.setSystemRole}
            onScopeChange={employee.setScope}
            onInteract={() => employee.setAccountError(undefined)}
          />

          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              className="min-w-[130px]"
              disabled={isRunning}
              onClick={() => navigate("/admin/employees")}
            >
              Отмена
            </Button>
            {createdEmployee ? (
              <Button
                className="min-w-[180px]"
                disabled={isRunning}
                onClick={() => {
                  void handleRetryRemaining();
                }}
              >
                {isRunning ? "Выполнение..." : "Повторить оставшиеся шаги"}
              </Button>
            ) : (
              <Button
                type="submit"
                form="employee-form"
                className="min-w-[180px]"
                disabled={isRunning}
              >
                {isRunning ? "Сохранение..." : "Сохранить"}
              </Button>
            )}
          </footer>
        </div>
      </div>

      {inviteModal ? <InviteTokenModal invite={inviteModal} onClose={finishInviteModal} /> : null}
    </div>
  );
}

import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { useSelectedYear } from "@/app/providers/useSelectedYear";
import { useToast } from "@/app/providers/useToast";
import {
  useAccountInvitesQuery,
  useAccountsQuery,
  useCreateAccountInviteMutation,
  useUpdateAccountMutation,
} from "@/entities/account";
import {
  useAllControlGroupsQuery,
  useRemoveGroupMemberMutation,
  useSetGroupMemberRolesMutation,
} from "@/entities/control-group";
import { useDepartmentsQuery } from "@/entities/department";
import { useEmployeeQuery, useUpdateEmployeeMutation } from "@/entities/employee";
import { usePositionsQuery } from "@/entities/position";
import { useRolesQuery } from "@/entities/role";
import {
  EMPTY_SCOPE,
  scopeFromAccount,
  scopesEqual,
  scopeToAccountUpdate,
  validateScope,
} from "@/features/access-manage";
import {
  EmployeeAccountCard,
  EmployeeEditBalanceCard,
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
  AccountInviteResponse,
  AccountResponse,
  ControlGroupListItemResponse,
  DepartmentResponse,
  EmployeeDetailResponse,
} from "@/shared/api/types";
import { Button, buttonClassName } from "@/shared/ui";

function errorMessage(error: unknown, fallback: string): string {
  return isApiError(error) ? error.message : error instanceof Error ? error.message : fallback;
}

function sortedRoleIds(roleIds: number[]): number[] {
  return [...roleIds].sort((left, right) => left - right);
}

function arraysEqual(left: number[], right: number[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

type EmployeeEditContentProps = {
  employee: EmployeeDetailResponse;
  account: AccountResponse | null;
  pendingInvites: AccountInviteResponse[];
  pendingInvitesError?: string;
  pendingInvitesRetrying: boolean;
  onRetryPendingInvites: () => void;
  departments: DepartmentResponse[];
  groups: ControlGroupListItemResponse[];
  positions: string[];
  groupOptions: SelectOption[];
  roleOptions: SelectOption[];
};

function EmployeeEditContent({
  employee,
  account,
  pendingInvites,
  pendingInvitesError,
  pendingInvitesRetrying,
  onRetryPendingInvites,
  departments,
  groups,
  positions,
  groupOptions,
  roleOptions,
}: EmployeeEditContentProps) {
  const navigate = useNavigate();
  const { selectedYear } = useSelectedYear();
  const { notify } = useToast();
  const formController = useEmployeeForm({ employee, account });

  const updateEmployeeMutation = useUpdateEmployeeMutation();
  const setGroupMemberRolesMutation = useSetGroupMemberRolesMutation();
  const removeGroupMemberMutation = useRemoveGroupMemberMutation();
  const createInviteMutation = useCreateAccountInviteMutation();
  const updateAccountMutation = useUpdateAccountMutation();

  const [formError, setFormError] = useState<string>();
  const [inviteModal, setInviteModal] = useState<AccountInviteCreatedResponse | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isArchived = !employee.is_active;
  const initialScope = account ? scopeFromAccount(account) : EMPTY_SCOPE;
  const accountRoleChanged = account !== null && formController.systemRole !== account.system_role;
  const accountScopeChanged =
    account !== null && !scopesEqual(formController.effectiveScope, initialScope);
  const accountChanged = accountRoleChanged || accountScopeChanged;

  const validateAccount = (): boolean => {
    if (account) {
      if (accountChanged && formController.systemRole === "manager") {
        const scopeError = validateScope("manager", formController.effectiveScope, {
          departments,
          groups,
        });
        if (scopeError) {
          formController.setAccountError(scopeError);
          return false;
        }
      }
      return true;
    }

    if (!formController.accountEnabled) return true;
    if (isArchived) {
      formController.setAccountError(
        "Сотрудник в архиве — выпуск приглашения недоступен. Восстановите сотрудника из архива, чтобы создать учётную запись.",
      );
      return false;
    }
    if (!formController.systemRole) {
      formController.setAccountError("Выберите системную роль");
      return false;
    }
    if (formController.systemRole === "manager") {
      const scopeError = validateScope("manager", formController.effectiveScope, {
        departments,
        groups,
      });
      if (scopeError) {
        formController.setAccountError(scopeError);
        return false;
      }
    }
    return true;
  };

  const saveMemberships = async () => {
    const initialByGroup = new Map(
      groupMembershipsByGroup(formController.initialMemberships).map((group) => [
        group.groupId,
        sortedRoleIds(group.roleIds),
      ]),
    );
    const currentGroups = groupMembershipsByGroup(formController.memberships);
    const currentGroupIds = new Set(currentGroups.map((group) => group.groupId));
    const groupsToUpdate = currentGroups.filter(({ groupId, roleIds }) => {
      const before = initialByGroup.get(groupId);
      return !before || !arraysEqual(before, sortedRoleIds(roleIds));
    });
    const groupsToRemove = Array.from(initialByGroup.keys()).filter(
      (groupId) => !currentGroupIds.has(groupId),
    );

    if (isArchived && (groupsToUpdate.length > 0 || groupsToRemove.length > 0)) {
      throw new Error(
        "Сотрудник в архиве — изменение участия в контрольных группах недоступно. Восстановите сотрудника из архива.",
      );
    }

    for (const { groupId, roleIds } of groupsToUpdate) {
      await setGroupMemberRolesMutation.mutateAsync({
        groupId,
        employeeId: employee.id,
        payload: { role_ids: roleIds },
      });
    }

    for (const groupId of groupsToRemove) {
      await removeGroupMemberMutation.mutateAsync({ groupId, employeeId: employee.id });
    }
  };

  const onSubmit = async (values: EmployeeFormValues) => {
    if (isSaving) return;
    if (!validateAccount()) return;

    setFormError(undefined);
    setIsSaving(true);

    try {
      try {
        await updateEmployeeMutation.mutateAsync({
          employeeId: employee.id,
          payload: {
            last_name: values.last_name.trim(),
            first_name: values.first_name.trim(),
            middle_name: values.middle_name.trim() || null,
            email: values.email.trim(),
            tab_number: values.tab_number.trim() || null,
            department: values.department.trim() || null,
            position: values.position.trim() || null,
            annual_vacation_days: parseDays(values.annual_vacation_days),
          },
        });
      } catch (error) {
        applyFormApiError(error, {
          fallbackMessage: "Не удалось сохранить изменения сотрудника",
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
                formController.form.setError(fieldName, { message: serverFields[fieldName] });
                hasFieldError = true;
              }
            }
            return hasFieldError;
          },
          onFormError: setFormError,
        });
        return;
      }

      try {
        await saveMemberships();
      } catch (error) {
        const message = `Профиль сотрудника уже сохранён, но не удалось сохранить контрольные группы: ${errorMessage(error, "попробуйте ещё раз")}`;
        setFormError(message);
        notify({
          title: "Профиль сохранён, но не все шаги выполнены",
          description: message,
          tone: "error",
        });
        return;
      }

      let createdInvite: AccountInviteCreatedResponse | null = null;
      try {
        if (account) {
          if (accountChanged && formController.systemRole) {
            await updateAccountMutation.mutateAsync({
              accountId: account.id,
              payload: {
                system_role: formController.systemRole,
                ...scopeToAccountUpdate(formController.effectiveScope),
              },
            });
          }
        } else if (formController.accountEnabled && formController.systemRole) {
          const invitePayload: AccountInviteCreate = {
            employee_id: employee.id,
            system_role: formController.systemRole,
            ...(formController.systemRole === "manager"
              ? scopeToAccountUpdate(formController.effectiveScope)
              : {}),
          };
          createdInvite = await createInviteMutation.mutateAsync(invitePayload);
        }
      } catch (error) {
        const message = `Профиль сотрудника уже сохранён, но не удалось сохранить учётную запись: ${errorMessage(error, "попробуйте ещё раз")}`;
        setFormError(message);
        notify({
          title: "Профиль сохранён, но не все шаги выполнены",
          description: message,
          tone: "error",
        });
        return;
      }

      notify({
        title: createdInvite ? "Сотрудник обновлён и приглашён" : "Данные сотрудника обновлены",
        description: employee.full_name,
        tone: "success",
      });

      if (createdInvite) {
        setInviteModal(createdInvite);
        return;
      }
      navigate("/admin/employees");
    } finally {
      setIsSaving(false);
    }
  };

  const finishInviteModal = () => {
    setInviteModal(null);
    navigate("/admin/employees");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto xl:overflow-hidden">
      <header className="shrink-0">
        <h1 className="text-[26px] font-bold leading-[32px] text-ink">Редактирование сотрудника</h1>
        <p className="mt-1.5 text-[13px] leading-4 text-muted">
          Сотрудники · {employee.full_name} · кампания {selectedYear}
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

      <div className="grid gap-3 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_506px]">
        <EmployeeForm
          employee={formController}
          groups={groupOptions}
          roles={roleOptions}
          departments={departments.filter((item) => item.is_active).map((item) => item.name)}
          positions={positions}
          mode="edit"
          disabled={isSaving}
          membershipsDisabled={isSaving || isArchived}
          membershipNotice={
            isArchived
              ? "Сотрудник в архиве — изменение участия в контрольных группах недоступно. Восстановите сотрудника из архива, чтобы изменить группы."
              : undefined
          }
          onSubmit={formController.form.handleSubmit(
            (values) => {
              void onSubmit(values);
            },
            () => {
              validateAccount();
            },
          )}
        />

        <div className="flex flex-col gap-2.5 pr-1 xl:scrollbar-subtle xl:min-h-0 xl:overflow-y-auto">
          <EmployeeEditBalanceCard employeeId={employee.id} year={selectedYear} />

          <EmployeeAccountCard
            mode="edit"
            account={account}
            pendingInvites={pendingInvites}
            pendingInvitesError={pendingInvitesError}
            pendingInvitesRetrying={pendingInvitesRetrying}
            creationBlockedReason={
              isArchived && account === null
                ? "Сотрудник в архиве — выпуск приглашения недоступен. Восстановите сотрудника из архива, чтобы создать учётную запись."
                : undefined
            }
            enabled={formController.accountEnabled}
            role={formController.systemRole}
            scope={formController.scope}
            initialScope={formController.initialScope}
            departments={departments}
            groups={groups}
            error={formController.accountError}
            disabled={isSaving}
            onEnabledChange={formController.setAccountEnabled}
            onRoleChange={formController.setSystemRole}
            onScopeChange={formController.setScope}
            onInteract={() => formController.setAccountError(undefined)}
            onRetryPendingInvites={onRetryPendingInvites}
          />

          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <Button
              variant="secondary"
              className="min-w-[130px]"
              disabled={isSaving}
              onClick={() => navigate("/admin/employees")}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              form="employee-form"
              className="min-w-[180px]"
              disabled={isSaving}
            >
              {isSaving ? "Сохранение..." : "Сохранить"}
            </Button>
          </footer>
        </div>
      </div>

      {inviteModal ? <InviteTokenModal invite={inviteModal} onClose={finishInviteModal} /> : null}
    </div>
  );
}

/**
 * A2 · Редактирование сотрудника (`/admin/employees/:employeeId/edit`).
 * Использует ту же форму, что и создание: профиль, норма отпуска, контрольные группы,
 * учётная запись и отдельный блок текущего баланса с ручной корректировкой.
 */
export function EmployeeEditPage() {
  const { employeeId: employeeIdParam } = useParams<{ employeeId: string }>();
  const employeeId = Number(employeeIdParam);
  const isValidId =
    /^\d+$/.test(employeeIdParam ?? "") && Number.isInteger(employeeId) && employeeId >= 1;

  const employeeQuery = useEmployeeQuery(isValidId ? employeeId : undefined, {
    include_archived: true,
  });
  const accountsQuery = useAccountsQuery(
    { employee_id: isValidId ? employeeId : undefined, limit: 200 },
    { enabled: isValidId },
  );
  const departmentsQuery = useDepartmentsQuery("all");
  const positionsQuery = usePositionsQuery("active");
  const groupsQuery = useAllControlGroupsQuery({ status: "all" });
  const rolesQuery = useRolesQuery();

  const departments = useMemo(() => departmentsQuery.data ?? [], [departmentsQuery.data]);
  const groups = useMemo(() => groupsQuery.data?.items ?? [], [groupsQuery.data?.items]);
  const positions = useMemo(
    () => (positionsQuery.data ?? []).map((item) => item.name),
    [positionsQuery.data],
  );
  const groupOptions = useMemo<SelectOption[]>(
    () =>
      groups.map((group) => ({
        id: String(group.id),
        name: group.is_active ? group.name : `${group.name} (в архиве)`,
      })),
    [groups],
  );
  const roleOptions = useMemo<SelectOption[]>(
    () =>
      (rolesQuery.data ?? []).map((role) => ({
        id: String(role.id),
        name: role.name,
      })),
    [rolesQuery.data],
  );

  const existingAccount = useMemo(() => {
    if (!accountsQuery.data) return null;
    return accountsQuery.data.items.find((account) => account.employee_id === employeeId) ?? null;
  }, [accountsQuery.data, employeeId]);

  const pendingInvitesQuery = useAccountInvitesQuery(
    { employee_id: isValidId ? employeeId : undefined, status: "pending", limit: 200 },
    { enabled: isValidId && accountsQuery.isSuccess && existingAccount === null },
  );

  if (!isValidId) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <header className="shrink-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink">Сотрудник не найден</h1>
          <p className="mt-1.5 text-[13px] leading-4 text-muted">
            Проверьте ссылку или вернитесь к списку сотрудников.
          </p>
        </header>
        <div>
          <Link to="/admin/employees" className={buttonClassName({ variant: "secondary" })}>
            К списку сотрудников
          </Link>
        </div>
      </div>
    );
  }

  const pendingInvitesLoading =
    accountsQuery.isSuccess && existingAccount === null && pendingInvitesQuery.isPending;

  if (employeeQuery.isPending || accountsQuery.isPending || pendingInvitesLoading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <header className="shrink-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink">
            Редактирование сотрудника
          </h1>
          <p className="mt-1.5 text-[13px] leading-4 text-muted">Загрузка карточки сотрудника…</p>
        </header>
      </div>
    );
  }

  if (employeeQuery.isError || accountsQuery.isError || !employeeQuery.data) {
    const message = employeeQuery.isError
      ? errorMessage(employeeQuery.error, "Не удалось загрузить сотрудника")
      : accountsQuery.isError
        ? errorMessage(accountsQuery.error, "Не удалось загрузить учётные записи")
        : "Сотрудник не найден";

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <header className="shrink-0">
          <h1 className="text-[26px] font-bold leading-[32px] text-ink">
            Редактирование сотрудника
          </h1>
        </header>
        <div
          role="alert"
          className="border-danger/30 bg-danger/5 rounded-control border px-4 py-2.5 text-caption text-danger"
        >
          {message}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              void employeeQuery.refetch();
              void accountsQuery.refetch();
            }}
          >
            Повторить
          </Button>
          <Link to="/admin/employees" className={buttonClassName({ variant: "secondary" })}>
            К списку сотрудников
          </Link>
        </div>
      </div>
    );
  }

  return (
    <EmployeeEditContent
      key={employeeQuery.data.id}
      employee={employeeQuery.data}
      account={existingAccount}
      pendingInvites={existingAccount === null ? (pendingInvitesQuery.data?.items ?? []) : []}
      pendingInvitesError={
        existingAccount === null && pendingInvitesQuery.isError
          ? errorMessage(pendingInvitesQuery.error, "попробуйте ещё раз")
          : undefined
      }
      pendingInvitesRetrying={pendingInvitesQuery.isFetching}
      onRetryPendingInvites={() => {
        void pendingInvitesQuery.refetch();
      }}
      departments={departments}
      groups={groups}
      positions={positions}
      groupOptions={groupOptions}
      roleOptions={roleOptions}
    />
  );
}
